using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Circulars;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.AI.Frameworks;
using DigiTalent.Infrastructure.Documents;
using DigiTalent.Infrastructure.Persistence;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Validation;
using DocumentFormat.OpenXml.Wordprocessing;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Tests.Platform;

/// <summary>PA-19 "Tải xuống → Word": a valid .docx with the whole framework, named after the circular's number.</summary>
public class CircularWordTests
{
    private static CircularDocument Tt02(bool published = true) => new(
        "Thông tư 02/2025/TT-BGDĐT", Tt02Framework.Title, Tt02Framework.Issuer, Tt02Framework.IssuedOn, Tt02Framework.EffectiveOn,
        null, "Ghi chú\u000b có ký tự lạ", published, 3, new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero), Tt02Framework.Content());

    [Fact]
    public void The_word_file_is_valid_open_xml_with_every_requirement()
    {
        var bytes = new CircularWordWriter().Word(Tt02());

        using var stream = new MemoryStream(bytes);
        using var word = WordprocessingDocument.Open(stream, false);
        new OpenXmlValidator().Validate(word).Select(e => $"{e.Path?.XPath}: {e.Description}").Should().BeEmpty();

        var paragraphs = word.MainDocumentPart!.Document!.Body!.Elements<Paragraph>().ToList();
        string StyleOf(Paragraph p) => p.ParagraphProperties?.ParagraphStyleId?.Val?.Value ?? "";
        paragraphs.First().InnerText.Should().Be("THÔNG TƯ 02/2025/TT-BGDĐT");
        paragraphs.Where(p => StyleOf(p) == "Heading1").Select(p => p.InnerText).Should()
            .Contain("Miền 6. Ứng dụng trí tuệ nhân tạo").And.Contain("Mức khóa học của DigiTalent");
        paragraphs.Count(p => StyleOf(p) == "Heading2").Should().Be(24);
        paragraphs.Count(p => StyleOf(p) == "ListBullet").Should().Be(421);
        paragraphs.Select(p => p.InnerText).Should().Contain(t => t.Contains("hiệu lực từ ngày 11/03/2025"));
        word.MainDocumentPart.Document.Body.Elements<Table>().Single().InnerText.Should().Contain("Trung cấp").And.Contain("Bậc 3, 4");
        word.MainDocumentPart.FooterParts.Single().Footer!.InnerText.Should().Contain("sửa lần 3");
        word.PackageProperties.Title.Should().Be("Thông tư 02/2025/TT-BGDĐT");
    }

    [Fact]
    public void A_draft_says_it_is_not_published()
    {
        using var stream = new MemoryStream(new CircularWordWriter().Word(Tt02(published: false)));
        using var word = WordprocessingDocument.Open(stream, false);
        word.MainDocumentPart!.Document!.Body!.InnerText.Should().Contain("Bản đang soạn, chưa xuất bản.");
    }

    [Fact]
    public async Task The_download_is_named_after_the_number()
    {
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase($"circular-word-{Guid.NewGuid():N}").Options);
        var circular = new PlatformCircular
        {
            DocumentNumber = "05/2027/TT-BGDĐT", Title = "Sửa đổi", Status = CircularStatus.Draft,
            Content = CircularRules.Serialize(Tt02Framework.Content()),
        };
        db.PlatformCirculars.Add(circular);
        await db.SaveChangesAsync();

        var file = await new ExportPlatformCircularWordUseCase(db, new CircularWordWriter())
            .ExecuteAsync(new ExportPlatformCircularWordUseCaseInput { Id = circular.Id });

        file.FileName.Should().Be("thong-tu-05-2027-tt-bgddt.docx");
        file.ContentType.Should().Be(ExportPlatformCircularWordUseCase.WordContentType);
        file.Content.Should().NotBeEmpty();
    }
}
