using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.JobArchitecture.JobPositions;
using DigiTalent.Application.UseCases.Organization.Members;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Application.UseCases.TrialProgram;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Tests.Pulse;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Trial;

/// <summary>
/// IT-02 (trial path, POST /trial/participants): the trial owner invites the people who take the survey. Each valid row
/// becomes a member invitation whose e-mail carries the test deadline; a bad row is returned with its reason and does not
/// block the others. The e-mail sender is a test double. Development data on InMemory.
/// </summary>
[Trait("Category", "Unit")]
[Trait("Case", "IT-02")]
public class InviteTrialParticipantsTests
{
    [Fact]
    public async Task ExecuteAsync_ValidRow_InvitesTheEmployeeWithTheEmailTrimmedAndLowercased()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        await RegisterTrialAsync(world);
        var (invite, _) = await AsOwnerAsync(world);

        // Act
        var output = await invite.ExecuteAsync(Input(Row("  Lan.Nguyen@Example.TEST ")));

        // Assert
        output.Invited.Should().ContainSingle().Which.Email.Should().Be("lan.nguyen@example.test");
        (await world.Context.MemberInvitations.AnyAsync(i => i.Email == "lan.nguyen@example.test")).Should().BeTrue();
    }

    [Fact]
    public async Task ExecuteAsync_TestDeadlineGiven_SendsTheDeadlineInVietnamTimeInTheInvitationEmail()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        await RegisterTrialAsync(world);
        var (invite, sent) = await AsOwnerAsync(world);
        var input = Input(Row("lan@example.test"));
        input.TestDeadline = world.Clock.Now.AddDays(7);

        // Act
        await invite.ExecuteAsync(input);

        // Assert: 08:00 UTC on 21/10/2026 is 15:00 in Vietnam
        sent.Should().ContainSingle().Which.Note.Should().Be("Bài đánh giá năng lực dùng thử cần hoàn thành trước 15:00 ngày 21/10/2026.");
    }

    [Fact]
    public async Task ExecuteAsync_TestDeadlineGiven_StoresTheDeadlineOnTheTrial()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await RegisterTrialAsync(world);
        var (invite, _) = await AsOwnerAsync(world);
        var input = Input(Row("lan@example.test"));
        input.TestDeadline = world.Clock.Now.AddDays(7);

        // Act
        await invite.ExecuteAsync(input);

        // Assert
        (await world.Context.TrialWorkspaces.AsNoTracking().SingleAsync(t => t.Id == trial.Id))
            .TestDeadline.Should().Be(world.Clock.Now.AddDays(7));
    }

    [Fact]
    public async Task ExecuteAsync_NoTestDeadline_SendsTheSignInReminderInstead()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        await RegisterTrialAsync(world);
        var (invite, sent) = await AsOwnerAsync(world);

        // Act
        await invite.ExecuteAsync(Input(Row("lan@example.test")));

        // Assert
        sent.Should().ContainSingle().Which.Note.Should().Be("Sau khi kích hoạt, hãy đăng nhập để làm bài đánh giá năng lực dùng thử.");
    }

    [Theory]
    [InlineData(-60)]
    [InlineData(30)]
    [InlineData(60 * 24 * 60 + 1)]
    public async Task ExecuteAsync_DeadlineWithinHalfAnHourOrBeyondSixtyDays_ThrowsTrialDeadlineInvalid(int minutesFromNow)
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        await RegisterTrialAsync(world);
        var (invite, _) = await AsOwnerAsync(world);
        var input = Input(Row("lan@example.test"));
        input.TestDeadline = world.Clock.Now.AddMinutes(minutesFromNow);

        // Act
        var act = () => invite.ExecuteAsync(input);

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "TRIAL_DEADLINE_INVALID");
    }

    [Fact]
    public async Task ExecuteAsync_ReportAlreadyPublished_ThrowsTrialReported()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        await RegisterTrialAsync(world, reportPublished: true);
        var (invite, _) = await AsOwnerAsync(world);

        // Act
        var act = () => invite.ExecuteAsync(Input(Row("lan@example.test")));

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "TRIAL_REPORTED");
    }

    [Fact]
    public async Task ExecuteAsync_CompanyNotRegisteredForTheTrial_ThrowsNotFound()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var (invite, _) = await AsOwnerAsync(world);

        // Act
        var act = () => invite.ExecuteAsync(Input(Row("lan@example.test")));

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Theory]
    [InlineData("", "Kế toán", "EMPLOYEE", "Thiếu phòng ban hoặc vị trí.")]
    [InlineData("OPS", "   ", "EMPLOYEE", "Thiếu phòng ban hoặc vị trí.")]
    [InlineData("OPS", "Kế toán", "OWNER", "Vai trò phải là Nhân viên hoặc Trưởng phòng.")]
    [InlineData("OPS", "Lập trình viên", "EMPLOYEE", StandardPositions.NotStandard)]
    public async Task ExecuteAsync_RowThatCannotBeInvited_IsRejectedWithItsReasonWithoutBlockingTheValidRow(
        string department, string position, string role, string reason)
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        await RegisterTrialAsync(world);
        var (invite, _) = await AsOwnerAsync(world);
        var bad = Row("bad@example.test", department, position, role);

        // Act
        var output = await invite.ExecuteAsync(Input(Row("lan@example.test"), bad));

        // Assert
        output.Invited.Select(i => i.Email).Should().Equal("lan@example.test");
        output.Rejected.Should().ContainSingle().Which.Should().BeEquivalentTo(new TrialRejectedDto { Email = "bad@example.test", Reason = reason });
    }

    [Fact]
    public async Task ExecuteAsync_DepartmentNameOverTheLimit_IsRejectedAsTooLong()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        await RegisterTrialAsync(world);
        var (invite, _) = await AsOwnerAsync(world);
        var longName = new string('P', TrialOrgStructure.MaxNameLength + 1);

        // Act
        var output = await invite.ExecuteAsync(Input(Row("bad@example.test", department: longName)));

        // Assert
        output.Rejected.Should().ContainSingle().Which.Reason.Should().Be("Tên phòng ban hoặc vị trí quá dài.");
    }

    [Fact]
    public async Task ExecuteAsync_EveryRowRejected_SendsNoInvitation()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        await RegisterTrialAsync(world);
        var (invite, sent) = await AsOwnerAsync(world);

        // Act
        await invite.ExecuteAsync(Input(Row("bad@example.test", department: ""), Row("worse@example.test", role: "OWNER")));

        // Assert
        sent.Should().BeEmpty();
        (await world.Context.MemberInvitations.AnyAsync(i => i.Email.EndsWith("@example.test"))).Should().BeFalse();
    }

    private static InviteTrialParticipantsUseCaseInput Input(params TrialParticipantRow[] rows) => new() { Rows = rows.ToList() };

    /// <summary>An employee of OPS (headed by manager@) as Accountant, one of the 5 standard positions.</summary>
    private static TrialParticipantRow Row(string email, string department = "OPS", string position = "Kế toán", string role = "EMPLOYEE") => new()
    {
        FullName = "Nguyễn Thị Lan",
        Email = email,
        Department = department,
        Position = position,
        Role = role,
    };

    /// <summary>The demo company registered for the trial (the workspace is created only by the trial sign-up).</summary>
    private static async Task<TrialWorkspace> RegisterTrialAsync(PulseTestWorld world, bool reportPublished = false)
    {
        var owner = await world.UserAsync(PulseTestWorld.OwnerEmail);
        var trial = new TrialWorkspace
        {
            OrganizationId = owner.OrganizationId!.Value,
            OwnerUserId = owner.Id,
            StartedAt = world.Clock.Now,
            EndsAt = world.Clock.Now.AddDays(60),
            ReportPublishedAt = reportPublished ? world.Clock.Now.AddDays(-1) : null,
        };
        world.Context.TrialWorkspaces.Add(trial);
        await world.Context.SaveChangesAsync();
        world.Context.ChangeTracker.Clear();
        return trial;
    }

    /// <summary>The use case as DI builds it for owner@, with the real member invitation and a sender that keeps each e-mail.</summary>
    private static async Task<(InviteTrialParticipantsUseCase Invite, List<InvitationMessage> Sent)> AsOwnerAsync(PulseTestWorld world)
    {
        var owner = await world.UserAsync(PulseTestWorld.OwnerEmail);
        var employee = await world.EmployeeAsync(PulseTestWorld.OwnerEmail);
        var current = new Mock<ICurrentUser>();
        current.Setup(c => c.GetRequiredOrganizationId()).Returns(owner.OrganizationId!.Value);
        current.Setup(c => c.OrganizationId).Returns(owner.OrganizationId);
        current.Setup(c => c.UserId).Returns(owner.Id);
        current.Setup(c => c.EmployeeId).Returns(employee.Id);
        current.Setup(c => c.IsAuthenticated).Returns(true);
        current.Setup(c => c.IsAdmin).Returns(true);
        current.Setup(c => c.Roles).Returns(new List<string> { Roles.Owner });

        var sent = new List<InvitationMessage>();
        var sender = new Mock<IInvitationSender>();
        sender.Setup(s => s.SendAsync(It.IsAny<InvitationMessage>(), It.IsAny<CancellationToken>()))
            .Callback<InvitationMessage, CancellationToken>((message, _) => sent.Add(message))
            .ReturnsAsync("https://app.test/invitations/token");

        var context = world.Context;
        var paper = new TrialAssessmentPaper(context, new PulseCatalogReader(context), new PulseModuleReader(context));
        var reader = new TrialProgramReader(context, current.Object, paper, world.Clock);
        var members = new InviteMembersUseCase(context, current.Object, new PermissionService(context), sender.Object,
            Mock.Of<IAuditService>(), new MemberDirectory(context));
        return (new InviteTrialParticipantsUseCase(reader, members), sent);
    }
}
