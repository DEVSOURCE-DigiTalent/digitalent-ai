using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using static DigiTalent.Tests.PostAssessment.PostAssessmentPaperTests;

namespace DigiTalent.Tests.PostAssessment;

/// <summary>
/// Đánh giá sau học, G4: the grading desk (draft, complete, the rules of a grade), the AI suggestion for a written answer,
/// publishing a task's results (R20, R21) and what it writes into the competency profile.
/// </summary>
public class PostAssessmentGradingTests
{
    /// <summary>The paper of <see cref="PostAssessmentPaperTests.StartedAsync"/> handed in by An; signed in as Minh, Sales' head.</summary>
    internal static async Task<(World World, Guid TaskId, Guid AssignmentId, Dictionary<string, PaperSectionDto> Blocks)> SubmittedAsync(
        string essay = "Tôi đối chiếu số liệu với báo cáo của Tổng cục Thống kê.")
    {
        var (world, taskId, assignmentId, blocks) = await StartedAsync();
        await world.UploadAnswer().ExecuteAsync(Answer(assignmentId, blocks["FILE_UPLOAD"].Id, Docx, "bao-cao.docx"));
        await RecordAsync(world, assignmentId, blocks["VIDEO_PRESENTATION"].Id, Webm);
        var answers = Answers(assignmentId, blocks);
        answers.Answers.Single(a => a.SectionId == blocks["ESSAY"].Id).Text = essay;
        await world.Submit().ExecuteAsync(answers);
        world.SignIn(world.Minh);
        return (world, taskId, assignmentId, blocks);
    }

    /// <summary>Every score line at <paramref name="points"/>, the criterion and its domain at <paramref name="level"/>.</summary>
    internal static CompleteEvaluationUseCaseInput Grade(World world, Guid assignmentId, Dictionary<string, PaperSectionDto> blocks,
        decimal points = 9, int level = 2, string? verdict = PostAssessments.Verdict.Passed, bool evidence = true) => new()
    {
        AssignmentId = assignmentId,
        Scores = new[] { "ESSAY", "FILE_UPLOAD", "VIDEO_PRESENTATION" }
            .Select(kind => new EvaluationScoreInput { RubricItemId = blocks[kind].Rubric.Single().Id, Points = points, Comment = "Đúng hướng" })
            .ToList(),
        Criteria = new() { new EvaluationCriterionInput { CompetencyId = world.Search.Id, AchievedLevel = level, Comment = "Tìm đúng nguồn" } },
        Domains = new() { new EvaluationDomainInput { CategoryId = world.Search.CategoryId, AchievedLevel = level } },
        Verdict = verdict,
        CountsAsEvidence = evidence,
        Feedback = "Bài làm chắc chắn.",
    };

    private static SaveEvaluationUseCaseInput Draft(CompleteEvaluationUseCaseInput grade) => new()
    {
        AssignmentId = grade.AssignmentId, Revision = grade.Revision, Scores = grade.Scores, Criteria = grade.Criteria,
        Domains = grade.Domains, Verdict = grade.Verdict, CountsAsEvidence = grade.CountsAsEvidence, Feedback = grade.Feedback,
    };

