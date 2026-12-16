using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Application.UseCases.TrialProgram;
using DigiTalent.Domain.Constants;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.Pulse;

/// <summary>Canonical v3.17: a proctored exam only starts after the employee agreed to be recorded (CONSENT_REQUIRED).</summary>
[Trait("Category", "Unit")]
public class ProctoringConsentTests
{
    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("2020-01-v0")]
    public async Task Start_WithoutCurrentConsentVersion_Throws400_AndCreatesNoSession(string version)
    {
        using var world = await PulseTestWorld.CreateAsync();
        var employee = await world.AsAsync(PulseTestWorld.EmployeeEmail);
        var course = await world.PassEntryTestAsync(employee, "M3-F");
        world.Context.ChangeTracker.Clear();

        var start = () => employee.StartProctoring.ExecuteAsync(new StartPulseProctoringUseCaseInput
        {
            CourseId = course.CourseId, Kind = Statuses.ProctoringKind.Final, ConsentVersion = version,
        });

        (await start.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be(PulseProctoring.ConsentRequired);
        (await world.Context.ProctoringSessions.CountAsync()).Should().Be(0);
    }

    [Fact]
    public async Task Start_WithConsent_StoresTimeAndVersion()
    {
        using var world = await PulseTestWorld.CreateAsync();
        var employee = await world.AsAsync(PulseTestWorld.EmployeeEmail);
        var course = await world.PassEntryTestAsync(employee, "M3-F");
        world.Context.ChangeTracker.Clear();

        var started = await employee.StartProctoring.ExecuteAsync(new StartPulseProctoringUseCaseInput
        {
            CourseId = course.CourseId, Kind = Statuses.ProctoringKind.Final, ConsentVersion = ProctoringConsent.CurrentVersion,
        });

        world.Context.ChangeTracker.Clear();
        var session = await world.Context.ProctoringSessions.AsNoTracking().SingleAsync(s => s.Id == started.SessionId);
        session.ConsentVersion.Should().Be(ProctoringConsent.CurrentVersion);
        session.ConsentAt.Should().Be(session.StartedAt);
    }
}
