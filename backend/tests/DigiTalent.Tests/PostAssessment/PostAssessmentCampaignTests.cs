using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Departments;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Common;
using DigiTalent.Domain.Entities;
using DigiTalent.Domain.Events;
using DigiTalent.Infrastructure.Events;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;
using CompetencyEntity = DigiTalent.Domain.Entities.Competency;

namespace DigiTalent.Tests.PostAssessment;

/// <summary>
/// Đánh giá sau học, G1: who a campaign covers, opening it into department tasks, the server rules of the form, what a
/// department head may see, the trial lock and the scheduled start.
/// </summary>
public class PostAssessmentCampaignTests
{
    // 10:00 in Vietnam on 10/12/2026.
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 3, 0, 0, TimeSpan.Zero);
    private static readonly DateOnly Today = new(2026, 12, 10);

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset At { get; set; } = Now;
        public override DateTimeOffset GetUtcNow() => At;
    }

    /// <summary>
    /// Sales (head Minh): An completed M1-F through its old "A1-F" revision, Bình is learning, Chi completed too long ago for a
    /// campaign starting a month back, Oanh is the owner. Ops (head Lan, no course): Dũng completed, then the course got
    /// new content and the enrollment was cancelled — it still counts. Kho has no head. Hà left (inactive).
    /// </summary>
    private sealed class World
    {
        public readonly DbContextOptions<AppDbContext> Options =
            new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        public readonly AppDbContext Db;
        public readonly Guid Org = Guid.NewGuid();
        public readonly Clock Clock = new();
        public readonly Mock<INotificationSender> Sender = new();
        public readonly Mock<IAfterCommitQueue> AfterCommit = new();
        public readonly Mock<IAuditService> Audit = new();
        public Mock<ICurrentUser> User = new();

        public Department Sales = null!, Ops = null!, Kho = null!;
        public Employee Minh = null!, Lan = null!, An = null!, Binh = null!, Chi = null!, Dung = null!, Oanh = null!, Ha = null!;
        public CompetencyEntity Search = null!, Evaluate = null!;

        public World()
        {
            Db = new AppDbContext(Options);
            var ownerRole = new Role { Code = Roles.Owner, Name = "Owner" };
            Db.Roles.Add(ownerRole);
            Sales = Department("SALES", "Kinh doanh");
            Ops = Department("OPS", "Vận hành");
            Kho = Department("KHO", "Kho");
            Minh = Person("Minh", Sales);
            Lan = Person("Lan", Ops);
            An = Person("An", Sales);
            Binh = Person("Bình", Sales);
            Chi = Person("Chi", Sales);
            Dung = Person("Dũng", Ops);
            Oanh = Person("Oanh", Sales);
            Ha = Person("Hà", Sales, Statuses.Employee.Inactive);
            Sales.ManagerEmployeeId = Minh.Id;
            Ops.ManagerEmployeeId = Lan.Id;
            Db.UserRoles.Add(new UserRole { UserId = Oanh.UserId!.Value, RoleId = ownerRole.Id });

            var data = new CompetencyCategory { OrganizationId = Org, Code = "TT02_D1", Name = "1. Khai thác dữ liệu và thông tin", SortOrder = 1 };
            Search = new CompetencyEntity { CategoryId = data.Id, Code = "TT02-1.1", Name = "Tìm kiếm", Status = Statuses.Competency.Active };
            Evaluate = new CompetencyEntity { CategoryId = data.Id, Code = "TT02-1.2", Name = "Đánh giá", Status = Statuses.Competency.Active };
            Db.AddRange(data, Search, Evaluate);

            var oldBasic = Course("A1-F", 1, Statuses.Course.Archived);
            var basic = Course("M1-F", 2, Statuses.Course.Published);
            Course("M1-I", 1, Statuses.Course.Published, tier: 2); // paid, not bought
            Completed(An, oldBasic, Now.AddDays(-5));
            Completed(Chi, basic, Now.AddDays(-60));
            Completed(Dung, basic, Now.AddDays(-3), Statuses.Enrollment.Cancelled);
            Completed(Oanh, basic, Now.AddDays(-2));
            Completed(Minh, basic, Now.AddDays(-4));
            Completed(Ha, basic, Now.AddDays(-4));
            Db.Enrollments.Add(new Enrollment { EmployeeId = Binh.Id, CourseId = basic.Id, Status = Statuses.Enrollment.InProgress });
            Db.SaveChanges();
            SignInAsOwner();
        }

        private Department Department(string code, string name)
        {
            var department = new Department { OrganizationId = Org, Code = code, Name = name };
            Db.Departments.Add(department);
            return department;
        }

        public Employee Person(string name, Department department, string status = Statuses.Employee.Active)
        {
            var user = new User { OrganizationId = Org, Email = $"{Guid.NewGuid():N}@x.vn", DisplayName = name };
            var employee = new Employee
            {
                OrganizationId = Org, UserId = user.Id, DepartmentId = department.Id, FullName = name,
                EmployeeCode = name.ToUpperInvariant(), Status = status,
            };
            Db.AddRange(user, employee);
            return employee;
        }

        private Course Course(string code, int version, string status, int tier = 1)
        {
            var course = new Course { OrganizationId = Org, Code = code, VersionNo = version, Title = $"Khóa {code}", Status = status };
            Db.Courses.Add(course);
            Db.CourseCompetencies.Add(new CourseCompetency
            {
                CourseId = course.Id, CompetencyId = Search.Id, TargetLevel = (short)tier, CoverageType = Statuses.CourseCoverageType.Primary,
            });
            return course;
        }

        private void Completed(Employee employee, Course course, DateTimeOffset at, string status = Statuses.Enrollment.Completed) =>
            Db.Enrollments.Add(new Enrollment { EmployeeId = employee.Id, CourseId = course.Id, Status = status, CompletedAt = at });

        public void SignInAsOwner() => SignIn(Oanh, owner: true);

        public void SignIn(Employee employee, bool owner = false)
        {
            User = new Mock<ICurrentUser>();
            User.Setup(u => u.GetRequiredOrganizationId()).Returns(Org);
            User.SetupGet(u => u.OrganizationId).Returns(Org);
            User.SetupGet(u => u.UserId).Returns(employee.UserId);
            User.SetupGet(u => u.EmployeeId).Returns(employee.Id);
            User.SetupGet(u => u.IsAdmin).Returns(owner);
            User.SetupGet(u => u.IsDepartmentManager).Returns(!owner);
        }

        public PostAssessmentAccess Access() => new(Db, User.Object);
        public PostAssessmentCatalog Catalog() => new(Db, new PulseCatalogReader(Db));
        public PostAssessmentEligibility Eligibility() => new(Db);
        public PostAssessmentTasks Tasks() => new(Db, Sender.Object, AfterCommit.Object);
        public PostAssessmentCampaignForm CampaignForm() => new(Db, Catalog());
        public PostAssessmentCampaignReader Reader() => new(Db, Access(), Catalog(), Eligibility(), Tasks(), Clock);

        public CreatePostAssessmentCampaignUseCase Create() => new(Db, User.Object, Access(), CampaignForm(), Reader(), Audit.Object);
        public UpdatePostAssessmentCampaignUseCase Update() => new(Db, Access(), CampaignForm(), Tasks(), Reader(), Clock);
        public OpenPostAssessmentCampaignUseCase Open() => new(Db, Access(), CampaignForm(), Tasks(), Reader(), Audit.Object, Clock);
        public CancelPostAssessmentCampaignUseCase Cancel() => new(Db, Access(), Tasks(), Reader(), Audit.Object, Clock);
        public SetPostAssessmentTaskHandlerUseCase Handler() => new(Db, Access(), Tasks(), Reader(), Audit.Object);
        public GetPostAssessmentCampaignUseCase Get() => new(Access(), Reader());
        public GetPostAssessmentCampaignsUseCase List() => new(Db, Access(), Catalog(), Eligibility(), Tasks(), Clock);
        public PostAssessmentScheduler Scheduler() => new(Db, Tasks(), Clock, NullLogger<PostAssessmentScheduler>.Instance);
        public ArchivePostAssessmentCampaignUseCase Archive() => new(Db, Access(), Audit.Object);
        public GetMyPostAssessmentTasksUseCase Mine() => new(Db, Access(), Catalog(), Eligibility(), Tasks(), Clock);
        public GetPostAssessmentTaskUseCase Task() => new(Db, Access(), Catalog(), Eligibility(), Tasks(), Reader(), Clock);

        private int _forms;

        /// <summary>A complete form; each one after the first gets a name of its own (two campaigns never share one).</summary>
        public CreatePostAssessmentCampaignUseCaseInput Form(params Department[] departments) => new()
        {
            Name = _forms++ == 0 ? "Áp dụng dữ liệu sau khóa Cơ bản" : $"Áp dụng dữ liệu sau khóa Cơ bản · {_forms}",
            Objective = "Xem nhân viên dùng được kỹ năng tìm kiếm trong việc thật.",
            CourseCodes = new() { "M1-F" },
            DepartmentIds = departments.Select(d => d.Id).ToList(),
            StartDate = Today,
            AssignDueDate = Today.AddDays(7),
            SubmitDueDate = Today.AddDays(21),
            ReviewDueDate = Today.AddDays(31),
            PassPercent = 70,
            Criteria = new()
            {
                new PostAssessmentCriterionInput
                {
                    CompetencyId = Search.Id, TargetLevel = 2, // above the course's tier: the company's call (Q4)
                    Rubric = new PostAssessmentRubricDto
                    {
                        Levels = new() { new() { Level = 2, Description = "  Tự tìm đúng nguồn số liệu  " } },
                    },
                },
            },
        };

        /// <summary>The form of <see cref="Form"/> sent again for a campaign, with one change.</summary>
        public UpdatePostAssessmentCampaignUseCaseInput Edit(Guid campaignId, Action<UpdatePostAssessmentCampaignUseCaseInput>? change,
            params Department[] departments)
        {
            var form = Form(departments);
            var input = new UpdatePostAssessmentCampaignUseCaseInput
            {
                CampaignId = campaignId, Name = Db.PostAssessmentCampaigns.AsNoTracking().Single(c => c.Id == campaignId).Name,
                Objective = form.Objective, CourseCodes = form.CourseCodes,
                DepartmentIds = form.DepartmentIds, StartDate = form.StartDate, AssignDueDate = form.AssignDueDate,
                SubmitDueDate = form.SubmitDueDate, ReviewDueDate = form.ReviewDueDate, PassPercent = form.PassPercent,
                Criteria = form.Criteria,
            };
            change?.Invoke(input);
            return input;
        }

        /// <summary>The Platform Admin locks the account: LOCKED with no end.</summary>
        public void Lock(Employee employee, DateTimeOffset? until = null)
        {
            var user = Db.Users.Single(u => u.Id == employee.UserId);
            user.Status = Statuses.User.Locked;
            user.LockedUntil = until;
            Db.SaveChanges();
        }

        public async Task<PostAssessmentCampaignDetailDto> OpenedAsync(params Department[] departments)
        {
            var draft = await Create().ExecuteAsync(Form(departments));
            return await Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = draft.Id });
        }
    }

    [Fact]
    public async Task Eligibility_AtLeastOneCourse_AnyRevision_CancelledCompletionCounts_OwnersOutHeadsApart()
    {
        var world = new World();

        var pools = await world.Eligibility().ComputeAsync(world.Org, new[] { "M1-F" }, Today.AddDays(-30),
            new[] { world.Sales.Id, world.Ops.Id });

        var sales = pools.Departments[world.Sales.Id];
        sales.Eligible.Select(p => p.FullName).Should().Equal("An");
        sales.Eligible[0].Completed.Should().ContainSingle(c => c.Code == "M1-F", "the A1-F revision is the same course");
        sales.NotCompletedCount.Should().Be(2, "Bình is still learning and Chi completed before the campaign's date");
        sales.HeadsElsewhereCount.Should().Be(1, "Minh heads Sales: the owner assesses him");
        pools.Departments[world.Ops.Id].Eligible.Select(p => p.FullName).Should().Equal("Dũng");
        pools.Managers.Select(p => p.FullName).Should().Equal("Minh");
        pools.ManagersNotCompletedCount.Should().Be(1, "Lan did not complete the course");
        pools.Departments.Values.SelectMany(d => d.Eligible).Should().NotContain(p => p.FullName == "Oanh" || p.FullName == "Hà");
    }

    [Fact]
    public async Task Open_CreatesOneTaskPerDepartmentPlusTheOwnersTask_AndTellsWhoeverHasIt()
    {
        var world = new World();

        var campaign = await world.OpenedAsync(world.Sales, world.Ops, world.Kho);

        campaign.Status.Should().Be(Statuses.PostAssessmentCampaign.Open);
        campaign.Criteria.Single().Rubric.Levels.Single().Description.Should().Be("Tự tìm đúng nguồn số liệu");
        campaign.Tasks.Should().HaveCount(4);
        campaign.Tasks.Should().OnlyContain(t => t.Status == Statuses.PostAssessmentTask.Open && t.OpenedAt == Now);
        campaign.Tasks.Single(t => t.DepartmentId == world.Sales.Id).Should().Match<PostAssessmentTaskSummaryDto>(t =>
            t.Handler.Kind == PostAssessmentHandlerKind.Manager && t.Handler.Name == "Minh" && t.EligibleCount == 2);
        campaign.Tasks.Single(t => t.Kind == PostAssessments.TaskKind.Managers).Should().Match<PostAssessmentTaskSummaryDto>(t =>
            t.Handler.Kind == PostAssessmentHandlerKind.Owner && t.EligibleCount == 1);
        campaign.Tasks.Single(t => t.DepartmentId == world.Kho.Id).Flags.Should().Equal(PostAssessmentFlags.NoManager);

        var notes = await world.Db.Notifications.ToListAsync();
        notes.Where(n => n.Type == PostAssessments.NotificationType.TaskReceived).Select(n => n.RecipientUserId)
            .Should().BeEquivalentTo(new[] { world.Minh.UserId, world.Lan.UserId, world.Oanh.UserId });
        notes.Should().ContainSingle(n => n.Type == PostAssessments.NotificationType.NeedsManager && n.RecipientUserId == world.Oanh.UserId);
        world.AfterCommit.Verify(q => q.Enqueue(It.IsAny<string>(), It.IsAny<Func<CancellationToken, Task>>()), Times.Exactly(4));

        var list = await world.List().ExecuteAsync(new GetPostAssessmentCampaignsUseCaseInput());
        list.NeedsAttention.Should().ContainSingle(a => a.Reason == PostAssessmentFlags.NoManager && a.DepartmentName == "Kho");
        list.Campaigns.Items.Single().AttentionCount.Should().Be(1);
    }

    [Fact]
    public async Task TheList_CountsEachStatusForTheChips_WithTheSearch_WhateverStatusIsPicked()
    {
        var world = new World();
        await world.OpenedAsync(world.Sales);
        var draft = world.Form(world.Sales);
        draft.Name = "Quý 1 · bản nháp";
        await world.Create().ExecuteAsync(draft);
        var cancelled = await world.OpenedAsync(world.Ops);
        await world.Cancel().ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput
        {
            CampaignId = cancelled.Id, Reason = "Đổi kế hoạch đào tạo quý 1",
        });
        var archived = await world.Create().ExecuteAsync(world.Form(world.Sales));
        await world.Archive().ExecuteAsync(new ArchivePostAssessmentCampaignUseCaseInput { CampaignId = archived.Id });

        var drafts = await world.List().ExecuteAsync(new GetPostAssessmentCampaignsUseCaseInput { Status = Statuses.PostAssessmentCampaign.Draft });

        drafts.Campaigns.Items.Select(c => c.Name).Should().Equal("Quý 1 · bản nháp");
        drafts.StatusCounts.Should().BeEquivalentTo(new PostAssessmentStatusCountsDto
        {
            All = 3, Draft = 1, Open = 1, Cancelled = 1, Archived = 1,
        }, "the chips count every status, ARCHIVED apart from All");

        var searched = await world.List().ExecuteAsync(new GetPostAssessmentCampaignsUseCaseInput { Search = "quý 1" });
        searched.StatusCounts.Should().BeEquivalentTo(new PostAssessmentStatusCountsDto { All = 1, Draft = 1 });

        world.SignIn(world.Minh);
        var head = await world.List().ExecuteAsync(new GetPostAssessmentCampaignsUseCaseInput());
        head.StatusCounts.Should().BeEquivalentTo(new PostAssessmentStatusCountsDto { All = 1, Open = 1 },
            "a head counts only the campaigns with a task of theirs, never a draft");
    }

    [Fact]
    public async Task Form_RefusesWhatCannotWork()
    {
        var world = new World();

        async Task<string?> CodeOf(Action<CreatePostAssessmentCampaignUseCaseInput> change)
        {
            var input = world.Form(world.Sales);
            change(input);
            var act = () => world.Create().ExecuteAsync(input);
            return (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code;
        }

        (await CodeOf(f => f.SubmitDueDate = f.AssignDueDate)).Should().Be("CAMPAIGN_DATES_INVALID");
        (await CodeOf(f => f.CompletedFrom = f.StartDate.AddDays(1))).Should().Be("CAMPAIGN_DATES_INVALID");
        (await CodeOf(f => f.CourseCodes = new() { "M1-I" })).Should().Be("COURSE_NOT_OWNED");
        (await CodeOf(f => f.CourseCodes = new() { "M9-F" })).Should().Be("COURSE_INVALID");
        (await CodeOf(f => f.DepartmentIds = new() { Guid.NewGuid() })).Should().Be("DEPARTMENT_INVALID");
        (await CodeOf(f => f.Criteria.Add(new PostAssessmentCriterionInput { CompetencyId = world.Search.Id, TargetLevel = 1 })))
            .Should().Be("CRITERION_DUPLICATE");
        (await CodeOf(f => f.Criteria[0].CompetencyId = Guid.NewGuid())).Should().Be("CRITERION_INVALID");

        var empty = await world.Create().ExecuteAsync(world.Form());
        var open = () => world.Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = empty.Id });
        (await open.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single()
            .Should().Be(new BadRequestError("departmentIds", "CAMPAIGN_INCOMPLETE"));
    }

    [Fact]
    public async Task AnOpenedCampaign_KeepsItsCoursesCriteriaAndStart_DeadlinesOnlyLater_DepartmentsMayJoin()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales);

        UpdatePostAssessmentCampaignUseCaseInput Edit(Action<UpdatePostAssessmentCampaignUseCaseInput> change) =>
            world.Edit(campaign.Id, change, world.Sales);

        var locked = () => world.Update().ExecuteAsync(Edit(f => f.Criteria[0].TargetLevel = 3));
        (await locked.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("CAMPAIGN_FIELD_LOCKED");
        var earlier = () => world.Update().ExecuteAsync(Edit(f => f.SubmitDueDate = f.SubmitDueDate.AddDays(-1)));
        (await earlier.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("CAMPAIGN_DATES_INVALID");

        var updated = await world.Update().ExecuteAsync(Edit(f =>
        {
            f.Name = "Đợt tháng 12";
            f.ReviewDueDate = f.ReviewDueDate.AddDays(5);
            f.DepartmentIds.Add(world.Ops.Id);
        }));

        updated.Name.Should().Be("Đợt tháng 12");
        updated.ReviewDueDate.Should().Be(Today.AddDays(36));
        updated.Tasks.Single(t => t.DepartmentId == world.Ops.Id).Status.Should().Be(Statuses.PostAssessmentTask.Open);
        (await world.Db.Notifications.CountAsync(n => n.RecipientUserId == world.Lan.UserId)).Should().Be(1, "Lan's department joined");
    }

    [Fact]
    public async Task AnOpenedCampaign_StaysComplete_AndADepartmentJoinsOnlyWhileItsHeadCanStillAssign()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales);

        async Task<BadRequestError> Refused(Action<UpdatePostAssessmentCampaignUseCaseInput> change, params Department[] departments)
        {
            var act = () => world.Update().ExecuteAsync(world.Edit(campaign.Id, change, departments));
            return (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single();
        }

        (await Refused(_ => { })).Should().Be(new BadRequestError("departmentIds", "CAMPAIGN_INCOMPLETE"), "no department left");
        (await Refused(f => f.Objective = "  ", world.Sales)).Should().Be(new BadRequestError("objective", "CAMPAIGN_INCOMPLETE"));

        // The assign due date is behind: Vận hành could never hand out the paper.
        world.Clock.At = Now.AddDays(8);
        (await Refused(_ => { }, world.Sales, world.Ops)).Should().Be(new BadRequestError("departmentIds", "CAMPAIGN_DATES_INVALID"));
        (await world.Db.PostAssessmentManagerTasks.AnyAsync(t => t.DepartmentId == world.Ops.Id)).Should().BeFalse();
        var renamed = await world.Update().ExecuteAsync(world.Edit(campaign.Id, f => f.Name = "Tên mới", world.Sales));
        renamed.Name.Should().Be("Tên mới", "nobody joins: the past date does not stop the rest");

        var joined = await world.Update().ExecuteAsync(world.Edit(campaign.Id, f => f.AssignDueDate = Today.AddDays(12), world.Sales, world.Ops));
        joined.Tasks.Single(t => t.DepartmentId == world.Ops.Id).Flags.Should().BeEmpty("the date moved later in the same save");
    }

    [Fact]
    public async Task Opening_ChecksAgainWhatTheDraftRefersTo_AndAnOpenedCampaignKeepsARetiredCompetency()
    {
        var world = new World();
        var withKho = await world.Create().ExecuteAsync(world.Form(world.Sales, world.Kho));
        var running = await world.OpenedAsync(world.Sales);
        world.Kho.Status = Statuses.MasterData.Archived;
        await world.Db.SaveChangesAsync();

        var archived = () => world.Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = withKho.Id });
        var refused = (await archived.Should().ThrowAsync<BadRequestException>()).Which;
        refused.Errors.Single().Should().Be(new BadRequestError("departmentIds", "DEPARTMENT_INVALID"));
        refused.Message.Should().Contain("Kho");

        var draft = await world.Create().ExecuteAsync(world.Form(world.Sales));
        world.Search.Status = Statuses.Competency.Archived;
        await world.Db.SaveChangesAsync();
        var retired = () => world.Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = draft.Id });
        (await retired.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single()
            .Should().Be(new BadRequestError("criteria", "CRITERION_INVALID"));

        var later = await world.Update().ExecuteAsync(world.Edit(running.Id, f => f.ReviewDueDate = f.ReviewDueDate.AddDays(3), world.Sales));
        later.ReviewDueDate.Should().Be(Today.AddDays(34), "its criteria are locked, its deadlines are not");
    }

    [Fact]
    public async Task ALockedAccount_NeitherTakesATaskNorIsAssessed_ATemporaryLockChangesNothing()
    {
        var world = new World();
        world.Lock(world.An);
        world.Lock(world.Chi, until: Now.AddMinutes(15)); // five wrong passwords
        world.Lock(world.Minh);

        var campaign = await world.OpenedAsync(world.Sales);

        var sales = campaign.Tasks.Single(t => t.DepartmentId == world.Sales.Id);
        sales.Flags.Should().Equal(PostAssessmentFlags.NoManager);
        sales.Handler.Should().BeEquivalentTo(new { Kind = PostAssessmentHandlerKind.None, Name = "Minh" });
        sales.EligibleCount.Should().Be(1, "Chi can sign in again in minutes, An cannot");
        campaign.Departments.Single().Should().Match<PostAssessmentDepartmentDto>(d => !d.HasActiveHead && d.HeadName == "Minh");
        campaign.ManagersEligibleCount.Should().Be(0);
        (await world.Db.Notifications.AnyAsync(n => n.RecipientUserId == world.Minh.UserId)).Should().BeFalse();
        (await world.Db.Notifications.SingleAsync(n => n.Type == PostAssessments.NotificationType.NeedsManager))
            .Message.Should().Contain("Minh").And.Contain("đang bị khóa");

        (await world.List().ExecuteAsync(new GetPostAssessmentCampaignsUseCaseInput())).NeedsAttention.Single().BlockedHeadName
            .Should().Be("Minh", "the owner is not sent to choose another head: a department keeps its head");

        SetPostAssessmentTaskHandlerUseCaseInput By(bool owner) => new() { CampaignId = campaign.Id, TaskId = sales.Id, ByOwner = owner };
        await world.Handler().ExecuteAsync(By(owner: true));
        var back = () => world.Handler().ExecuteAsync(By(owner: false));
        (await back.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("NO_DEPARTMENT_MANAGER");
    }

    [Fact]
    public async Task ADepartmentOfARunningCampaign_IsNotArchivedUntilItLeaves()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales, world.Kho);
        var archive = () => new ArchiveDepartmentUseCase(world.Db, world.User.Object, world.Audit.Object)
            .ExecuteAsync(new ArchiveDepartmentUseCaseInput { Id = world.Kho.Id });

        (await archive.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("DEPARTMENT_IN_ASSESSMENT");

        await world.Update().ExecuteAsync(world.Edit(campaign.Id, null, world.Sales));
        await archive();
        (await world.Db.Departments.SingleAsync(d => d.Id == world.Kho.Id)).Status.Should().Be(Statuses.MasterData.Archived);
    }

    [Fact]
    public async Task ANewHead_IsToldAboutTheDepartmentsRunningTask_UnlessTheOwnerTookItOver()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Kho);
        var other = await world.OpenedAsync(world.Kho);
        await world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput
        {
            CampaignId = other.Id, TaskId = other.Tasks.Single(t => t.DepartmentId == world.Kho.Id).Id, ByOwner = true,
        });
        var khoa = world.Person("Khoa", world.Kho);
        world.Db.Roles.AddRange(new Role { Code = Roles.Manager, Name = "Manager" }, new Role { Code = Roles.Employee, Name = "Employee" });
        await world.Db.SaveChangesAsync();

        // The owner picks Khoa on the department page; the event runs through a context that dispatches, as in the API.
        var sent = new List<IDomainEvent>();
        var dispatcher = new Mock<IDomainEventDispatcher>();
        await using var db = new AppDbContext(world.Options, dispatcher.Object, new AfterCommitQueue(NullLogger<AfterCommitQueue>.Instance));
        var handler = new PostAssessmentNewHeadHandler(db, new PostAssessmentTasks(db, world.Sender.Object, world.AfterCommit.Object));
        dispatcher.Setup(d => d.DispatchAsync(It.IsAny<IReadOnlyList<IDomainEvent>>(), It.IsAny<CancellationToken>()))
            .Returns((IReadOnlyList<IDomainEvent> events, CancellationToken ct) =>
            {
                sent.AddRange(events);
                return handler.HandleAsync(events.OfType<DepartmentManagerAssigned>().ToList(), ct);
            });
        await new UpdateDepartmentUseCase(db, world.User.Object, world.Audit.Object).ExecuteAsync(new UpdateDepartmentUseCaseInput
        {
            Id = world.Kho.Id, Code = "KHO", Name = "Kho", Status = Statuses.MasterData.Active, ManagerEmployeeId = khoa.Id,
        });

        sent.Should().ContainSingle().Which.Should().BeEquivalentTo(new { DepartmentId = world.Kho.Id, EmployeeId = khoa.Id });
        var note = await world.Db.Notifications.SingleAsync(n => n.RecipientUserId == khoa.UserId);
        note.Type.Should().Be(PostAssessments.NotificationType.TaskReceived);
        note.RelatedEntityId.Should().Be(campaign.Tasks.Single(t => t.DepartmentId == world.Kho.Id).Id,
            "the other campaign's task is the owner's now");
    }

    [Fact]
    public async Task ALockedAccount_IsNeverMadeHeadOfADepartment_ATemporaryLockChangesNothing()
    {
        var world = new World();
        var khoa = world.Person("Khoa", world.Kho);
        world.Db.Roles.AddRange(new Role { Code = Roles.Manager, Name = "Manager" }, new Role { Code = Roles.Employee, Name = "Employee" });
        await world.Db.SaveChangesAsync();
        world.Lock(khoa);
        var choose = () => new UpdateDepartmentUseCase(world.Db, world.User.Object, world.Audit.Object)
            .ExecuteAsync(new UpdateDepartmentUseCaseInput
            {
                Id = world.Kho.Id, Code = "KHO", Name = "Kho", Status = Statuses.MasterData.Active, ManagerEmployeeId = khoa.Id,
            });

        var refused = (await choose.Should().ThrowAsync<BadRequestException>()).Which;
        refused.Errors.Single().Code.Should().Be("MANAGER_ACCOUNT_LOCKED", "the pages translate INVALID_MANAGER, which would hide the reason");
        refused.Message.Should().Contain("Khoa").And.Contain("đang bị khóa");
        (await world.Db.Departments.AsNoTracking().SingleAsync(d => d.Id == world.Kho.Id)).ManagerEmployeeId.Should()
            .BeNull("a head cannot be replaced: the department would be stuck with somebody who cannot sign in");

        world.Lock(khoa, until: Now.AddMinutes(15)); // five wrong passwords
        await choose();
        (await world.Db.Departments.AsNoTracking().SingleAsync(d => d.Id == world.Kho.Id)).ManagerEmployeeId.Should().Be(khoa.Id);
    }

    [Fact]
    public async Task AnOwnerLockedOutForAFewMinutes_StillGetsTheNotices()
    {
        var world = new World();
        world.Lock(world.Oanh, until: Now.AddMinutes(15));

        await world.OpenedAsync(world.Kho); // nobody heads it

        (await world.Db.Notifications.Where(n => n.RecipientUserId == world.Oanh.UserId).Select(n => n.Type).ToListAsync())
            .Should().BeEquivalentTo(PostAssessments.NotificationType.TaskReceived, PostAssessments.NotificationType.NeedsManager);
    }

    [Fact]
    public void Validators_RefuseDaysAndListsThatAreNotReal()
    {
        var world = new World();
        var form = new CreatePostAssessmentCampaignUseCaseValidator();
        bool Valid(Action<CreatePostAssessmentCampaignUseCaseInput> change)
        {
            var input = world.Form(world.Sales);
            change(input);
            return form.Validate(input).IsValid;
        }

        Valid(_ => { }).Should().BeTrue();
        Valid(f => f.StartDate = default).Should().BeFalse("an omitted date arrives as 0001-01-01, before any Vietnam instant");
        Valid(f => f.CompletedFrom = default(DateOnly)).Should().BeFalse("saved, it would break every read of the campaign");
        Valid(f => f.ReviewDueDate = DateOnly.MaxValue).Should().BeFalse();
        Valid(f => f.CourseCodes = null!).Should().BeFalse();
        Valid(f => f.CourseCodes.Add(null!)).Should().BeFalse();
        Valid(f => f.CourseCodes.Add(" ")).Should().BeFalse();
        Valid(f => f.DepartmentIds = null!).Should().BeFalse();
        Valid(f => f.Criteria = null!).Should().BeFalse();
        Valid(f => f.Criteria.Add(null!)).Should().BeFalse();
        Valid(f => f.Criteria[0].Rubric = new PostAssessmentRubricDto { Levels = null! }).Should().BeTrue("no text per level is fine");
        Valid(f => f.Criteria[0].Rubric!.Levels.Add(null!)).Should().BeFalse();

        var preview = new PreviewPostAssessmentEligibilityUseCaseValidator();
        preview.Validate(new PreviewPostAssessmentEligibilityUseCaseInput()).IsValid.Should().BeTrue();
        preview.Validate(new PreviewPostAssessmentEligibilityUseCaseInput { CompletedFrom = DateOnly.MinValue }).IsValid.Should().BeFalse();
        preview.Validate(new PreviewPostAssessmentEligibilityUseCaseInput { DepartmentIds = null! }).IsValid.Should().BeFalse();
    }

    [Fact]
    public async Task AHead_SeesOnlyTheTasksOfTheDepartmentsTheyHead_NeverADraft()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales, world.Ops);
        var draft = await world.Create().ExecuteAsync(world.Form(world.Sales));
        var salesTask = campaign.Tasks.Single(t => t.DepartmentId == world.Sales.Id);
        var opsTask = campaign.Tasks.Single(t => t.DepartmentId == world.Ops.Id);

        world.SignIn(world.Minh);

        var mine = await world.Mine().ExecuteAsync(new GetMyPostAssessmentTasksUseCaseInput());
        mine.Select(m => m.Task.Id).Should().Equal(salesTask.Id);
        var detail = await world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = salesTask.Id });
        detail.CanManage.Should().BeTrue();
        detail.Eligible.Select(p => p.FullName).Should().Equal(new[] { "An", "Chi" }, "Minh is not assessed by himself");
        detail.HeadsElsewhereCount.Should().Be(1);
        (await world.Get().ExecuteAsync(new GetPostAssessmentCampaignUseCaseInput { CampaignId = campaign.Id }))
            .Tasks.Select(t => t.Id).Should().Equal(salesTask.Id);

        var other = () => world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = opsTask.Id });
        await other.Should().ThrowAsync<NotFoundException>();
        var notYet = () => world.Get().ExecuteAsync(new GetPostAssessmentCampaignUseCaseInput { CampaignId = draft.Id });
        await notYet.Should().ThrowAsync<NotFoundException>();

        // The owner takes Sales over: it leaves Minh's list and lands in the owner's.
        world.SignInAsOwner();
        await world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput
        {
            CampaignId = campaign.Id, TaskId = salesTask.Id, ByOwner = true,
        });
        (await world.Mine().ExecuteAsync(new GetMyPostAssessmentTasksUseCaseInput())).Select(m => m.Task.Id)
            .Should().Contain(salesTask.Id);
        world.SignIn(world.Minh);
        (await world.Mine().ExecuteAsync(new GetMyPostAssessmentTasksUseCaseInput())).Should().BeEmpty();
        var taken = () => world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = salesTask.Id });
        await taken.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task HandingADepartmentBack_NeedsAHead()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Kho);
        var kho = campaign.Tasks.Single(t => t.DepartmentId == world.Kho.Id);
        await world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput { CampaignId = campaign.Id, TaskId = kho.Id, ByOwner = true });

        var back = () => world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput
        {
            CampaignId = campaign.Id, TaskId = kho.Id, ByOwner = false,
        });

        (await back.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("NO_DEPARTMENT_MANAGER");
    }

    [Fact]
    public async Task Cancel_CancelsEveryTask_AndTellsTheHeads()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales);

        var cancelled = await world.Cancel().ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput
        {
            CampaignId = campaign.Id, Reason = "Đổi kế hoạch đào tạo quý 1",
        });

        cancelled.Status.Should().Be(Statuses.PostAssessmentCampaign.Cancelled);
        cancelled.Tasks.Should().BeEmpty("cancelled tasks are not listed");
        (await world.Db.PostAssessmentManagerTasks.AllAsync(t => t.Status == Statuses.PostAssessmentTask.Cancelled)).Should().BeTrue();
        (await world.Db.Notifications.AnyAsync(n => n.Type == PostAssessments.NotificationType.CampaignCancelled
                                                    && n.RecipientUserId == world.Minh.UserId)).Should().BeTrue();
    }

    [Fact]
    public async Task AScheduledCampaign_WaitsForItsDay_ThenTheJobOpensIt()
    {
        var world = new World();
        var form = world.Form(world.Sales);
        form.StartDate = Today.AddDays(2);
        var draft = await world.Create().ExecuteAsync(form);
        var scheduled = await world.Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = draft.Id });
        scheduled.Status.Should().Be(Statuses.PostAssessmentCampaign.Scheduled);
        scheduled.Tasks.Should().OnlyContain(t => t.Status == Statuses.PostAssessmentTask.Waiting);
        (await world.Db.Notifications.CountAsync()).Should().Be(0);

        world.SignIn(world.Minh);
        (await world.Mine().ExecuteAsync(new GetMyPostAssessmentTasksUseCaseInput())).Should().BeEmpty("nothing before the start");

        var scheduler = world.Scheduler();
        (await scheduler.OpenDueAsync()).Should().Be(0);
        world.Clock.At = PostAssessmentCalendar.StartOf(Today.AddDays(2));
        (await scheduler.OpenDueAsync()).Should().Be(1);

        (await world.Db.PostAssessmentCampaigns.SingleAsync()).Status.Should().Be(Statuses.PostAssessmentCampaign.Open);
        (await world.Mine().ExecuteAsync(new GetMyPostAssessmentTasksUseCaseInput())).Should().ContainSingle();
        (await world.Db.Notifications.CountAsync(n => n.RecipientUserId == world.Minh.UserId)).Should().Be(1);
    }

    [Fact]
    public async Task TwoCampaignsInUse_NeverShareAName_AClosedOneFreesIt()
    {
        var world = new World();
        var first = await world.OpenedAsync(world.Sales);
        var second = world.Form(world.Sales);
        foreach (var same in new[] { first.Name, $"  {first.Name.ToUpperInvariant()} ", first.Name.Replace(" ", "  "),
                     first.Name.Normalize(System.Text.NormalizationForm.FormD) })
        {
            second.Name = same;
            var create = () => world.Create().ExecuteAsync(second);
            (await create.Should().ThrowAsync<ConflictException>(same)).Which.Code.Should().Be("CAMPAIGN_NAME_TAKEN");
        }

        second.Name = "Đợt quý 1";
        var draft = await world.Create().ExecuteAsync(second);
        var rename = () => world.Update().ExecuteAsync(world.Edit(draft.Id, f => f.Name = first.Name, world.Sales));
        (await rename.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("CAMPAIGN_NAME_TAKEN");
        var own = await world.Update().ExecuteAsync(world.Edit(draft.Id, f => f.Name = "ĐỢT QUÝ 1", world.Sales));
        own.Name.Should().Be("ĐỢT QUÝ 1", "its own name is not somebody else's");

        await world.Cancel().ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput { CampaignId = first.Id, Reason = "Đổi kế hoạch đào tạo quý 1" });
        var freed = await world.Update().ExecuteAsync(world.Edit(draft.Id, f => f.Name = first.Name, world.Sales));
        freed.Name.Should().Be(first.Name);
    }

    [Fact]
    public async Task AnOldPage_NeverOverwritesWhatWasSavedSince()
    {
        var world = new World();
        var draft = await world.Create().ExecuteAsync(world.Form(world.Sales));
        var saved = await world.Update().ExecuteAsync(world.Edit(draft.Id, f =>
        {
            f.Objective = "Mục tiêu sửa ở tab thứ nhất";
            f.ExpectedUpdatedAt = draft.UpdatedAt;
        }, world.Sales));

        var stale = () => world.Update().ExecuteAsync(world.Edit(draft.Id, f => f.ExpectedUpdatedAt = draft.UpdatedAt.AddSeconds(-1), world.Sales));
        (await stale.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("CAMPAIGN_CHANGED");
        (await world.Get().ExecuteAsync(new GetPostAssessmentCampaignUseCaseInput { CampaignId = draft.Id }))
            .Objective.Should().Be("Mục tiêu sửa ở tab thứ nhất");

        // Only a child row changes: the campaign still counts as changed for the other tab.
        var withOps = await world.Update().ExecuteAsync(world.Edit(draft.Id, f =>
        {
            f.Objective = saved.Objective;
            f.ExpectedUpdatedAt = saved.UpdatedAt;
        }, world.Sales, world.Ops));
        withOps.UpdatedAt.Should().BeAfter(saved.UpdatedAt);
    }

    [Fact]
    public async Task AHeadWhoLosesATask_IsTold_AndTheOwnerIsNotToldWhatTheyJustDid()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales, world.Ops);
        var salesTask = campaign.Tasks.Single(t => t.DepartmentId == world.Sales.Id);
        world.Db.Notifications.RemoveRange(world.Db.Notifications);
        await world.Db.SaveChangesAsync();
        SetPostAssessmentTaskHandlerUseCaseInput By(bool owner) => new() { CampaignId = campaign.Id, TaskId = salesTask.Id, ByOwner = owner };

        await world.Handler().ExecuteAsync(By(owner: true));
        await world.Handler().ExecuteAsync(By(owner: true)); // pressed twice

        var note = await world.Db.Notifications.SingleAsync();
        note.Type.Should().Be(PostAssessments.NotificationType.TaskWithdrawn);
        note.RecipientUserId.Should().Be(world.Minh.UserId!.Value);
        note.Message.Should().Contain("làm thay bạn phần của Kinh doanh");
        world.Audit.Verify(a => a.LogAsync(PostAssessments.AuditAction.HandlerChanged, It.IsAny<string>(), It.IsAny<Guid?>(),
            It.IsAny<object?>(), It.IsAny<object?>(), It.IsAny<string?>(), It.IsAny<CancellationToken>()), Times.Once, "the second press changed nothing");

        // Vận hành leaves the campaign: Lan is told. Kinh doanh, done by the owner now, leaves: Minh lost it already.
        await world.Update().ExecuteAsync(world.Edit(campaign.Id, null, world.Kho));
        var told = await world.Db.Notifications.Where(n => n.Type == PostAssessments.NotificationType.TaskWithdrawn).ToListAsync();
        told.Should().HaveCount(2);
        told.Single(n => n.RecipientUserId == world.Lan.UserId).Message.Should().Contain("Vận hành không còn tham gia đợt");
    }

    [Fact]
    public async Task ADepartmentAddedBack_StartsOverWithItsHead()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales, world.Ops);
        var salesTask = campaign.Tasks.Single(t => t.DepartmentId == world.Sales.Id);
        await world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput { CampaignId = campaign.Id, TaskId = salesTask.Id, ByOwner = true });
        await world.Update().ExecuteAsync(world.Edit(campaign.Id, null, world.Ops));

        var gone = () => world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput { CampaignId = campaign.Id, TaskId = salesTask.Id, ByOwner = false });
        (await gone.Should().ThrowAsync<ConflictException>("the department left")).Which.Code.Should().Be("TASK_NOT_ACTIVE");
        var back = await world.Update().ExecuteAsync(world.Edit(campaign.Id, null, world.Ops, world.Sales));

        back.Tasks.Single(t => t.DepartmentId == world.Sales.Id).Should().Match<PostAssessmentTaskSummaryDto>(t =>
            t.Id == salesTask.Id && t.Handler.Kind == PostAssessmentHandlerKind.Manager && t.Handler.Name == "Minh");
        world.SignIn(world.Minh);
        (await world.Mine().ExecuteAsync(new GetMyPostAssessmentTasksUseCaseInput())).Should().ContainSingle();
    }

    [Fact]
    public async Task PastTheAssignDueDate_OnlyTasksWithSomebodyToAssess_AreOverdue()
    {
        var world = new World();
        // Kho: nobody completed the course and nobody heads it.
        var campaign = await world.OpenedAsync(world.Sales, world.Kho);
        campaign.Tasks.Single(t => t.DepartmentId == world.Kho.Id).Flags.Should().Equal(PostAssessmentFlags.NoManager);

        world.Clock.At = Now.AddDays(8);

        var late = await world.Get().ExecuteAsync(new GetPostAssessmentCampaignUseCaseInput { CampaignId = campaign.Id });
        late.Tasks.Single(t => t.DepartmentId == world.Sales.Id).Flags.Should().Equal(PostAssessmentFlags.AssignOverdue);
        late.Tasks.Single(t => t.DepartmentId == world.Kho.Id).Flags.Should().BeEmpty("there is nothing left to hand out");
        var list = await world.List().ExecuteAsync(new GetPostAssessmentCampaignsUseCaseInput());
        list.NeedsAttention.Should().OnlyContain(a => a.Reason == PostAssessmentFlags.AssignOverdue);
        list.NeedsAttention.Select(a => a.DepartmentName).Should().BeEquivalentTo("Kinh doanh", PostAssessmentCampaignReader.ManagersTaskTitle);
        list.Campaigns.Items.Single().AttentionCount.Should().Be(2, "the list and the campaign page say the same");
    }

    [Fact]
    public async Task EachStatus_AnswersWhatItCannotDo()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales);
        var open = () => world.Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = campaign.Id });
        var cancel = () => world.Cancel().ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput { CampaignId = campaign.Id, Reason = "Đổi kế hoạch đào tạo quý 1" });
        var archive = () => world.Archive().ExecuteAsync(new ArchivePostAssessmentCampaignUseCaseInput { CampaignId = campaign.Id });
        var edit = () => world.Update().ExecuteAsync(world.Edit(campaign.Id, null, world.Sales));
        var takeOver = () => world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput
        {
            CampaignId = campaign.Id, TaskId = campaign.Tasks.Single(t => t.DepartmentId == world.Sales.Id).Id, ByOwner = true,
        });
        async Task<string?> CodeOf<T>(Func<Task<T>> act) => (await act.Should().ThrowAsync<ConflictException>()).Which.Code;

        (await CodeOf(open)).Should().Be("CAMPAIGN_NOT_DRAFT");
        (await CodeOf(archive)).Should().Be("CAMPAIGN_RUNNING");
        await cancel();
        (await CodeOf(cancel)).Should().Be("CAMPAIGN_NOT_OPEN");
        (await CodeOf(open)).Should().Be("CAMPAIGN_NOT_DRAFT");
        (await CodeOf(edit)).Should().Be("CAMPAIGN_NOT_EDITABLE");
        (await CodeOf(takeOver)).Should().Be("CAMPAIGN_NOT_OPEN");
        await archive();
        (await CodeOf(archive)).Should().Be("CAMPAIGN_ARCHIVED");
        (await CodeOf(open)).Should().Be("CAMPAIGN_NOT_DRAFT");
        (await CodeOf(cancel)).Should().Be("CAMPAIGN_NOT_OPEN");
        (await CodeOf(edit)).Should().Be("CAMPAIGN_NOT_EDITABLE");

        var draft = await world.Create().ExecuteAsync(world.Form(world.Sales));
        var cancelDraft = () => world.Cancel().ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput { CampaignId = draft.Id, Reason = "Đổi kế hoạch đào tạo quý 1" });
        (await CodeOf(cancelDraft)).Should().Be("CAMPAIGN_NOT_OPEN");
    }

    [Fact]
    public async Task ACampaignOrTaskOfAnotherCompany_IsNotFound_WhateverTheAction()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales);
        var other = await world.OpenedAsync(world.Ops);
        var task = campaign.Tasks.Single(t => t.DepartmentId == world.Sales.Id);
        var otherTask = other.Tasks.Single(t => t.DepartmentId == world.Ops.Id);
        var crossed = () => world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput { CampaignId = campaign.Id, TaskId = otherTask.Id, ByOwner = true });
        await crossed.Should().ThrowAsync<NotFoundException>("the task is another campaign's");

        world.User.Setup(u => u.GetRequiredOrganizationId()).Returns(Guid.NewGuid());
        world.User.SetupGet(u => u.UserId).Returns(Guid.NewGuid());

        var actions = new Func<Task>[]
        {
            () => world.Get().ExecuteAsync(new GetPostAssessmentCampaignUseCaseInput { CampaignId = campaign.Id }),
            () => world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = task.Id }),
            () => world.Update().ExecuteAsync(world.Edit(campaign.Id, null, world.Sales)),
            () => world.Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = campaign.Id }),
            () => world.Cancel().ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput { CampaignId = campaign.Id, Reason = "Đổi kế hoạch đào tạo quý 1" }),
            () => world.Archive().ExecuteAsync(new ArchivePostAssessmentCampaignUseCaseInput { CampaignId = campaign.Id }),
            () => world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput { CampaignId = campaign.Id, TaskId = task.Id, ByOwner = true }),
        };
        foreach (var action in actions)
        {
            await action.Should().ThrowAsync<NotFoundException>();
        }
        (await world.List().ExecuteAsync(new GetPostAssessmentCampaignsUseCaseInput())).StatusCounts.All.Should().Be(0);
        (await world.Mine().ExecuteAsync(new GetMyPostAssessmentTasksUseCaseInput())).Should().BeEmpty();
    }

    [Fact]
    public async Task OneCampaignThatCannotOpen_DoesNotHoldTheOthers()
    {
        var world = new World();
        async Task<Guid> Scheduled(Department department)
        {
            var form = world.Form(department);
            form.StartDate = Today.AddDays(2);
            var draft = await world.Create().ExecuteAsync(form);
            await world.Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = draft.Id });
            return draft.Id;
        }
        await Scheduled(world.Sales);
        await Scheduled(world.Ops);
        world.Clock.At = PostAssessmentCalendar.StartOf(Today.AddDays(2));
        var pushes = 0;
        world.AfterCommit.Setup(q => q.Enqueue(It.IsAny<string>(), It.IsAny<Func<CancellationToken, Task>>()))
            .Callback(() => { if (++pushes == 1) throw new InvalidOperationException("the first one fails"); });

        (await world.Scheduler().OpenDueAsync()).Should().Be(1, "the failure is logged, the next campaign opens");
    }

    [Fact]
    public void Validators_RefuseTextThatSaysNothingOrCannotBeStored()
    {
        var world = new World();
        var form = new CreatePostAssessmentCampaignUseCaseValidator();
        bool Valid(Action<CreatePostAssessmentCampaignUseCaseInput> change)
        {
            var input = world.Form(world.Sales);
            change(input);
            return form.Validate(input).IsValid;
        }
        foreach (var name in new[] { null!, "", "   ", "\u200B\u200B", "...", "Đợt\n1", "Đợt\u0000 1", new string('a', 201) })
        {
            Valid(f => f.Name = name).Should().BeFalse($"name “{name}”");
        }
        Valid(f => f.Name = new string('a', 200)).Should().BeTrue();
        Valid(f => f.Objective = null).Should().BeTrue("a draft may wait for its objective");
        Valid(f => f.Objective = "Dòng 1\r\nDòng 2\tcột").Should().BeTrue();
        Valid(f => f.Objective = "Mục tiêu\u0000").Should().BeFalse("PostgreSQL cannot store it");
        Valid(f => f.Criteria[0].Rubric!.Guidance = "\u0000").Should().BeFalse();
        Valid(f => f.Criteria[0].Rubric!.Levels[0].Description = "\u0000").Should().BeFalse();
        Valid(f => f.Criteria[0].TargetLevel = 0).Should().BeFalse();
        Valid(f => f.Criteria[0].TargetLevel = 4).Should().BeFalse();
        Valid(f => f.Criteria[0].CompetencyId = Guid.Empty).Should().BeFalse();
        Valid(f => f.PassPercent = 0).Should().BeFalse();
        Valid(f => f.PassPercent = 101).Should().BeFalse();

        var cancel = new CancelPostAssessmentCampaignUseCaseValidator();
        bool Reason(string? reason) => cancel.Validate(new CancelPostAssessmentCampaignUseCaseInput { Reason = reason! }).IsValid;
        Reason("Đổi kế hoạch").Should().BeTrue();
        Reason(null).Should().BeFalse();
        Reason("   ngắn    ").Should().BeFalse("blanks around do not count");
        Reason("............").Should().BeFalse("the heads read this reason");
        Reason("Đổi kế hoạch\u0000").Should().BeFalse();
        Reason(new string('a', 1001)).Should().BeFalse();

        var handler = new SetPostAssessmentTaskHandlerUseCaseValidator();
        handler.Validate(new SetPostAssessmentTaskHandlerUseCaseInput()).IsValid.Should().BeFalse("an empty body must not hand the task back");
        handler.Validate(new SetPostAssessmentTaskHandlerUseCaseInput { ByOwner = false }).IsValid.Should().BeTrue();

        var list = new GetPostAssessmentCampaignsUseCaseValidator();
        bool List(Action<GetPostAssessmentCampaignsUseCaseInput> change)
        {
            var input = new GetPostAssessmentCampaignsUseCaseInput();
            change(input);
            return list.Validate(input).IsValid;
        }
        List(_ => { }).Should().BeTrue();
        List(l => l.Status = Statuses.PostAssessmentCampaign.Archived).Should().BeTrue();
        List(l => l.Status = "RUNNING").Should().BeFalse("an unknown status would read as an empty list");
        List(l => l.PageIndex = 0).Should().BeFalse();
        List(l => l.PageIndex = int.MaxValue).Should().BeFalse();
        List(l => l.PageSize = 101).Should().BeFalse();
        List(l => l.Search = "a\u0000").Should().BeFalse();
    }

    [Fact]
    public async Task ATrialCompanyWithoutACourse_CannotUseIt()
    {
        var world = new World();
        world.Db.TrialWorkspaces.Add(new TrialWorkspace { OrganizationId = world.Org });
        await world.Db.SaveChangesAsync();

        var act = () => world.List().ExecuteAsync(new GetPostAssessmentCampaignsUseCaseInput());

        await act.Should().ThrowAsync<ForbiddenException>();
    }

    [Fact]
    public void Calendar_UsesVietnamDays()
    {
        PostAssessmentCalendar.StartOf(new DateOnly(2026, 12, 10)).Should().Be(new DateTimeOffset(2026, 12, 9, 17, 0, 0, TimeSpan.Zero));
        PostAssessmentCalendar.EndOf(new DateOnly(2026, 12, 10)).Should().Be(new DateTimeOffset(2026, 12, 10, 16, 59, 59, TimeSpan.Zero));
        PostAssessmentCalendar.DayOf(new DateTimeOffset(2026, 12, 10, 18, 0, 0, TimeSpan.Zero)).Should().Be(new DateOnly(2026, 12, 11));
    }
}
