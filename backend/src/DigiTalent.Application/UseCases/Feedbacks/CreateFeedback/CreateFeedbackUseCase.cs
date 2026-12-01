using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Entities;

namespace DigiTalent.Application.UseCases.Feedbacks;

public class CreateFeedbackUseCase : IUseCase<CreateFeedbackInput, CreateFeedbackOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;

    public CreateFeedbackUseCase(IApplicationDbContext context, ICurrentUser currentUser)
    {
        _context = context;
        _currentUser = currentUser;
    }

    public async Task<CreateFeedbackOutput> ExecuteAsync(CreateFeedbackInput input)
    {
        var hasCriteria = input.UsabilityRating.HasValue || input.LearningContentRating.HasValue || input.ReportingRating.HasValue;
        if (hasCriteria && (input.Type != "FEEDBACK" || !_currentUser.OrganizationId.HasValue))
            throw new BadRequestException("Điểm theo tiêu chí chỉ dành cho góp ý của doanh nghiệp.", "rating", "INVALID_FEEDBACK_CRITERIA");

        var feedback = new UserFeedback
        {
            UserId = _currentUser.UserId!.Value,
            OrganizationId = _currentUser.OrganizationId,
            Type = input.Type,
            Title = input.Title.Trim(),
            Description = input.Description.Trim(),
            PageUrl = input.PageUrl,
            Rating = input.Rating,
            UsabilityRating = input.UsabilityRating,
            LearningContentRating = input.LearningContentRating,
            ReportingRating = input.ReportingRating,
            Screenshots = input.Screenshots,
            Status = "OPEN",
        };

        _context.UserFeedbacks.Add(feedback);
        await _context.SaveChangesAsync();

        return new CreateFeedbackOutput { Id = feedback.Id };
    }
}
