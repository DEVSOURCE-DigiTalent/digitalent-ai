using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Infrastructure.Persistence.Seed;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Persistence;

/// <summary>Development people for "Đánh giá sau học": who is eligible where, and a second run adds nothing.</summary>
public class PostAssessmentDemoSeederTests
{
    private static async Task<AppDbContext> SeededTwiceAsync()
    {
        var context = NewContext();
        await SeedAsync(context);
        await SeedAsync(context);
        context.ChangeTracker.Clear();
        return context;
    }

    private static AppDbContext NewContext() =>
        new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    private static Task SeedAsync(AppDbContext context)
    {
        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Hash(It.IsAny<string>())).Returns("hashed");
        return DbSeeder.SeedAsync(context, hasher.Object, postAssessmentDemo: true);
    }

    private static Task<List<string>> CoursesOfAsync(AppDbContext context, string email, string status) =>
        (from enrollment in context.Enrollments
         join employee in context.Employees on enrollment.EmployeeId equals employee.Id
         join course in context.Courses on enrollment.CourseId equals course.Id
         where employee.WorkEmail == email && enrollment.Status == status
         select course.Code).ToListAsync();

    [Fact]
    public async Task CompletesThePathOfPeopleAnOlderVersionSeeded_AndLeavesTheirOwnLearningAlone()
    {
        using var context = NewContext();
        await SeedAsync(context);
        var finishedPath = await CoursesOfAsync(context, "hoangnam.sale@digitalent.ai", Statuses.Enrollment.Completed);
        finishedPath.Should().HaveCountGreaterThan(2);

        // As an older version left them: Nguyễn Hoàng Nam finished only two courses; Đỗ Quốc Bảo is learning one of his
        // path's courses himself.
        var nam = await context.Employees.SingleAsync(e => e.WorkEmail == "hoangnam.sale@digitalent.ai");
        context.Enrollments.RemoveRange(await context.Enrollments.Where(e => e.EmployeeId == nam.Id).OrderBy(e => e.CompletedAt).Skip(2).ToListAsync());
        var bao = await context.Employees.SingleAsync(e => e.WorkEmail == "quocbao.sale@digitalent.ai");
        var baoLearning = await context.Enrollments.FirstAsync(e => e.EmployeeId == bao.Id);
        baoLearning.Status = Statuses.Enrollment.InProgress;
        baoLearning.CompletedAt = null;
        await context.SaveChangesAsync();

        await SeedAsync(context);
        context.ChangeTracker.Clear();

        (await CoursesOfAsync(context, "hoangnam.sale@digitalent.ai", Statuses.Enrollment.Completed))
            .Should().BeEquivalentTo(finishedPath);
        (await context.Enrollments.SingleAsync(e => e.Id == baoLearning.Id)).Status.Should().Be(Statuses.Enrollment.InProgress);
        (await context.Enrollments.CountAsync(e => e.EmployeeId == bao.Id && e.CourseId == baoLearning.CourseId)).Should().Be(1);

        var org = (await context.Organizations.SingleAsync()).Id;
        var sale = await context.Departments.SingleAsync(d => d.Name == "Sale");
        var pools = await new PostAssessmentEligibility(context, new PostAssessmentCatalog(context, new PulseCatalogReader(context)))
            .ComputeAsync(org, new[] { sale.Id });
        pools.Departments[sale.Id].Eligible.Select(p => p.FullName).Should().Equal("Nguyễn Hoàng Nam");
    }

    [Fact]
    public async Task SeedsPeopleHeadsAndCompletionsOnce()
    {
        using var context = await SeededTwiceAsync();

        (await context.Users.CountAsync(u => u.Email.EndsWith("@digitalent.ai"))).Should().Be(9 + 44);
        (await context.Employees.CountAsync(e => e.EmployeeCode.StartsWith("EMP-01"))).Should().Be(44);

        var sale = await context.Departments.SingleAsync(d => d.Name == "Sale");
        var head = await context.Employees.SingleAsync(e => e.Id == sale.ManagerEmployeeId);
        head.WorkEmail.Should().Be("sale.head@digitalent.ai");
        (await context.Departments.SingleAsync(d => d.Name == "Kế toán")).ManagerEmployeeId.Should().BeNull();
        (await context.Employees.SingleAsync(e => e.WorkEmail == "hoangnam.sale@digitalent.ai")).DirectManagerId.Should().Be(head.Id);

        var headRoles = await context.UserRoles.Where(r => r.UserId == head.UserId)
            .Join(context.Roles, r => r.RoleId, role => role.Id, (_, role) => role.Code)
            .ToListAsync();
        headRoles.Should().BeEquivalentTo(new[] { Roles.Manager, Roles.Employee });
    }

    [Fact]
    public async Task MakesTheSaleAndAccountingTasksWorthOpening()
    {
        using var context = await SeededTwiceAsync();
        var org = (await context.Organizations.SingleAsync()).Id;
        var departments = await context.Departments.Where(d => d.OrganizationId == org)
            .ToDictionaryAsync(d => d.Name, d => d.Id);
        var eligibility = new PostAssessmentEligibility(context, new PostAssessmentCatalog(context, new PulseCatalogReader(context)));

        var pools = await eligibility.ComputeAsync(org, new[] { departments["Sale"], departments["Kế toán"] });

        var sale = pools.Departments[departments["Sale"]];
        sale.Eligible.Select(p => p.FullName).Should().BeEquivalentTo("Nguyễn Hoàng Nam", "Đỗ Quốc Bảo");
        sale.NotCompletedCount.Should().Be(2, "Phạm Thu Trang is half-way, Vũ Ngọc Ánh is still learning");
        sale.Eligible.Should().OnlyContain(p => p.Completed.Count > 1, "a sales position needs more than one course");
        var accounting = pools.Departments[departments["Kế toán"]];
        accounting.HeadUserId.Should().BeNull();
        accounting.Eligible.Select(p => p.FullName).Should().BeEquivalentTo("Đặng Thị Hương", "Lý Văn Phúc");
        accounting.HeadsElsewhereCount.Should().Be(1, "Võ Thanh Bình sits in Kế toán and heads Pháp chế");
        pools.Managers.Select(p => p.FullName).Should().BeEquivalentTo("Trần Minh Khoa", "Võ Thanh Bình");
    }

    [Fact]
    public async Task GivesEveryHardCaseOfATaskItsOwnDepartment()
    {
        using var context = await SeededTwiceAsync();
        var org = (await context.Organizations.SingleAsync()).Id;
        var departments = await context.Departments.Where(d => d.OrganizationId == org)
            .ToDictionaryAsync(d => d.Name, d => d.Id);
        var eligibility = new PostAssessmentEligibility(context, new PostAssessmentCatalog(context, new PulseCatalogReader(context)));

        var pools = await eligibility.ComputeAsync(org, new[]
        {
            departments["Chăm sóc khách hàng"], departments["Bán lẻ"], departments["Thiết kế"], departments["Pháp chế"],
        });

        var care = pools.Departments[departments["Chăm sóc khách hàng"]];
        care.HeadName.Should().Be("Phạm Văn Đông");
        care.HeadUserId.Should().BeNull("his account is locked with no end, so only the owner can do the task");
        care.Eligible.Select(p => p.FullName).Should().BeEquivalentTo("Nguyễn Hoài Phương", "Lê Minh Trí", "Đinh Thảo Vy");

        var retail = pools.Departments[departments["Bán lẻ"]];
        retail.HeadUserId.Should().NotBeNull();
        retail.Eligible.Should().HaveCount(12);
        retail.Eligible.Select(p => p.FullName).Should()
            .Contain(new[] { "Châu Thành Đạt", "Tô Kim Ngân" }, "a lock for a while and a completion cancelled later change nothing")
            .And.NotContain(new[] { "Thái Bảo Trâm", "La Văn Thành", "Trịnh Hoàng Yến" });
        retail.NotCompletedCount.Should().Be(3, "two are still learning and Thái Bảo Trâm holds no position");

        var design = pools.Departments[departments["Thiết kế"]];
        design.Eligible.Should().BeEmpty();
        design.NotCompletedCount.Should().Be(2);

        var legal = pools.Departments[departments["Pháp chế"]];
        legal.HeadName.Should().Be("Võ Thanh Bình");
        legal.Eligible.Should().BeEmpty();
        legal.NotCompletedCount.Should().Be(0);

        pools.Managers.Select(p => p.FullName).Should().BeEquivalentTo("Đoàn Thị Mai", "Võ Thanh Bình");
        pools.ManagersNotCompletedCount.Should().Be(1, "Tạ Quang Huy has not finished his path");
    }

    [Fact]
    public async Task KeepsSeatsFreeForInvitations()
    {
        using var context = await SeededTwiceAsync();
        var org = (await context.Organizations.SingleAsync()).Id;

        var used = await context.Users.CountAsync(u => u.OrganizationId == org && u.Status != Statuses.User.Inactive);
        var limit = await context.Subscriptions.Where(s => s.OrganizationId == org).Select(s => s.SeatLimit).SingleAsync();

        limit.Should().BeGreaterThanOrEqualTo(used + 20);
        (await context.Users.SingleAsync(u => u.Email == "vanthanh.bl@digitalent.ai")).Status.Should().Be(Statuses.User.Inactive);
        var locked = await context.Users.SingleAsync(u => u.Email == "cskh.head@digitalent.ai");
        locked.Status.Should().Be(Statuses.User.Locked);
        locked.LockedUntil.Should().BeNull();
    }
}