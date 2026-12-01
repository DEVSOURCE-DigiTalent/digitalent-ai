using System.Globalization;
using System.Text;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Circulars;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;

namespace DigiTalent.Infrastructure.Documents;

/// <summary>
/// A circular as a Word file, laid out like an administrative text: A4, Times New Roman 13 pt, left margin 3 cm. The
/// identity, the DigiTalent course levels with the bậc they cover, then each domain (heading 1), competency (heading 2)
/// and level (heading 3) with its context sentence and its requirements as bullets; page numbers in the footer.
/// Headings carry outline levels, so Word's navigation pane and table of contents follow the framework.
/// </summary>
public sealed class CircularWordWriter : ICircularDocumentWriter
{
    private const string Font = "Times New Roman";
    private const string Accent = "156C70";
    private static readonly CultureInfo Vietnamese = CultureInfo.GetCultureInfo("vi-VN");

    public byte[] Word(CircularDocument document)
    {
        using var stream = new MemoryStream();
        using (var word = WordprocessingDocument.Create(stream, WordprocessingDocumentType.Document))
        {
            word.PackageProperties.Title = document.Name;
            word.PackageProperties.Subject = document.Title;
            word.PackageProperties.Creator = "DigiTalent AI";

            var main = word.AddMainDocumentPart();
            main.AddNewPart<StyleDefinitionsPart>().Styles = Styles();
            main.AddNewPart<NumberingDefinitionsPart>().Numbering = Bullets();
            var footer = main.AddNewPart<FooterPart>();
            footer.Footer = Footer(document);

            var body = new Body();
            Write(body, document);
            body.Append(new SectionProperties(
                new FooterReference { Type = HeaderFooterValues.Default, Id = main.GetIdOfPart(footer) },
                new PageSize { Width = 11906U, Height = 16838U },
                new PageMargin { Top = 1134, Right = 1134U, Bottom = 1134, Left = 1701U, Header = 709U, Footer = 709U, Gutter = 0U }));
            main.Document = new Document(body);
        }

        return stream.ToArray();
    }

    private static void Write(Body body, CircularDocument d)
    {
        body.Append(Paragraph("Title", d.Name.ToUpper(Vietnamese)));
        body.Append(Paragraph("Subtitle", d.Title));
        var meta = new[]
        {
            d.Issuer,
            d.IssuedOn is { } issued ? $"ban hành ngày {Day(issued)}" : null,
            d.EffectiveOn is { } effective ? $"hiệu lực từ ngày {Day(effective)}" : null,
        }.Where(s => !string.IsNullOrWhiteSpace(s));
        body.Append(Paragraph("Meta", string.Join(" · ", meta)));
        if (!d.Published) body.Append(Paragraph("Meta", "Bản đang soạn, chưa xuất bản."));
        if (d.BasedOnName != null) body.Append(Paragraph("Normal", $"Sửa đổi, bổ sung {d.BasedOnName}.", italic: true));
        if (!string.IsNullOrWhiteSpace(d.ChangeNote)) body.Append(Paragraph("Normal", d.ChangeNote));

        body.Append(Paragraph("Heading1", "Mức khóa học của DigiTalent"));
        body.Append(Paragraph("Normal", "Mỗi mức khóa học dạy các bậc sau của thông tư; Trợ lý soạn nội dung chỉ dùng yêu cầu của các bậc này."));
        body.Append(LevelTable(d.Content));
        if (!string.IsNullOrWhiteSpace(d.Content.Note)) body.Append(Paragraph("Normal", d.Content.Note, italic: true));

        foreach (var domain in d.Content.Domains.OrderBy(x => x.Number))
        {
            body.Append(Paragraph("Heading1", $"Miền {domain.Number}. {domain.Name}"));
            if (!string.IsNullOrWhiteSpace(domain.Overview)) body.Append(Paragraph("Normal", domain.Overview));
            if (!string.IsNullOrWhiteSpace(domain.Description)) body.Append(Paragraph("Normal", domain.Description));

            foreach (var competency in domain.Competencies)
            {
                body.Append(Paragraph("Heading2", $"{competency.Code}. {competency.Name}"));
                if (!string.IsNullOrWhiteSpace(competency.Description)) body.Append(Paragraph("Normal", competency.Description));

                foreach (var level in competency.Levels.OrderBy(l => l.Bac))
                {
                    body.Append(Paragraph("Heading3", string.IsNullOrWhiteSpace(level.Tier) ? $"Bậc {level.Bac}" : $"Bậc {level.Bac} · {level.Tier}"));
                    if (!string.IsNullOrWhiteSpace(level.Context)) body.Append(Paragraph("Normal", level.Context, italic: true));
                    foreach (var outcome in level.Outcomes.Where(o => !string.IsNullOrWhiteSpace(o)))
                    {
                        body.Append(Bullet(outcome));
                    }
                }
            }
        }
    }

