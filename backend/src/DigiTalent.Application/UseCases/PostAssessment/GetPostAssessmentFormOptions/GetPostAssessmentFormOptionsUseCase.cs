using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetPostAssessmentFormOptionsUseCaseInput
{
}

public sealed class PostAssessmentDepartmentOptionDto
{
    public Guid Id { get; init; }
    public string Name { get; init; } = string.Empty;
    public string? HeadName { get; init; }
    public bool HasActiveHead { get; init; }
}

public sealed class GetPostAssessmentFormOptionsUseCaseOutput
{
    public List<PostAssessmentDepartmentOptionDto> Departments { get; init; } = new();
}

/// <summary>What the campaign form picks from: the active departments with their heads (no courses since v3.21).</summary>
public class GetPostAssessmentFormOptionsUseCase : IUseCase<GetPostAssessmentFormOptionsUseCaseInput, GetPostAssessmentFormOptionsUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentTasks _tasks;

    public GetPostAssessmentFormOptionsUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentTasks tasks)
    {
        _context = context;
        _access = access;
        _tasks = tasks;
    }

    public async Task<GetPostAssessmentFormOptionsUseCaseOutput> ExecuteAsync(GetPostAssessmentFormOptionsUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var departmentIds = await _context.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == organizationId && d.Status != Statuses.MasterData.Archived)
            .Select(d => d.Id)
            .ToListAsync();
        var heads = await _tasks.HeadUsersAsync(organizationId, departmentIds);

        return new GetPostAssessmentFormOptionsUseCaseOutput
        {
            Departments = heads
                .Select(h => new PostAssessmentDepartmentOptionDto
                {
                    Id = h.Key,
                    Name = h.Value.DepartmentName,
                    HeadName = h.Value.Name,
                    HasActiveHead = h.Value.UserId != null,
                })
                .OrderBy(d => d.Name, StringComparer.CurrentCulture)
                .ToList(),
        };
    }
}
