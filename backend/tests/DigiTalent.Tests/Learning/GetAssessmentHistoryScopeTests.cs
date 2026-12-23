using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Assessments;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Tests.Intelligence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.Learning;

/// <summary>
/// GET /assessments only returns attempts of employees inside the caller's EmployeeScope.
/// An employee outside the scope gives an empty list, as in the other list APIs filtered by employeeId.
/// </summary>
[Trait("Category", "Unit")]
public sealed class GetAssessmentHistoryScopeTests : IDisposable
{
    private readonly AppDbContext _db = new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    public void Dispose() => _db.Dispose();

    /// <summary>One attempt each for: the head of department A, a member of A, a member of department B.</summary>
    private async Task<SkillGapTestWorld> CreateWorldAsync()
    {
        var world = await SkillGapTestWorld.CreateAsync(_db);
        var course = new Course { OrganizationId = world.Organization.Id, Code = "SEC", Title = "An toàn thông tin" };
        var assessment = new Assessment { CourseId = course.Id, Code = "SEC-F", Title = "Bài cuối khóa" };
        _db.AddRange(course, assessment);
        foreach (var employee in new[] { world.Analyst, world.Unassigned, world.NoActiveSetEmployee })
        {
            var enrollment = new Enrollment { EmployeeId = employee.Id, CourseId = course.Id };
            _db.AddRange(enrollment, new AssessmentAttempt
            {
                AssessmentId = assessment.Id,
                EnrollmentId = enrollment.Id,
                StartedAt = DateTimeOffset.UtcNow.AddMinutes(-10),
                SubmittedAt = DateTimeOffset.UtcNow,
                Score = 80m,
                Passed = true,
            });
        }

        await _db.SaveChangesAsync();
        return world;
    }

    private async Task<List<Guid>> EmployeesSeenByAsync(ICurrentUser user, Employee? requested = null)
    {
        var output = await new GetAssessmentHistoryUseCase(_db, user)
            .ExecuteAsync(new GetAssessmentHistoryInput { EmployeeId = requested?.Id });
        output.TotalItems.Should().Be(output.Items.Count);
        return output.Items.Select(a => a.EmployeeId).ToList();
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Employee_sees_only_their_own_attempts(bool sendsOwnId)
    {
        var world = await CreateWorldAsync();
        var self = world.Unassigned;

        (await EmployeesSeenByAsync(world.EmployeeSelf(self), sendsOwnId ? self : null)).Should().Equal(self.Id);
    }

    [Fact]
    public async Task Employee_requesting_a_colleague_gets_no_attempts()
    {
        var world = await CreateWorldAsync();

        (await EmployeesSeenByAsync(world.EmployeeSelf(world.Unassigned), world.Analyst)).Should().BeEmpty();
    }

    [Fact]
    public async Task Member_without_an_employee_profile_gets_no_attempts()
    {
        var world = await CreateWorldAsync();

        (await EmployeesSeenByAsync(world.MemberWithoutEmployeeProfile())).Should().BeEmpty();
    }

    [Fact]
    public async Task Manager_sees_attempts_of_the_department_they_lead()
    {
        var world = await CreateWorldAsync();

        (await EmployeesSeenByAsync(world.ManagerOf(world.DepartmentA))).Should()
            .BeEquivalentTo([world.Analyst.Id, world.Unassigned.Id]);
    }

    [Fact]
    public async Task Manager_requesting_an_employee_of_another_department_gets_no_attempts()
    {
        var world = await CreateWorldAsync();

        (await EmployeesSeenByAsync(world.ManagerOf(world.DepartmentA), world.NoActiveSetEmployee)).Should().BeEmpty();
    }

    [Fact]
    public async Task Manager_who_belongs_to_a_department_they_do_not_lead_still_sees_their_own_attempts()
    {
        var world = await CreateWorldAsync();
        world.DepartmentA.ManagerEmployeeId = null;
        world.DepartmentB.ManagerEmployeeId = world.Analyst.Id;
        await _db.SaveChangesAsync();

        (await EmployeesSeenByAsync(world.ManagerOf(world.DepartmentB))).Should()
            .BeEquivalentTo([world.Analyst.Id, world.NoActiveSetEmployee.Id]);
    }

    [Fact]
    public async Task Owner_sees_the_whole_organization_and_can_filter_by_employee()
    {
        var world = await CreateWorldAsync();
        var otherOrganization = await CreateWorldAsync();

        (await EmployeesSeenByAsync(world.HrManager())).Should()
            .BeEquivalentTo([world.Analyst.Id, world.Unassigned.Id, world.NoActiveSetEmployee.Id]);
        (await EmployeesSeenByAsync(world.HrManager(), world.NoActiveSetEmployee)).Should().Equal(world.NoActiveSetEmployee.Id);
        (await EmployeesSeenByAsync(world.HrManager(), otherOrganization.Analyst)).Should().BeEmpty();
    }
}
