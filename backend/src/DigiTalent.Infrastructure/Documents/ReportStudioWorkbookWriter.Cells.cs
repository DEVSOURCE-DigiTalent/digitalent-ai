using System.Globalization;
using System.Text.Json;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;

namespace DigiTalent.Infrastructure.Documents;

public sealed partial class ReportStudioWorkbookWriter
{
    private enum Style : uint
    {
        Body, AlternateBody, Number, AlternateNumber, Date, AlternateDate,
        Header, Title, Brand, Detail, Section, KpiLabel, KpiValue, Timestamp, Link, Decimal, AlternateDecimal,
    }

    private static Stylesheet WorkbookStyles() => new(
        new NumberingFormats(
            new NumberingFormat { NumberFormatId = 164, FormatCode = "dd/mm/yyyy hh:mm" },
            new NumberingFormat { NumberFormatId = 165, FormatCode = "dd/mm/yyyy" }),
        new Fonts(
            WorkbookFont(10, "FF253A38"),
            WorkbookFont(10, "FFFFFFFF", new Bold()),
            WorkbookFont(18, "FF172F2C", new Bold()),
            WorkbookFont(10, "FF17735F", new Bold()),
            WorkbookFont(10, "FF536962", new Italic()),
            WorkbookFont(16, "FF144F44", new Bold()),
            WorkbookFont(10, "FF146E5D", new Underline())),
        new Fills(
            new Fill(new PatternFill { PatternType = PatternValues.None }),
            new Fill(new PatternFill { PatternType = PatternValues.Gray125 }),
            SolidFill("FFF4F8F6"),
            SolidFill("FF1B6053"),
            SolidFill("FFE6F3ED")),
        new Borders(new Border()),
        new CellStyleFormats(new CellFormat()),
        new CellFormats(
            Format(), Format(fill: 2),
            Format(format: 3, align: HorizontalAlignmentValues.Right),
            Format(fill: 2, format: 3, align: HorizontalAlignmentValues.Right),
            Format(format: 165, align: HorizontalAlignmentValues.Right),
            Format(fill: 2, format: 165, align: HorizontalAlignmentValues.Right),
            Format(font: 1, fill: 3, align: HorizontalAlignmentValues.Center),
            Format(font: 2), Format(font: 3), Format(font: 4), Format(font: 3),
            Format(font: 3, fill: 4), Format(font: 5, fill: 4, format: 3),
            Format(format: 164), Format(font: 6),
            Format(format: 4, align: HorizontalAlignmentValues.Right),
            Format(fill: 2, format: 4, align: HorizontalAlignmentValues.Right)),
        new CellStyles(new CellStyle { Name = "Normal", FormatId = 0, BuiltinId = 0 }));

    private static Font WorkbookFont(double points, string color, params OpenXmlElement[] decoration)
    {
        var font = new Font(decoration);
        font.Append(new FontSize { Val = points }, new Color { Rgb = color }, new FontName { Val = "Arial" });
        return font;
    }

    private static Fill SolidFill(string rgb) =>
        new(new PatternFill(new ForegroundColor { Rgb = rgb }, new BackgroundColor { Indexed = 64 })
        { PatternType = PatternValues.Solid });

    private static CellFormat Format(uint font = 0, uint fill = 0, uint format = 0, HorizontalAlignmentValues? align = null) =>
        new(new Alignment { Vertical = VerticalAlignmentValues.Center, Horizontal = align ?? HorizontalAlignmentValues.Left, WrapText = true })
        {
            FontId = font, FillId = fill, NumberFormatId = format, BorderId = 0, FormatId = 0,
            ApplyFont = true, ApplyFill = fill != 0, ApplyNumberFormat = format != 0, ApplyAlignment = true,
        };

    // Content supplied as text stays an inline string even if it starts with "=".
    private static Cell Text(string value, Style style = Style.Body) =>
        new(new InlineString(new Text(XmlText(value)) { Space = SpaceProcessingModeValues.Preserve }))
        { DataType = CellValues.InlineString, StyleIndex = (uint)style };

    private static string XmlText(string value) => string.Concat(value.EnumerateRunes()
        .Where(rune => rune.Value is 9 or 10 or 13 or >= 32 and not (0xFFFE or 0xFFFF))
        .Select(rune => rune.ToString()));

    private static Cell Number(double value, Style style) => new()
    {
        DataType = CellValues.Number, CellValue = new CellValue(value),
        StyleIndex = (uint)style,
    };

