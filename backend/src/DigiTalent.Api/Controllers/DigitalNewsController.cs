using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.Models;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.News;
using DigiTalent.Application.UseCases.News.GetDigitalNewsArticles;
using DigiTalent.Application.UseCases.News.GetDigitalNewsOverview;
using DigiTalent.Application.UseCases.News.GetNewsAiInsight;
using DigiTalent.Application.UseCases.News.RefreshDigitalNews;
using DigiTalent.Application.UseCases.News.SearchDigitalNews;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// Bản tin năng lực số &amp; AI (SHR-06 / EM-16): official sources in Vietnam and abroad, read in the background and
/// analysed by competency domain, topic, domestic vs international coverage and story.
/// </summary>
[ApiController]
[Route("api/v1/digital-news")]
public class DigitalNewsController : ControllerBase
{
    [HttpGet("overview")]
    [HasPermission(Permissions.DigitalNews.Read)]
    public async Task<ActionResult<ApiResponse<DigitalNewsOverviewDto>>> GetOverview(
        [FromQuery] GetDigitalNewsOverviewUseCaseInput input,
        [FromServices] IUseCase<GetDigitalNewsOverviewUseCaseInput, DigitalNewsOverviewDto> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<DigitalNewsOverviewDto>.Ok(result));
    }

    [HttpGet("articles")]
    [HasPermission(Permissions.DigitalNews.Read)]
    public async Task<ActionResult<ApiResponse<PagedList<NewsArticleDto>>>> GetArticles(
        [FromQuery] GetDigitalNewsArticlesUseCaseInput input,
        [FromServices] IUseCase<GetDigitalNewsArticlesUseCaseInput, PagedList<NewsArticleDto>> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<PagedList<NewsArticleDto>>.Ok(result));
    }

    /// <summary>The search box: what the window says about the words, the best articles, what the words name.</summary>
    [HttpGet("search")]
    [HasPermission(Permissions.DigitalNews.Read)]
    public async Task<ActionResult<ApiResponse<DigitalNewsSearchDto>>> Search(
        [FromQuery] SearchDigitalNewsUseCaseInput input,
        [FromServices] IUseCase<SearchDigitalNewsUseCaseInput, DigitalNewsSearchDto> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<DigitalNewsSearchDto>.Ok(result));
    }

    /// <summary>
    /// The trends as the AI reads them (whole bulletin, or a search with <c>q</c>), each tied to its articles. May take
    /// a few dozen seconds the first time (nginx gives this path 150 s); then served from memory to everyone.
    /// </summary>
    [HttpGet("ai-insight")]
    [HasPermission(Permissions.DigitalNews.Read)]
    public async Task<ActionResult<ApiResponse<NewsAiInsightDto>>> GetAiInsight(
        [FromQuery] GetNewsAiInsightUseCaseInput input,
        [FromServices] IUseCase<GetNewsAiInsightUseCaseInput, NewsAiInsightDto> useCase)
    {
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<NewsAiInsightDto>.Ok(result));
    }

    [HttpPost("refresh")]
    [HasPermission(Permissions.DigitalNews.Refresh)]
    public async Task<ActionResult<ApiResponse<RefreshDigitalNewsUseCaseOutput>>> Refresh(
        [FromServices] IUseCase<RefreshDigitalNewsUseCaseInput, RefreshDigitalNewsUseCaseOutput> useCase)
    {
        var result = await useCase.ExecuteAsync(new RefreshDigitalNewsUseCaseInput());
        return Ok(ApiResponse<RefreshDigitalNewsUseCaseOutput>.Ok(result));
    }
}
