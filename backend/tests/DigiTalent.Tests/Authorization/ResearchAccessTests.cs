using DigiTalent.Domain.Constants.Authorization;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Authorization;

/// <summary>
/// RND (rnd.*@ accounts): the company's R&D customises the courses it bought, decides on DigiTalent course updates and
/// reads the digital news. It is not a learner and does not administer the company (IT-03, sixth role).
/// </summary>
[Trait("Case", "IT-03")]
public class ResearchAccessTests
{
    private const string Role = Roles.Research;
    private const string OpenReviewRoute = "api/v1/enterprise/rnd/courses/{id:guid}/review/open";

    [Theory]
    [InlineData("GET", "api/v1/enterprise/rnd/access")] // RD-01 ai đang tùy chỉnh
    [InlineData("GET", "api/v1/enterprise/rnd/courses")] // RD-01 danh sách khóa
    [InlineData("GET", "api/v1/enterprise/rnd/courses/{id:guid}/editor")] // RD-01 mở bản doanh nghiệp
    [InlineData("PUT", "api/v1/enterprise/rnd/courses/{id:guid}/editor")] // RD-01 lưu bản nháp
    [InlineData("POST", "api/v1/enterprise/rnd/apply")] // RD-01 áp dụng nhiều khóa
    [InlineData("POST", "api/v1/enterprise/rnd/courses/{id:guid}/review/approve")] // duyệt khóa mới mua
    [InlineData("GET", "api/v1/course-updates")] // cập nhật khóa học
    [InlineData("POST", "api/v1/course-updates/apply")] // áp dụng phiên bản mới
    [InlineData("POST", "api/v1/course-updates/keep")] // giữ bản hiện tại
    [InlineData("POST", "api/v1/content-ai/module/suggest/stream")] // AI gợi ý nội dung
    [InlineData("POST", "api/v1/content-ai/module/check")] // AI kiểm tra theo thông tư
    [InlineData("PUT", "api/v1/content-ai/circular")] // chọn thông tư cho AI
    [InlineData("GET", "api/v1/digital-news/overview")] // bản tin số & AI
    [InlineData("POST", "api/v1/digital-news/refresh")] // cập nhật bản tin
    [InlineData("GET", "api/v1/post-assessments/support-requests")] // RD-02 yêu cầu soạn / chấm bài đánh giá sau học
    [InlineData("POST", "api/v1/post-assessments/support-requests/{requestId:guid}/complete")] // RD-02 báo xong
    [InlineData("PUT", "api/v1/post-assessments/tasks/{taskId:guid}/paper/sections/{sectionId:guid}")] // soạn đề hộ (chỉ khi đang hỗ trợ)
    [InlineData("PUT", "api/v1/post-assessments/grading/{assignmentId:guid}/evaluation")] // chấm hộ
    [InlineData("GET", "api/v1/auth/me")] // phiên đăng nhập
    [InlineData("GET", "api/v1/account/profile")] // hồ sơ của tôi
    [InlineData("POST", "api/v1/account/change-password")] // đổi mật khẩu
    public void Can_call(string verb, string route) =>
        EndpointCatalog.RoleCanCall(Role, verb, route).Should().BeTrue();

    [Theory]
    [InlineData("PUT", "api/v1/enterprise/rnd/settings")] // bật / tắt R&D là việc của chủ doanh nghiệp
    [InlineData("POST", OpenReviewRoute)] // mở khóa ngay cho nhân viên (chủ doanh nghiệp)
    [InlineData("POST", "api/v1/content-ai/circulars/import")] // nhập thông tư (Platform Admin)
    [InlineData("GET", "api/v1/members")] // thành viên
    [InlineData("POST", "api/v1/members/invitations")] // mời thành viên
    [InlineData("GET", "api/v1/employees")] // hồ sơ nhân viên
    [InlineData("GET", "api/v1/workforce")] // nhân sự
    [InlineData("POST", "api/v1/courses/{id:guid}/purchase")] // mua khóa học
    [InlineData("PUT", "api/v1/capability-ceilings/positions/{code}")] // khung năng lực theo vị trí
    [InlineData("GET", "api/v1/me/pulse/overview")] // R&D không phải người học
    [InlineData("POST", "api/v1/me/pulse/courses/{courseId:guid}/final")] // nộp bài cuối khóa
    [InlineData("GET", "api/v1/pulse/final-reviews")] // chấm bài cuối khóa
    [InlineData("POST", "api/v1/assistant/chat")] // trợ lý AI (OWNER / MANAGER / EMPLOYEE)
    [InlineData("GET", "api/v1/platform/overview")] // console quản trị nền tảng
    [InlineData("GET", "api/v1/mentor/trials")] // chấm dùng thử
    [InlineData("POST", "api/v1/post-assessments/tasks/{taskId:guid}/assignments")] // giao bài (trưởng phòng / chủ doanh nghiệp)
    [InlineData("POST", "api/v1/post-assessments/tasks/{taskId:guid}/publish")] // công bố kết quả
    [InlineData("GET", "api/v1/post-assessments/campaigns")] // đợt đánh giá
    [InlineData("POST", "api/v1/post-assessments/support-requests")] // R&D không tự tạo yêu cầu
    [InlineData("GET", "api/v1/me/post-assessments")] // R&D không làm bài
    public void Cannot_call(string verb, string route) =>
        EndpointCatalog.RoleCanCall(Role, verb, route).Should().BeFalse();

    [Fact]
    public void Business_endpoints_are_limited_to_course_customisation_updates_and_news()
    {
        var allowed = new[]
        {
            "api/v1/auth/", "api/v1/account/", "api/v1/me/dashboard", "api/v1/enterprise/rnd/", "api/v1/course-updates", "api/v1/content-ai/", "api/v1/digital-news",
            "api/v1/notifications",
            // G5: R&D writes or grades a post-learning paper only for a support request it took (PostAssessmentSupportScope).
            "api/v1/post-assessments/grading/", "api/v1/post-assessments/support-requests",
        };
        var supportPaper = new System.Text.RegularExpressions.Regex(@"^api/v1/post-assessments/tasks/\{taskId:guid\}/paper");
        EndpointCatalog.All.Where(e => e.Permissions.Count > 0 && EndpointCatalog.RoleCanCall(Role, e))
            .Where(e => !supportPaper.IsMatch(e.Route))
            .Where(e => !allowed.Any(prefix => e.Route.StartsWith(prefix))).Select(e => e.ToString())
            .Should().BeEmpty();
    }

    [Fact]
    public void Only_the_owner_and_RnD_customise_the_company_courses()
    {
        var others = RolePermissions.Defaults.Keys.Where(role => role is not Roles.Owner and not Roles.Research).ToList();
        EndpointCatalog.All.Where(e => e.Route.StartsWith("api/v1/enterprise/rnd/") && e.Route != OpenReviewRoute)
            .Where(e => others.Any(role => EndpointCatalog.RoleCanCall(role, e))).Select(e => e.ToString())
            .Should().BeEmpty();
    }

    // IT-03: RND_REVIEW_REQUESTED and COURSE_UPDATE_AVAILABLE are sent to R&D and its topbar bell calls GET /notifications.
    [Theory]
    [InlineData("GET", "api/v1/notifications")]
    [InlineData("PUT", "api/v1/notifications/{id:guid}/read")]
    public void Can_read_the_notifications_sent_to_RnD(string verb, string route) =>
        EndpointCatalog.RoleCanCall(Role, verb, route).Should().BeTrue();
}
