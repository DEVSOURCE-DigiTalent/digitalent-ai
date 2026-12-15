using DigiTalent.Infrastructure.Content;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Content;

/// <summary>Behaviour that must survive a HtmlSanitizer / AngleSharp upgrade.</summary>
public class HtmlContentSanitizerTests
{
    private readonly HtmlContentSanitizer _sanitizer = new();

    [Fact]
    public void Removes_script_and_event_handlers()
    {
        var result = _sanitizer.Sanitize("<p onclick=\"x()\">Chào<script>alert(1)</script><img src=x onerror=alert(1)></p>");

        result.Should().NotContainEquivalentOf("script");
        result.Should().NotContainEquivalentOf("onclick");
        result.Should().NotContainEquivalentOf("onerror");
        result.Should().NotContainEquivalentOf("<img");
        result.Should().Contain("Chào");
    }

    [Fact]
    public void Drops_javascript_links_and_keeps_https_links_with_safe_rel()
    {
        var bad = _sanitizer.Sanitize("<a href=\"javascript:alert(1)\">x</a>");
        var good = _sanitizer.Sanitize("<a href=\"https://example.com/a\">x</a>");

        bad.Should().NotContainEquivalentOf("javascript:");
        good.Should().Contain("href=\"https://example.com/a\"");
        good.Should().Contain("rel=\"noopener noreferrer\"").And.Contain("target=\"_blank\"");
    }

    [Fact]
    public void Keeps_course_formatting_and_text_align_only()
    {
        var result = _sanitizer.Sanitize("<h2>Tiêu đề</h2><p style=\"text-align:center;color:red\"><strong>Đậm</strong></p><ul><li>a</li></ul>");

        result.Should().Contain("<h2>Tiêu đề</h2>").And.Contain("<strong>Đậm</strong>").And.Contain("<li>a</li>");
        result.Should().Contain("text-align").And.NotContain("color");
    }

    [Fact]
    public void Empty_input_returns_empty_string()
    {
        _sanitizer.Sanitize(null).Should().BeEmpty();
        _sanitizer.Sanitize("   ").Should().BeEmpty();
    }
}
