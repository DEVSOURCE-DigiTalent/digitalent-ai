using System.Globalization;
using DigiTalent.Application.Common.Interfaces;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;

namespace DigiTalent.Infrastructure.Documents;

/// <summary>
/// The post-learning assessment report as an .xlsx (spec §15): one table per sheet, the header row bold, frozen and
/// filtered, column widths from the content. Text that a spreadsheet would read as a formula (= + - @, tab, line break at
/// the start) gets a leading apostrophe.
/// </summary>
public sealed class AssessmentReportWorkbookWriter : IAssessmentReportWorkbookWriter
{
    private const uint HeaderStyle = 1;
    private const uint WrapStyle = 2;
    private const uint DecimalStyle = 3;
    private const int MaxWidth = 60;

    public byte[] Write(IReadOnlyList<WorkbookSheet> sheets)
    {
        using var output = new MemoryStream();
        using (var document = SpreadsheetDocument.Create(output, SpreadsheetDocumentType.Workbook))
        {
            document.PackageProperties.Creator = "DigiTalent AI";
            var workbook = document.AddWorkbookPart();
            workbook.Workbook = new Workbook(new Sheets());
            var styles = workbook.AddNewPart<WorkbookStylesPart>();
            styles.Stylesheet = Styles();
            styles.Stylesheet.Save();

            var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            uint sheetId = 1;
            foreach (var sheet in sheets)
            {
                var part = workbook.AddNewPart<WorksheetPart>();
                part.Worksheet = Worksheet(sheet);
                part.Worksheet.Save();
                workbook.Workbook.Sheets!.Append(new Sheet
                {
                    Id = workbook.GetIdOfPart(part),
                    SheetId = sheetId++,
                    Name = SheetName(sheet.Name, used),
                });
            }
            workbook.Workbook.Save();
        }
        return output.ToArray();
    }

    private static Worksheet Worksheet(WorkbookSheet sheet)
    {
        var columns = Math.Max(1, sheet.Headers.Count);
        var widths = Enumerable.Range(0, columns).Select(i => Width(sheet, i)).ToList();
        var data = new SheetData();
        var header = new Row { RowIndex = 1 };
        for (var i = 0; i < sheet.Headers.Count; i++)
        {
            header.Append(TextCell(Reference(i, 1), sheet.Headers[i], HeaderStyle));
        }
        data.Append(header);
        for (var r = 0; r < sheet.Rows.Count; r++)
        {
            var index = (uint)(r + 2);
            var row = new Row { RowIndex = index };
            var values = sheet.Rows[r];
            for (var c = 0; c < values.Count && c < columns; c++)
            {
                var cell = Cell(Reference(c, index), values[c]);
                if (cell != null)
                {
                    row.Append(cell);
                }
            }
            data.Append(row);
        }

        var worksheet = new Worksheet();
        worksheet.Append(new SheetViews(new SheetView(
            new Pane
            {
                VerticalSplit = 1D, TopLeftCell = "A2", ActivePane = PaneValues.BottomLeft, State = PaneStateValues.Frozen,
            },
            new Selection { Pane = PaneValues.BottomLeft, ActiveCell = "A2", SequenceOfReferences = new ListValue<StringValue> { InnerText = "A2" } })
        {
            WorkbookViewId = 0U,
        }));
        worksheet.Append(new Columns(widths.Select((width, i) => new Column
        {
            Min = (uint)(i + 1), Max = (uint)(i + 1), Width = width, CustomWidth = true,
        })));
        worksheet.Append(data);
        if (sheet.Headers.Count > 0)
        {
            var last = Reference(sheet.Headers.Count - 1, (uint)Math.Max(1, sheet.Rows.Count + 1));
            worksheet.Append(new AutoFilter { Reference = $"A1:{last}" });
        }
        return worksheet;
    }

    private static Cell? Cell(string reference, object? value) => value switch
    {
        null => null,
        string text when text.Length == 0 => null,
        string text => TextCell(reference, Safe(text), text.Contains('\n') ? WrapStyle : 0),
        int number => NumberCell(reference, number.ToString(CultureInfo.InvariantCulture), 0),
        long number => NumberCell(reference, number.ToString(CultureInfo.InvariantCulture), 0),
        decimal number => NumberCell(reference, number.ToString(CultureInfo.InvariantCulture), decimal.Truncate(number) == number ? 0 : DecimalStyle),
        double number => NumberCell(reference, number.ToString("R", CultureInfo.InvariantCulture), DecimalStyle),
        bool flag => TextCell(reference, flag ? "Có" : "Không", 0),
        _ => TextCell(reference, Safe(Convert.ToString(value, CultureInfo.InvariantCulture) ?? string.Empty), 0),
    };

