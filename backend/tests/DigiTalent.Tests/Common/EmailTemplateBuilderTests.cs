using DigiTalent.Application.Common.Email;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Common;

/// <summary>E-mail bodies sent for invitations, codes, password resets, receipts and notifications.</summary>
[Trait("Category", "Unit")]
public class EmailTemplateBuilderTests
{
    [Fact]
    [Trait("Case", "FE-02.5")]
    public void BuildInvitationEmail_WithNote_EncodesNameOrganizationLinkAndNote()
    {
        // Arrange
        const string link = "https://app.example.test/invitations/abc?x=1&y=2";

        // Act
        var html = EmailTemplateBuilder.BuildInvitationEmail("<Lan>", "A&B Co", link, "Đọc <b>kỹ</b>");

        // Assert
        html.Should().Contain("Xin chào &lt;Lan&gt;,")
            .And.Contain("<strong>A&amp;B Co</strong>")
            .And.Contain("href=\"https://app.example.test/invitations/abc?x=1&amp;y=2\"")
            .And.Contain("Ghi chú từ quản trị viên")
            .And.Contain("Đọc &lt;b&gt;kỹ&lt;/b&gt;")
            .And.NotContain("<Lan>");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("   ")]
    [Trait("Case", "FE-02.5")]
    public void BuildInvitationEmail_WithoutNote_OmitsTheAdministratorNote(string? note)
    {
        // Act
        var html = EmailTemplateBuilder.BuildInvitationEmail("Lan", "Org", "https://x.test/a", note);

        // Assert
        html.Should().NotContain("Ghi chú từ quản trị viên");
    }

    [Fact]
    [Trait("Case", "FE-02.2")]
    public void BuildVerificationOtpEmail_WithLink_ShowsCodeExpiryAndVerifyButton()
    {
        // Act
        var html = EmailTemplateBuilder.BuildVerificationOtpEmail("Minh", "123456", 10, "https://x.test/verify?c=1&d=2");

        // Assert
        html.Should().Contain(">123456<")
            .And.Contain("<strong>10 phút</strong>")
            .And.Contain("Xác thực tài khoản ngay")
            .And.Contain("href=\"https://x.test/verify?c=1&amp;d=2\"");
    }

    [Fact]
    [Trait("Case", "FE-02.2")]
    public void BuildVerificationOtpEmail_WithoutLink_UsesDefaultExpiryAndNoButton()
    {
        // Act
        var html = EmailTemplateBuilder.BuildVerificationOtpEmail("Minh", "654321");

        // Assert
        html.Should().Contain("<strong>15 phút</strong>")
            .And.NotContain("Xác thực tài khoản ngay");
    }

    [Fact]
    [Trait("Case", "FE-01.3")]
    public void BuildPasswordResetEmail_ValidInput_ContainsEncodedLinkAndExpiry()
    {
        // Act
        var html = EmailTemplateBuilder.BuildPasswordResetEmail("An & Binh", "https://x.test/reset?t=1&u=2", 45);

        // Assert
        html.Should().Contain("Xin chào An &amp; Binh,")
            .And.Contain("href=\"https://x.test/reset?t=1&amp;u=2\"")
            .And.Contain("<strong>45 phút</strong>")
            .And.Contain("<title>Yêu cầu đặt lại mật khẩu · DigiTalent AI</title>");
    }

    [Fact]
    [Trait("Case", "FE-05.3")]
    public void BuildPaymentReceiptEmail_ValidInput_ShowsOrderPlanAmountAndPaidTime()
    {
        // Arrange
        var paidAt = new DateTimeOffset(2026, 12, 5, 14, 30, 0, TimeSpan.FromHours(7));

        // Act
        var html = EmailTemplateBuilder.BuildPaymentReceiptEmail("Hoa", "DT<1>", "Plus", 1_990_000, paidAt, "https://x.test/me");

        // Assert
        html.Should().Contain("#DT&lt;1&gt;")
            .And.Contain(">Plus<")
            .And.Contain($"{1_990_000L:N0} đ")
            .And.Contain(paidAt.ToString("dd/MM/yyyy HH:mm"))
            .And.Contain("href=\"https://x.test/me\"");
    }

