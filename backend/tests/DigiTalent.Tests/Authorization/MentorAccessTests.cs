using DigiTalent.Domain.Constants.Authorization;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Authorization;

/// <summary>MENTOR (mentor@digitalent.ai): platform staff without an organization who grades the enterprise trial assessments (MT-01/MT-02) and the course finals of trial organizations (MT-03).</summary>
public class MentorAccessTests
{
    private const string Role = Roles.Mentor;
    private const string FinalReviewAnalysisRoute = "api/v1/content-ai/final-reviews/{submissionId:guid}/analyze";

    [Theory]
    [InlineData("GET", "api/v1/mentor/trials")] // MT-01 doanh nghiệp được phân công
    [InlineData("GET", "api/v1/mentor/trials/{organizationId:guid}")] // MT-02 bài làm của doanh nghiệp
    [InlineData("PUT", "api/v1/mentor/trials/{organizationId:guid}/assessments/{assessmentId:guid}")] // MT-02 chấm tự luận, đặt mức
    [InlineData("POST", "api/v1/mentor/trials/{organizationId:guid}/assessments/{assessmentId:guid}/ai-review")] // MT-02 gợi ý AI
    [InlineData("POST", "api/v1/mentor/trials/{organizationId:guid}/publish")] // MT-02 công bố bảng năng lực
    [InlineData("GET", "api/v1/pulse/final-reviews")] // MT-03 bài cuối khóa cần chấm
    [InlineData("POST", FinalReviewAnalysisRoute)] // MT-03 phân tích bài cuối khóa
    [InlineData("POST", "api/v1/pulse/final-reviews/{submissionId:guid}/decision")] // MT-03 quyết định bài cuối khóa
    [InlineData("POST", "api/v1/pulse/final-reviews/pre-assessments/{preAssessmentId:guid}/decision")] // MT-03 quyết định bài đầu vào
    [InlineData("POST", "api/v1/pulse/final-reviews/{submissionId:guid}/support")] // MT-03 hướng hỗ trợ khi hết lượt
    [InlineData("GET", "api/v1/post-assessments/support-requests")] // MT-08 yêu cầu hỗ trợ đánh giá sau học
    [InlineData("POST", "api/v1/post-assessments/support-requests/{requestId:guid}/accept")] // MT-08 nhận yêu cầu
    [InlineData("GET", "api/v1/post-assessments/grading/queue")] // MT-09 bài cần chấm hộ
    [InlineData("PUT", "api/v1/post-assessments/grading/{assignmentId:guid}/evaluation")] // MT-09 chấm hộ
    [InlineData("PUT", "api/v1/post-assessments/tasks/{taskId:guid}/paper")] // MT-10 soạn đề hộ (chỉ khi đang hỗ trợ)
    [InlineData("GET", "api/v1/auth/me")] // Phiên đăng nhập
    [InlineData("GET", "api/v1/account/profile")] // Hồ sơ của tôi
    [InlineData("GET", "api/v1/notifications")] // Thông báo
    public void Can_call(string verb, string route) =>
        EndpointCatalog.RoleCanCall(Role, verb, route).Should().BeTrue();

    [Theory]
    [InlineData("GET", "api/v1/platform/overview")] // PA-01 console quản trị
    [InlineData("GET", "api/v1/platform/trials")] // PA-14 danh sách dùng thử
    [InlineData("PUT", "api/v1/platform/trials/{organizationId:guid}/mentor")] // tự phân công mentor
    [InlineData("GET", "api/v1/members")] // thành viên doanh nghiệp
    [InlineData("GET", "api/v1/employees")] // hồ sơ nhân viên
    [InlineData("GET", "api/v1/workforce")] // nhân sự doanh nghiệp
    [InlineData("GET", "api/v1/me/pulse/overview")] // cổng nhân viên
    [InlineData("POST", "api/v1/me/trial-assessment")] // làm bài đánh giá thay nhân viên
    [InlineData("GET", "api/v1/post-assessments/tasks/{taskId:guid}/assignments/{assignmentId:guid}/submission")] // bài đánh giá sau học của doanh nghiệp
    [InlineData("POST", "api/v1/post-assessments/tasks/{taskId:guid}/assignments")] // giao bài thay trưởng phòng
    [InlineData("POST", "api/v1/post-assessments/tasks/{taskId:guid}/publish")] // công bố kết quả
    [InlineData("GET", "api/v1/post-assessments/campaigns/{id:guid}/report")] // báo cáo của doanh nghiệp
    [InlineData("POST", "api/v1/post-assessments/support-requests")] // tự tạo yêu cầu hỗ trợ
    [InlineData("PUT", "api/v1/platform/assessment-support/{requestId:guid}/mentor")] // tự phân công yêu cầu hỗ trợ
    [InlineData("POST", "api/v1/content-ai/module/suggest/stream")] // soạn khóa học
    public void Cannot_call(string verb, string route) =>
        EndpointCatalog.RoleCanCall(Role, verb, route).Should().BeFalse();

    [Fact]
    public void Business_endpoints_are_limited_to_trial_grading()
    {
        var shared = new[] { "api/v1/auth/", "api/v1/account/", "api/v1/notifications", "api/v1/me/dashboard" };
        // G5: a mentor the Platform Admin assigned to a support request writes that task's paper and grades its papers;
        // the use cases let them in only while the request is IN_PROGRESS (PostAssessmentSupportScope).
        var grading = new[]
        {
            "api/v1/mentor/", "api/v1/pulse/final-reviews", "api/v1/post-assessments/grading/", "api/v1/post-assessments/support-requests",
        };
        var supportPaper = new System.Text.RegularExpressions.Regex(@"^api/v1/post-assessments/tasks/\{taskId:guid\}/paper");
        var finalReviewAnalysis = EndpointCatalog.Find("POST", FinalReviewAnalysisRoute);
        EndpointCatalog.All.Where(e => e.Permissions.Count > 0 && EndpointCatalog.RoleCanCall(Role, e))
            .Where(e => e != finalReviewAnalysis)
            .Where(e => !supportPaper.IsMatch(e.Route))
            .Where(e => !shared.Concat(grading).Any(prefix => e.Route.StartsWith(prefix))).Select(e => e.ToString())
            .Should().BeEmpty();
    }

    [Fact]
    public void Only_mentors_can_analyze_a_course_final()
    {
        var endpoint = EndpointCatalog.Find("POST", FinalReviewAnalysisRoute);
        endpoint.Permissions.Should().Equal(Permissions.Trial.Review);
        RolePermissions.Defaults.Keys.Where(role => role != Role && EndpointCatalog.RoleCanCall(role, endpoint))
            .Should().BeEmpty();
    }

    [Fact]
    public void Only_mentors_reach_the_mentor_trial_endpoints()
    {
        var others = new[] { Roles.PlatformAdmin, Roles.Owner, Roles.Manager, Roles.Employee };
        EndpointCatalog.All.Where(e => e.Route.StartsWith("api/v1/mentor/"))
            .Where(e => others.Any(role => EndpointCatalog.RoleCanCall(role, e))).Select(e => e.ToString())
            .Should().BeEmpty();
    }
}
