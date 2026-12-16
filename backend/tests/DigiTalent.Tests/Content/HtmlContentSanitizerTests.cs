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

    // Exact outputs of HtmlSanitizer 8.1.870, identical on 11.0.88 (53-input comparison, docs/verification): pins the
    // behaviour the course editor relies on, so a later upgrade cannot change stored content unnoticed.
    [Theory]
    [InlineData("<p>Xin chào <strong>bạn</strong> &amp; <em>nhóm</em> <u>u</u> <s>s</s></p>", "<p>Xin chào <strong>bạn</strong> &amp; <em>nhóm</em> <u>u</u> <s>s</s></p>")]
    [InlineData("<ul><li>Một</li><li>Hai<ul><li>Hai-a</li></ul></li></ul><ol><li>1</li></ol>", "<ul><li>Một</li><li>Hai<ul><li>Hai-a</li></ul></li></ul><ol><li>1</li></ol>")]
    [InlineData("<p style='text-align: justify'>Đều</p><p style=\"text-align:right;\">Phải</p>", "<p style=\"text-align: justify\">Đều</p><p style=\"text-align: right\">Phải</p>")]
    [InlineData("<p style=\"text-align: center; color: red; background: url(javascript:alert(1))\">Chỉ căn lề</p>", "<p style=\"text-align: center\">Chỉ căn lề</p>")]
    [InlineData("<blockquote><p>Trích</p></blockquote><p>a<br>b</p>", "<blockquote><p>Trích</p></blockquote><p>a<br>b</p>")]
    [InlineData("<p onclick=\"a()\" id=\"x\" class=\"y\">sự kiện</p>", "<p>sự kiện</p>")]
    [InlineData("<a href=\"mailto:a@b.vn\">mail</a>", "<a href=\"mailto:a@b.vn\" target=\"_blank\" rel=\"noopener noreferrer\">mail</a>")]
    [InlineData("<a href=\"/enterprise/me/path\">tương đối</a>", "<a href=\"/enterprise/me/path\" target=\"_blank\" rel=\"noopener noreferrer\">tương đối</a>")]
    [InlineData("<script>alert(1)</script><p>an toàn</p>", "<p>an toàn</p>")]
    public void Output_is_pinned_for_editor_content(string input, string expected) =>
        _sanitizer.Sanitize(input).Should().Be(expected);

    [Theory]
    [InlineData("<a href=\"javascript:alert(1)\">x</a>")]
    [InlineData("<a href=\" JaVaScRiPt:alert(1)\">x</a>")]
    [InlineData("<a href=\"java\tscript:alert(1)\">x</a>")]
    [InlineData("<a href=\"java&#10;script:alert(1)\">x</a>")]
    [InlineData("<a href=\"&#x6A;avascript:alert(1)\">x</a>")]
    [InlineData("<a href=\"data:text/html,<script>alert(1)</script>\">x</a>")]
    [InlineData("<a href=\"vbscript:x\">x</a>")]
    [InlineData("<svg onload=alert(1)><circle/></svg>")]
    [InlineData("<math><mi xlink:href=\"javascript:alert(1)\">x</mi></math>")]
    [InlineData("<style>p{background:url(javascript:alert(1))}</style><p>s</p>")]
    [InlineData("<noscript><p title=\"</noscript><img src=x onerror=alert(1)>\"></noscript>")]
    [InlineData("<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>")]
    [InlineData("<iframe src=\"https://evil\"></iframe><object data=\"x\"></object><embed src=\"x\">")]
    [InlineData("<button formaction=\"javascript:alert(1)\">b</button><video><source onerror=alert(1)></video>")]
    [InlineData("<a href=\"https://example.com\" onclick=\"alert(1)\">x</a>")]
    [InlineData("<p style=\"text-align:center;behavior:url(x)\">b</p><p style=\"expression(alert(1))\">e</p>")]
    public void Known_attack_vectors_leave_nothing_executable(string input)
    {
        var result = _sanitizer.Sanitize(input);

        result.Should().NotMatchRegex("(?i)<script|<iframe|<svg|<style|<img|<form|<math|<object|<embed|<video|<button|\\bon\\w+\\s*=|javascript:|vbscript:|data:|expression\\(|behavior");
    }
}
