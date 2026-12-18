using DigiTalent.Application.Common;
using DigiTalent.Application.UseCases.Feedbacks;
using FluentAssertions;
using FluentValidation.TestHelper;
using Xunit;

namespace DigiTalent.Tests.Feedback;

public class SafeUrlTests
{
    [Theory]
    [InlineData("/enterprise/dashboard?x=1")]
    [InlineData("/")]
    [InlineData("https://app.example.com/a")]
    [InlineData("HTTP://APP.EXAMPLE.COM/a")]
    [InlineData("http://localhost:5173/x")]
    [InlineData("  https://app.example.com/a  ")]
    public void IsHttpOrRelative_Accepts_WebAndSiteLinks(string value) =>
        SafeUrl.IsHttpOrRelative(value).Should().BeTrue();

    [Theory]
    [InlineData("JaVaScRiPt:alert(1)")]
    [InlineData(" javascript:x")]
    [InlineData("java\tscript:alert(1)")]
    [InlineData("java\nscript:alert(1)")]
    [InlineData("//evil.example/x")]
    [InlineData("/\\evil.example/x")]
    [InlineData("\\\\evil.example\\x")]
    [InlineData("data:text/html,x")]
    [InlineData("vbscript:x")]
    [InlineData("file:///etc/passwd")]
    [InlineData("ftp://example.com/x")]
    [InlineData("trang cá nhân")]
    [InlineData("example.com/x")]
    [InlineData("https://")]
    [InlineData("")]
    [InlineData(null)]
    public void IsHttpOrRelative_Rejects_EverythingElse(string? value) =>
        SafeUrl.IsHttpOrRelative(value).Should().BeFalse();

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("  JaVaScRiPt:alert(1)")]
    [InlineData("java\tscript:alert(1)")]
    [InlineData("data:text/html,x")]
    [InlineData("vbscript:x")]
    [InlineData("file:///etc/passwd")]
    [InlineData("blob:https://x/y")]
    public void HasDangerousScheme_Detects_ScriptAndDataUrls(string value) =>
        SafeUrl.HasDangerousScheme(value).Should().BeTrue();

    [Theory]
    [InlineData("Trang Lộ trình, khi bấm Bắt đầu khóa An toàn thông tin")]
    [InlineData("Lỗi: không mở được bài")]
    [InlineData("Trang chủ: nút Đăng nhập")]
    [InlineData("/enterprise/me/courses")]
    [InlineData("https://app.example.com/a")]
    [InlineData("")]
    [InlineData(null)]
    public void HasDangerousScheme_Allows_PlainDescriptionsAndLinks(string? value) =>
        SafeUrl.HasDangerousScheme(value).Should().BeFalse();

    private static CreateFeedbackInput Valid(string? pageUrl) => new()
    {
        Type = "BUG", Title = "Không mở được bài", Description = "Bấm vào bài học không có gì xảy ra.", PageUrl = pageUrl,
    };

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("JaVaScRiPt:alert(1)")]
    [InlineData(" javascript:x")]
    [InlineData("data:text/html,x")]
    [InlineData("vbscript:x")]
    public void CreateFeedback_Rejects_ActiveUrlInPageUrl(string pageUrl) =>
        new CreateFeedbackValidator().TestValidate(Valid(pageUrl))
            .ShouldHaveValidationErrorFor(x => x.PageUrl).WithErrorMessage("Địa chỉ trang không hợp lệ.");

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("/enterprise/me/courses")]
    [InlineData("https://app.example.com/a")]
    [InlineData("Trang Lộ trình, khi bấm Bắt đầu khóa An toàn thông tin")]
    [InlineData("Lỗi: không mở được bài")]
    public void CreateFeedback_Accepts_LinksAndPlainDescriptions(string? pageUrl) =>
        new CreateFeedbackValidator().TestValidate(Valid(pageUrl)).ShouldNotHaveValidationErrorFor(x => x.PageUrl);
}
