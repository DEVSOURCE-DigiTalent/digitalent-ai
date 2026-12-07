using DigiTalent.Application.UseCases.ReportStudio.ExportReport;

namespace DigiTalent.Application.Common.Interfaces;

public interface IReportStudioWorkbookWriter
{
    byte[] Write(string title, string department, DateTimeOffset generatedAt, IReadOnlyList<ReportExportSheet> sheets);
}
