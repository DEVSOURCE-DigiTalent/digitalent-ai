using DigiTalent.Api.Authorization;
using DigiTalent.Api.Common;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DigiTalent.Api.Controllers;

/// <summary>
/// Bài cuối khóa Pulse (§10): quản lý phòng ban xem kết quả ở MG-13 /enterprise/team/final-reviews, mentor chấm ở MT-03
/// /platform/course-reviews (frontend PulseFinalReviewsPage): bài đánh giá trước khi học và bài cuối khóa kèm bản ghi màn hình /
/// camera và nhật ký giám sát; quyết định có lý do, hai lần nộp bài cuối, cửa sổ nộp lại theo chính sách doanh nghiệp, cờ hỗ trợ.
/// Chỉ mentor (trial.review) ghi quyết định và hướng hỗ trợ (BR-39); chủ doanh nghiệp và quản lý chỉ xem.
/// </summary>
[ApiController]
[Route("api/v1/pulse/final-reviews")]
public class PulseFinalReviewsController : ControllerBase
{
    // GET api/v1/pulse/final-reviews?includeReviewed=true&organizationId=... — bài đánh giá và bài cuối cấp chờ chấm, cửa sổ nộp lại, quá hạn, cờ hỗ trợ (và bài đã chấm khi includeReviewed=true)
    [HttpGet]
    [HasPermission(Permissions.Dashboard.DepartmentRead, Permissions.Task.Evaluate, Permissions.Trial.Review)]
    public async Task<ActionResult<ApiResponse<GetPulseFinalReviewsUseCaseOutput>>> GetQueue(
        [FromServices] IUseCase<GetPulseFinalReviewsUseCaseInput, GetPulseFinalReviewsUseCaseOutput> useCase,
        [FromQuery] bool includeReviewed = false,
        [FromQuery] Guid? organizationId = null,
        [FromQuery] Guid? departmentId = null,
        [FromQuery] bool refreshAi = false,
        [FromQuery] Guid? refreshSubmissionId = null,
        [FromQuery] string? evidenceMetric = null,
        [FromQuery] int? page = null,
        [FromQuery] int? pageSize = null,
        [FromQuery] bool skipAi = false)
    {
        var result = await useCase.ExecuteAsync(new GetPulseFinalReviewsUseCaseInput
        {
            IncludeReviewed = includeReviewed,
            OrganizationId = organizationId,
            DepartmentId = departmentId,
            RefreshAi = refreshAi,
            RefreshSubmissionId = refreshSubmissionId,
            EvidenceMetric = evidenceMetric,
            Page = page,
            PageSize = pageSize,
            SkipAi = skipAi,
        });
        return Ok(ApiResponse<GetPulseFinalReviewsUseCaseOutput>.Ok(result));
    }