    [Fact]
    [Trait("Case", "FE-05.4")]
    public void BuildCourseAssignmentEmail_WithDueDate_ShowsCourseAndDueDate()
    {
        // Arrange
        var due = new DateOnly(2026, 12, 31);

        // Act
        var html = EmailTemplateBuilder.BuildCourseAssignmentEmail("Lan", "M1-B", "Dữ liệu <cơ bản>", due, "https://x.test/c");

        // Assert
        html.Should().Contain("M1-B · Dữ liệu &lt;cơ bản&gt;")
            .And.Contain("Hạn hoàn thành:</strong> " + due.ToString("dd/MM/yyyy"));
    }

    [Fact]
    [Trait("Case", "FE-05.4")]
    public void BuildCourseAssignmentEmail_WithoutDueDate_OmitsTheDeadline()
    {
        // Act
        var html = EmailTemplateBuilder.BuildCourseAssignmentEmail("Lan", "M1-B", "Dữ liệu", null, "https://x.test/c");

        // Assert
        html.Should().NotContain("Hạn hoàn thành");
    }

    [Fact]
    [Trait("Case", "FE-08.4")]
    public void BuildBroadcastNotificationEmail_WithDueDate_UsesOrganizationAsBadgeAndTitleAsHeading()
    {
        // Arrange
        var due = new DateOnly(2027, 1, 15);

        // Act
        var html = EmailTemplateBuilder.BuildBroadcastNotificationEmail("Lan", "A&B", "Hop <quy>", "Line 1\nLine 2", due, "https://x.test/n");

        // Assert
        html.Should().Contain("<title>Hop &lt;quy&gt; · DigiTalent AI</title>")
            .And.Contain("A&amp;B")
            .And.Contain("Line 1\nLine 2")
            .And.Contain("Thời hạn:</strong> " + due.ToString("dd/MM/yyyy"));
    }

    [Fact]
    [Trait("Case", "FE-08.4")]
    public void BuildBroadcastNotificationEmail_WithoutDueDate_OmitsTheDeadline()
    {
        // Act
        var html = EmailTemplateBuilder.BuildBroadcastNotificationEmail("Lan", "Org", "Tin", "Nội dung", null, "https://x.test/n");

        // Assert
        html.Should().NotContain("Thời hạn:");
    }

    [Fact]
    [Trait("Case", "FE-08.4")]
    public void BuildDeadlineReminderEmail_ValidInput_ShowsCourseAndEncodedDeadline()
    {
        // Act
        var html = EmailTemplateBuilder.BuildDeadlineReminderEmail("Lan", "M2-I", "An toan", "<31/12>", "https://x.test/c");

        // Assert
        html.Should().Contain("M2-I · An toan")
            .And.Contain("Thời hạn: &lt;31/12&gt;")
            .And.Contain("Tiếp tục học ngay");
    }

    [Fact]
    [Trait("Case", "FE-02.1")]
    public void BuildTrialEmail_Verify_ShowsTheCodeAndTheVerifyAction()
    {
        // Act
        var html = EmailTemplateBuilder.BuildTrialEmail("owner@x.test", "https://x.test/try?v=1&w=2", isVerify: true, code: "246810");

        // Assert
        html.Should().Contain("Xác minh tài khoản dùng thử")
            .And.Contain("Mã xác thực dùng thử")
            .And.Contain(">246810<")
            .And.Contain("Xác thực tài khoản ngay")
            .And.Contain("href=\"https://x.test/try?v=1&amp;w=2\"");
    }

    [Fact]
    [Trait("Case", "FE-02.5")]
    public void BuildTrialEmail_InviteWithoutCode_ShowsTheJoinActionOnly()
    {
        // Act
        var html = EmailTemplateBuilder.BuildTrialEmail("staff@x.test", "https://x.test/join", isVerify: false);

        // Assert
        html.Should().Contain("Lời mời tham gia không gian doanh nghiệp")
            .And.Contain("Tham gia không gian dùng thử")
            .And.NotContain("Mã xác thực dùng thử");
    }

    [Fact]
    [Trait("Case", "FE-08.4")]
    public void WrapInLayout_AnyTemplate_ProducesAFullDocumentWithTheCurrentYear()
    {
        // Act
        var html = EmailTemplateBuilder.BuildPasswordResetEmail("An", "https://x.test/r");

        // Assert
        html.Should().StartWith("<!DOCTYPE html>")
            .And.EndWith("</html>")
            .And.Contain($"&copy; {DateTime.UtcNow.Year} DigiTalent AI");
    }
}
