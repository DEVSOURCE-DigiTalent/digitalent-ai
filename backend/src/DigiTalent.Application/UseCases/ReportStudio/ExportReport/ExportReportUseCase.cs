using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.ReportStudio.ExportReport;

public sealed class ExportReportUseCase(
    EmployeeScope scope,
    ICurrentUser user,
    IReportStudioWorkbookWriter writer,
    IAuditService audit) : IUseCase<ExportReportUseCaseInput, ExportReportUseCaseOutput>
{
    public async Task<ExportReportUseCaseOutput> ExecuteAsync(ExportReportUseCaseInput input)
    {
        var department = await ReportStudioScope.RequireManagedDepartmentAsync(scope, user, input.DepartmentId);

        var workbook = input.Format == "xlsx"
            ? writer.Write(input.Title, department, input.GeneratedAt, input.Sheets)
            : null;
        await audit.LogAsync("REPORT_STUDIO_EXPORT_REQUESTED", "departments", input.DepartmentId,
            newValues: new { input.Format });
        return new ExportReportUseCaseOutput(workbook);
    }
}