    // Dùng cùng đường proxy có timeout dành cho AI như tính năng soạn bài.
    [HttpPost("/api/v1/content-ai/final-reviews/{submissionId:guid}/analyze")]
    [HasPermission(Permissions.Trial.Review)]
    public async Task<ActionResult<ApiResponse<GetPulseFinalReviewsUseCaseOutput>>> Analyze(
        Guid submissionId,
        [FromServices] IUseCase<GetPulseFinalReviewsUseCaseInput, GetPulseFinalReviewsUseCaseOutput> useCase,
        CancellationToken cancellationToken,
        [FromQuery] Guid? organizationId = null,
        [FromQuery] string? evidenceMetric = null)
    {
        var result = await useCase.ExecuteAsync(new GetPulseFinalReviewsUseCaseInput
        {
            OrganizationId = organizationId,
            SubmissionId = submissionId,
            RefreshAi = true,
            RefreshSubmissionId = submissionId,
            EvidenceMetric = evidenceMetric,
            RequestAborted = cancellationToken,
        });

        if (result.Items.Count == 0)
            return NotFound(ApiResponse<GetPulseFinalReviewsUseCaseOutput>.Fail("Không tìm thấy bài nộp để phân tích."));

        if (evidenceMetric == null)
        {
            var hint = result.Items[0].AiHint;
            if (hint == null)
                return Conflict(ApiResponse<GetPulseFinalReviewsUseCaseOutput>.Fail("Bài nộp này hiện không chờ phân tích."));

            var analysisStatus = hint.AnalysisStatus ?? (hint.Source == "GEMINI" ? null : "UNAVAILABLE");
            (int Status, string Message)? failure = analysisStatus switch
            {
                "NOT_CONFIGURED" => (StatusCodes.Status503ServiceUnavailable, "Backend chưa có khóa Gemini để phân tích bài nộp."),
                "TIMEOUT" => (StatusCodes.Status504GatewayTimeout, "Gemini phân tích quá thời gian chờ. Kết quả đã lưu vẫn được giữ nếu có."),
                "UNAVAILABLE" => (StatusCodes.Status503ServiceUnavailable, "Gemini chưa trả kết quả phân tích. Kết quả đã lưu vẫn được giữ nếu có."),
                "INVALID_RESPONSE" => (StatusCodes.Status502BadGateway, "Phản hồi Gemini chưa khớp bộ tiêu chí. Kết quả đã lưu vẫn được giữ nếu có."),
                _ => null,
            };
            if (failure is { } error)
                return StatusCode(error.Status, ApiResponse<GetPulseFinalReviewsUseCaseOutput>.Fail(error.Message,
                    [new ApiError { Field = "aiHint.analysisStatus", Message = analysisStatus! }]));
        }

        return Ok(ApiResponse<GetPulseFinalReviewsUseCaseOutput>.Ok(result));
    }

    // POST api/v1/pulse/final-reviews/{submissionId}/decision — { decision: PASSED | NOT_YET, reason }
    [HttpPost("{submissionId:guid}/decision")]
    [HasPermission(Permissions.Trial.Review)]
    public async Task<ActionResult<ApiResponse<DecidePulseFinalUseCaseOutput>>> Decide(
        Guid submissionId,
        [FromBody] DecidePulseFinalUseCaseInput input,
        [FromServices] IUseCase<DecidePulseFinalUseCaseInput, DecidePulseFinalUseCaseOutput> useCase)
    {
        input.SubmissionId = submissionId;
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<DecidePulseFinalUseCaseOutput>.Ok(result, "Đã ghi quyết định."));
    }

    // POST api/v1/pulse/final-reviews/pre-assessments/{preAssessmentId}/decision — { decision: PASSED | NOT_YET, reason }
    [HttpPost("pre-assessments/{preAssessmentId:guid}/decision")]
    [HasPermission(Permissions.Trial.Review)]
    public async Task<ActionResult<ApiResponse<DecidePulsePreAssessmentUseCaseOutput>>> DecidePreAssessment(
        Guid preAssessmentId,
        [FromBody] DecidePulsePreAssessmentUseCaseInput input,
        [FromServices] IUseCase<DecidePulsePreAssessmentUseCaseInput, DecidePulsePreAssessmentUseCaseOutput> useCase)
    {
        input.PreAssessmentId = preAssessmentId;
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<DecidePulsePreAssessmentUseCaseOutput>.Ok(result, "Đã ghi quyết định."));
    }

    // POST api/v1/pulse/final-reviews/{submissionId}/support — { action: COACHING | FRESH_CYCLE | PAUSE, note }
    [HttpPost("{submissionId:guid}/support")]
    [HasPermission(Permissions.Trial.Review)]
    public async Task<ActionResult<ApiResponse<RecordPulseFinalSupportUseCaseOutput>>> RecordSupport(
        Guid submissionId,
        [FromBody] RecordPulseFinalSupportUseCaseInput input,
        [FromServices] IUseCase<RecordPulseFinalSupportUseCaseInput, RecordPulseFinalSupportUseCaseOutput> useCase)
    {
        input.SubmissionId = submissionId;
        var result = await useCase.ExecuteAsync(input);
        return Ok(ApiResponse<RecordPulseFinalSupportUseCaseOutput>.Ok(result, "Đã ghi hướng hỗ trợ."));
    }
}
