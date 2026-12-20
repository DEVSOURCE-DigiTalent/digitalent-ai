using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Auth;
using DigiTalent.Infrastructure.Content;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Tests.Pulse;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Npgsql;
using Xunit;
using CompetencyEntity = DigiTalent.Domain.Entities.Competency;

namespace DigiTalent.Tests.Persistence;

/// <summary>
/// Papers, assignments and answers (schema v3.18) against PostgreSQL: the CHECK constraints and partial unique indexes
/// InMemory ignores, and two people acting at once — the second commits after the first has read and before it writes.
/// </summary>
[Collection("PostgresIntegration")]
public class PostAssessmentPaperPersistenceTests
{
    private sealed class BeforeFirstSave : SaveChangesInterceptor
    {
        private Func<Task>? _rival;
        public BeforeFirstSave(Func<Task> rival) => _rival = rival;

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default)
        {
            var rival = _rival;
            _rival = null;
            if (rival != null)
            {
                await rival();
            }
            return result;
        }
    }

    /// <summary>One request of the owner (who runs the task here) or of the employee, with its own context.</summary>
    private sealed class Request : IAsyncDisposable
    {
        private readonly AppDbContext _db;
        private readonly ICurrentUser _user;
        private readonly MemoryFileStorage _storage;
        private readonly TimeProvider _clock = TimeProvider.System;
        private readonly IAuditService _audit = Mock.Of<IAuditService>();

        public Request(Company company, bool owner, Func<Task>? rival)
        {
            var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(PostgresTestDatabase.ConnectionString())
                .UseSnakeCaseNamingConvention();
            if (rival != null)
            {
                options.AddInterceptors(new BeforeFirstSave(rival));
            }
            _db = new AppDbContext(options.Options);
            _storage = company.Storage;
            var user = new Mock<ICurrentUser>();
            user.Setup(u => u.GetRequiredOrganizationId()).Returns(company.Id);
            user.SetupGet(u => u.OrganizationId).Returns(company.Id);
            user.SetupGet(u => u.UserId).Returns(owner ? company.OwnerUserId : company.AnUserId);
            user.SetupGet(u => u.EmployeeId).Returns(owner ? null : company.AnId);
            user.SetupGet(u => u.IsAdmin).Returns(owner);
            _user = user.Object;
        }

        private PostAssessmentAccess Access => new(_db, _user);
        private PostAssessmentTasks Tasks => new(_db, Mock.Of<INotificationSender>(), Mock.Of<IAfterCommitQueue>());
        private PaperReader Papers => new(_db, new AssessmentFileUrlSigner(new JwtSettings { SigningKey = "test-key-for-signed-links-0123456789" }, _clock));
        private PaperEditor Editor => new(_db, Access, Tasks, Papers, new PostAssessmentSupportScope(_db));
        private AssessmentFiles Files => new(_storage, NullLogger<AssessmentFiles>.Instance);
        private PostAssessmentEligibility Eligibility => new(_db, new PostAssessmentCatalog(_db, new PulseCatalogReader(_db)));
        private PostAssessmentAssignments Assignments => new(_db, Tasks, Mock.Of<INotificationSender>(), Mock.Of<IAfterCommitQueue>(), _clock);
        private PostAssessmentCampaignReader Reader =>
            new(_db, Access, new PostAssessmentCatalog(_db, new PulseCatalogReader(_db)), Eligibility, Tasks, Assignments, _clock);
        private AnswerWorkspace Workspace => new(_db, Access, Papers, _clock);
        private GetMyPaperUseCase MyPaper => new(_db, Workspace, Papers, Assignments, _clock);

        public Task<PaperDto> Create(Guid taskId) => new CreatePaperUseCase(_db, _user, Access, Editor, Papers)
            .ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        public Task<PaperDto> Add(Guid taskId, string kind) => new AddPaperSectionUseCase(Editor)
            .ExecuteAsync(new AddPaperSectionUseCaseInput { TaskId = taskId, Kind = kind });
        public Task<PaperDto> Save(UpdatePaperSectionUseCaseInput input) => new UpdatePaperSectionUseCase(_db, Editor).ExecuteAsync(input);
        public Task<AssignPaperUseCaseOutput> Assign(Company company) =>
            new AssignPaperUseCase(_db, _user, Access, Editor, Papers, Eligibility, Assignments, _audit, _clock).ExecuteAsync(new AssignPaperUseCaseInput
            {
                TaskId = company.TaskId, EmployeeIds = new() { company.AnId }, DueDate = PostAssessmentCalendar.DayOf(_clock.GetUtcNow()).AddDays(5),
            });
        public Task<List<AssignmentDto>> TakeBack(Guid taskId, Guid assignmentId) =>
            new CancelAssignmentUseCase(_db, Access, new AssignmentEditor(_db, Editor), Assignments, _audit)
                .ExecuteAsync(new CancelAssignmentUseCaseInput { TaskId = taskId, AssignmentId = assignmentId, Reason = "Nhân viên nghỉ phép tuần này" });
        public Task<PostAssessmentCampaignDetailDto> CancelCampaign(Guid id) =>
            new CancelPostAssessmentCampaignUseCase(_db, Access, Tasks, Reader, Assignments, _audit, _clock)
                .ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput { CampaignId = id, Reason = "Đổi kế hoạch đào tạo quý này" });
        public Task<MyPaperDetailDto> Start(Guid id) =>
            new StartMyPaperUseCase(_db, Workspace, MyPaper, _clock).ExecuteAsync(new StartMyPaperUseCaseInput { AssignmentId = id });
        public Task<MyPaperDetailDto> Submit(Guid id, Guid sectionId, string text) =>
            new SubmitMyPaperUseCase(_db, Workspace, Papers, Assignments, Files, MyPaper, _clock).ExecuteAsync(new SubmitMyPaperUseCaseInput
            {
                AssignmentId = id, Answers = new() { new() { SectionId = sectionId, Text = text } },
            });
        public Task<List<AnswerRecordingDto>> Record(Guid id, Guid sectionId) =>
            new StartAnswerRecordingUseCase(_db, Workspace, Files).ExecuteAsync(new StartAnswerRecordingUseCaseInput
            {
                AssignmentId = id, SectionId = sectionId, Tracks = new() { new() { Kind = "CAMERA", ContentType = "video/webm" } },
            });
        public Task<AppendAnswerRecordingUseCaseOutput> Chunk(Guid id, Guid fileId, int seq, byte[] content) =>
            new AppendAnswerRecordingUseCase(_db, _user, Workspace, _storage).ExecuteAsync(new AppendAnswerRecordingUseCaseInput
            {
                AssignmentId = id, FileId = fileId, Seq = seq, Content = new MemoryStream(content),
            });

        public ValueTask DisposeAsync() => _db.DisposeAsync();
    }

    /// <summary>An open campaign whose Sales task the owner runs, with An who completed the course.</summary>
    private sealed class Company
    {
        public Guid Id, OwnerUserId, AnUserId, AnId, CompetencyId, CampaignId, TaskId;
        public readonly MemoryFileStorage Storage = new();

        public static async Task<Company> SeedAsync()
        {
            await using var db = PostgresTestDatabase.CreateContext();
            await PostgresTestDatabase.MigrateAsync(db);
            string Code(string prefix) => $"{prefix}{Guid.NewGuid():N}"[..20];
            var organization = new DigiTalent.Domain.Entities.Organization { Code = Code("PP"), Name = "Công ty kiểm thử" };
            var owner = new User { OrganizationId = organization.Id, Email = $"{Guid.NewGuid():N}@pp.test", DisplayName = "Chủ", PasswordHash = "x" };
            var anUser = new User { OrganizationId = organization.Id, Email = $"{Guid.NewGuid():N}@pp.test", DisplayName = "An", PasswordHash = "x" };
            var sales = new Department { OrganizationId = organization.Id, Code = "SALES", Name = "Kinh doanh" };
            var staff = new JobPosition { OrganizationId = organization.Id, Code = "STAFF", Name = "Chuyên viên" };
            var an = new Employee { OrganizationId = organization.Id, UserId = anUser.Id, DepartmentId = sales.Id, FullName = "An", EmployeeCode = "AN", JobPositionId = staff.Id };
            var domain = new CompetencyCategory { OrganizationId = organization.Id, Code = "TT02_D1", Name = "1. Dữ liệu", SortOrder = 1 };
            var search = new CompetencyEntity { CategoryId = domain.Id, Code = Code("K"), Name = "Tìm kiếm", Status = Statuses.Competency.Active };
            var course = new Course { OrganizationId = organization.Id, Code = "M1-F", VersionNo = 1, Title = "Dữ liệu cơ bản", Status = Statuses.Course.Published, CreatedByUserId = owner.Id };
            db.AddRange(organization, owner, anUser, sales, staff, an, domain, search, course);
            // The position asks domain 1 at Cơ bản: its only course is M1-F, which An completed.
            var standard = new PositionRequirementSet
            {
                JobPositionId = staff.Id, VersionNo = 1, Status = Statuses.PositionRequirementSet.Active, CreatedByUserId = owner.Id,
            };
            db.AddRange(standard, new PositionRequirementItem { RequirementSetId = standard.Id, CompetencyId = search.Id, RequiredLevel = 1, WeightPercent = 100 });
            db.Add(new CourseCompetency { CourseId = course.Id, CompetencyId = search.Id, TargetLevel = 1, CoverageType = Statuses.CourseCoverageType.Primary });
            db.Add(new Enrollment { EmployeeId = an.Id, CourseId = course.Id, Status = Statuses.Enrollment.Completed, CompletedAt = DateTimeOffset.UtcNow.AddDays(-3) });
            var start = DateTimeOffset.UtcNow.AddDays(-1);
            var campaign = new PostAssessmentCampaign
            {
                OrganizationId = organization.Id, Name = "Đợt 1", Objective = "Mục tiêu", Status = Statuses.PostAssessmentCampaign.Open,
                CreatedByUserId = owner.Id, StartsAt = start, AssignDueAt = start.AddDays(7), SubmitDueAt = start.AddDays(21),
                ReviewDueAt = start.AddDays(30), OpenedAt = start,
            };
            campaign.Departments.Add(new PostAssessmentCampaignDepartment { DepartmentId = sales.Id });
            var task = new PostAssessmentManagerTask
            {
                OrganizationId = organization.Id, Kind = PostAssessments.TaskKind.Department, DepartmentId = sales.Id, HandledByOwner = true,
                Status = Statuses.PostAssessmentTask.Open, OpenedAt = start,
            };
            campaign.Tasks.Add(task);
            db.PostAssessmentCampaigns.Add(campaign);
            await db.SaveChangesAsync();
            return new Company
            {
                Id = organization.Id, OwnerUserId = owner.Id, AnUserId = anUser.Id, AnId = an.Id, CompetencyId = search.Id,
                CampaignId = campaign.Id, TaskId = task.Id,
            };
        }

        public async Task<T> Do<T>(bool owner, Func<Request, Task<T>> action, Func<Task>? rival = null)
        {
            await using var request = new Request(this, owner, rival);
            return await action(request);
        }

        public Task<T> Owner<T>(Func<Request, Task<T>> action, Func<Task>? rival = null) => Do(true, action, rival);
        public Task<T> An<T>(Func<Request, Task<T>> action, Func<Task>? rival = null) => Do(false, action, rival);

        public UpdatePaperSectionUseCaseInput Content(Guid sectionId, string prompt) => new()
        {
            TaskId = TaskId, SectionId = sectionId, Prompt = prompt,
        };

        /// <returns>The one block of a complete paper.</returns>
        public async Task<Guid> PaperAsync(string kind = "ESSAY")
        {
            await Owner(r => r.Create(TaskId));
            var section = (await Owner(r => r.Add(TaskId, kind))).Sections.Single().Id;
            await Owner(r => r.Save(Content(section, "Làm theo yêu cầu")));
            return section;
        }

        public async Task<Guid> AssignAsync()
        {
            await Owner(r => r.Assign(this));
            return await Read(db => db.TaskAssignments.Where(a => a.CampaignId == CampaignId).Select(a => a.Id).SingleAsync());
        }

        public async Task<T> Read<T>(Func<AppDbContext, Task<T>> query)
        {
            await using var db = PostgresTestDatabase.CreateContext();
            return await query(db);
        }
    }

    /// <returns>The constraint that refused the save.</returns>
    private static async Task<string?> BrokenAsync(AppDbContext db)
    {
        var act = () => db.SaveChangesAsync();
        return ((await act.Should().ThrowAsync<DbUpdateException>()).Which.InnerException as PostgresException)?.ConstraintName;
    }

    private static async Task<string?> RefusedAsync<T>(Func<Task<T>> act) => (await act.Should().ThrowAsync<ConflictException>()).Which.Code;

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AssigningTwiceAtOnce_GivesOnePaper()
    {
        var company = await Company.SeedAsync();
        await company.PaperAsync();

        (await RefusedAsync(() => company.Owner(r => r.Assign(company), rival: () => company.Owner(r => r.Assign(company))))).Should().Be("DUPLICATE_ASSIGNMENT");

        (await company.Read(db => db.TaskAssignments.CountAsync(a => a.CampaignId == company.CampaignId))).Should().Be(1);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task APaperHandedOutWhileItIsEdited_StaysAsItWasHandedOut()
    {
        var company = await Company.SeedAsync();
        var section = await company.PaperAsync();

        (await RefusedAsync(() => company.Owner(r => r.Save(company.Content(section, "Đề mới")), rival: () => company.Owner(r => r.Assign(company)))))
            .Should().Be("PAPER_LOCKED");

        (await company.Read(db => db.PaperSections.Where(s => s.Id == section).Select(s => s.Prompt).SingleAsync())).Should().Be("Làm theo yêu cầu");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task TwoPapersStartedAtOnce_LeaveOne()
    {
        var company = await Company.SeedAsync();

        // a paper with nothing in it yet is simply replaced; one with a block is not
        await company.Owner(r => r.Create(company.TaskId), rival: () => company.Owner(r => r.Create(company.TaskId)));
        (await company.Read(db => db.PracticalTaskTemplates.CountAsync(t => t.ManagerTaskId == company.TaskId && t.Status != Statuses.TaskTemplate.Archived)))
            .Should().Be(1);
        (await RefusedAsync(() => company.Owner(r => r.Create(company.TaskId), rival: () => company.Owner(r => r.Add(company.TaskId, "ESSAY")))))
            .Should().Be("PAPER_EXISTS");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task SubmittingWhileItIsTakenBack_OrTwice_HasOneOutcome()
    {
        var company = await Company.SeedAsync();
        var section = await company.PaperAsync();
        var id = await company.AssignAsync();
        await company.An(r => r.Start(id));

        (await RefusedAsync(() => company.Owner(r => r.TakeBack(company.TaskId, id), rival: () => company.An(r => r.Submit(id, section, "Bài của tôi")))))
            .Should().Be("ALREADY_SUBMITTED");
        (await RefusedAsync(() => company.An(r => r.Submit(id, section, "Gửi lại")))).Should().Be("ALREADY_SUBMITTED");
        await company.Owner(r => r.CancelCampaign(company.CampaignId));

        (await company.Read(db => db.TaskSubmissions.CountAsync(s => s.TaskAssignmentId == id))).Should().Be(1);
        (await company.Read(db => db.TaskAssignments.Where(a => a.Id == id).Select(a => a.Status).SingleAsync()))
            .Should().Be(Statuses.TaskAssignment.Cancelled, "§21.4: cancelling the campaign cancels every paper not published; the submission row stays");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ACampaignCancelledWhileThePaperIsSubmitted_ClosesIt()
    {
        var company = await Company.SeedAsync();
        var section = await company.PaperAsync();
        var id = await company.AssignAsync();
        await company.An(r => r.Start(id));

        (await RefusedAsync(() => company.An(r => r.Submit(id, section, "Bài"), rival: () => company.Owner(r => r.CancelCampaign(company.CampaignId)))))
            .Should().Be("ASSIGNMENT_CANCELLED");

        (await company.Read(db => db.TaskSubmissions.AnyAsync(s => s.TaskAssignmentId == id))).Should().BeFalse();
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task TheSamePieceOfARecordingSentTwiceAtOnce_IsKeptOnce()
    {
        var company = await Company.SeedAsync();
        var section = await company.PaperAsync("VIDEO_PRESENTATION");
        var id = await company.AssignAsync();
        await company.An(r => r.Start(id));
        var track = (await company.An(r => r.Record(id, section))).Single().Id;
        var piece = new byte[] { 0x1A, 0x45, 0xDF, 0xA3, 1, 2, 3, 4, 5, 6, 7, 8 };

        await Task.WhenAll(Enumerable.Range(0, 4).Select(async _ =>
        {
            try
            {
                await company.An(r => r.Chunk(id, track, 0, piece));
            }
            catch (DbUpdateConcurrencyException)
            {
                // 409: the page sends the piece again; what matters is that it is not joined twice
            }
        }));
        (await company.An(r => r.Chunk(id, track, 0, piece))).Received.Should().Be(1);

        var file = await company.Read(db => db.TaskAnswerFiles.SingleAsync(f => f.Id == track));
        file.ChunkCount.Should().Be(1);
        (await company.Read(db => db.FileObjects.SingleAsync(f => f.Id == file.FileObjectId))).SizeBytes.Should().Be(piece.Length);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task TheRulesOfThePaperTablesHold()
    {
        var company = await Company.SeedAsync();
        var section = await company.PaperAsync();
        var id = await company.AssignAsync();
        var template = await company.Read(db => db.PracticalTaskTemplates.AsNoTracking().SingleAsync(t => t.ManagerTaskId == company.TaskId));
        PracticalTaskTemplate Paper(Action<PracticalTaskTemplate> change)
        {
            var paper = new PracticalTaskTemplate
            {
                OrganizationId = company.Id, Title = "Bài", SourceType = "MANUAL", CreatedByUserId = company.OwnerUserId,
                Kind = PostAssessments.PaperKind.PostAssessment, ManagerTaskId = company.TaskId, Status = Statuses.TaskTemplate.Draft,
            };
            change(paper);
            return paper;
        }

        var broken = new (string Constraint, Func<object> Row)[]
        {
            ("ux_practical_task_templates_manager_task", () => Paper(_ => { })),
            ("ck_practical_task_templates_manager_task", () => Paper(p => p.ManagerTaskId = null)),
            ("ck_practical_task_templates_manager_task", () => Paper(p => p.Kind = PostAssessments.PaperKind.CourseFinal)),
            ("ck_practical_task_sections_kind", () => new PaperSection { TemplateId = template.Id, Kind = "POEM", Title = "x", Settings = "{}", SortOrder = 9 }),
            ("ck_task_answer_files_ready", () => new TaskAnswerFile { AssignmentId = id, SectionId = section, Kind = "FILE", Status = "READY", ContentType = "x" }),
            ("ck_task_section_responses_points", () => new TaskSectionResponse
            {
                SubmissionId = Guid.NewGuid(), SectionId = section, AutoPoints = 3, MaxPoints = 2,
            }),
        };
        foreach (var (constraint, row) in broken)
        {
            await using var db = PostgresTestDatabase.CreateContext();
            db.Add(row());
            (await BrokenAsync(db)).Should().Be(constraint);
        }

        var changes = new (string Constraint, Action<TaskAssignment> Change)[]
        {
            ("ck_task_assignments_reopened", a => { a.ReopenedUntil = a.DueAt!.Value.AddDays(-1); a.ReopenReason = "Lý do"; }),
            ("ck_task_assignments_reopened", a => a.ReopenedUntil = a.DueAt!.Value.AddDays(1)),
            ("ck_task_assignments_campaign", a => a.ManagerTaskId = null),
            ("ck_task_assignments_status", a => a.Status = "LOST"),
        };
        foreach (var (constraint, change) in changes)
        {
            await using var db = PostgresTestDatabase.CreateContext();
            change(await db.TaskAssignments.SingleAsync(a => a.Id == id));
            (await BrokenAsync(db)).Should().Be(constraint);
        }
    }
}
