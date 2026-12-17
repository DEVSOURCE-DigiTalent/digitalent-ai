using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Departments;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;
using CompetencyEntity = DigiTalent.Domain.Entities.Competency;

namespace DigiTalent.Tests.Persistence;

/// <summary>
/// Two people (or the hourly job and a click) acting on the same campaign at once, against PostgreSQL: the second request
/// commits after the first has read and before it writes. The first must see the new state and answer by it — never both.
/// </summary>
[Collection("PostgresIntegration")]
public class PostAssessmentConcurrencyTests
{
    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset At { get; set; } = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => At;
    }

    /// <summary>Runs the rival once, just before the first save of the request under test.</summary>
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

    /// <summary>One request: its own context, like a scope of the API.</summary>
    private sealed class Request : IAsyncDisposable
    {
        private readonly AppDbContext _db;
        private readonly ICurrentUser _user;
        private readonly Clock _clock;
        private readonly IAuditService _audit = Mock.Of<IAuditService>();

        public Request(Company company, Func<Task>? rival = null)
        {
            var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(PostgresTestDatabase.ConnectionString())
                .UseSnakeCaseNamingConvention();
            if (rival != null)
            {
                options.AddInterceptors(new BeforeFirstSave(rival));
            }
            _db = new AppDbContext(options.Options);
            _clock = company.Clock;
            var user = new Mock<ICurrentUser>();
            user.Setup(u => u.GetRequiredOrganizationId()).Returns(company.Id);
            user.SetupGet(u => u.OrganizationId).Returns(company.Id);
            user.SetupGet(u => u.UserId).Returns(company.OwnerUserId);
            user.SetupGet(u => u.IsAdmin).Returns(true);
            _user = user.Object;
        }

        private PostAssessmentAccess Access => new(_db, _user);
        private PostAssessmentCatalog Catalog => new(_db, new PulseCatalogReader(_db));
        private PostAssessmentTasks Tasks => new(_db, Mock.Of<INotificationSender>(), Mock.Of<IAfterCommitQueue>());
        private PostAssessmentCampaignForm Form => new(_db, Catalog);
        private PostAssessmentAssignments Assignments =>
            new(_db, Tasks, Mock.Of<INotificationSender>(), Mock.Of<IAfterCommitQueue>(), _clock);
        private PostAssessmentCampaignReader Reader =>
            new(_db, Access, Catalog, new PostAssessmentEligibility(_db), Tasks, Assignments, _clock);

        public Task<PostAssessmentCampaignDetailDto> Create(CreatePostAssessmentCampaignUseCaseInput input) =>
            new CreatePostAssessmentCampaignUseCase(_db, _user, Access, Form, Reader, _audit).ExecuteAsync(input);
        public Task<PostAssessmentCampaignDetailDto> Update(UpdatePostAssessmentCampaignUseCaseInput input) =>
            new UpdatePostAssessmentCampaignUseCase(_db, Access, Form, Tasks, Reader, _clock).ExecuteAsync(input);
        public Task<PostAssessmentCampaignDetailDto> Open(Guid id) =>
            new OpenPostAssessmentCampaignUseCase(_db, Access, Form, Tasks, Reader, _audit, _clock)
                .ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = id });
        public Task<PostAssessmentCampaignDetailDto> Cancel(Guid id) =>
            new CancelPostAssessmentCampaignUseCase(_db, Access, Tasks, Reader, Assignments, _audit, _clock)
                .ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput { CampaignId = id, Reason = "Đổi kế hoạch đào tạo quý 1" });
        public Task<int> OpenDue() =>
            new PostAssessmentScheduler(_db, Tasks, _clock, NullLogger<PostAssessmentScheduler>.Instance).OpenDueAsync();
        public Task ArchiveDepartment(Guid id) =>
            new ArchiveDepartmentUseCase(_db, _user, _audit).ExecuteAsync(new ArchiveDepartmentUseCaseInput { Id = id });

        public ValueTask DisposeAsync() => _db.DisposeAsync();
    }

    private sealed class Company
    {
        public Guid Id, OwnerUserId, SalesId, EmptyId, CompetencyId;
        public readonly Clock Clock = new();
        private DateOnly Today => PostAssessmentCalendar.DayOf(Clock.At);

        public static async Task<Company> SeedAsync()
        {
            await using var db = PostgresTestDatabase.CreateContext();
            await PostgresTestDatabase.MigrateAsync(db);
            var company = new Company();
            string Code(string prefix) => $"{prefix}{Guid.NewGuid():N}"[..20];
            var organization = new DigiTalent.Domain.Entities.Organization { Code = Code("PC"), Name = "Công ty kiểm thử" };
            var owner = new User { OrganizationId = organization.Id, Email = $"{Guid.NewGuid():N}@pc.test", DisplayName = "Chủ", PasswordHash = "x" };
            var sales = new Department { OrganizationId = organization.Id, Code = "SALES", Name = "Kinh doanh" };
            var empty = new Department { OrganizationId = organization.Id, Code = "EMPTY", Name = "Chi nhánh mới" };
            var domain = new CompetencyCategory { OrganizationId = organization.Id, Code = "TT02_D1", Name = "1. Dữ liệu", SortOrder = 1 };
            var search = new CompetencyEntity { CategoryId = domain.Id, Code = Code("K"), Name = "Tìm kiếm", Status = Statuses.Competency.Active };
            var course = new Course { OrganizationId = organization.Id, Code = "M1-F", VersionNo = 1, Title = "Dữ liệu cơ bản", Status = Statuses.Course.Published, CreatedByUserId = owner.Id };
            db.AddRange(organization, owner, sales, empty, domain, search, course);
            db.Add(new CourseCompetency { CourseId = course.Id, CompetencyId = search.Id, TargetLevel = 1, CoverageType = Statuses.CourseCoverageType.Primary });
            await db.SaveChangesAsync();
            (company.Id, company.OwnerUserId, company.SalesId, company.EmptyId, company.CompetencyId) =
                (organization.Id, owner.Id, sales.Id, empty.Id, search.Id);
            return company;
        }

        public CreatePostAssessmentCampaignUseCaseInput Form(string name, int startInDays = 0, params Guid[] departments) => new()
        {
            Name = name, Objective = "Dùng được trong việc thật.", CourseCodes = new() { "M1-F" },
            DepartmentIds = (departments.Length == 0 ? new[] { SalesId } : departments).ToList(),
            StartDate = Today.AddDays(startInDays), AssignDueDate = Today.AddDays(7), SubmitDueDate = Today.AddDays(21),
            ReviewDueDate = Today.AddDays(31), PassPercent = 70,
            Criteria = new() { new PostAssessmentCriterionInput { CompetencyId = CompetencyId, TargetLevel = 1 } },
        };

        public UpdatePostAssessmentCampaignUseCaseInput Edit(PostAssessmentCampaignDetailDto from, string objective, params Guid[] departments)
        {
            var form = Form(from.Name, 0, departments);
            return new UpdatePostAssessmentCampaignUseCaseInput
            {
                CampaignId = from.Id, Name = form.Name, Objective = objective, CourseCodes = form.CourseCodes,
                DepartmentIds = form.DepartmentIds, StartDate = from.StartDate, AssignDueDate = from.AssignDueDate,
                SubmitDueDate = from.SubmitDueDate, ReviewDueDate = from.ReviewDueDate, PassPercent = form.PassPercent,
                Criteria = form.Criteria, ExpectedUpdatedAt = from.UpdatedAt,
            };
        }

        public async Task<T> Do<T>(Func<Request, Task<T>> action, Func<Task>? rival = null)
        {
            await using var request = new Request(this, rival);
            return await action(request);
        }

        public async Task<PostAssessmentCampaign> StoredAsync(Guid campaignId)
        {
            await using var db = PostgresTestDatabase.CreateContext();
            return await db.PostAssessmentCampaigns.AsNoTracking().Include(c => c.Tasks).Include(c => c.Departments).SingleAsync(c => c.Id == campaignId);
        }

        public async Task<int> NotificationsAsync(string type)
        {
            await using var db = PostgresTestDatabase.CreateContext();
            return await db.Notifications.CountAsync(n => n.Type == type && db.Users.Any(u => u.Id == n.RecipientUserId && u.OrganizationId == Id));
        }
    }

    private static async Task<string?> RefusedAsync<T>(Func<Task<T>> act) => (await act.Should().ThrowAsync<ConflictException>()).Which.Code;

    [Fact]
    [Trait("Category", "Integration")]
    public async Task OpeningTwiceAtOnce_OpensOnce()
    {
        var company = await Company.SeedAsync();
        var draft = await company.Do(r => r.Create(company.Form("Đợt 1")));

        (await RefusedAsync(() => company.Do(r => r.Open(draft.Id), rival: () => company.Do(r => r.Open(draft.Id)))))
            .Should().Be("CAMPAIGN_NOT_DRAFT");

        var stored = await company.StoredAsync(draft.Id);
        stored.Status.Should().Be(Statuses.PostAssessmentCampaign.Open);
        stored.Tasks.Should().HaveCount(2, "one for the department, one for the heads");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ACampaignCancelledWhileTheJobOpensIt_StaysCancelled()
    {
        var company = await Company.SeedAsync();
        var draft = await company.Do(r => r.Create(company.Form("Đợt 1", startInDays: 2)));
        (await company.Do(r => r.Open(draft.Id))).Status.Should().Be(Statuses.PostAssessmentCampaign.Scheduled);
        company.Clock.At = company.Clock.At.AddDays(3);

        (await company.Do(r => r.OpenDue(), rival: () => company.Do(r => r.Cancel(draft.Id)))).Should().Be(0);

        var stored = await company.StoredAsync(draft.Id);
        stored.Status.Should().Be(Statuses.PostAssessmentCampaign.Cancelled);
        stored.Tasks.Should().OnlyContain(t => t.Status == Statuses.PostAssessmentTask.Cancelled);
        (await company.NotificationsAsync(PostAssessments.NotificationType.TaskReceived)).Should().Be(0, "nobody is told about a task that is gone");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ADepartmentArchivedWhileTheCampaignOpens_NeverGetsATask()
    {
        var company = await Company.SeedAsync();
        var draft = await company.Do(r => r.Create(company.Form("Đợt 1", 0, company.SalesId, company.EmptyId)));
        Task<bool> Archive(Request r) => r.ArchiveDepartment(company.EmptyId).ContinueWith(t => { t.GetAwaiter().GetResult(); return true; });

        var open = () => company.Do(r => r.Open(draft.Id), rival: () => company.Do(Archive));

        (await open.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("DEPARTMENT_INVALID");
        var stored = await company.StoredAsync(draft.Id);
        stored.Status.Should().Be(Statuses.PostAssessmentCampaign.Draft);
        stored.Tasks.Should().BeEmpty();

        // The other way round: the campaign opens while the department is being archived.
        var second = await company.Do(r => r.Create(company.Form("Đợt 2")));
        (await RefusedAsync(() => company.Do(
                r => r.ArchiveDepartment(company.SalesId).ContinueWith(t => { t.GetAwaiter().GetResult(); return true; }),
                rival: () => company.Do(r => r.Open(second.Id)))))
            .Should().Be("DEPARTMENT_IN_ASSESSMENT");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task TwoCampaignsCreatedAtOnceWithTheSameName_OnlyOneIsKept()
    {
        var company = await Company.SeedAsync();

        (await RefusedAsync(() => company.Do(r => r.Create(company.Form("Đợt quý 1")),
            rival: () => company.Do(r => r.Create(company.Form("đợt  QUÝ 1")))))).Should().Be("CAMPAIGN_NAME_TAKEN");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task TwoPeopleEditingAtOnce_TheSecondSaveIsRefused_NotLost()
    {
        var company = await Company.SeedAsync();
        var draft = await company.Do(r => r.Create(company.Form("Đợt 1")));

        (await RefusedAsync(() => company.Do(r => r.Update(company.Edit(draft, "Bản của A")),
                rival: () => company.Do(r => r.Update(company.Edit(draft, "Bản của B"))))))
            .Should().Be("CAMPAIGN_CHANGED");

        var stored = await company.StoredAsync(draft.Id);
        stored.Objective.Should().Be("Bản của B");
        // The stamp a page gets back is the stored one, to the microsecond: saving twice in a row works.
        var current = await company.Do(r => r.Update(company.Edit(new PostAssessmentCampaignDetailDto
        {
            Id = draft.Id, Name = draft.Name, StartDate = draft.StartDate, AssignDueDate = draft.AssignDueDate,
            SubmitDueDate = draft.SubmitDueDate, ReviewDueDate = draft.ReviewDueDate, UpdatedAt = stored.UpdatedAt,
        }, "Lần 2")));
        var again = await company.Do(r => r.Update(company.Edit(current, "Lần 3", company.SalesId, company.EmptyId)));
        again.UpdatedAt.Should().BeAfter(current.UpdatedAt);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task ADepartmentAddedWhileTheCampaignIsCancelled_GetsNoTask()
    {
        var company = await Company.SeedAsync();
        var draft = await company.Do(r => r.Create(company.Form("Đợt 1")));
        var open = await company.Do(r => r.Open(draft.Id));
        var edit = company.Edit(open, open.Objective, company.SalesId, company.EmptyId);
        edit.ExpectedUpdatedAt = null; // an older page that does not send it

        (await RefusedAsync(() => company.Do(r => r.Update(edit), rival: () => company.Do(r => r.Cancel(draft.Id)))))
            .Should().Be("CAMPAIGN_NOT_EDITABLE");

        var stored = await company.StoredAsync(draft.Id);
        stored.Tasks.Should().HaveCount(2).And.OnlyContain(t => t.Status == Statuses.PostAssessmentTask.Cancelled);
    }
}
