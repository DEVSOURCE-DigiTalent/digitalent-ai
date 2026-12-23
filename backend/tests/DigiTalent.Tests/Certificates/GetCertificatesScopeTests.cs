using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Certificates;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Tests.Intelligence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.Certificates;

/// <summary>
/// FE-06.6: GET /certificates only returns certificates of employees inside the caller's EmployeeScope.
/// An employee outside the scope gives an empty list, as in the other list APIs filtered by employeeId.
/// </summary>
[Trait("Category", "Unit")]
[Trait("Case", "FE-06.6")]
public sealed class GetCertificatesScopeTests : IDisposable
{
    private readonly AppDbContext _db = new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    public void Dispose() => _db.Dispose();

    /// <summary>One certificate each for: the head of department A, a member of A, a member of department B.</summary>
    private async Task<SkillGapTestWorld> CreateWorldAsync()
    {
        var world = await SkillGapTestWorld.CreateAsync(_db);
        _db.Certificates.AddRange(
            CertificateOf(world.Analyst), CertificateOf(world.Unassigned), CertificateOf(world.NoActiveSetEmployee));
        await _db.SaveChangesAsync();
        return world;
    }

    private static Certificate CertificateOf(Employee employee) => new()
    {
        EmployeeId = employee.Id,
        CertificateCode = $"CERT-{employee.EmployeeCode}",
        CourseTitleSnapshot = "An toàn thông tin",
        IssuedAt = DateTimeOffset.UtcNow,
        Status = Statuses.Certificate.Valid,
    };

    private async Task<List<Guid>> HoldersSeenByAsync(ICurrentUser user, Employee? requested = null)
    {
        var output = await new GetCertificatesUseCase(_db, user)
            .ExecuteAsync(new GetCertificatesInput { EmployeeId = requested?.Id });
        output.TotalItems.Should().Be(output.Items.Count);
        return output.Items.Select(c => c.EmployeeId).ToList();
    }

    [Fact]
    public async Task Employee_requesting_a_colleague_gets_no_certificates()
    {
        var world = await CreateWorldAsync();

        (await HoldersSeenByAsync(world.EmployeeSelf(world.Unassigned), world.Analyst)).Should().BeEmpty();
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Employee_sees_only_their_own_certificates(bool sendsOwnId)
    {
        var world = await CreateWorldAsync();
        var self = world.Unassigned;

        (await HoldersSeenByAsync(world.EmployeeSelf(self), sendsOwnId ? self : null)).Should().Equal(self.Id);
    }

    [Fact]
    public async Task Member_without_an_employee_profile_gets_no_certificates()
    {
        var world = await CreateWorldAsync();

        (await HoldersSeenByAsync(world.MemberWithoutEmployeeProfile())).Should().BeEmpty();
    }

    [Fact]
    public async Task Manager_sees_certificates_of_an_employee_in_the_department_they_lead()
    {
        var world = await CreateWorldAsync();

        (await HoldersSeenByAsync(world.ManagerOf(world.DepartmentA), world.Unassigned)).Should().Equal(world.Unassigned.Id);
    }

    [Fact]
    public async Task Manager_requesting_an_employee_of_another_department_gets_no_certificates()
    {
        var world = await CreateWorldAsync();

        (await HoldersSeenByAsync(world.ManagerOf(world.DepartmentA), world.NoActiveSetEmployee)).Should().BeEmpty();
    }

    [Fact]
    public async Task Manager_who_belongs_to_a_department_they_do_not_lead_still_sees_their_own_certificates()
    {
        var world = await CreateWorldAsync();
        world.DepartmentA.ManagerEmployeeId = null;
        world.DepartmentB.ManagerEmployeeId = world.Analyst.Id;
        await _db.SaveChangesAsync();

        (await HoldersSeenByAsync(world.ManagerOf(world.DepartmentB), world.Analyst)).Should().Equal(world.Analyst.Id);
    }

    [Fact]
    public async Task Owner_sees_the_whole_organization_and_can_filter_by_employee()
    {
        var world = await CreateWorldAsync();
        var otherOrganization = await CreateWorldAsync();

        (await HoldersSeenByAsync(world.HrManager())).Should()
            .BeEquivalentTo([world.Analyst.Id, world.Unassigned.Id, world.NoActiveSetEmployee.Id]);
        (await HoldersSeenByAsync(world.HrManager(), world.NoActiveSetEmployee)).Should().Equal(world.NoActiveSetEmployee.Id);
        (await HoldersSeenByAsync(world.HrManager(), otherOrganization.Analyst)).Should().BeEmpty();
    }
}
