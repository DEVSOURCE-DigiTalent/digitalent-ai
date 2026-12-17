using System.Text.Json;

namespace DigiTalent.Application.UseCases.ReportStudio.ExportReport;

public sealed record ExportReportUseCaseInput(
    Guid DepartmentId, string Format, string Title, DateTimeOffset GeneratedAt, ReportExportSheet[] Sheets);

public sealed record ReportExportSheet(
    string Name, string[] Columns, JsonElement[][] Rows, string? Kind = null, string? Caption = null);
