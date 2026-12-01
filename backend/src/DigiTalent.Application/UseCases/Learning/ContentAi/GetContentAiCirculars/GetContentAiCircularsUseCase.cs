using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Organization.Research;
using DigiTalent.Application.UseCases.Platform.Circulars;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Learning.ContentAi;

/// <summary>
/// The circulars the course builder's AI can scan with, for the picker of "Trợ lý soạn nội dung": a company sees the
/// published ones and its choice (saved for the whole company); DigiTalent staff also see the drafts (their pick stays in
/// the browser). Opened to whoever may view the company's course customisation; choosing needs the right to edit it.
/// </summary>
public class GetContentAiCircularsUseCase(IApplicationDbContext context, ICurrentUser currentUser)
    : IUseCase<GetContentAiCircularsUseCaseInput, ContentAiCircularOptionsDto>
{
    public async Task<ContentAiCircularOptionsDto> ExecuteAsync(GetContentAiCircularsUseCaseInput input) =>
        await ContentAiCircularOptions.ReadAsync(context, currentUser);
}
