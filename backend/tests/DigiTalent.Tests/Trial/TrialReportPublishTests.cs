using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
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
/// IT-08: the mentor assigned to a trial company grades each survey (domain levels + the three essays) and publishes the
/// competency report once every submitted survey is graded; the owner may publish their own. Development data on InMemory.
/// </summary>
[Trait("Category", "Unit")]
[Trait("Case", "IT-08")]
public class TrialReportPublishTests
{
    private const string MentorEmail = "mentor@digitalent.ai";

    [Fact]
    public async Task Review_EveryDomainGivenALevel_StoresTheMentorLevelOfEachDomain()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        var assessment = await SubmittedAssessmentAsync(world, trial.OrganizationId);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        await mentor.Review.ExecuteAsync(ReviewInput(trial.OrganizationId, assessment, levels: new short[] { 2, 0 }));

        // Assert
        var domains = await world.Context.TrialAssessmentDomains.AsNoTracking()
            .Where(d => d.TrialAssessmentId == assessment.Id).ToDictionaryAsync(d => d.CategoryId, d => d.MentorLevel);
        domains.Should().Equal(new Dictionary<Guid, short?> { [assessment.Categories[0]] = 2, [assessment.Categories[1]] = 0 });
    }

    [Fact]
    public async Task Review_ScoresAndNoteGiven_StoresTheScoresTheTrimmedNoteAndTheReviewer()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        var assessment = await SubmittedAssessmentAsync(world, trial.OrganizationId);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);
        var input = ReviewInput(trial.OrganizationId, assessment, scores: new[] { 8, 5, 3 }, note: "  Lập luận tốt, thiếu dẫn chứng.  ");

        // Act
        await mentor.Review.ExecuteAsync(input);

        // Assert
        var saved = await world.Context.TrialAssessments.AsNoTracking().SingleAsync(a => a.Id == assessment.Id);
        saved.Should().BeEquivalentTo(new
        {
            EssayBasicScore = (short?)8,
            EssayIntermediateScore = (short?)5,
            EssayAdvancedScore = (short?)3,
            ReviewNote = "Lập luận tốt, thiếu dẫn chứng.",
            ReviewedByUserId = (Guid?)mentor.UserId,
            ReviewedAt = (DateTimeOffset?)world.Clock.Now,
        });
    }

    [Fact]
    public async Task Review_TrialAssignedToAnotherMentor_ThrowsNotFound()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world, mentorUserId: Guid.NewGuid());
        var assessment = await SubmittedAssessmentAsync(world, trial.OrganizationId);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        var act = () => mentor.Review.ExecuteAsync(ReviewInput(trial.OrganizationId, assessment));

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task Review_AssessmentOfAnotherOrganization_ThrowsNotFound()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        await SubmittedAssessmentAsync(world, trial.OrganizationId);
        var foreign = await SubmittedAssessmentAsync(world, Guid.NewGuid());
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        var act = () => mentor.Review.ExecuteAsync(ReviewInput(trial.OrganizationId, foreign));

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task Review_DomainLeftWithoutALevel_ThrowsTrialLevelsIncomplete()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        var assessment = await SubmittedAssessmentAsync(world, trial.OrganizationId);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);
        var input = ReviewInput(trial.OrganizationId, assessment);
        input.Levels.RemoveAt(1);

        // Act
        var act = () => mentor.Review.ExecuteAsync(input);

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "TRIAL_LEVELS_INCOMPLETE");
    }

    [Fact]
    public async Task Review_LevelForADomainNotInTheAssessment_ThrowsTrialLevelsIncomplete()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        var assessment = await SubmittedAssessmentAsync(world, trial.OrganizationId);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);
        var input = ReviewInput(trial.OrganizationId, assessment);
        input.Levels.Add(new TrialDomainLevelInput { CategoryId = Guid.NewGuid(), Level = 1 });

        // Act
        var act = () => mentor.Review.ExecuteAsync(input);

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "TRIAL_LEVELS_INCOMPLETE");
    }

    [Theory]
    [InlineData(new[] { 6, 6 })]
    [InlineData(new[] { 6, 6, 11 })]
    [InlineData(new[] { -1, 6, 6 })]
    public async Task Review_EssayScoresMissingOrOutOfRange_ThrowsTrialEssayScoresIncomplete(int[] scores)
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        var assessment = await SubmittedAssessmentAsync(world, trial.OrganizationId);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        var act = () => mentor.Review.ExecuteAsync(ReviewInput(trial.OrganizationId, assessment, scores: scores));

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "TRIAL_ESSAY_SCORES_INCOMPLETE");
    }

    [Fact]
    public async Task Review_AfterTheReportWasPublished_ThrowsTrialReported()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world, publishedAt: new DateTimeOffset(2026, 10, 13, 8, 0, 0, TimeSpan.Zero));
        var assessment = await SubmittedAssessmentAsync(world, trial.OrganizationId, reviewed: true);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        var act = () => mentor.Review.ExecuteAsync(ReviewInput(trial.OrganizationId, assessment));

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "TRIAL_REPORTED");
    }

    [Fact]
    public async Task Publish_EveryAssessmentReviewed_SetsThePublicationTimeAndBumpsTheRevision()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        await SubmittedAssessmentAsync(world, trial.OrganizationId, reviewed: true);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        var output = await mentor.Publish.ExecuteAsync(new PublishTrialReportUseCaseInput { OrganizationId = trial.OrganizationId });

        // Assert
        var saved = await world.Context.TrialWorkspaces.AsNoTracking().SingleAsync(t => t.Id == trial.Id);
        saved.ReportPublishedAt.Should().Be(world.Clock.Now);
        saved.Revision.Should().Be(trial.Revision + 1);
        output.Assessed.Should().Be(1);
    }

    [Fact]
    public async Task Publish_EveryAssessmentReviewed_NotifiesTheOwnerAndEachParticipant()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        await SubmittedAssessmentAsync(world, trial.OrganizationId, reviewed: true);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);
        var owner = await world.UserAsync(PulseTestWorld.OwnerEmail);
        var employee = await world.UserAsync(PulseTestWorld.EmployeeEmail);
        var manager = await world.UserAsync(PulseTestWorld.ManagerEmail);

        // Act
        await mentor.Publish.ExecuteAsync(new PublishTrialReportUseCaseInput { OrganizationId = trial.OrganizationId });

        // Assert
        var sent = await world.Context.Notifications.AsNoTracking()
            .Where(n => n.Type == TrialProgramRules.NotificationReported)
            .Select(n => new { n.RecipientUserId, n.Title })
            .ToListAsync();
        sent.Should().Contain(new[]
        {
            new { RecipientUserId = owner.Id, Title = "Đã có bảng năng lực" },
            new { RecipientUserId = employee.Id, Title = "Đã có kết quả đánh giá" },
            new { RecipientUserId = manager.Id, Title = "Đã có kết quả đánh giá" },
        });
        sent.Should().ContainSingle(n => n.RecipientUserId == owner.Id, "the owner is told once, not as a participant too");
    }

    [Fact]
    public async Task Publish_NoAssessmentSubmitted_ThrowsTrialReportNotReady()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        var act = () => mentor.Publish.ExecuteAsync(new PublishTrialReportUseCaseInput { OrganizationId = trial.OrganizationId });

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "TRIAL_REPORT_NOT_READY");
    }

    [Fact]
    public async Task Publish_OneAssessmentNotReviewed_ThrowsTrialReportNotReady()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        await SubmittedAssessmentAsync(world, trial.OrganizationId, reviewed: true);
        await SubmittedAssessmentAsync(world, trial.OrganizationId, email: PulseTestWorld.ManagerEmail);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        var act = () => mentor.Publish.ExecuteAsync(new PublishTrialReportUseCaseInput { OrganizationId = trial.OrganizationId });

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "TRIAL_REPORT_NOT_READY");
    }

    [Fact]
    public async Task Publish_ReportAlreadyPublished_ThrowsConflict()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world, publishedAt: new DateTimeOffset(2026, 10, 13, 8, 0, 0, TimeSpan.Zero));
        await SubmittedAssessmentAsync(world, trial.OrganizationId, reviewed: true);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        var act = () => mentor.Publish.ExecuteAsync(new PublishTrialReportUseCaseInput { OrganizationId = trial.OrganizationId });

        // Assert
        await act.Should().ThrowAsync<ConflictException>();
    }

    [Fact]
    public async Task Publish_TrialAssignedToAnotherMentor_ThrowsNotFound()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world, mentorUserId: Guid.NewGuid());
        await SubmittedAssessmentAsync(world, trial.OrganizationId, reviewed: true);
        var mentor = await AsAsync(world, MentorEmail, Roles.Mentor);

        // Act
        var act = () => mentor.Publish.ExecuteAsync(new PublishTrialReportUseCaseInput { OrganizationId = trial.OrganizationId });

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task Publish_OwnerWithoutAnOrganizationId_PublishesTheirOwnTrial()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var trial = await AssignedTrialAsync(world);
        await SubmittedAssessmentAsync(world, trial.OrganizationId, reviewed: true);
        var owner = await AsAsync(world, PulseTestWorld.OwnerEmail, Roles.Owner);

        // Act
        await owner.Publish.ExecuteAsync(new PublishTrialReportUseCaseInput { OrganizationId = Guid.Empty });

        // Assert
        var saved = await world.Context.TrialWorkspaces.AsNoTracking().SingleAsync(t => t.Id == trial.Id);
        saved.ReportPublishedAt.Should().Be(world.Clock.Now);
    }

    private sealed record Caller(Guid UserId, ReviewTrialAssessmentUseCase Review, PublishTrialReportUseCase Publish);

    private sealed record SeededAssessment(Guid Id, IReadOnlyList<Guid> Categories);

    /// <summary>The demo company registered for the trial, its survey requested and <c>mentor@</c> (or another mentor) assigned.</summary>
    private static async Task<TrialWorkspace> AssignedTrialAsync(PulseTestWorld world, Guid? mentorUserId = null, DateTimeOffset? publishedAt = null)
    {
        var owner = await world.UserAsync(PulseTestWorld.OwnerEmail);
        var mentor = await world.UserAsync(MentorEmail);
        var trial = new TrialWorkspace
        {
            OrganizationId = owner.OrganizationId!.Value,
            OwnerUserId = owner.Id,
            StartedAt = world.Clock.Now.AddDays(-7),
            EndsAt = world.Clock.Now.AddDays(53),
            RequestedAt = world.Clock.Now.AddDays(-6),
            MentorUserId = mentorUserId ?? mentor.Id,
            MentorAssignedAt = world.Clock.Now.AddDays(-5),
            ReportPublishedAt = publishedAt,
            Revision = 4,
        };
        world.Context.TrialWorkspaces.Add(trial);
        await world.Context.SaveChangesAsync();
        world.Context.ChangeTracker.Clear();
        return trial;
    }

    /// <summary>A survey submitted by <paramref name="email"/> with results in the first two domains of the company.</summary>
    private static async Task<SeededAssessment> SubmittedAssessmentAsync(
        PulseTestWorld world, Guid organizationId, bool reviewed = false, string email = PulseTestWorld.EmployeeEmail)
    {
        var employee = await world.EmployeeAsync(email);
        var reader = Reader(world, Mock.Of<ICurrentUser>());
        var categories = (await reader.LoadDomainsAsync(employee.OrganizationId)).Take(2).Select(d => d.CategoryId).ToList();
        var assessment = new TrialAssessment
        {
            OrganizationId = organizationId,
            EmployeeId = employee.Id,
            ProctoringSessionId = Guid.NewGuid(),
            EssayBasic = "Bài tự luận Cơ bản",
            EssayIntermediate = "Bài tự luận Trung cấp",
            EssayAdvanced = "Bài tự luận Nâng cao",
            ChoiceScore = 40,
            ChoiceTotal = 90,
            SubmittedAt = world.Clock.Now.AddDays(-2),
            ReviewedAt = reviewed ? world.Clock.Now.AddDays(-1) : null,
        };
        world.Context.TrialAssessments.Add(assessment);
        world.Context.TrialAssessmentDomains.AddRange(categories.Select(category => new TrialAssessmentDomain
        {
            TrialAssessmentId = assessment.Id,
            CategoryId = category,
            BasicCorrect = 4, BasicTotal = 5,
            IntermediateCorrect = 2, IntermediateTotal = 5,
            AdvancedCorrect = 0, AdvancedTotal = 5,
            SuggestedLevel = 1,
        }));
        await world.Context.SaveChangesAsync();
        world.Context.ChangeTracker.Clear();
        return new SeededAssessment(assessment.Id, categories);
    }

    private static ReviewTrialAssessmentUseCaseInput ReviewInput(
        Guid organizationId, SeededAssessment assessment, short[]? levels = null, int[]? scores = null, string? note = null) => new()
    {
        OrganizationId = organizationId,
        AssessmentId = assessment.Id,
        Levels = assessment.Categories
            .Select((category, index) => new TrialDomainLevelInput { CategoryId = category, Level = levels?[index] ?? 1 })
            .ToList(),
        EssayScores = (scores ?? new[] { 7, 6, 4 }).ToList(),
        Note = note,
    };

    private static async Task<Caller> AsAsync(PulseTestWorld world, string email, string role)
    {
        var user = await world.UserAsync(email);
        var current = new Mock<ICurrentUser>();
        if (user.OrganizationId is { } organizationId)
        {
            current.Setup(c => c.GetRequiredOrganizationId()).Returns(organizationId);
        }

        current.Setup(c => c.OrganizationId).Returns(user.OrganizationId);
        current.Setup(c => c.UserId).Returns(user.Id);
        current.Setup(c => c.IsAuthenticated).Returns(true);
        current.Setup(c => c.Roles).Returns(new List<string> { role });
        current.Setup(c => c.IsAdmin).Returns(role == Roles.Owner);
        var reader = Reader(world, current.Object);
        return new Caller(user.Id, new ReviewTrialAssessmentUseCase(world.Context, reader), new PublishTrialReportUseCase(world.Context, reader));
    }

    private static TrialProgramReader Reader(PulseTestWorld world, ICurrentUser current)
    {
        var paper = new TrialAssessmentPaper(world.Context, new PulseCatalogReader(world.Context), new PulseModuleReader(world.Context));
        return new TrialProgramReader(world.Context, current, paper, world.Clock);
    }
}
