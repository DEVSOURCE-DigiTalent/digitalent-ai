using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.PostAssessment;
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
        var context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var hasher = new Mock<IPasswordHasher>();
        hasher.Setup(h => h.Hash(It.IsAny<string>())).Returns("hashed");
        await DbSeeder.SeedAsync(context, hasher.Object, postAssessmentDemo: true);
        await DbSeeder.SeedAsync(context, hasher.Object, postAssessmentDemo: true);
        context.ChangeTracker.Clear();
        return context;
    }

    [Fact]
    public async Task SeedsPeopleHeadsAndCompletionsOnce()
    {
        using var context = await SeededTwiceAsync();

        (await context.Users.CountAsync(u => u.Email.EndsWith("@digitalent.ai"))).Should().Be(9 + 17);
        (await context.Employees.CountAsync(e => e.EmployeeCode.StartsWith("EMP-01"))).Should().Be(17);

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

        var pools = await new PostAssessmentEligibility(context).ComputeAsync(org, new[] { "M6-F" }, null,
            new[] { departments["Sale"], departments["Kế toán"] });

        pools.Departments[departments["Sale"]].Eligible.Select(p => p.FullName)
            .Should().BeEquivalentTo("Nguyễn Hoàng Nam", "Đỗ Quốc Bảo");
        pools.Departments[departments["Sale"]].NotCompletedCount.Should().Be(2, "Phạm Thu Trang and Vũ Ngọc Ánh");
        pools.Departments[departments["Kế toán"]].HeadUserId.Should().BeNull();
        pools.Departments[departments["Kế toán"]].Eligible.Select(p => p.FullName).Should().Equal("Lý Văn Phúc");
        pools.Managers.Select(p => p.FullName).Should().Equal("Trần Minh Khoa");
    }

    [Fact]
    public async Task CompletedFromLeavesOutOlderCompletions()
    {
        using var context = await SeededTwiceAsync();
        var org = (await context.Organizations.SingleAsync()).Id;
        var sale = (await context.Departments.SingleAsync(d => d.Name == "Sale")).Id;
        var from = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-20));

        var pools = await new PostAssessmentEligibility(context).ComputeAsync(org, new[] { "M2-F" }, from, new[] { sale });

        pools.Departments[sale].Eligible.Select(p => p.FullName).Should().Equal("Phạm Thu Trang");
    }
}
