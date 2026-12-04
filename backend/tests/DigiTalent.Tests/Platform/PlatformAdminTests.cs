using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Common;
using DigiTalent.Application.UseCases.Platform.Framework;
using DigiTalent.Application.UseCases.Platform.Organizations;
using DigiTalent.Application.UseCases.Platform.Overview;
using DigiTalent.Application.UseCases.Platform.Users;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Infrastructure.Persistence.Seed;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Platform;

/// <summary>
/// Platform Admin console (Pulse §12.4 / §12.6): catalog releases, seat grants, suspension and account locks.
/// </summary>
public class PlatformAdminTests
{
    private static readonly Guid AdminId = Guid.NewGuid();

    private static async Task<AppDbContext> CreateSeededContextAsync()
    {
        var context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options);
        await PlatformCatalogSeeder.SeedAsync(context);
        return context;
    }

    private static ICurrentUser Admin()
    {
        var currentUser = new Mock<ICurrentUser>();
        currentUser.Setup(c => c.UserId).Returns(AdminId);
        return currentUser.Object;
    }

    private static async Task<Domain.Entities.Organization> AddOrganizationAsync(AppDbContext context, string name = "Northstar Studio")
    {
        var organization = new Domain.Entities.Organization { Code = name.ToUpperInvariant().Replace(' ', '_'), Name = name, Status = Statuses.Simple.Active };
        context.Organizations.Add(organization);
        await context.SaveChangesAsync();
        return organization;
    }

    private static async Task<User> AddUserAsync(AppDbContext context, string email, string roleCode, Guid? organizationId)
    {
        var role = await context.Roles.FirstOrDefaultAsync(r => r.Code == roleCode);
        if (role == null)
        {
            role = new Role { Code = roleCode, Name = roleCode };
            context.Roles.Add(role);
        }

        var user = new User { Email = email, DisplayName = email, PasswordHash = "x", OrganizationId = organizationId };
        context.Users.Add(user);
        context.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = role.Id });
        await context.SaveChangesAsync();
        return user;
    }

    [Fact]
    public async Task SeederCreatesSixDomainsAndEighteenCoursesOnce()
    {
        await using var context = await CreateSeededContextAsync();
        await PlatformCatalogSeeder.SeedAsync(context); // second run adds nothing

        (await context.PlatformFrameworkDomains.CountAsync()).Should().Be(6);
        (await context.PlatformCourses.CountAsync()).Should().Be(18);
        (await context.PlatformFrameworkReleases.CountAsync()).Should().Be(1);
        (await context.PlatformCourses.Where(c => c.Level == 1).AllAsync(c => c.Price == 0)).Should().BeTrue();
        (await context.PlatformCourses.Where(c => c.Level > 1).AllAsync(c => c.Price > 0)).Should().BeTrue();
    }

    [Fact]
    public async Task SeederUsesTheCodesAndNamesOfTheOrganizationsTt02Catalog()
    {
        await using var context = await CreateSeededContextAsync();

        var domains = await context.PlatformFrameworkDomains.OrderBy(d => d.SortOrder).ToListAsync();
        domains.Select(d => d.Code).Should().Equal(Tt02Catalog.Domains.Select(d => d.CategoryCode));
        domains.Select(d => d.Name).Should().Equal(Tt02Catalog.Domains.Select(d => d.Name));

        var codes = await context.PlatformCourses.Select(c => c.Code).ToListAsync();
        codes.Should().BeEquivalentTo(Tt02Catalog.Domains.SelectMany(d => new[] { 1, 2, 3 }.Select(d.CourseCode)));
        var intermediate = await context.PlatformCourses.SingleAsync(c => c.Code == "M1-I");
        intermediate.Title.Should().Be(Tt02Catalog.Domains[0].CourseTitles[1]);
        intermediate.Level.Should().Be(2);
    }

    [Fact]
    public async Task FrameworkPublishRequiresADraftChangeAndBumpsVersion()
    {
        await using var context = await CreateSeededContextAsync();
        var framework = await context.PlatformFrameworks.SingleAsync(f => f.Code == PlatformCatalog.Tt02FrameworkCode);
        var publish = new PublishPlatformFrameworkUseCase(context, Admin(), Mock.Of<IAuditService>(), TimeProvider.System);

        var noChange = () => publish.ExecuteAsync(new PublishPlatformFrameworkUseCaseInput { FrameworkId = framework.Id });
        (await noChange.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("NO_DRAFT_CHANGES");

        var d6 = await context.PlatformFrameworkDomains.SingleAsync(d => d.Code == "TT02_D6");
        var save = new SavePlatformFrameworkDraftUseCase(context, Mock.Of<IAuditService>());
        var draft = await save.ExecuteAsync(new SavePlatformFrameworkDraftUseCaseInput
        {
            FrameworkId = framework.Id,
            Domains = { new PlatformFrameworkDomainDraftInput { DomainId = d6.Id, Description = "Dùng AI có trách nhiệm và kiểm chứng kết quả trước khi bàn giao." } },
        });
        draft.HasDraft.Should().BeTrue();
        draft.CurrentVersionNo.Should().Be(1);

        var published = await publish.ExecuteAsync(new PublishPlatformFrameworkUseCaseInput { FrameworkId = framework.Id, ReleaseNote = "Cập nhật năng lực AI" });
        published.CurrentVersionNo.Should().Be(2);
        published.HasDraft.Should().BeFalse();
        published.Domains.Single(d => d.Code == "TT02_D6").PublishedDescription.Should().StartWith("Dùng AI có trách nhiệm");
        published.Releases.Select(r => r.VersionNo).Should().Equal(2, 1);
    }

    [Fact]
    public async Task HistoricalACodeCourseIsListedOnceUnderItsMCodeWithItsOrders()
    {
        await using var context = await CreateSeededContextAsync();
        var organization = await AddOrganizationAsync(context);
        var current = await context.PlatformCourses.SingleAsync(c => c.Code == "M1-I");
        // A1-I is the v1 identity of the same course (CourseCodes.Aliases); an old order still points at it.
        var legacy = new PlatformCourse
        {
            Code = "A1-I", DomainId = current.DomainId, Level = current.Level, VersionNo = 1, Title = "Bản v1",
            Price = 399000, SalesStatus = Statuses.PlatformCourseSales.Open, PublishedAt = DateTimeOffset.UtcNow.AddMonths(-1),
        };
        context.PlatformCourses.Add(legacy);
        context.CourseOrders.Add(new CourseOrder { OrganizationId = organization.Id, CourseId = legacy.Id, Amount = 399000 });
        await context.SaveChangesAsync();

        var courses = await PlatformCatalogReader.ReadCoursesAsync(context);

        courses.Should().HaveCount(18);
        courses.Should().NotContain(c => c.Code == "A1-I");
        var listed = courses.Single(c => c.Code == "M1-I");
        listed.PurchaseCount.Should().Be(1);
        listed.Revenue.Should().Be(399000);

        var detail = await PlatformOrganizationReader.ReadDetailAsync(context, organization.Id);
        detail.Organization.CoursesPurchased.Should().Be(1);
        detail.Organization.Stage.Should().Be(PlatformOrganizationStages.Paid);
        detail.PurchasedCourses.Should().ContainSingle(c => c.CourseCode == "M1-I");
    }

    [Fact]
    public async Task SuspendedOrganizationMembersLoseTheirSession()
    {
        await using var context = await CreateSeededContextAsync();
        var organization = await AddOrganizationAsync(context);
        var owner = await AddUserAsync(context, "owner@northstar.vn", Roles.Owner, organization.Id);
        var change = new ChangePlatformOrganizationStatusUseCase(context, Mock.Of<IAuditService>());
        var permissions = new PermissionService(context);

        (await permissions.IsAccountUsableAsync(owner.Id)).Should().BeTrue();

        var suspended = await change.ExecuteAsync(new ChangePlatformOrganizationStatusUseCaseInput
        {
            OrganizationId = organization.Id, Suspend = true, Reason = "Vi phạm điều khoản sử dụng",
        });
        suspended.Organization.Status.Should().Be(Statuses.Organization.Suspended);
        suspended.Organization.OwnerEmail.Should().Be("owner@northstar.vn");
        (await permissions.IsAccountUsableAsync(owner.Id)).Should().BeFalse();

        var again = () => change.ExecuteAsync(new ChangePlatformOrganizationStatusUseCaseInput
        {
            OrganizationId = organization.Id, Suspend = true, Reason = "Vi phạm điều khoản sử dụng",
        });
        await again.Should().ThrowAsync<ConflictException>();

        var restored = await change.ExecuteAsync(new ChangePlatformOrganizationStatusUseCaseInput
        {
            OrganizationId = organization.Id, Suspend = false, Reason = "Đã xử lý xong khiếu nại",
        });
        restored.Organization.Status.Should().Be(Statuses.Simple.Active);
        (await new PermissionService(context).IsAccountUsableAsync(owner.Id)).Should().BeTrue();
    }

    [Fact]
    public async Task LockAndUnlockAnEmployeeButNeverAPlatformAdmin()
    {
        await using var context = await CreateSeededContextAsync();
        var organization = await AddOrganizationAsync(context);
        var employee = await AddUserAsync(context, "mia@northstar.vn", Roles.Employee, organization.Id);
        var otherAdmin = await AddUserAsync(context, "ops@digitalent.ai", Roles.PlatformAdmin, null);
        var change = new ChangePlatformUserLockUseCase(context, Admin(), Mock.Of<IAuditService>());

        var locked = await change.ExecuteAsync(new ChangePlatformUserLockUseCaseInput { UserId = employee.Id, Lock = true, Reason = "Tài khoản bị chia sẻ" });
        locked.User.Status.Should().Be(Statuses.User.Locked);
        locked.User.IsManuallyLocked.Should().BeTrue();
        (await new PermissionService(context).IsAccountUsableAsync(employee.Id)).Should().BeFalse();

        var unlocked = await change.ExecuteAsync(new ChangePlatformUserLockUseCaseInput { UserId = employee.Id, Lock = false, Reason = "Đã đổi mật khẩu mới" });
        unlocked.User.Status.Should().Be(Statuses.User.Active);

        var lockAdmin = () => change.ExecuteAsync(new ChangePlatformUserLockUseCaseInput { UserId = otherAdmin.Id, Lock = true, Reason = "Thử khóa quản trị" });
        (await lockAdmin.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("CANNOT_LOCK_PLATFORM_ADMIN");
    }

    [Fact]
    public async Task OverviewCountsTrialAndPaidOrganizations()
    {
        await using var context = await CreateSeededContextAsync();
        var trial = await AddOrganizationAsync(context, "Northstar Studio");
        var paid = await AddOrganizationAsync(context, "Northstar Growth");
        var course = await context.PlatformCourses.SingleAsync(c => c.Code == "M1-I");
        context.CourseOrders.Add(new CourseOrder
        {
            OrganizationId = paid.Id,
            CourseId = course.Id,
            Amount = course.Price,
        });
        await context.SaveChangesAsync();

        var overview = await new GetPlatformOverviewUseCase(context, TimeProvider.System).ExecuteAsync(new GetPlatformOverviewUseCaseInput());

        overview.OrganizationCount.Should().Be(2);
        overview.TrialOrganizationCount.Should().Be(1);
        overview.PaidOrganizationCount.Should().Be(1);
        overview.ConversionRate.Should().Be(50);
        overview.PurchaseCount.Should().Be(1);
        overview.Revenue.Should().Be(course.Price);
        // the order was just placed: this month, the first purchase of that organization
        overview.RevenueThisMonth.Should().Be(course.Price);
        overview.RevenueLastMonth.Should().Be(0);
        overview.PurchasesThisMonth.Should().Be(1);
        overview.NewPaidOrganizationsThisMonth.Should().Be(1);
        overview.OrganizationsWithNoPurchasedCourseStarted.Should().ContainSingle().Which.Id.Should().Be(paid.Id);
        overview.OrganizationsWithNoPurchasedCourseStartedCount.Should().Be(1);
        overview.OrganizationsWithNoPurchasedCourseStarted[0].FirstPurchaseAt.Should().NotBeNull("how long it waits is counted from it");
        overview.CourseCount.Should().Be(18);
        overview.CurrentVersionNo.Should().Be(1);
        overview.FrameworkCount.Should().Be(1);
        overview.QuestionCount.Should().BeGreaterThan(0);
        trial.Should().NotBeNull();
    }

    [Fact]
    public async Task OverviewRanksTheCompaniesThatBuyTheMost_AndTheOnesThatLearnTheMostNow()
    {
        await using var context = await CreateSeededContextAsync();
        var now = DateTimeOffset.UtcNow;
        var saoMai = await AddOrganizationAsync(context, "Sao Mai");
        var binhMinh = await AddOrganizationAsync(context, "Binh Minh");
        await AddOrganizationAsync(context, "Cat Tuong"); // neither buys nor learns
        async Task BuyAsync(Domain.Entities.Organization organization, string code)
        {
            var course = await context.PlatformCourses.SingleAsync(c => c.Code == code);
            context.CourseOrders.Add(new CourseOrder { OrganizationId = organization.Id, CourseId = course.Id, Amount = course.Price });
        }
        await BuyAsync(saoMai, "M1-I");
        await BuyAsync(saoMai, "M1-A");
        await BuyAsync(saoMai, "M2-I");
        await BuyAsync(binhMinh, "M3-I");

        Employee Person(Domain.Entities.Organization organization, string code) => new()
        {
            OrganizationId = organization.Id, DepartmentId = Guid.NewGuid(), EmployeeCode = code, FullName = code, Status = Statuses.Employee.Active,
        };
        var people = new[] { Person(saoMai, "S1"), Person(saoMai, "S2"), Person(binhMinh, "B1"), Person(binhMinh, "B2"), Person(binhMinh, "B3"), Person(binhMinh, "B4") };
        context.Employees.AddRange(people);
        var basic = new Course { OrganizationId = binhMinh.Id, Code = "M1-F", Title = "M1-F", Status = "PUBLISHED" };
        context.Courses.Add(basic);
        Enrollment Enroll(Employee employee, string status, DateTimeOffset? started, DateTimeOffset? completed = null)
        {
            var enrollment = new Enrollment { EmployeeId = employee.Id, CourseId = basic.Id, Status = status, StartedAt = started, CompletedAt = completed };
            context.Enrollments.Add(enrollment);
            return enrollment;
        }
        var s1 = Enroll(people[0], Statuses.Enrollment.InProgress, now.AddDays(-60));
        context.LessonProgresses.Add(new LessonProgress { EnrollmentId = s1.Id, LessonId = Guid.NewGuid(), Status = "IN_PROGRESS", LastAccessedAt = now.AddDays(-2) });
        Enroll(people[2], Statuses.Enrollment.InProgress, now.AddDays(-3));
        Enroll(people[3], Statuses.Enrollment.Completed, now.AddDays(-20), now.AddDays(-10));
        var b3 = Enroll(people[4], Statuses.Enrollment.InProgress, now.AddDays(-70));
        context.AssessmentAttempts.Add(new AssessmentAttempt { AssessmentId = Guid.NewGuid(), EnrollmentId = b3.Id, AttemptNo = 1, Status = "SUBMITTED", StartedAt = now.AddDays(-5), SubmittedAt = now.AddDays(-5) });
        Enroll(people[5], Statuses.Enrollment.InProgress, now.AddDays(-40)); // learned in the last 8 weeks, not the last 30 days
        await context.SaveChangesAsync();

        var overview = await new GetPlatformOverviewUseCase(context, TimeProvider.System).ExecuteAsync(new GetPlatformOverviewUseCaseInput());

        overview.PaidCourseCount.Should().Be(12);
        overview.TopBuyers.Select(b => (b.Name, b.CoursesPurchased)).Should().Equal(("Sao Mai", 3), ("Binh Minh", 1));
        overview.TopBuyers[0].CourseCodes.Should().Equal("M1-A", "M1-I", "M2-I");
        overview.TopBuyers[0].Revenue.Should().BeGreaterThan(0);

        overview.MostActive.Select(a => (a.Name, a.ActiveLearners30d, a.Completions30d)).Should().Equal(("Binh Minh", 3, 1), ("Sao Mai", 1, 0));
        overview.MostActive[0].EmployeeCount.Should().Be(4);
        overview.ActivityWeeks.Should().HaveCount(8);
        overview.ActivityWeeks[^1].DayOfWeek.Should().Be(DayOfWeek.Monday);
        overview.MostActive[0].WeeklyActiveLearners.Should().HaveCount(8);
        overview.MostActive[0].WeeklyActiveLearners.Take(4).Sum().Should().BeGreaterThan(0, "B4 started 40 days ago");
        overview.ActiveLearners30d.Should().Be(4);
        overview.ActiveOrganizations30d.Should().Be(2);
        // every company together, week by week: the 4 learners of the last 30 days and B4 (40 days ago)
        overview.WeeklyActiveLearners.Should().HaveCount(8);
        overview.WeeklyActiveLearners.Sum().Should().BeGreaterThanOrEqualTo(5);
    }

    [Fact]
    public async Task UsersListFiltersByHighestRoleAndPagesTheMatches()
    {
        await using var context = await CreateSeededContextAsync();
        var organization = await AddOrganizationAsync(context);
        foreach (var email in new[] { "an@northstar.vn", "binh@northstar.vn", "chi@northstar.vn" })
            await AddUserAsync(context, email, Roles.Employee, organization.Id);
        await AddUserAsync(context, "lead@northstar.vn", Roles.Manager, organization.Id);
        // The owner also learns as an employee: listed under the highest role only
        var owner = await AddUserAsync(context, "owner@northstar.vn", Roles.Owner, organization.Id);
        context.UserRoles.Add(new UserRole { UserId = owner.Id, RoleId = (await context.Roles.SingleAsync(r => r.Code == Roles.Employee)).Id });
        context.Users.Add(new User { Email = "learner@gmail.com", DisplayName = "Học viên cá nhân", PasswordHash = "x" });
        await context.SaveChangesAsync();
        var list = new GetPlatformUsersUseCase(context, TimeProvider.System);

        var employees = await list.ExecuteAsync(new GetPlatformUsersUseCaseInput { Role = Roles.Employee });
        employees.Items.Select(u => u.Email).Should().Equal("an@northstar.vn", "binh@northstar.vn", "chi@northstar.vn");

        var owners = await list.ExecuteAsync(new GetPlatformUsersUseCaseInput { Role = Roles.Owner });
        owners.Items.Should().ContainSingle(u => u.Email == "owner@northstar.vn" && u.Role == Roles.Owner);

        var learners = await list.ExecuteAsync(new GetPlatformUsersUseCaseInput { Role = PlatformUserReader.LearnerRole });
        learners.Items.Should().ContainSingle(u => u.Email == "learner@gmail.com" && u.OrganizationId == null);

        var secondPage = await list.ExecuteAsync(new GetPlatformUsersUseCaseInput { Search = "STUDIO", PageIndex = 2, PageSize = 2 });
        secondPage.TotalItems.Should().Be(5);
        secondPage.Items.Select(u => u.Email).Should().Equal("chi@northstar.vn", "lead@northstar.vn");
    }

    [Fact]
    public async Task OrganizationsShowThePlan_TheCoursesInUseByLevel_AndWhoTakesPart()
    {
        await using var context = await CreateSeededContextAsync();
        var organization = await AddOrganizationAsync(context);
        context.Subscriptions.Add(new Subscription
        {
            OrganizationId = organization.Id, PlanCode = "BUSINESS", PlanName = "Gói Doanh nghiệp", Status = "ACTIVE", Cycle = "year", SeatLimit = 50,
            RenewsAt = DateTimeOffset.UtcNow.AddMonths(6),
        });
        var department = new Department { OrganizationId = organization.Id, Code = "OPS", Name = "Vận hành" };
        context.Departments.Add(department);
        var employees = Enumerable.Range(1, 3)
            .Select(i => new Employee { OrganizationId = organization.Id, DepartmentId = department.Id, EmployeeCode = $"E{i}", FullName = $"Nhân viên {i}" })
            .ToList();
        context.Employees.AddRange(employees);
        var courses = new[] { "M1-F", "M2-F", "M1-I", "AI-OFFICE" }
            .ToDictionary(code => code, code => new Course { OrganizationId = organization.Id, Code = code, Title = code, Status = "PUBLISHED" });
        courses["M1-I"].Code = "A1-I";
        context.Courses.AddRange(courses.Values);
        void Enroll(Employee employee, string code, string status) =>
            context.Enrollments.Add(new Enrollment { EmployeeId = employee.Id, CourseId = courses[code].Id, Status = status });
        Enroll(employees[0], "M1-F", Statuses.Enrollment.Completed);
        Enroll(employees[1], "M1-F", Statuses.Enrollment.InProgress);
        Enroll(employees[1], "M2-F", Statuses.Enrollment.InProgress);
        Enroll(employees[0], "M1-I", Statuses.Enrollment.NotStarted);
        Enroll(employees[2], "M1-I", Statuses.Enrollment.Cancelled); // cancelled: not taking part
        Enroll(employees[2], "AI-OFFICE", Statuses.Enrollment.InProgress); // not a platform course
        var paidCourse = await context.PlatformCourses.SingleAsync(c => c.Code == "M1-I");
        context.CourseOrders.Add(new CourseOrder { OrganizationId = organization.Id, CourseId = paidCourse.Id, Amount = paidCourse.Price });
        await context.SaveChangesAsync();

        var list = await new GetPlatformOrganizationsUseCase(context).ExecuteAsync(new GetPlatformOrganizationsUseCaseInput());
        var item = list.Items.Single(o => o.Id == organization.Id);
        item.PlanName.Should().Be("Gói Doanh nghiệp");
        item.PlanCycle.Should().Be("year");
        item.SeatLimit.Should().Be(50);
        item.CoursesInUseByLevel.Should().Equal(2, 1, 0);
        item.ParticipantCount.Should().Be(2);
        item.PurchasedCoursesStarted.Should().Be(0);

        var organizations = new GetPlatformOrganizationsUseCase(context);
        var notStarted = new GetPlatformOrganizationsUseCaseInput { PurchasedNotStarted = true };
        (await organizations.ExecuteAsync(notStarted)).Items.Should().ContainSingle().Which.Id.Should().Be(organization.Id);
        var paidEnrollment = await context.Enrollments.SingleAsync(e => e.CourseId == courses["M1-I"].Id && e.EmployeeId == employees[0].Id);
        paidEnrollment.Status = Statuses.Enrollment.InProgress;
        await context.SaveChangesAsync();
        (await organizations.ExecuteAsync(notStarted)).Items.Should().BeEmpty();

        var detail = await new GetPlatformOrganizationDetailUseCase(context).ExecuteAsync(new GetPlatformOrganizationDetailUseCaseInput { Id = organization.Id });
        detail.CoursesInUse.Select(c => (c.CourseCode, c.Participants, c.Completed)).Should().Equal(("M1-F", 2, 1), ("M2-F", 1, 0), ("M1-I", 1, 0));
        detail.CoursesInUse[0].LevelName.Should().Be("Cơ bản");
    }

    [Fact]
    public async Task UsersListFollowsPersonalTrials_SoonestEndFirst()
    {
        await using var context = await CreateSeededContextAsync();
        var now = DateTimeOffset.UtcNow;
        User Learner(string email, string status, DateTimeOffset? trialEnds)
        {
            var user = new User { Email = email, DisplayName = email, PasswordHash = "x" };
            context.Users.Add(user);
            context.UserSubscriptions.Add(new UserSubscription
            {
                UserId = user.Id, PlanCode = "IND_PLUS", Status = status, StartedAt = now.AddDays(-6),
                TrialStartedAt = trialEnds == null ? null : trialEnds.Value.AddDays(-7), TrialEndsAt = trialEnds,
            });
            return user;
        }
        Learner("week@gmail.com", UserSubscriptionStatuses.Trialing, now.AddDays(5));
        Learner("soon@gmail.com", UserSubscriptionStatuses.Trialing, now.AddHours(20));
        Learner("over@gmail.com", UserSubscriptionStatuses.Trialing, now.AddDays(-3)); // lazily expired
        Learner("paid@gmail.com", UserSubscriptionStatuses.Active, null);
        await context.SaveChangesAsync();
        var list = new GetPlatformUsersUseCase(context, TimeProvider.System);

        var active = await list.ExecuteAsync(new GetPlatformUsersUseCaseInput { Trial = "ACTIVE" });
        active.Items.Select(u => u.Email).Should().Equal("soon@gmail.com", "week@gmail.com");
        active.Items.Should().OnlyContain(u => u.TrialState == PlatformUserTrials.Active && u.PlanCode == "IND_PLUS");

        var soon = await list.ExecuteAsync(new GetPlatformUsersUseCaseInput { Trial = "ending_soon" });
        soon.Items.Should().ContainSingle(u => u.Email == "soon@gmail.com");

        var ended = await list.ExecuteAsync(new GetPlatformUsersUseCaseInput { Trial = "ENDED" });
        ended.Items.Should().ContainSingle(u => u.Email == "over@gmail.com" && u.TrialState == PlatformUserTrials.Ended && u.PlanCode == "IND_FREE");

        var all = await list.ExecuteAsync(new GetPlatformUsersUseCaseInput());
        all.Trials.Active.Should().Be(2);
        all.Trials.EndingSoon.Should().Be(1);
        all.Trials.Ended.Should().Be(1);
        all.Items.Single(u => u.Email == "paid@gmail.com").TrialState.Should().BeNull();

        new GetPlatformUsersUseCaseValidator().Validate(new GetPlatformUsersUseCaseInput { Trial = "SOMETIMES" }).IsValid.Should().BeFalse();
    }

    [Fact]
    public void PlatformAdminCanReadItsOwnNotifications()
    {
        RolePermissions.Defaults[Roles.PlatformAdmin].Should().Contain(new[] { Permissions.Notification.ReadOwn, Permissions.Notification.MarkRead });
    }
}
