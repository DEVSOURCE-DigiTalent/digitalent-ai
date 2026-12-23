using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.RecommendationReviews;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.Intelligence;

/// <summary>
/// /intelligence/recommendation-reviews: reading, dismissing and reopening a recommendation stay inside the caller's
/// EmployeeScope. The list leaves out employees outside the scope; a decision about one of them answers 404.
/// </summary>
[Trait("Category", "Unit")]
public sealed class RecommendationReviewScopeTests : IDisposable
{
    private const string Pending = "PENDING";
    private const string Dismissed = "DISMISSED";

    private readonly AppDbContext _db = new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
    private Guid _courseId;

    public void Dispose() => _db.Dispose();

    /// <summary>One recommendation each for: the head of department A, a member of A, a member of department B.</summary>
    private async Task<SkillGapTestWorld> CreateWorldAsync(string status = Pending)
    {
        var world = await SkillGapTestWorld.CreateAsync(_db);
        var course = new Course { OrganizationId = world.Organization.Id, Code = "SEC", Title = "An toàn thông tin" };
        _courseId = course.Id;
        _db.Add(course);
        _db.AddRange(new[] { world.Analyst, world.Unassigned, world.NoActiveSetEmployee }.Select(employee => new RecommendationReview
        {
            OrganizationId = world.Organization.Id,
            EmployeeId = employee.Id,
            CourseId = course.Id,
            Status = status,
        }));
        await _db.SaveChangesAsync();
        return world;
    }

    private async Task<List<Guid>> EmployeesSeenByAsync(ICurrentUser user)
    {
        var output = await new GetRecommendationReviewsUseCase(_db, user).ExecuteAsync(new GetRecommendationReviewsInput());
        output.TotalItems.Should().Be(output.Items.Count);
        return output.Items.Select(r => r.EmployeeId).ToList();
    }

    /// <summary>Moves the recommendation of <paramref name="employee"/> to <paramref name="target"/> as <paramref name="user"/>.</summary>
    private Task DecideAsync(ICurrentUser user, Employee employee, string target) => target == Dismissed
        ? new DismissReviewUseCase(_db, user).ExecuteAsync(
            new DismissReviewInput { EmployeeId = employee.Id, CourseId = _courseId, Reason = "Đã học ở nơi khác" })
        : new ReopenReviewUseCase(_db, user).ExecuteAsync(new ReopenReviewInput { EmployeeId = employee.Id, CourseId = _courseId });

    private Task<string> StatusOfAsync(Employee employee) =>
        _db.RecommendationReviews.AsNoTracking().Where(r => r.EmployeeId == employee.Id).Select(r => r.Status).SingleAsync();

    private async Task ShouldNotBeAllowedAsync(ICurrentUser user, Employee employee, string from, string to)
    {
        var act = () => DecideAsync(user, employee, to);

        await act.Should().ThrowAsync<NotFoundException>();
        (await StatusOfAsync(employee)).Should().Be(from);
    }

    [Fact]
    public async Task Employee_sees_only_their_own_recommendations()
    {
        var world = await CreateWorldAsync();

        (await EmployeesSeenByAsync(world.EmployeeSelf(world.Unassigned))).Should().Equal(world.Unassigned.Id);
    }

    [Fact]
    public async Task Member_without_an_employee_profile_sees_no_recommendations()
    {
        var world = await CreateWorldAsync();

        (await EmployeesSeenByAsync(world.MemberWithoutEmployeeProfile())).Should().BeEmpty();
    }

    [Fact]
    public async Task Manager_sees_the_department_they_lead_and_themselves()
    {
        var world = await CreateWorldAsync();
        (await EmployeesSeenByAsync(world.ManagerOf(world.DepartmentA))).Should()
            .BeEquivalentTo([world.Analyst.Id, world.Unassigned.Id]);

        world.DepartmentA.ManagerEmployeeId = null;
        world.DepartmentB.ManagerEmployeeId = world.Analyst.Id;
        await _db.SaveChangesAsync();

        (await EmployeesSeenByAsync(world.ManagerOf(world.DepartmentB))).Should()
            .BeEquivalentTo([world.Analyst.Id, world.NoActiveSetEmployee.Id]);
    }

    [Fact]
    public async Task Owner_sees_the_whole_organization_only()
    {
        var world = await CreateWorldAsync();
        await CreateWorldAsync();

        (await EmployeesSeenByAsync(world.HrManager())).Should()
            .BeEquivalentTo([world.Analyst.Id, world.Unassigned.Id, world.NoActiveSetEmployee.Id]);
    }

    [Theory]
    [InlineData(Pending, Dismissed)]
    [InlineData(Dismissed, Pending)]
    public async Task Employee_cannot_decide_on_a_colleagues_recommendation(string from, string to)
    {
        var world = await CreateWorldAsync(from);

        await ShouldNotBeAllowedAsync(world.EmployeeSelf(world.Unassigned), world.Analyst, from, to);
    }

    [Theory]
    [InlineData(Pending, Dismissed)]
    [InlineData(Dismissed, Pending)]
    public async Task Member_without_an_employee_profile_cannot_decide_on_a_recommendation(string from, string to)
    {
        var world = await CreateWorldAsync(from);

        await ShouldNotBeAllowedAsync(world.MemberWithoutEmployeeProfile(), world.Analyst, from, to);
    }

    [Theory]
    [InlineData(Pending, Dismissed)]
    [InlineData(Dismissed, Pending)]
    public async Task Manager_cannot_decide_for_another_department(string from, string to)
    {
        var world = await CreateWorldAsync(from);

        await ShouldNotBeAllowedAsync(world.ManagerOf(world.DepartmentA), world.NoActiveSetEmployee, from, to);
    }

    [Theory]
    [InlineData(Pending, Dismissed)]
    [InlineData(Dismissed, Pending)]
    public async Task Callers_can_decide_inside_their_scope(string from, string to)
    {
        var world = await CreateWorldAsync(from);

        await DecideAsync(world.EmployeeSelf(world.Unassigned), world.Unassigned, to);
        await DecideAsync(world.ManagerOf(world.DepartmentA), world.Analyst, to);
        await DecideAsync(world.HrManager(), world.NoActiveSetEmployee, to);

        (await StatusOfAsync(world.Unassigned)).Should().Be(to);
        (await StatusOfAsync(world.Analyst)).Should().Be(to);
        (await StatusOfAsync(world.NoActiveSetEmployee)).Should().Be(to);
    }

    [Fact]
    public async Task Manager_who_belongs_to_a_department_they_do_not_lead_can_dismiss_their_own_recommendation()
    {
        var world = await CreateWorldAsync();
        world.DepartmentA.ManagerEmployeeId = null;
        world.DepartmentB.ManagerEmployeeId = world.Analyst.Id;
        await _db.SaveChangesAsync();

        await DecideAsync(world.ManagerOf(world.DepartmentB), world.Analyst, Dismissed);

        (await StatusOfAsync(world.Analyst)).Should().Be(Dismissed);
    }
}
