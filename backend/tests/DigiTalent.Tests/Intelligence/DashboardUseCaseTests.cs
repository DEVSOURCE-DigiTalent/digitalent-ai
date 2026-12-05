using System.Text.Json;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Intelligence.SkillGap.Common;
using DigiTalent.Application.UseCases.Reports;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.Intelligence;

/// <summary>
/// FE-08.1 (GET /intelligence/dashboard): KPIs, domain averages and people at risk, read from the latest skill gap run
/// of each employee the caller may see; nothing of another organization is counted.
/// </summary>
[Trait("Category", "Unit")]
[Trait("Case", "FE-08.1")]
public class DashboardUseCaseTests : IDisposable
{
    private readonly AppDbContext _db = new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    public void Dispose() => _db.Dispose();

    [Fact]
    public async Task ExecuteAsync_Owner_CountsTheActiveEmployeesOfTheOrganizationOnly()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);
        await SkillGapTestWorld.CreateAsync(_db);

        // Act
        var dashboard = await RunAsync(world.HrManager());

        // Assert: analyst, newcomer, clerk and analyst B; the inactive employee and the other organization are left out
        dashboard.Kpis.Employees.Should().Be(4);
    }

    [Fact]
    public async Task ExecuteAsync_TwoRunsForOneEmployee_UsesOnlyTheLatestRun()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);
        AddRun(world, world.Analyst, daysAgo: 10, high: 0, coverage: 90m);
        AddRun(world, world.Analyst, daysAgo: 1, high: 2, coverage: 40m);
        AddRun(world, world.AnalystInDepartmentB, daysAgo: 1, high: 0, coverage: 80m);
        await _db.SaveChangesAsync();

        // Act
        var dashboard = await RunAsync(world.HrManager());

        // Assert
        dashboard.Kpis.AverageCoverage.Should().Be(60.0m);
        dashboard.Kpis.EmployeesWithHigh.Should().Be(1);
    }

    [Fact]
    public async Task ExecuteAsync_EmployeeWithHighGaps_IsListedAtRiskWithTheDepartmentName()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);
        AddRun(world, world.Analyst, daysAgo: 1, high: 2, coverage: 40.04m);
        AddRun(world, world.AnalystInDepartmentB, daysAgo: 1, high: 0, coverage: 80m);
        await _db.SaveChangesAsync();

        // Act
        var dashboard = await RunAsync(world.HrManager());

        // Assert
        dashboard.AtRisk.Should().ContainSingle().Which.Should().BeEquivalentTo(new AtRiskEmployee
        {
            EmployeeId = world.Analyst.Id.ToString(),
            Name = world.Analyst.FullName,
            DepartmentName = "Analytics",
            HighCount = 2,
            CoveragePercent = 40.0m,
        });
    }

    [Fact]
    public async Task ExecuteAsync_AtRiskEmployees_AreOrderedByHighGapsThenLowestCoverage()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);
        AddRun(world, world.Analyst, daysAgo: 1, high: 1, coverage: 70m);
        AddRun(world, world.AnalystInDepartmentB, daysAgo: 1, high: 3, coverage: 50m);
        AddRun(world, world.Unassigned, daysAgo: 1, high: 1, coverage: 20m);
        await _db.SaveChangesAsync();

        // Act
        var dashboard = await RunAsync(world.HrManager());

        // Assert
        dashboard.AtRisk.Select(a => a.EmployeeId).Should().Equal(
            world.AnalystInDepartmentB.Id.ToString(), world.Unassigned.Id.ToString(), world.Analyst.Id.ToString());
    }

    [Fact]
    public async Task ExecuteAsync_LatestRunItems_AreAveragedPerDomainWithTheCurrentLevelCappedAtTheRequiredOne()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);
        AddRun(world, world.Analyst, daysAgo: 10, high: 0, coverage: 100m, ("DATA_LITERACY", 5, 5));
        AddRun(world, world.Analyst, daysAgo: 1, high: 1, coverage: 50m, ("DATA_LITERACY", 3, 1), ("PROBLEM_SOLVING", 1, 3));
        await _db.SaveChangesAsync();

        // Act
        var dashboard = await RunAsync(world.HrManager());

        // Assert
        var domain = dashboard.Domains.Should().ContainSingle().Subject;
        domain.Name.Should().Be("Digital core");
        domain.AverageRequired.Should().Be(2m);
        domain.AverageCurrent.Should().Be(1m);
    }

    [Fact]
    public async Task ExecuteAsync_NoRunsAndNoAssignments_ReturnsZeroKpisAndTheDomainWithoutAverages()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);

        // Act
        var dashboard = await RunAsync(world.HrManager());

        // Assert
        dashboard.Kpis.Should().BeEquivalentTo(new DashboardKpis { Employees = 4 });
        dashboard.Domains.Should().ContainSingle().Which.AverageRequired.Should().Be(0m);
        dashboard.AtRisk.Should().BeEmpty();
    }

    [Fact]
    public async Task ExecuteAsync_ActiveAssignments_GiveTheCompletionRateAndTheOverdueCount()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);
        var course = AddCourse(world.Organization.Id);
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        AddAssignment(course, world.Analyst, today.AddDays(-3), enrollment: Statuses.Enrollment.Completed);
        AddAssignment(course, world.AnalystInDepartmentB, today.AddDays(-1), enrollment: Statuses.Enrollment.InProgress);
        AddAssignment(course, world.Unassigned, today.AddDays(7));
        AddAssignment(course, world.NoActiveSetEmployee, today.AddDays(-5), status: "CANCELLED");
        await _db.SaveChangesAsync();

        // Act
        var dashboard = await RunAsync(world.HrManager());

        // Assert: 1 of 3 active assignments completed; the completed one is late but not overdue
        dashboard.Kpis.CompletionRate.Should().Be(33.3m);
        dashboard.Kpis.OverdueAssignments.Should().Be(1);
    }

    [Fact]
    public async Task ExecuteAsync_AssignmentsOfAnotherOrganizationsCourse_AreNotCounted()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);
        var other = await SkillGapTestWorld.CreateAsync(_db);
        var foreignCourse = AddCourse(other.Organization.Id);
        AddAssignment(foreignCourse, other.Analyst, DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-2));
        await _db.SaveChangesAsync();

        // Act
        var dashboard = await RunAsync(world.HrManager());

        // Assert
        dashboard.Kpis.OverdueAssignments.Should().Be(0);
        dashboard.Kpis.CompletionRate.Should().Be(0m);
    }

    [Fact]
    public async Task ExecuteAsync_DepartmentManager_SeesOnlyThePeopleAndAssignmentsOfTheirDepartment()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);
        AddRun(world, world.Analyst, daysAgo: 1, high: 1, coverage: 40m);
        AddRun(world, world.AnalystInDepartmentB, daysAgo: 1, high: 2, coverage: 30m);
        var course = AddCourse(world.Organization.Id);
        var yesterday = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-1);
        AddAssignment(course, world.Analyst, yesterday);
        AddAssignment(course, world.AnalystInDepartmentB, yesterday);
        await _db.SaveChangesAsync();

        // Act
        var dashboard = await RunAsync(world.ManagerOf(world.DepartmentA));

        // Assert
        dashboard.Kpis.Employees.Should().Be(2);
        dashboard.Kpis.OverdueAssignments.Should().Be(1);
        dashboard.Kpis.AverageCoverage.Should().Be(40m);
        dashboard.AtRisk.Select(a => a.EmployeeId).Should().Equal(world.Analyst.Id.ToString());
    }

    [Fact]
    public async Task ExecuteAsync_PendingRecommendations_CountsOnlyThePendingOnesOfTheOrganization()
    {
        // Arrange
        var world = await SkillGapTestWorld.CreateAsync(_db);
        var other = await SkillGapTestWorld.CreateAsync(_db);
        AddRecommendation(world.Organization.Id, "PENDING");
        AddRecommendation(world.Organization.Id, "PENDING");
        AddRecommendation(world.Organization.Id, "APPROVED");
        AddRecommendation(other.Organization.Id, "PENDING");
        await _db.SaveChangesAsync();

        // Act
        var dashboard = await RunAsync(world.HrManager());

        // Assert
        dashboard.Kpis.PendingRecommendations.Should().Be(2);
    }

    private Task<DashboardDto> RunAsync(ICurrentUser caller) =>
        new GetDashboardUseCase(_db, caller, new LatestSkillGapRuns(_db)).ExecuteAsync(new GetDashboardInput());

    private void AddRun(SkillGapTestWorld world, Employee employee, int daysAgo, int high, decimal coverage,
        params (string Competency, short Required, short? Current)[] items)
    {
        var snapshot = JsonSerializer.Serialize(new
        {
            jobPositionId = world.DataAnalyst.Id, requirementSetVersionNo = 1, totalRequired = 5, totalMet = 5 - high, totalGap = high,
            highCount = high, mediumCount = 0, lowCount = 0, coveragePercent = coverage,
        });
        var run = new SkillGapRun
        {
            EmployeeId = employee.Id,
            RequirementSetId = world.ActiveSet.Id,
            GeneratedAt = DateTimeOffset.UtcNow.AddDays(-daysAgo),
            GeneratedBy = "TEST",
            GapCount = high,
            CalculationVersion = "test",
            SummarySnapshot = snapshot,
        };
        _db.SkillGapRuns.Add(run);
        _db.SkillGapItems.AddRange(items.Select(i => new SkillGapItem
        {
            SkillGapRunId = run.Id,
            CompetencyId = world.Competencies[i.Competency].Id,
            RequiredLevel = i.Required,
            CurrentLevel = i.Current,
            GapSteps = (short)Math.Max(0, i.Required - (i.Current ?? 0)),
        }));
    }

    private Course AddCourse(Guid organizationId)
    {
        var course = new Course { OrganizationId = organizationId, Code = $"C-{Guid.NewGuid():N}"[..10], Title = "Course", Status = Statuses.Course.Published, VersionNo = 1 };
        _db.Courses.Add(course);
        return course;
    }

    private void AddAssignment(Course course, Employee employee, DateOnly due, string status = "ACTIVE", string? enrollment = null)
    {
        var assignment = new CourseAssignment
        {
            CourseId = course.Id, EmployeeId = employee.Id, AssignmentSource = "MANUAL", AssignedByUserId = Guid.NewGuid(),
            AssignedAt = DateTimeOffset.UtcNow, DueDate = due, Status = status,
        };
        _db.CourseAssignments.Add(assignment);
        if (enrollment != null)
        {
            _db.Enrollments.Add(new Enrollment { CourseAssignmentId = assignment.Id, CourseId = course.Id, EmployeeId = employee.Id, Status = enrollment });
        }
    }

    private void AddRecommendation(Guid organizationId, string status) =>
        _db.RecommendationReviews.Add(new RecommendationReview
        {
            OrganizationId = organizationId, EmployeeId = Guid.NewGuid(), CourseId = Guid.NewGuid(), SkillGapRunId = Guid.NewGuid(),
            Explanation = "test", Status = status,
        });
}
