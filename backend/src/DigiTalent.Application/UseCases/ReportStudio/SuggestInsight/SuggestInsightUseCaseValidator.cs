using FluentValidation;

namespace DigiTalent.Application.UseCases.ReportStudio.SuggestInsight;

public sealed class SuggestInsightUseCaseValidator : AbstractValidator<SuggestInsightUseCaseInput>
{
    internal static readonly IReadOnlyDictionary<string, string> Labels = new Dictionary<string, string>
    {
        ["employees"] = "Số nhân viên đang hoạt động",
        ["learners"] = "Số nhân viên đang học",
        ["inProgress"] = "Số lượt học đang mở",
        ["completed"] = "Tổng số lượt hoàn thành ghi nhận",
        ["completedLast30Days"] = "Số lượt hoàn thành trong 30 ngày",
        ["courseCompleted"] = "Số lượt cần học đã hoàn thành",
        ["courseReview"] = "Số lượt cần học đang chờ duyệt",
        ["courseLearning"] = "Số lượt cần học đang học",
        ["courseNotStarted"] = "Số lượt cần học chưa bắt đầu",
        ["weeksInView"] = "Số tuần được chọn, gồm tuần hiện tại",
        ["startedInView"] = "Số lượt bắt đầu trong các tuần được chọn",
        ["finishedInView"] = "Số lượt hoàn thành trong các tuần được chọn",
        ["measuredDomains"] = "Số lĩnh vực có dữ liệu mức hiện tại",
        ["domainsBelowCeiling"] = "Số lĩnh vực có mức hiện tại trung bình dưới trần đào tạo, chỉ trong các lĩnh vực có dữ liệu",
    };

    public SuggestInsightUseCaseValidator()
    {
        RuleFor(x => x.DepartmentId).NotEmpty();
        RuleFor(x => x.Facts).Must(facts => facts is { Count: > 0 } && facts.Count <= Labels.Count
            && facts.All(pair => Labels.ContainsKey(pair.Key) && pair.Value is >= 0 and <= int.MaxValue
                && pair.Value == decimal.Truncate(pair.Value)));
    }
}