    [Fact]
    public async Task Sheet_ShowsTheAnswers_TheMachinePoints_AndAStartingLevel()
    {
        var (world, _, assignmentId, blocks) = await SubmittedAsync();

        var sheet = await world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId });

        sheet.CanGrade.Should().BeTrue();
        sheet.IsHandler.Should().BeTrue();
        sheet.TotalPoints.Should().Be(32);
        sheet.AutoPoints.Should().Be(2, "the multiple-choice answer was right");
        sheet.Evaluation.Should().BeNull();
        sheet.Answers.Single(a => a.SectionId == blocks["ESSAY"].Id).Text.Should().StartWith("Tôi đối chiếu");
        sheet.Criteria.Single().TargetLevel.Should().Be(2);
        sheet.Domains.Single().MaxLevel.Should().Be(2);
        sheet.Domains.Single().AfterCourse.Should().Be(1, "An completed the Basic course of the domain");
        sheet.AiSectionIds.Should().Equal(blocks["ESSAY"].Id);
    }

    [Fact]
    public async Task Grade_RefusesWhatContradictsTheSheet()
    {
        var (world, _, assignmentId, blocks) = await SubmittedAsync();

        var tooMany = Grade(world, assignmentId, blocks, points: 11);
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(tooMany))).Should().Be("SCORE_OUT_OF_RANGE");
        var halves = Grade(world, assignmentId, blocks, points: 9.125m);
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(halves))).Should().Be("SCORE_OUT_OF_RANGE");
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks, level: 3)))).Should().Be("LEVEL_OUT_OF_RANGE");
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks, points: 2)))).Should().Be("VERDICT_BELOW_PASS");
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks, verdict: PostAssessments.Verdict.Failed))))
            .Should().Be("EVIDENCE_REQUIRES_PASS");
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks, verdict: "NEEDS_REVISION", evidence: false))))
            .Should().Be("VERDICT_INVALID");
        var stranger = Grade(world, assignmentId, blocks);
        stranger.Scores.Add(new EvaluationScoreInput { RubricItemId = Guid.NewGuid(), Points = 1 });
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(stranger))).Should().Be("EVALUATION_ITEM_INVALID");
        var twice = Grade(world, assignmentId, blocks);
        twice.Scores.Add(twice.Scores[0]);
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(twice))).Should().Be("EVALUATION_ITEM_INVALID");

        var partial = Grade(world, assignmentId, blocks);
        partial.Scores.RemoveAt(0);
        partial.Verdict = null;
        partial.CountsAsEvidence = false;
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(partial))).Should().Be("EVALUATION_INCOMPLETE");
        var saved = await world.SaveGrade().ExecuteAsync(Draft(partial));
        saved.Evaluation!.Status.Should().Be(Statuses.TaskEvaluation.Draft);
        saved.Evaluation.Scores.Should().HaveCount(2);
        world.Db.TaskAssignments.AsNoTracking().Single(a => a.Id == assignmentId).Status.Should().Be(Statuses.TaskAssignment.Submitted);

        var stale = Grade(world, assignmentId, blocks);
        stale.Revision = 0;
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(stale))).Should().Be("EVALUATION_CHANGED");
    }

    [Fact]
    public async Task OnlyWhoeverRunsTheTask_Grades_TheOwnerReads()
    {
        var (world, _, assignmentId, blocks) = await SubmittedAsync();

        world.SignIn(world.Lan);
        (await CodeOf(() => world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId }))).Should().Be("404");
        world.SignIn(world.An);
        (await CodeOf(() => world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId }))).Should().Be("404");
        world.SignInAsOwner();
        var read = await world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId });
        read.CanGrade.Should().BeFalse("Minh runs the Sales task");
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks)))).Should().Be("NOT_THE_GRADER");
    }

    [Fact]
    public async Task Completing_GradesThePaper_TheEmployeeSeesNothingUntilPublished()
    {
        var (world, taskId, assignmentId, blocks) = await SubmittedAsync();

        var sheet = await world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks));

        sheet.Evaluation!.Status.Should().Be(Statuses.TaskEvaluation.Final);
        sheet.Evaluation.OverallScore.Should().Be(90.63m, "(2 + 27) / 32");
        sheet.Evaluation.Criteria.Single().AchievedLevel.Should().Be(2);
        world.Db.TaskAssignments.AsNoTracking().Single(a => a.Id == assignmentId).Status.Should().Be(Statuses.TaskAssignment.Graded);
        (await world.Queue().ExecuteAsync(new GetGradingQueueUseCaseInput())).Graded.Should().Be(1);
        var task = await world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = taskId });
        task.Task.GradedCount.Should().Be(1);
        task.CanPublish.Should().BeTrue();

        world.SignIn(world.An);
        var mine = await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId });
        mine.Status.Should().Be(Statuses.TaskAssignment.Submitted, "a grade is the company's until it is published");
        mine.Result.Should().BeNull();
        mine.Score.Should().BeNull();
    }

    [Fact]
    public async Task Publishing_FreezesTheGrades_AndRaisesTheProfile()
    {
        var (world, taskId, assignmentId, blocks) = await SubmittedAsync();
        await world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks));

        var published = await world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId });

        published.Passed.Should().Be(1);
        published.Evidences.Should().Be(1);
        published.CampaignClosed.Should().BeFalse("Ops and the heads' task are still running");
        var profile = world.Db.EmployeeCompetencyProfiles.AsNoTracking().Single(p => p.EmployeeId == world.An.Id && p.CompetencyId == world.Search.Id);
        profile.ConfirmedLevel.Should().Be(2);
        var evidence = world.Db.CompetencyEvidences.AsNoTracking().Single(e => e.EmployeeId == world.An.Id);
        evidence.SourceType.Should().Be(Statuses.EvidenceSourceType.PracticalTask);
        evidence.CompetencyEvaluationResultId.Should().NotBeNull();
        world.Db.PostAssessmentManagerTasks.AsNoTracking().Single(t => t.Id == taskId).Status.Should().Be(Statuses.PostAssessmentTask.Published);

        (await CodeOf(() => world.SaveGrade().ExecuteAsync(Draft(Grade(world, assignmentId, blocks))))).Should().Be("RESULTS_PUBLISHED");
        (await CodeOf(() => world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId })))
            .Should().Be("RESULTS_PUBLISHED");

        world.SignIn(world.An);
        var mine = await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId });
        mine.Status.Should().Be(Statuses.TaskAssignment.Passed);
        mine.Result!.Verdict.Should().Be(PostAssessments.Verdict.Passed);
        mine.Result.Criteria.Single().Confirmed.Should().BeTrue();
        mine.Result.Sections.Single(s => s.Kind == "ESSAY").Scores.Single().Comment.Should().Be("Đúng hướng");
        mine.Sections.SelectMany(s => s.Questions).SelectMany(q => q.Options).Should().OnlyContain(o => o.IsCorrect == null,
            "Q24: the right answers stay hidden so the paper can be used again");
    }

    [Fact]
    public async Task Publishing_NeverLowersALevel_AndSkipsAGradeNotMarkedAsEvidence()
    {
        var (world, taskId, assignmentId, blocks) = await SubmittedAsync();
        world.Db.EmployeeCompetencyProfiles.Add(new Domain.Entities.EmployeeCompetencyProfile
        {
            EmployeeId = world.An.Id, CompetencyId = world.Search.Id, ConfirmedLevel = 3, ConfirmedAt = World.Now.AddDays(-30), RowVersion = 1,
        });
        await world.Db.SaveChangesAsync();
        await world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks));

        var published = await world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId });

        published.Evidences.Should().Be(0);
        world.Db.EmployeeCompetencyProfiles.AsNoTracking().Single(p => p.EmployeeId == world.An.Id).ConfirmedLevel.Should().Be(3);
    }

    [Fact]
    public async Task Publishing_WaitsForEveryGrade_AndForEveryoneStillOnTime()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        var essay = await BlockAsync(world, taskId, "ESSAY");
        await world.Assign().ExecuteAsync(new AssignPaperUseCaseInput
        {
            TaskId = taskId, EmployeeIds = new() { world.An.Id, world.Chi.Id }, DueDate = World.Today.AddDays(5),
        });
        world.SignIn(world.An);
        var paper = (await world.MyPapers().ExecuteAsync(new GetMyPapersUseCaseInput())).Single();
        await world.Start().ExecuteAsync(new StartMyPaperUseCaseInput { AssignmentId = paper.Id });
        await world.Submit().ExecuteAsync(new SubmitMyPaperUseCaseInput
        {
            AssignmentId = paper.Id, Answers = new() { new() { SectionId = essay.Id, Text = "Tôi so với số liệu chính thức." } },
        });
        world.SignIn(world.Minh);

        (await CodeOf(() => world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId }))).Should().Be("RESULTS_NOT_READY");
        var page = await world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = taskId });
        page.CanPublish.Should().BeFalse();
        page.PublishBlockers!.Ungraded.Should().Be(1);
        page.PublishBlockers.StillOpen.Should().Be(1);

        await world.CompleteGrade().ExecuteAsync(new CompleteEvaluationUseCaseInput
        {
            AssignmentId = paper.Id,
            Scores = new() { new() { RubricItemId = essay.Rubric.Single().Id, Points = 4 } },
            Criteria = new() { new() { CompetencyId = world.Search.Id, AchievedLevel = 1 } },
            Domains = new() { new() { CategoryId = world.Search.CategoryId, AchievedLevel = 1 } },
            Verdict = PostAssessments.Verdict.Failed,
        });
        (await CodeOf(() => world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId })))
            .Should().Be("RESULTS_NOT_READY", "Chi may still submit until her due date");

        world.Clock.At = World.Now.AddDays(6);
        var published = await world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId });

        published.Failed.Should().Be(1);
        published.Expired.Should().Be(1);
        published.Evidences.Should().Be(0);
        var task = await world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = taskId });
        task.Task.SubmittedCount.Should().Be(1, "a paper never handed in does not count as submitted");
        task.Assignments.Single(a => a.EmployeeId == world.Chi.Id).Status.Should().Be(Statuses.TaskAssignment.Expired);
    }

    [Fact]
    public async Task Skipping_LeavesATaskWithoutPapers_AndTheLastTaskClosesTheCampaign()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Ops);
        var ops = campaign.Tasks.Single(t => t.DepartmentId == world.Ops.Id);
        world.SignIn(world.Lan);
        (await CodeOf(() => world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = ops.Id }))).Should().Be("NOTHING_TO_PUBLISH");

        var skipped = await world.Skip().ExecuteAsync(new SkipPostAssessmentTaskUseCaseInput { TaskId = ops.Id, Reason = "Bộ phận đang kiểm kê cuối năm" });

        skipped.Task.Status.Should().Be(Statuses.PostAssessmentTask.Skipped);
        skipped.Task.SkipReason.Should().Be("Bộ phận đang kiểm kê cuối năm");
        var others = world.Db.PostAssessmentManagerTasks.Where(t => t.CampaignId == campaign.Id && t.Id != ops.Id).ToList();
        foreach (var other in others)
        {
            world.SignInAsOwner();
            if (other.Status == Statuses.PostAssessmentTask.Open)
            {
                await world.Skip().ExecuteAsync(new SkipPostAssessmentTaskUseCaseInput { TaskId = other.Id, Reason = "Không có trưởng phòng nào học xong" });
            }
        }
        world.Db.PostAssessmentCampaigns.AsNoTracking().Single(c => c.Id == campaign.Id).Status.Should().Be(Statuses.PostAssessmentCampaign.Closed);
    }

    [Fact]
    public async Task AiReview_SendsTheAnswerWithoutTheName_KeepsOnlyTheLinesItWasSent()
    {
        var (world, _, assignmentId, blocks) = await SubmittedAsync("Tôi là An, làm việc an toàn với số liệu của Tổng cục Thống kê.");
        var request = new RequestAiReviewUseCaseInput { AssignmentId = assignmentId, SectionId = blocks["ESSAY"].Id };
        (await CodeOf(() => world.AiReview().ExecuteAsync(request))).Should().Be("AI_NOT_CONFIGURED");
        (await CodeOf(() => world.AiReview().ExecuteAsync(new RequestAiReviewUseCaseInput { AssignmentId = assignmentId, SectionId = blocks["MULTIPLE_CHOICE"].Id })))
            .Should().Be("AI_NOT_APPLICABLE");

        AssessmentAnswerAiInput? sent = null;
        world.Gemini.SetupGet(g => g.IsConfigured).Returns(true);
        world.Gemini.Setup(g => g.EvaluateAssessmentAnswerAsync(It.IsAny<AssessmentAnswerAiInput>(), It.IsAny<CancellationToken>()))
            .Callback<AssessmentAnswerAiInput, CancellationToken>((input, _) => sent = input)
            .ReturnsAsync(new AssessmentAnswerAiResult(new[]
            {
                new AssessmentRubricAiScore(1, 14, "Nêu được nguồn chính thức"),
                new AssessmentRubricAiScore(7, 5, "Không có mục này"),
            }, "Bài đúng hướng.", "gemini-test"));

        var review = await world.AiReview().ExecuteAsync(request);

        sent!.Answer.Should().Be("Tôi là [Người làm bài], làm việc an toàn với số liệu của Tổng cục Thống kê.");
        review.Items.Should().ContainSingle().Which.Points.Should().Be(10, "points are kept within the line's maximum");
        await world.AiReview().ExecuteAsync(request);
        world.Gemini.Verify(g => g.EvaluateAssessmentAnswerAsync(It.IsAny<AssessmentAnswerAiInput>(), It.IsAny<CancellationToken>()), Times.Once,
            "an unchanged answer reuses the suggestion kept");

        var grade = Grade(world, assignmentId, blocks);
        var sheet = await world.CompleteGrade().ExecuteAsync(grade);
        sheet.Evaluation!.Scores.Single(s => s.RubricItemId == blocks["ESSAY"].Rubric.Single().Id).AiPoints.Should().Be(10);
        sheet.Evaluation.Scores.Single(s => s.RubricItemId == blocks["ESSAY"].Rubric.Single().Id).Points.Should().Be(9, "the grader decides");
    }

    [Fact]
    public async Task CancellingTheCampaign_TakesBackPapersHandedIn_NotPublished()
    {
        var (world, _, assignmentId, _) = await SubmittedAsync();
        var campaignId = world.Db.TaskAssignments.AsNoTracking().Single(a => a.Id == assignmentId).CampaignId!.Value;
        world.SignInAsOwner();

        await world.Cancel().ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput { CampaignId = campaignId, Reason = "Đổi kế hoạch đào tạo quý này" });

        world.Db.TaskAssignments.AsNoTracking().Single(a => a.Id == assignmentId).Status.Should().Be(Statuses.TaskAssignment.Cancelled);
    }
}
