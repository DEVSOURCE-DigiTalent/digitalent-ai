using System.Globalization;
using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.ReportStudio.SuggestInsight;

public sealed class SuggestInsightUseCase(EmployeeScope scope, ICurrentUser user, IReportStudioInsightProvider insight)
    : IUseCase<SuggestInsightUseCaseInput, string>
{
    public async Task<string> ExecuteAsync(SuggestInsightUseCaseInput input)
    {
        await ReportStudioScope.RequireManagedDepartmentAsync(scope, user, input.DepartmentId, input.CancellationToken);
        if (!insight.IsConfigured)
            throw new BadRequestException("Chưa cấu hình dịch vụ AI.", "insight", "REPORT_AI_NOT_CONFIGURED");

        var summary = string.Join("\n", input.Facts.Select(pair =>
            $"{SuggestInsightUseCaseValidator.Labels[pair.Key]}: {pair.Value.ToString(CultureInfo.InvariantCulture)}"));
        return await insight.SuggestAsync(summary, input.CancellationToken)
            ?? throw new BadRequestException("AI chưa trả về nhận xét. Hãy thử lại.", "insight", "REPORT_AI_UNAVAILABLE");
    }
}
