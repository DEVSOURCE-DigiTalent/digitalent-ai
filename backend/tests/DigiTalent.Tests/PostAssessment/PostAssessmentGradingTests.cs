using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using static DigiTalent.Tests.PostAssessment.PostAssessmentPaperTests;

namespace DigiTalent.Tests.PostAssessment;

/// <summary>
/// Đánh giá sau học, G4 as reworked by §22: the grading desk (draft, complete — Đạt / Chưa đạt and a comment, no score,
/// no criterion), the AI suggestion for a whole paper, and publishing a task's results (R20, R21) without touching any
/// competency level.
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

    internal const string GradeComment = "Bạn đã dùng số liệu chính thức và trình bày rõ cách kiểm tra.";

    internal static CompleteEvaluationUseCaseInput Grade(Guid assignmentId, string? verdict = PostAssessments.Verdict.Passed,
        string? feedback = GradeComment) => new()
    {
        AssignmentId = assignmentId,
        Verdict = verdict,
        Feedback = feedback,
    };

    private static SaveEvaluationUseCaseInput Draft(CompleteEvaluationUseCaseInput grade) => new()
    {
        AssignmentId = grade.AssignmentId, Revision = grade.Revision, Verdict = grade.Verdict, Feedback = grade.Feedback,
    };

    [Fact]
    public async Task Sheet_ShowsTheAnswers_AndHowManyChoicesWereRight()
    {
        var (world, _, assignmentId, blocks) = await SubmittedAsync();

        var sheet = await world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId });

        sheet.CanGrade.Should().BeTrue();
        sheet.IsHandler.Should().BeTrue();
        sheet.Evaluation.Should().BeNull();
        sheet.CampaignObjective.Should().Be("Xem nhân viên dùng được kỹ năng tìm kiếm trong việc thật.");
        var choice = sheet.Answers.Single(a => a.SectionId == blocks["MULTIPLE_CHOICE"].Id);
        (choice.CorrectCount, choice.QuestionCount).Should().Be((1, 1));
        sheet.Answers.Single(a => a.SectionId == blocks["ESSAY"].Id).Text.Should().StartWith("Tôi đối chiếu");
        sheet.AiAvailable.Should().BeTrue("the essay is written in words");
        sheet.AiReview.Should().BeNull();
    }

    [Fact]
    public async Task Grade_NeedsAConclusionAndAComment()
    {
        var (world, _, assignmentId, _) = await SubmittedAsync();

        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(assignmentId, verdict: "NEEDS_REVISION")))).Should().Be("VERDICT_INVALID");
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(assignmentId, verdict: null)))).Should().Be("EVALUATION_INCOMPLETE");
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(assignmentId, feedback: "Tốt")))).Should().Be("EVALUATION_INCOMPLETE");
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(assignmentId, feedback: "..........")))).Should().Be("EVALUATION_INCOMPLETE");

        var saved = await world.SaveGrade().ExecuteAsync(Draft(Grade(assignmentId, verdict: null, feedback: "Đang đọc")));
        saved.Evaluation!.Status.Should().Be(Statuses.TaskEvaluation.Draft);
        saved.Evaluation.Feedback.Should().Be("Đang đọc");
        saved.Evaluation.Verdict.Should().BeNull();
        world.Db.TaskAssignments.AsNoTracking().Single(a => a.Id == assignmentId).Status.Should().Be(Statuses.TaskAssignment.Submitted);

        var stale = Grade(assignmentId);
        stale.Revision = 0;
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(stale))).Should().Be("EVALUATION_CHANGED");
    }

    [Fact]
    public async Task OnlyWhoeverRunsTheTask_Grades_TheOwnerReads()
    {
        var (world, _, assignmentId, _) = await SubmittedAsync();

        world.SignIn(world.Lan);
        (await CodeOf(() => world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId }))).Should().Be("404");
        world.SignIn(world.An);
        (await CodeOf(() => world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId }))).Should().Be("404");
        world.SignInAsOwner();
        var read = await world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId });
        read.CanGrade.Should().BeFalse("Minh runs the Sales task");
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(assignmentId)))).Should().Be("NOT_THE_GRADER");
    }

    [Fact]
    public async Task Completing_GradesThePaper_TheEmployeeSeesNothingUntilPublished()
    {
        var (world, taskId, assignmentId, _) = await SubmittedAsync();

        var sheet = await world.CompleteGrade().ExecuteAsync(Grade(assignmentId));

        sheet.Evaluation!.Status.Should().Be(Statuses.TaskEvaluation.Final);
        sheet.Evaluation.Verdict.Should().Be(PostAssessments.Verdict.Passed);
        sheet.Evaluation.Feedback.Should().Be(GradeComment);
        var stored = world.Db.TaskEvaluations.AsNoTracking().Single();
        stored.OverallScore.Should().BeNull("a post-learning grade has no score");
        stored.CountsAsEvidence.Should().BeFalse();
        world.Db.TaskAssignments.AsNoTracking().Single(a => a.Id == assignmentId).Status.Should().Be(Statuses.TaskAssignment.Graded);
        (await world.Queue().ExecuteAsync(new GetGradingQueueUseCaseInput())).Graded.Should().Be(1);
        var task = await world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = taskId });
        task.Task.GradedCount.Should().Be(1);
        task.CanPublish.Should().BeTrue();

        world.SignIn(world.An);
        var mine = await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId });
        mine.Status.Should().Be(Statuses.TaskAssignment.Submitted, "a grade is the company's until it is published");
        mine.Result.Should().BeNull();
    }

    [Fact]
    public async Task Publishing_FreezesTheGrades_AndNeverTouchesACompetencyLevel()
    {
        var (world, taskId, assignmentId, blocks) = await SubmittedAsync();
        await world.CompleteGrade().ExecuteAsync(Grade(assignmentId));

        var published = await world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId });

        published.Passed.Should().Be(1);
        published.CampaignClosed.Should().BeFalse("Ops and the heads' task are still running");
        world.Db.EmployeeCompetencyProfiles.AsNoTracking().Should().NotContain(p => p.EmployeeId == world.An.Id && p.CompetencyId == world.Search.Id,
            "spec §22: only the course final confirms a level");
        world.Db.CompetencyEvidences.AsNoTracking().Should().NotContain(e => e.SourceType == Statuses.EvidenceSourceType.PracticalTask);
        world.Db.PostAssessmentManagerTasks.AsNoTracking().Single(t => t.Id == taskId).Status.Should().Be(Statuses.PostAssessmentTask.Published);

        (await CodeOf(() => world.SaveGrade().ExecuteAsync(Draft(Grade(assignmentId))))).Should().Be("RESULTS_PUBLISHED");
        (await CodeOf(() => world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId })))
            .Should().Be("RESULTS_PUBLISHED");

        world.SignIn(world.An);
        var mine = await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId });
        mine.Status.Should().Be(Statuses.TaskAssignment.Passed);
        mine.Result!.Verdict.Should().Be(PostAssessments.Verdict.Passed);
        mine.Result.Feedback.Should().Be(GradeComment);
        mine.Result.ReviewerName.Should().Be("Minh");
        mine.Result.Choices.Single().Should().Match<MyResultChoiceDto>(c => c.SectionId == blocks["MULTIPLE_CHOICE"].Id && c.Correct == 1 && c.Total == 1);
        mine.Sections.SelectMany(s => s.Questions).SelectMany(q => q.Options).Should().OnlyContain(o => o.IsCorrect == null,
            "Q24: the right answers stay hidden so the paper can be used again");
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

        await world.CompleteGrade().ExecuteAsync(Grade(paper.Id, PostAssessments.Verdict.Failed, "Bạn cần ghi rõ nguồn của từng số liệu."));
        (await CodeOf(() => world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId })))
            .Should().Be("RESULTS_NOT_READY", "Chi may still submit until her due date");

        world.Clock.At = World.Now.AddDays(6);
        var published = await world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId });

        published.Failed.Should().Be(1);
        published.Expired.Should().Be(1);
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
    public async Task AiReview_ReadsTheWholePaperWithoutTheName_AndOnlySuggests()
    {
        var (world, _, assignmentId, _) = await SubmittedAsync("Tôi là An, làm việc an toàn với số liệu của Tổng cục Thống kê.");
        var request = new RequestAiReviewUseCaseInput { AssignmentId = assignmentId };
        (await CodeOf(() => world.AiReview().ExecuteAsync(request))).Should().Be("AI_NOT_CONFIGURED");

        AssessmentPaperAiInput? sent = null;
        world.Gemini.SetupGet(g => g.IsConfigured).Returns(true);
        world.Gemini.Setup(g => g.ReviewAssessmentPaperAsync(It.IsAny<AssessmentPaperAiInput>(), It.IsAny<CancellationToken>()))
            .Callback<AssessmentPaperAiInput, CancellationToken>((input, _) => sent = input)
            .ReturnsAsync(new AssessmentPaperAiResult("passed", "Bạn đã dùng nguồn chính thức.", new[] { "Nêu được nguồn", " ", "Có số liệu" }, "gemini-test"));

        var review = await world.AiReview().ExecuteAsync(request);

        sent!.Objective.Should().Be("Xem nhân viên dùng được kỹ năng tìm kiếm trong việc thật.");
        sent.Blocks.Should().HaveCount(4);
        sent.Blocks.Single(b => b.Answer != null).Answer.Should().Be("Tôi là [Người làm bài], làm việc an toàn với số liệu của Tổng cục Thống kê.");
        sent.Blocks[0].Should().Match<AssessmentPaperAiBlock>(b => b.Correct == 1 && b.Total == 1, "the multiple choice is told as a count");
        sent.Blocks.Single(b => b.Kind == PaperBlocks.LabelOf("FILE_UPLOAD")).Note.Should().Contain("1 tệp");
        review.Verdict.Should().Be(PostAssessments.Verdict.Passed);
        review.Reasons.Should().Equal("Nêu được nguồn", "Có số liệu");
        await world.AiReview().ExecuteAsync(request);
        world.Gemini.Verify(g => g.ReviewAssessmentPaperAsync(It.IsAny<AssessmentPaperAiInput>(), It.IsAny<CancellationToken>()), Times.Once,
            "an unchanged paper reuses the suggestion kept");

        var sheet = await world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId });
        sheet.AiReview!.Comment.Should().Be("Bạn đã dùng nguồn chính thức.");
        sheet.Evaluation.Should().BeNull("the AI never fills the grade");
    }

    [Fact]
    public async Task AiReview_RefusesAPaperWithoutWords_AndAnAnswerItCannotUse()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        var block = await BlockAsync(world, taskId, "MULTIPLE_CHOICE");
        await world.Assign().ExecuteAsync(new AssignPaperUseCaseInput { TaskId = taskId, EmployeeIds = new() { world.An.Id }, DueDate = World.Today.AddDays(5) });
        world.SignIn(world.An);
        var id = (await world.MyPapers().ExecuteAsync(new GetMyPapersUseCaseInput())).Single().Id;
        await world.Start().ExecuteAsync(new StartMyPaperUseCaseInput { AssignmentId = id });
        var question = block.Questions.Single();
        await world.Submit().ExecuteAsync(new SubmitMyPaperUseCaseInput
        {
            AssignmentId = id, Answers = new() { new() { SectionId = block.Id, Choices = new() { [question.Id] = question.Options[0].Id } } },
        });
        world.SignIn(world.Minh);
        world.Gemini.SetupGet(g => g.IsConfigured).Returns(true);

        (await CodeOf(() => world.AiReview().ExecuteAsync(new RequestAiReviewUseCaseInput { AssignmentId = id }))).Should().Be("AI_NOT_APPLICABLE");
        (await world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = id })).AiAvailable.Should().BeFalse();

        var (other, _, assignmentId, _) = await SubmittedAsync();
        other.Gemini.SetupGet(g => g.IsConfigured).Returns(true);
        other.Gemini.Setup(g => g.ReviewAssessmentPaperAsync(It.IsAny<AssessmentPaperAiInput>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(new AssessmentPaperAiResult("MAYBE", "Không rõ.", Array.Empty<string>(), "gemini-test"));
        (await CodeOf(() => other.AiReview().ExecuteAsync(new RequestAiReviewUseCaseInput { AssignmentId = assignmentId }))).Should().Be("AI_UNAVAILABLE");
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