    private static Table LevelTable(CircularContent content)
    {
        var border = () => new BorderType[]
        {
            new TopBorder { Val = BorderValues.Single, Size = 4U, Color = "A9D9D0" },
            new LeftBorder { Val = BorderValues.Single, Size = 4U, Color = "A9D9D0" },
            new BottomBorder { Val = BorderValues.Single, Size = 4U, Color = "A9D9D0" },
            new RightBorder { Val = BorderValues.Single, Size = 4U, Color = "A9D9D0" },
            new InsideHorizontalBorder { Val = BorderValues.Single, Size = 4U, Color = "A9D9D0" },
            new InsideVerticalBorder { Val = BorderValues.Single, Size = 4U, Color = "A9D9D0" },
        };
        var table = new Table(
            new TableProperties(
                new TableWidth { Width = "5000", Type = TableWidthUnitValues.Pct },
                new TableBorders(border()),
                new TableCellMarginDefault(
                    new TopMargin { Width = "60", Type = TableWidthUnitValues.Dxa },
                    new TableCellLeftMargin { Width = 100, Type = TableWidthValues.Dxa },
                    new BottomMargin { Width = "60", Type = TableWidthUnitValues.Dxa },
                    new TableCellRightMargin { Width = 100, Type = TableWidthValues.Dxa })),
            new TableGrid(new GridColumn { Width = "3000" }, new GridColumn { Width = "6000" }));

        table.Append(Row(true, "Mức khóa học", "Bậc của thông tư"));
        foreach (var level in CircularRules.CourseLevels)
        {
            var bacs = content.SystemLevels.GetValueOrDefault(level.ToString())?.Bac.Order().ToList() ?? new List<int>();
            table.Append(Row(false, CircularFramework.LevelName(level), bacs.Count == 0 ? "Chưa gắn" : "Bậc " + string.Join(", ", bacs)));
        }
        return table;
    }

    private static TableRow Row(bool head, string first, string second)
    {
        TableCell Cell(string text, string width) => new(
            new TableCellProperties(
                new TableCellWidth { Width = width, Type = TableWidthUnitValues.Dxa },
                head ? new Shading { Val = ShadingPatternValues.Clear, Color = "auto", Fill = "E3F3EF" } : new Shading { Val = ShadingPatternValues.Nil }),
            new Paragraph(
                new ParagraphProperties(new SpacingBetweenLines { Before = "0", After = "0" }),
                TextRun(text, bold: head)));
        return new TableRow(Cell(first, "3000"), Cell(second, "6000"));
    }

    private static Footer Footer(CircularDocument d)
    {
        var note = $"{d.Name} · xuất từ DigiTalent AI ngày {Day(DateOnly.FromDateTime(d.ExportedAt.ToOffset(TimeSpan.FromHours(7)).DateTime))} · sửa lần {d.Revision} · trang ";
        return new Footer(new Paragraph(
            new ParagraphProperties(new ParagraphStyleId { Val = "FooterNote" }),
            TextRun(note),
            new SimpleField(TextRun("1")) { Instruction = " PAGE " },
            TextRun("/"),
            new SimpleField(TextRun("1")) { Instruction = " NUMPAGES " }));
    }

    private static Paragraph Paragraph(string style, string? text, bool italic = false)
    {
        var paragraph = new Paragraph(new ParagraphProperties(new ParagraphStyleId { Val = style }));
        var lines = Clean(text).Split('\n');
        for (var i = 0; i < lines.Length; i++)
        {
            if (i > 0) paragraph.Append(new Run(new Break()));
            paragraph.Append(TextRun(lines[i], italic: italic));
        }
        return paragraph;
    }

    private static Paragraph Bullet(string text) => new(
        new ParagraphProperties(
            new ParagraphStyleId { Val = "ListBullet" },
            new NumberingProperties(new NumberingLevelReference { Val = 0 }, new NumberingId { Val = 1 })),
        TextRun(Clean(text).Replace('\n', ' ')));

    private static Run TextRun(string text, bool bold = false, bool italic = false)
    {
        var run = new Run();
        if (bold || italic)
        {
            var properties = new RunProperties();
            if (bold) properties.Append(new Bold());
            if (italic) properties.Append(new Italic());
            run.Append(properties);
        }
        run.Append(new Text(text) { Space = SpaceProcessingModeValues.Preserve });
        return run;
    }

