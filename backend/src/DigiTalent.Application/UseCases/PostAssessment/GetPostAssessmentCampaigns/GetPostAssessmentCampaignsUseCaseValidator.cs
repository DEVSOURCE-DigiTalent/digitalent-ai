using DigiTalent.Domain.Constants;
using FluentValidation;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetPostAssessmentCampaignsUseCaseValidator : AbstractValidator<GetPostAssessmentCampaignsUseCaseInput>
{
    /// <summary>Far above any real list; a larger page would overflow the offset sent to the database.</summary>
    public const int MaxPage = 100_000;

    public GetPostAssessmentCampaignsUseCaseValidator()
    {
        RuleFor(x => x.PageIndex).InclusiveBetween(1, MaxPage).WithMessage("Trang không hợp lệ.");
        RuleFor(x => x.PageSize).InclusiveBetween(1, 100).WithMessage("Mỗi trang từ 1 đến 100 đợt.");
        RuleFor(x => x.Search)
            .MaximumLength(PostAssessments.NameMaxLength).WithMessage($"Từ khóa tối đa {PostAssessments.NameMaxLength} ký tự.")
            .Must(PostAssessmentText.IsOneLine).WithMessage(PostAssessmentText.InvalidCharacterMessage);
        RuleFor(x => x.Status)
            .Must(status => string.IsNullOrWhiteSpace(status) || Statuses.PostAssessmentCampaign.All.Contains(status))
            .WithMessage("Trạng thái đợt không hợp lệ.");
    }
}