    private static Cell Value(JsonElement value, bool alternate, bool isDate)
    {
        if (isDate && TryDate(value, out var date))
            return Number(date.ToOADate(), alternate ? Style.AlternateDate : Style.Date);
        return value.ValueKind switch
        {
            JsonValueKind.Number => new Cell
            {
                DataType = CellValues.Number, CellValue = new CellValue(value.GetRawText()),
                StyleIndex = (uint)NumericStyle(value.GetDouble(), alternate),
            },
            JsonValueKind.String => Text(value.GetString()!, alternate ? Style.AlternateBody : Style.Body),
            _ => new Cell { StyleIndex = (uint)(alternate ? Style.AlternateBody : Style.Body) },
        };
    }

    private static Style NumericStyle(double value, bool alternate) => value == Math.Truncate(value)
        ? alternate ? Style.AlternateNumber : Style.Number
        : alternate ? Style.AlternateDecimal : Style.Decimal;

    private static string CellLabel(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.String => value.GetString() ?? "",
        JsonValueKind.Number => value.GetRawText(),
        _ => "",
    };

    private static string Address(int column, uint row) => $"{(char)('A' + column - 1)}{row}";

    private static string Range(string name, int column, uint first, uint last) =>
        $"'{name.Replace("'", "''")}'!${(char)('A' + column - 1)}${first}:${(char)('A' + column - 1)}${last}";

    private static Cell MetricCell(string name, int metricIndex, JsonElement value)
    {
        var target = $"'{name.Replace("'", "''")}'!$B${FirstDataRow + (uint)metricIndex}";
        var resultIsNumber = value.ValueKind == JsonValueKind.Number;
        return new Cell
        {
            DataType = resultIsNumber ? CellValues.Number : CellValues.String,
            CellFormula = new CellFormula($"IF(ISNUMBER({target}),{target},\"\")"),
            CellValue = new CellValue(resultIsNumber ? value.GetRawText() : ""),
            StyleIndex = (uint)Style.KpiValue,
        };
    }

    private sealed class SheetGrid
    {
        private readonly SortedDictionary<uint, Row> _rows = [];
        private readonly MergeCells _merges = new();
        private readonly Hyperlinks _links = new();

        public void Set(uint row, int column, Cell cell)
        {
            cell.CellReference = Address(column, row);
            GetRow(row).Append(cell);
        }

        public void Height(uint row, double height)
        {
            var target = GetRow(row);
            target.Height = height;
            target.CustomHeight = true;
        }

        public void Span(uint row, int start, int width, Cell cell, double height)
        {
            Set(row, start, cell);
            if (width > 1)
                _merges.Append(new MergeCell { Reference = $"{Address(start, row)}:{Address(start + width - 1, row)}" });
            Height(row, height);
        }

        public void Hyperlink(uint row, int start, int width, string text, string destination)
        {
            Span(row, start, width, Text(text, Style.Link), 22);
            _links.Append(new Hyperlink
            {
                Reference = Address(start, row),
                Location = $"'{destination.Replace("'", "''")}'!A1",
                Display = XmlText(text),
            });
        }

        public void Save(WorksheetPart part, IEnumerable<double> widths, string? tabColor = null, uint? freeze = null, string? filter = null)
        {
            var views = new SheetView { WorkbookViewId = 0, ShowGridLines = false };
            if (freeze.HasValue)
                views.Append(new Pane
                {
                    VerticalSplit = freeze.Value, TopLeftCell = Address(1, freeze.Value + 1),
                    ActivePane = PaneValues.BottomLeft, State = PaneStateValues.Frozen,
                });
            var columns = new Columns(widths.Select((width, index) =>
                new Column { Min = (uint)index + 1, Max = (uint)index + 1, Width = width, CustomWidth = true }));
            part.Worksheet = new Worksheet(new SheetViews(views), new SheetFormatProperties { DefaultRowHeight = 17 },
                columns, new SheetData(_rows.Values));
            if (tabColor is not null) part.Worksheet.PrependChild(new SheetProperties(new TabColor { Rgb = tabColor }));
            if (filter is not null) part.Worksheet.Append(new AutoFilter { Reference = filter });
            if (_merges.HasChildren) part.Worksheet.Append(_merges);
            if (_links.HasChildren) part.Worksheet.Append(_links);
            part.Worksheet.Save();
        }

        private Row GetRow(uint index)
        {
            if (!_rows.TryGetValue(index, out var row))
            {
                row = new Row { RowIndex = index };
                _rows.Add(index, row);
            }
            return row;
        }
    }
}
