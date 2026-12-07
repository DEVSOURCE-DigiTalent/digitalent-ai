using System.Globalization;
using System.Text.Json;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.ReportStudio.ExportReport;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;

namespace DigiTalent.Infrastructure.Documents;

public sealed partial class ReportStudioWorkbookWriter : IReportStudioWorkbookWriter
{
    private const uint DataHeader = 8;
    private const uint FirstDataRow = DataHeader + 1;
    private const int SummaryWidth = 12;
    private const string SummaryName = "Tổng quan";

    public byte[] Write(string title, string department, DateTimeOffset generatedAt, IReadOnlyList<ReportExportSheet> sheets)
    {
        using var output = new MemoryStream();
        using (var document = SpreadsheetDocument.Create(output, SpreadsheetDocumentType.Workbook))
        {
            var workbook = document.AddWorkbookPart();
            workbook.Workbook = new Workbook(new BookViews(new WorkbookView()), new Sheets());
            var styles = workbook.AddNewPart<WorkbookStylesPart>();
            styles.Stylesheet = WorkbookStyles();
            styles.Stylesheet.Save();

            var summary = Sheet(workbook, SummaryName);
            var usedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { SummaryName, "History" };
            var sources = sheets.Select(sheet =>
            {
                var kind = sheet.Kind ?? InferKind(sheet);
                var name = UniqueSheetName(kind, sheet.Name, usedNames);
                return new ChartSource(name, kind, sheet, sheet.Caption ?? CaptionFor(kind));
            }).ToArray();

            BuildSummary(summary, title, department, generatedAt, sources);
            foreach (var source in sources)
                BuildDetail(Sheet(workbook, source.Name), department, source);

            workbook.Workbook.Save();
        }
        return output.ToArray();
    }

    private static void BuildSummary(WorksheetPart part, string title, string department, DateTimeOffset generatedAt, ChartSource[] sources)
    {
        var cells = new SheetGrid();
        cells.Height(1, 9);
        cells.Span(2, 1, SummaryWidth, Text("DigiTalent AI", Style.Brand), 19);
        cells.Span(3, 1, SummaryWidth, Text(title, Style.Title), 44);
        cells.Span(4, 1, 2, Text("Phòng ban", Style.Section), 25);
        cells.Span(4, 3, 4, Text(department), 25);
        cells.Span(4, 7, 3, Text("Thời điểm dữ liệu (UTC+7)", Style.Section), 25);
        cells.Span(4, 10, 3, Number(generatedAt.ToOffset(TimeSpan.FromHours(7)).DateTime.ToOADate(), Style.Timestamp), 25);

        uint row = 6;
        var kpis = sources.FirstOrDefault(source => source.Kind == "kpi" && source.Data.Columns.Length == 2);
        if (kpis is not null && kpis.Data.Rows.Length > 0)
        {
            var metrics = kpis.Data.Rows.Take(5).ToArray();
            cells.Span(row++, 1, SummaryWidth, Text("Chỉ số đội ngũ", Style.Section), 23);
            var perLine = metrics.Length == 5 ? 3 : metrics.Length;
            var span = SummaryWidth / perLine;
            for (var start = 0; start < metrics.Length; start += perLine)
            {
                for (var column = 0; column < perLine && start + column < metrics.Length; column++)
                {
                    var metricIndex = start + column;
                    var metric = metrics[metricIndex];
                    var left = 1 + column * span;
                    cells.Span(row, left, span, Text(CellLabel(metric[0]), Style.KpiLabel), 29);
                    cells.Span(row + 1, left, span, MetricCell(kpis.Name, metricIndex, metric[1]), 33);
                }
                row += 3;
            }
        }

        var hasRadar = sources.Any(source => source.Kind == "radar" && source.Data.Rows.Length > 0);
        var charts = sources.Where(source => !hasRadar || source.Kind != "competency")
            .Select(CreateChart).OfType<WorkbookChart>().ToArray();
        var drawings = charts.Length > 0 ? part.AddNewPart<DrawingsPart>() : null;
        if (drawings is not null)
        {
            drawings.WorksheetDrawing = new DocumentFormat.OpenXml.Drawing.Spreadsheet.WorksheetDrawing();
            cells.Span(row++, 1, SummaryWidth, Text("Biểu đồ phân tích", Style.Section), 24);
            uint objectId = 1;
            for (var index = 0; index < charts.Length;)
            {
                var first = charts[index++];
                var second = !first.Wide && index < charts.Length && !charts[index].Wide ? charts[index++] : null;
                var chartRows = first.Wide ? Math.Max(20, first.Source.Data.Rows.Length + 12) : 19;
                var span = second is null ? SummaryWidth : SummaryWidth / 2;
                AddChart(drawings, first, objectId++, row, 1, span, chartRows);
                if (second is not null)
                    AddChart(drawings, second, objectId++, row, 1 + span, span, chartRows);
                row += (uint)chartRows;

                cells.Hyperlink(row, 1, span, "Dữ liệu và cách đọc", first.Source.Name);
                if (second is not null)
                    cells.Hyperlink(row, 1 + span, span, "Dữ liệu và cách đọc", second.Source.Name);
                row += 2;
            }
            drawings.WorksheetDrawing.Save();
        }

        cells.Span(row++, 1, SummaryWidth, Text("Các phần của báo cáo", Style.Section), 24);
        foreach (var source in sources)
        {
            cells.Hyperlink(row, 1, 4, source.Data.Name, source.Name);
            cells.Span(row++, 5, 8, Text(source.Description, Style.Detail), Math.Max(26, 17 * EstimateLines(source.Description, 95)));
        }
        if (charts.Length == 0)
            cells.Span(row, 1, SummaryWidth, Text("Các phần đã chọn chưa có chuỗi số liệu phù hợp để vẽ biểu đồ.", Style.Detail), 24);

        cells.Save(part, Enumerable.Repeat(12.5, SummaryWidth), tabColor: "FF1B6254");
        if (drawings is not null)
        {
            part.Worksheet!.Append(new Drawing { Id = part.GetIdOfPart(drawings) });
            part.Worksheet.Save();
        }
    }

