using DigiTalent.Application.Common;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class PreviewPostAssessmentEligibilityUseCaseInput
{
    public List<string> CourseCodes { get; set; } = new();
    public DateOnly? CompletedFrom { get; set; }
    public List<Guid> DepartmentIds { get; set; } = new();
}

public sealed class PreviewPostAssessmentEligibilityUseCaseOutput
{
    public List<PostAssessmentDepartmentDto> Departments { get; init; } = new();
    public int ManagersEligibleCount { get; init; }
    public int ManagersNotCompletedCount { get; init; }
    public int TotalEligible { get; init; }
}

/// <summary>OW-49 step 2: who each department's task would cover with these courses / date (heads counted apart).</summary>
public class PreviewPostAssessmentEligibilityUseCase
    : IUseCase<PreviewPostAssessmentEligibilityUseCaseInput, PreviewPostAssessmentEligibilityUseCaseOutput>
{
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentEligibility _eligibility;

    public PreviewPostAssessmentEligibilityUseCase(PostAssessmentAccess access, PostAssessmentEligibility eligibility)
    {
        _access = access;
        _eligibility = eligibility;
    }

    public async Task<PreviewPostAssessmentEligibilityUseCaseOutput> ExecuteAsync(PreviewPostAssessmentEligibilityUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var codes = input.CourseCodes.Select(CourseCodes.Canonical).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var pools = await _eligibility.ComputeAsync(organizationId, codes, input.CompletedFrom, input.DepartmentIds.Distinct().ToList());
        var departments = pools.Departments.Values
            .Select(PostAssessmentCampaignReader.DepartmentDto)
            .OrderBy(d => d.Name, StringComparer.CurrentCulture)
            .ToList();
        return new PreviewPostAssessmentEligibilityUseCaseOutput
        {
            Departments = departments,
            ManagersEligibleCount = pools.Managers.Count,
            ManagersNotCompletedCount = pools.ManagersNotCompletedCount,
            TotalEligible = departments.Sum(d => d.EligibleCount) + pools.Managers.Count,
        };
    }
}