    /// <summary>Text a spreadsheet must never run: a leading = + - @ (or tab, line break) is kept as text with an apostrophe.</summary>
    public static string Safe(string text) =>
        text.Length > 0 && text[0] is '=' or '+' or '-' or '@' or '\t' or '\r' or '\n' ? "'" + text : text;

    private static Cell TextCell(string reference, string text, uint style) => new()
    {
        CellReference = reference,
        DataType = CellValues.InlineString,
        StyleIndex = style,
        InlineString = new InlineString(new Text(Clean(text)) { Space = SpaceProcessingModeValues.Preserve }),
    };

    private static Cell NumberCell(string reference, string number, uint style) => new()
    {
        CellReference = reference,
        DataType = CellValues.Number,
        StyleIndex = style,
        CellValue = new CellValue(number),
    };

    /// <summary>Drops the control characters XML cannot hold (a tab and line breaks stay).</summary>
    private static string Clean(string text) =>
        new(text.Where(ch => ch is '\t' or '\n' or '\r' || !char.IsControl(ch)).ToArray());

    private static double Width(WorkbookSheet sheet, int column)
    {
        var longest = column < sheet.Headers.Count ? sheet.Headers[column].Length + 2 : 8;
        foreach (var row in sheet.Rows.Take(500))
        {
            if (column < row.Count && row[column] is { } value)
            {
                var text = Convert.ToString(value, CultureInfo.InvariantCulture) ?? string.Empty;
                longest = Math.Max(longest, text.Split('\n').Max(line => line.Length) + 1);
            }
        }
        return Math.Clamp(longest, 8, MaxWidth);
    }

    public static string Reference(int column, uint row)
    {
        var name = string.Empty;
        var index = column + 1;
        while (index > 0)
        {
            var rest = (index - 1) % 26;
            name = (char)('A' + rest) + name;
            index = (index - 1) / 26;
        }
        return name + row.ToString(CultureInfo.InvariantCulture);
    }

    /// <summary>A sheet name Excel accepts: ≤ 31 characters, none of : \ / ? * [ ], unique.</summary>
    private static string SheetName(string name, HashSet<string> used)
    {
        var clean = new string(name.Where(ch => ch is not (':' or '\\' or '/' or '?' or '*' or '[' or ']')).ToArray()).Trim();
        if (clean.Length == 0)
        {
            clean = "Sheet";
        }
        clean = clean.Length > 31 ? clean[..31] : clean;
        var candidate = clean;
        for (var i = 2; !used.Add(candidate); i++)
        {
            var suffix = $" ({i})";
            candidate = (clean.Length + suffix.Length > 31 ? clean[..(31 - suffix.Length)] : clean) + suffix;
        }
        return candidate;
    }

    private static Stylesheet Styles() => new(
        new NumberingFormats(new NumberingFormat { NumberFormatId = 164U, FormatCode = "0.0#" }) { Count = 1U },
        new Fonts(
            new Font(new FontSize { Val = 11D }, new FontName { Val = "Calibri" }),
            new Font(new Bold(), new FontSize { Val = 11D }, new Color { Rgb = "FFFFFFFF" }, new FontName { Val = "Calibri" })) { Count = 2U },
        new Fills(
            new Fill(new PatternFill { PatternType = PatternValues.None }),
            new Fill(new PatternFill { PatternType = PatternValues.Gray125 }),
            new Fill(new PatternFill(new ForegroundColor { Rgb = "FF1B6254" }) { PatternType = PatternValues.Solid })) { Count = 3U },
        new Borders(new Border()) { Count = 1U },
        new CellStyleFormats(new CellFormat()) { Count = 1U },
        new CellFormats(
            new CellFormat(),
            new CellFormat(new Alignment { Vertical = VerticalAlignmentValues.Center, WrapText = true })
            {
                FontId = 1U, FillId = 2U, ApplyFont = true, ApplyFill = true, ApplyAlignment = true,
            },
            new CellFormat(new Alignment { Vertical = VerticalAlignmentValues.Top, WrapText = true }) { ApplyAlignment = true },
            new CellFormat { NumberFormatId = 164U, ApplyNumberFormat = true }) { Count = 4U });
}