    private static void BuildDetail(WorksheetPart part, string department, ChartSource source)
    {
        var data = source.Data;
        var width = Math.Max(data.Columns.Length, 4);
        var columnWidths = Enumerable.Range(0, width)
            .Select(index => DetailWidth(source.Kind, index, data.Columns)).ToArray();
        var cells = new SheetGrid();
        cells.Height(1, 9);
        cells.Span(2, 1, width, Text("DigiTalent AI  /  Report Studio", Style.Brand), 19);
        cells.Span(3, 1, width, Text(data.Name, Style.Title), 34);
        cells.Span(4, 1, width, Text(department, Style.Section), 21);
        cells.Span(5, 1, width, Text(source.Description, Style.Detail),
            Math.Max(23, 17 * EstimateLines(source.Description, (int)columnWidths.Sum() - 8)));
        cells.Hyperlink(6, 1, width, "Về tổng quan", SummaryName);

        for (var column = 0; column < data.Columns.Length; column++)
            cells.Set(DataHeader, column + 1, Text(data.Columns[column], Style.Header));
        cells.Height(DataHeader, 32);

        for (var index = 0; index < data.Rows.Length; index++)
        {
            var row = FirstDataRow + (uint)index;
            var values = data.Rows[index];
            var alt = index % 2 == 1;
            var height = 20d;
            if (source.Kind == "notes" && values.Length == 1)
            {
                var text = CellLabel(values[0]);
                var lines = EstimateLines(text, (int)columnWidths.Sum() - 8);
                cells.Span(row, 1, width, Text(text, Style.Body), Math.Clamp(18 * lines, 26, 280));
                continue;
            }

            for (var column = 0; column < values.Length; column++)
            {
                var value = values[column];
                if (value.ValueKind == JsonValueKind.String)
                    height = Math.Max(height, 17 * Math.Min(6, EstimateLines(CellLabel(value), (int)columnWidths[column] - 1)));
                cells.Set(row, column + 1, Value(value, alt, source.Kind == "trend" && column == 0));
            }
            cells.Height(row, height);
        }
        if (data.Rows.Length == 0)
            cells.Span(FirstDataRow, 1, width, Text("Chưa có dữ liệu trong phạm vi đã chọn.", Style.Detail), 25);

        var filter = data.Columns.Length > 1 && data.Rows.Length > 0
            ? $"A{DataHeader}:{Address(data.Columns.Length, DataHeader + (uint)data.Rows.Length)}" : null;
        cells.Save(part, columnWidths, freeze: filter is null ? null : DataHeader, filter: filter);
    }

