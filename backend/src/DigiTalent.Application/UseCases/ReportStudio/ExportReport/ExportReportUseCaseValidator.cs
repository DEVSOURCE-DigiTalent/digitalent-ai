using System.Text.Json;
using FluentValidation;

namespace DigiTalent.Application.UseCases.ReportStudio.ExportReport;

public sealed class ExportReportUseCaseValidator : AbstractValidator<ExportReportUseCaseInput>
{
    public ExportReportUseCaseValidator()
    {
        RuleFor(x => x.DepartmentId).NotEmpty();
        RuleFor(x => x.Format).Must(format => format is "pdf" or "xlsx");
        RuleFor(x => x.Title).NotEmpty().MaximumLength(120);
        RuleFor(x => x.GeneratedAt).NotEmpty();
        RuleFor(x => x.Sheets).Must((input, sheets) => sheets is not null && (input.Format == "pdf"
            ? sheets.Length == 0
            : sheets.Length is > 0 and <= 12 && sheets.All(IsValidSheet)));
    }

    private static bool IsValidSheet(ReportExportSheet sheet) =>
        sheet is { Name.Length: > 0 and <= 80, Columns.Length: > 0 and <= 9, Rows.Length: <= 100 }
        && sheet.Kind is null or "kpi" or "trend" or "status" or "courses" or "radar" or "competency" or "notes"
        && (sheet.Caption is null || sheet.Caption.Length <= 500)
        && sheet.Columns.All(column => column is { Length: > 0 and <= 80 })
        && sheet.Rows.All(row => row is not null && row.Length == sheet.Columns.Length && row.All(IsValidCell));

    private static bool IsValidCell(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.Null => true,
        JsonValueKind.Number => value.TryGetDouble(out var number) && double.IsFinite(number),
        JsonValueKind.String => value.GetString()!.Length <= 1500,
        _ => false,
    };
}
