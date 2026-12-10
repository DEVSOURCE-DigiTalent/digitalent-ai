using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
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
        public readonly AppDbContext Db = new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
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

        private Employee Person(string name, Department department, string status = Statuses.Employee.Active)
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
        public OpenPostAssessmentCampaignUseCase Open() => new(Db, Access(), Tasks(), Reader(), Audit.Object, Clock);
        public CancelPostAssessmentCampaignUseCase Cancel() => new(Db, Access(), Tasks(), Reader(), Audit.Object, Clock);
        public SetPostAssessmentTaskHandlerUseCase Handler() => new(Db, Access(), Tasks(), Reader(), Audit.Object);
        public GetPostAssessmentCampaignUseCase Get() => new(Access(), Reader());
        public GetPostAssessmentCampaignsUseCase List() => new(Db, Access(), Catalog(), Tasks(), Clock);
        public GetMyPostAssessmentTasksUseCase Mine() => new(Db, Access(), Catalog(), Eligibility(), Tasks(), Clock);
        public GetPostAssessmentTaskUseCase Task() => new(Db, Access(), Catalog(), Eligibility(), Tasks(), Reader(), Clock);

        public CreatePostAssessmentCampaignUseCaseInput Form(params Department[] departments) => new()
        {
            Name = "Áp dụng dữ liệu sau khóa Cơ bản",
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

        UpdatePostAssessmentCampaignUseCaseInput Edit(Action<UpdatePostAssessmentCampaignUseCaseInput> change)
        {
            var form = world.Form(world.Sales);
            var input = new UpdatePostAssessmentCampaignUseCaseInput
            {
                CampaignId = campaign.Id, Name = form.Name, Objective = form.Objective, CourseCodes = form.CourseCodes,
                DepartmentIds = form.DepartmentIds, StartDate = form.StartDate, AssignDueDate = form.AssignDueDate,
                SubmitDueDate = form.SubmitDueDate, ReviewDueDate = form.ReviewDueDate, PassPercent = form.PassPercent,
                Criteria = form.Criteria,
            };
            change(input);
            return input;
        }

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

        var scheduler = new PostAssessmentScheduler(world.Db, world.Tasks(), world.Clock);
        (await scheduler.OpenDueAsync()).Should().Be(0);
        world.Clock.At = PostAssessmentCalendar.StartOf(Today.AddDays(2));
        (await scheduler.OpenDueAsync()).Should().Be(1);

        (await world.Db.PostAssessmentCampaigns.SingleAsync()).Status.Should().Be(Statuses.PostAssessmentCampaign.Open);
        (await world.Mine().ExecuteAsync(new GetMyPostAssessmentTasksUseCaseInput())).Should().ContainSingle();
        (await world.Db.Notifications.CountAsync(n => n.RecipientUserId == world.Minh.UserId)).Should().Be(1);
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