    private static int EstimateLines(string value, int capacity) =>
        value.Split('\n').Sum(line => Math.Max(1, (int)Math.Ceiling(line.EnumerateRunes().Count() / (double)capacity)));

    private static double DetailWidth(string? kind, int index, string[] columns) => kind switch
    {
        "kpi" when index == 0 => 41,
        "status" when index == 0 => 31,
        "courses" when index < columns.Length && columns[index] == "Khóa học" => 44,
        "courses" when index < columns.Length && columns[index] == "Mã khóa" => 17,
        "radar" or "competency" when index == 0 => 16,
        "radar" or "competency" when index == 1 => 39,
        "trend" when index == 0 => 24,
        _ => index < columns.Length ? 21 : 13,
    };

    private static string? InferKind(ReportExportSheet sheet) => sheet.Columns switch
    {
        ["Chỉ số", "Giá trị"] => "kpi",
        ["Trạng thái", "Lượt học theo yêu cầu"] => "status",
        ["Tuần bắt đầu (UTC)", "Bắt đầu", "Hoàn thành"] => "trend",
        ["Mã", "Lĩnh vực", "Đầu vào", "Hiện tại", "Trần phòng ban", "Đã ghi nhận"] =>
            sheet.Name.StartsWith("Chi tiết", StringComparison.OrdinalIgnoreCase) ? "competency" : "radar",
        ["Nhận xét"] => "notes",
        _ when sheet.Columns.Contains("Khóa học") || sheet.Columns.Contains("Mã khóa") => "courses",
        _ => null,
    };

    private static string CaptionFor(string? kind) => kind switch
    {
        "kpi" => "Các chỉ số hoạt động của đội ngũ trong phạm vi phòng ban đã chọn.",
        "trend" => "Số lượt bắt đầu và hoàn thành theo tuần. Mỗi tuần bắt đầu vào thứ Hai (UTC).",
        "status" => "Một lượt tương ứng với một nhân viên và một khóa học được yêu cầu trong các khóa đã chọn.",
        "courses" => "Số lượt theo trạng thái trong nhóm cần học. Tiến độ là trung bình của người đang học.",
        "radar" => "Mức đầu vào, hiện tại và trần đào tạo theo lĩnh vực TT02, thang 0–3. Ô trống là chưa có dữ liệu.",
        "competency" => "Đã ghi nhận là số nhân viên có mức hiện tại trong từng lĩnh vực.",
        "notes" => "Nhận xét đi kèm bản báo cáo mà quản lý đã xem trước.",
        _ => "Số liệu từ bản xem trước của báo cáo.",
    };

    private static string UniqueSheetName(string? kind, string title, ISet<string> used)
    {
        var label = kind switch
        {
            "kpi" => "Chỉ số đội ngũ",
            "trend" => "Đào tạo theo tuần",
            "status" => "Trạng thái đào tạo",
            "courses" => "Tiến độ khóa học",
            "radar" => "Năng lực TT02",
            "competency" => "Chi tiết năng lực",
            "notes" => "Nhận xét",
            _ => string.Concat(XmlText(title).Where(c => !char.IsControl(c) && !"[]:*?/\\'".Contains(c))).Trim(),
        };
        if (string.IsNullOrWhiteSpace(label)) label = "Dữ liệu";
        var candidate = TruncateName(label, 31);
        for (var suffix = 2; !used.Add(candidate); suffix++)
        {
            var tail = $" ({suffix})";
            candidate = TruncateName(label, 31 - tail.Length) + tail;
        }
        return candidate;
    }

    private static string TruncateName(string label, int length)
    {
        var end = Math.Min(label.Length, length);
        if (end > 0 && char.IsHighSurrogate(label[end - 1])) end--;
        return label[..end].TrimEnd();
    }

    private static WorksheetPart Sheet(WorkbookPart workbook, string name)
    {
        var part = workbook.AddNewPart<WorksheetPart>();
        var sheets = workbook.Workbook!.Sheets!;
        sheets.Append(new Sheet { Id = workbook.GetIdOfPart(part), SheetId = (uint)sheets.ChildElements.Count + 1, Name = name });
        return part;
    }

    private static bool TryDate(JsonElement value, out DateTime date)
    {
        date = default;
        return value.ValueKind == JsonValueKind.String &&
            DateTime.TryParseExact(value.GetString(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date)
            && date.Year >= 1901;
    }

    private sealed record ChartSource(string Name, string? Kind, ReportExportSheet Data, string Description);
}
