using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;
using static DigiTalent.Tests.PostAssessment.PostAssessmentGradingTests;
using static DigiTalent.Tests.PostAssessment.PostAssessmentPaperTests;

namespace DigiTalent.Tests.PostAssessment;

/// <summary>
/// Đánh giá sau học, G5: whoever runs a task asks R&amp;D or a DigiTalent mentor to write the paper or grade it (R22);
/// the Platform Admin gives mentor requests to an active mentor (R23); a helper reaches only the task they work on.
/// </summary>
public class PostAssessmentSupportTests
{
    private const string Message = "Nhờ soạn giúp bài thực hành cho phòng Kinh doanh.";
    private const string Reason = "Tuần này R&D đang bận ra mắt khóa mới.";

    private static CreateSupportRequestUseCaseInput Ask(Guid taskId, string target, bool compose = true, bool grading = false) => new()
    {
        TaskId = taskId, Target = target, WantsCompose = compose, WantsGrading = grading, Message = Message,
    };

    [Fact]
    public async Task Research_WritesThePaper_OnlyWhileWorkingOnTheRequest()
    {
        var (world, taskId) = await OpenAsync();

        (await world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = taskId })).ResearchAvailable.Should().BeFalse();
        (await CodeOf(() => world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Research))))
            .Should().Be("RND_NOT_AVAILABLE", "the company has no R&D in charge");
        world.EnableResearch();
        var research = world.Account("Phòng R&D", Roles.Research);
        (await world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = taskId })).ResearchAvailable.Should().BeTrue();
        var request = await world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Research));
        request.Status.Should().Be(Statuses.SupportRequest.Open);
        request.Actions.Should().Contain(SupportAction.Cancel);
        (await CodeOf(() => world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Research))))
            .Should().Be("SUPPORT_REQUEST_OPEN");

        world.SignInAccount(research, Roles.Research);
        (await CodeOf(() => world.GetPaper().ExecuteAsync(new GetPaperUseCaseInput { TaskId = taskId }))).Should().Be("404",
            "nothing of the task before the request is taken");
        var seen = (await world.SupportRequests().ExecuteAsync(new GetSupportRequestsUseCaseInput())).Single();
        seen.Actions.Should().BeEquivalentTo(new[] { SupportAction.Accept, SupportAction.Decline });

        var taken = await world.AcceptSupport().ExecuteAsync(new AcceptSupportRequestUseCaseInput { RequestId = request.Id });
        taken.Status.Should().Be(Statuses.SupportRequest.InProgress);
        taken.HandlerUserId.Should().Be(research.Id);
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        (await CodeOf(() => world.CompleteSupport().ExecuteAsync(new CompleteSupportRequestUseCaseInput { RequestId = request.Id })))
            .Should().Be("PAPER_INCOMPLETE", "a paper without a block cannot be handed out");
        await BlockAsync(world, taskId, "ESSAY");
        var paper = await world.GetPaper().ExecuteAsync(new GetPaperUseCaseInput { TaskId = taskId });
        paper.CanEdit.Should().BeTrue();
        (await world.PaperSources().ExecuteAsync(new GetPaperSourcesUseCaseInput { TaskId = taskId })).Presets.Should().NotBeEmpty();

        var done = await world.CompleteSupport().ExecuteAsync(new CompleteSupportRequestUseCaseInput { RequestId = request.Id, Note = "Đã soạn xong." });
        done.Status.Should().Be(Statuses.SupportRequest.Done);
        (await CodeOf(() => world.GetPaper().ExecuteAsync(new GetPaperUseCaseInput { TaskId = taskId }))).Should().Be("404",
            "the paper is the head's again once the work is done");

        world.SignIn(world.Minh);
        var written = await world.GetPaper().ExecuteAsync(new GetPaperUseCaseInput { TaskId = taskId });
        written.Paper!.Sections.Should().ContainSingle(s => s.Kind == "ESSAY");
        written.CanEdit.Should().BeTrue("the head still hands it out");
    }

    [Fact]
    public async Task Research_ReachesNoOtherTask_AndAnotherAccountCannotTakeItTwice()
    {
        var (world, taskId) = await OpenAsync();
        world.EnableResearch();
        var first = world.Account("R&D 1", Roles.Research);
        var second = world.Account("R&D 2", Roles.Research);
        var request = await world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Research));
        var opsTask = world.Db.PostAssessmentManagerTasks.AsNoTracking().Single(t => t.DepartmentId == world.Ops.Id).Id;

        world.SignInAccount(first, Roles.Research);
        await world.AcceptSupport().ExecuteAsync(new AcceptSupportRequestUseCaseInput { RequestId = request.Id });
        world.SignInAccount(second, Roles.Research);
        (await CodeOf(() => world.AcceptSupport().ExecuteAsync(new AcceptSupportRequestUseCaseInput { RequestId = request.Id })))
            .Should().Be("SUPPORT_REQUEST_TAKEN");
        (await CodeOf(() => world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank })))
            .Should().Be("404", "only the account that took the request writes");
        world.SignInAccount(first, Roles.Research);
        (await CodeOf(() => world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = opsTask, Source = PaperSource.Blank })))
            .Should().Be("404", "no other task of the company");
    }

    [Fact]
    public async Task AMentor_GetsTheRequestFromThePlatformAdmin_GradesForTheHead_WhoApproves()
    {
        var (world, taskId, assignmentId, blocks) = await SubmittedAsync();
        var request = await world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Mentor, compose: false, grading: true));
        (await CodeOf(() => world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Mentor, compose: false, grading: true))))
            .Should().Be("SUPPORT_REQUEST_OPEN");

        var admin = world.Account("Quản trị", Roles.PlatformAdmin, inCompany: false);
        var mentor = world.Account("Mentor Hạnh", Roles.Mentor, inCompany: false);
        world.SignInAccount(admin, Roles.PlatformAdmin);
        var board = await world.PlatformSupport().ExecuteAsync(new GetPlatformSupportRequestsUseCaseInput());
        board.Items.Single().Actions.Should().Contain(SupportAction.AssignMentor);
        board.Mentors.Should().ContainSingle(m => m.UserId == mentor.Id);
        (await CodeOf(() => world.AssignMentor().ExecuteAsync(new AssignSupportMentorUseCaseInput { RequestId = request.Id, MentorUserId = admin.Id })))
            .Should().Be("MENTOR_INVALID");
        var assigned = await world.AssignMentor().ExecuteAsync(new AssignSupportMentorUseCaseInput { RequestId = request.Id, MentorUserId = mentor.Id });
        assigned.Status.Should().Be(Statuses.SupportRequest.Assigned);
        world.Db.PostAssessmentSupportRequests.AsNoTracking().Single().AssignedByUserId.Should().Be(admin.Id);

        world.SignInAccount(mentor, Roles.Mentor);
        (await CodeOf(() => world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId }))).Should().Be("404",
            "a mentor reaches a paper only once they were chosen to grade it");
        await world.AcceptSupport().ExecuteAsync(new AcceptSupportRequestUseCaseInput { RequestId = request.Id });

        world.SignIn(world.Minh);
        (await CodeOf(() => world.SetReviewer().ExecuteAsync(new SetAssignmentReviewerUseCaseInput { TaskId = taskId, ReviewerUserId = admin.Id })))
            .Should().Be("REVIEWER_NOT_ALLOWED");
        var papers = await world.SetReviewer().ExecuteAsync(new SetAssignmentReviewerUseCaseInput
        {
            TaskId = taskId, AssignmentIds = new() { assignmentId }, ReviewerUserId = mentor.Id,
        });
        papers.Single().ReviewerUserId.Should().Be(mentor.Id);
        (await CodeOf(() => world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks)))).Should().Be("NOT_THE_GRADER",
            "the head approves what the mentor writes");

        world.SignInAccount(mentor, Roles.Mentor);
        (await CodeOf(() => world.CompleteSupport().ExecuteAsync(new CompleteSupportRequestUseCaseInput { RequestId = request.Id })))
            .Should().Be("SUPPORT_WORK_PENDING");
        var sheet = await world.Sheet().ExecuteAsync(new GetGradingSheetUseCaseInput { AssignmentId = assignmentId });
        sheet.CanGrade.Should().BeTrue();
        var graded = await world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks));
        graded.Evaluation!.Status.Should().Be(Statuses.TaskEvaluation.AwaitingApproval);
        (await CodeOf(() => world.ApproveGrade().ExecuteAsync(new ApproveEvaluationUseCaseInput
        {
            AssignmentId = assignmentId, CountsAsEvidence = true, Revision = graded.Evaluation.Revision,
        }))).Should().Be("404", "approving shares the grading permission, so the use case lets only the person who runs the task approve");
        (await world.CompleteSupport().ExecuteAsync(new CompleteSupportRequestUseCaseInput { RequestId = request.Id })).Status
            .Should().Be(Statuses.SupportRequest.Done);
        world.Db.TaskAssignments.AsNoTracking().Single(a => a.Id == assignmentId).Status.Should().Be(Statuses.TaskAssignment.Submitted,
            "a grade waiting for approval is not final yet");

        world.SignIn(world.Minh);
        var approved = await world.ApproveGrade().ExecuteAsync(new ApproveEvaluationUseCaseInput
        {
            AssignmentId = assignmentId, CountsAsEvidence = true, Revision = graded.Evaluation.Revision,
        });
        approved.Evaluation!.Status.Should().Be(Statuses.TaskEvaluation.Final);
        (await world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId })).Passed.Should().Be(1);
    }

    [Fact]
    public async Task TheHead_SendsTheGradeBack_TheMentorFixesIt()
    {
        var (world, taskId, assignmentId, blocks) = await SubmittedAsync();
        var request = await world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Mentor, compose: false, grading: true));
        var mentor = world.Account("Mentor Hạnh", Roles.Mentor, inCompany: false);
        world.SignInAccount(world.Account("Quản trị", Roles.PlatformAdmin, inCompany: false), Roles.PlatformAdmin);
        await world.AssignMentor().ExecuteAsync(new AssignSupportMentorUseCaseInput { RequestId = request.Id, MentorUserId = mentor.Id });
        world.SignInAccount(mentor, Roles.Mentor);
        await world.AcceptSupport().ExecuteAsync(new AcceptSupportRequestUseCaseInput { RequestId = request.Id });
        world.SignIn(world.Minh);
        await world.SetReviewer().ExecuteAsync(new SetAssignmentReviewerUseCaseInput { TaskId = taskId, ReviewerUserId = mentor.Id });
        world.SignInAccount(mentor, Roles.Mentor);
        var graded = await world.CompleteGrade().ExecuteAsync(Grade(world, assignmentId, blocks));

        world.SignIn(world.Minh);
        var back = await world.ReturnGrade().ExecuteAsync(new ReturnEvaluationUseCaseInput
        {
            AssignmentId = assignmentId, Note = "Phần video cần nhận xét kỹ hơn.", Revision = graded.Evaluation!.Revision,
        });
        back.Evaluation!.Status.Should().Be(Statuses.TaskEvaluation.Draft);
        back.Evaluation.ReturnNote.Should().Be("Phần video cần nhận xét kỹ hơn.");
        (await CodeOf(() => world.SetReviewer().ExecuteAsync(new SetAssignmentReviewerUseCaseInput
            {
                TaskId = taskId, AssignmentIds = new() { assignmentId }, ReviewerUserId = null,
            })))
            .Should().Be("OK", "a paper sent back is the head's to take again");
    }

    [Fact]
    public async Task Requests_AreDeclinedReturnedOrCancelled_WithAReason()
    {
        var (world, taskId) = await OpenAsync();
        world.EnableResearch();
        var research = world.Account("Phòng R&D", Roles.Research);
        var toResearch = await world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Research));
        var toMentor = await world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Mentor));

        world.SignInAccount(research, Roles.Research);
        (await CodeOf(() => world.DeclineSupport().ExecuteAsync(new DeclineSupportRequestUseCaseInput { RequestId = toResearch.Id, Note = "bận" })))
            .Should().Be("REASON_REQUIRED");
        (await world.DeclineSupport().ExecuteAsync(new DeclineSupportRequestUseCaseInput { RequestId = toResearch.Id, Note = Reason }))
            .Status.Should().Be(Statuses.SupportRequest.Declined);
        (await CodeOf(() => world.DeclineSupport().ExecuteAsync(new DeclineSupportRequestUseCaseInput { RequestId = toMentor.Id, Note = Reason })))
            .Should().Be("404", "R&D never sees a mentor request");

        var mentor = world.Account("Mentor Hạnh", Roles.Mentor, inCompany: false);
        world.SignInAccount(world.Account("Quản trị", Roles.PlatformAdmin, inCompany: false), Roles.PlatformAdmin);
        await world.AssignMentor().ExecuteAsync(new AssignSupportMentorUseCaseInput { RequestId = toMentor.Id, MentorUserId = mentor.Id });
        world.SignInAccount(mentor, Roles.Mentor);
        var returned = await world.ReturnSupport().ExecuteAsync(new ReturnSupportRequestUseCaseInput { RequestId = toMentor.Id, Note = Reason });
        returned.Status.Should().Be(Statuses.SupportRequest.Open);
        returned.HandlerUserId.Should().BeNull();
        (await world.SupportRequests().ExecuteAsync(new GetSupportRequestsUseCaseInput())).Should().BeEmpty("it is not theirs any more");

        world.SignIn(world.Minh);
        var again = await world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Research));
        again.Status.Should().Be(Statuses.SupportRequest.Open, "a declined request leaves room for a new one");
        var cancelled = await world.CancelSupport().ExecuteAsync(new CancelSupportRequestUseCaseInput { RequestId = again.Id });
        cancelled.Status.Should().Be(Statuses.SupportRequest.Cancelled);
        (await CodeOf(() => world.CancelSupport().ExecuteAsync(new CancelSupportRequestUseCaseInput { RequestId = again.Id })))
            .Should().Be("SUPPORT_REQUEST_CLOSED");
        world.SignIn(world.Lan);
        (await CodeOf(() => world.CancelSupport().ExecuteAsync(new CancelSupportRequestUseCaseInput { RequestId = toMentor.Id })))
            .Should().Be("404", "another head never reaches Sales' requests");

        world.SignInAccount(world.Account("Quản trị 2", Roles.PlatformAdmin, inCompany: false), Roles.PlatformAdmin);
        (await world.PlatformDecline().ExecuteAsync(new DeclinePlatformSupportRequestUseCaseInput { RequestId = toMentor.Id, Note = Reason }))
            .Status.Should().Be(Statuses.SupportRequest.Declined);
    }

    [Fact]
    public async Task AskingToWrite_IsRefusedOnceThePaperIsOut_AndCancellingTheCampaignClosesTheRequests()
    {
        var (world, taskId, _, _) = await StartedAsync();
        world.SignIn(world.Minh);
        world.EnableResearch();
        world.Account("Phòng R&D", Roles.Research);
        (await CodeOf(() => world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Research))))
            .Should().Be("PAPER_LOCKED");
        var grading = await world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Research, compose: false, grading: true));
        world.SignIn(world.An);
        (await CodeOf(() => world.AskSupport().ExecuteAsync(Ask(taskId, PostAssessments.SupportTarget.Mentor)))).Should().Be("404");

        world.SignInAsOwner();
        var campaignId = world.Db.PostAssessmentManagerTasks.AsNoTracking().Single(t => t.Id == taskId).CampaignId;
        await world.Cancel().ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput { CampaignId = campaignId, Reason = "Đổi kế hoạch đào tạo quý này." });
        world.Db.PostAssessmentSupportRequests.AsNoTracking().Single(r => r.Id == grading.Id).Status
            .Should().Be(Statuses.SupportRequest.Cancelled);
    }
}