    /// <summary>Text typed by people may hold characters XML cannot carry (e.g. a vertical tab pasted from Word).</summary>
    private static string Clean(string? text)
    {
        var builder = new StringBuilder();
        foreach (var c in (text ?? string.Empty).Replace("\r\n", "\n").Replace('\r', '\n'))
        {
            if (c == '\n' || c == '\t' || c >= ' ') builder.Append(c);
        }
        return builder.ToString().Trim();
    }

    private static string Day(DateOnly day) => day.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture);

    private static Styles Styles() => new(
        new DocDefaults(
            new RunPropertiesDefault(new RunPropertiesBaseStyle(
                new RunFonts { Ascii = Font, HighAnsi = Font, ComplexScript = Font, EastAsia = Font },
                new FontSize { Val = "26" },
                new FontSizeComplexScript { Val = "26" },
                new Languages { Val = "vi-VN" })),
            new ParagraphPropertiesDefault(new ParagraphPropertiesBaseStyle(
                new SpacingBetweenLines { After = "120", Line = "288", LineRule = LineSpacingRuleValues.Auto },
                new Justification { Val = JustificationValues.Both }))),
        Style("Normal", "Normal", basedOn: null, isDefault: true),
        Style("Title", "Title", size: 32, bold: true, center: true, before: 0, after: 60, color: Accent),
        Style("Subtitle", "Subtitle", size: 28, bold: true, center: true, after: 60),
        Style("Meta", "Meta", size: 24, italic: true, center: true, after: 240, color: "475569"),
        Style("Heading1", "heading 1", size: 28, bold: true, outline: 0, before: 360, after: 120, color: Accent, keepNext: true, left: true),
        Style("Heading2", "heading 2", size: 26, bold: true, outline: 1, before: 240, after: 80, keepNext: true, left: true),
        Style("Heading3", "heading 3", size: 26, bold: true, italic: true, outline: 2, before: 160, after: 40, color: "334155", keepNext: true, left: true),
        Style("ListBullet", "List Bullet", after: 60),
        Style("FooterNote", "Footer note", size: 18, center: true, after: 0, color: "64748B"));

    private static Style Style(string id, string name, string? basedOn = "Normal", bool isDefault = false, int? size = null,
        bool bold = false, bool italic = false, bool center = false, bool left = false, int? outline = null,
        int? before = null, int? after = null, string? color = null, bool keepNext = false)
    {
        var paragraph = new StyleParagraphProperties();
        if (keepNext) paragraph.Append(new KeepNext());
        if (before != null || after != null)
        {
            paragraph.Append(new SpacingBetweenLines { Before = (before ?? 0).ToString(), After = (after ?? 120).ToString() });
        }
        if (center) paragraph.Append(new Justification { Val = JustificationValues.Center });
        else if (left) paragraph.Append(new Justification { Val = JustificationValues.Left });
        if (outline != null) paragraph.Append(new OutlineLevel { Val = outline.Value });

        var run = new StyleRunProperties();
        if (bold) run.Append(new Bold());
        if (italic) run.Append(new Italic());
        if (color != null) run.Append(new Color { Val = color });
        if (size != null)
        {
            run.Append(new FontSize { Val = size.Value.ToString() });
            run.Append(new FontSizeComplexScript { Val = size.Value.ToString() });
        }

        var style = new Style { Type = StyleValues.Paragraph, StyleId = id };
        if (isDefault) style.Default = true;
        style.Append(new StyleName { Val = name });
        if (basedOn != null) style.Append(new BasedOn { Val = basedOn });
        style.Append(new NextParagraphStyle { Val = "Normal" });
        style.Append(new PrimaryStyle());
        if (paragraph.HasChildren) style.Append(paragraph);
        if (run.HasChildren) style.Append(run);
        return style;
    }

    /// <summary>One bullet list ("–" at 0.63 cm, hanging), used by every requirement.</summary>
    private static Numbering Bullets() => new(
        new AbstractNum(
            new MultiLevelType { Val = MultiLevelValues.SingleLevel },
            new Level(
                new StartNumberingValue { Val = 1 },
                new NumberingFormat { Val = NumberFormatValues.Bullet },
                new LevelText { Val = "–" },
                new LevelJustification { Val = LevelJustificationValues.Left },
                new PreviousParagraphProperties(new Indentation { Left = "720", Hanging = "360" }))
            { LevelIndex = 0 })
        { AbstractNumberId = 1 },
        new NumberingInstance(new AbstractNumId { Val = 1 }) { NumberID = 1 });
}
