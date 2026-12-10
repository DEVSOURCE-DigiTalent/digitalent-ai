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

public sealed class PostAssessmentCompetencyOptionDto
{
    public Guid Id { get; init; }
    public string Code { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
}

public sealed class PostAssessmentDomainOptionDto
{
    public Guid CategoryId { get; init; }
    public int Number { get; init; }
    public string Name { get; init; } = string.Empty;
    public List<PostAssessmentCompetencyOptionDto> Competencies { get; init; } = new();
}

public sealed class GetPostAssessmentFormOptionsUseCaseOutput
{
    public List<PostAssessmentCourseDto> Courses { get; init; } = new();
    public List<PostAssessmentDepartmentOptionDto> Departments { get; init; } = new();
    public List<PostAssessmentDomainOptionDto> Domains { get; init; } = new();
}

/// <summary>What the campaign form picks from: the standard courses (owned or not), active departments, the framework.</summary>
public class GetPostAssessmentFormOptionsUseCase : IUseCase<GetPostAssessmentFormOptionsUseCaseInput, GetPostAssessmentFormOptionsUseCaseOutput>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentCatalog _catalog;
    private readonly PostAssessmentTasks _tasks;

    public GetPostAssessmentFormOptionsUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentCatalog catalog,
        PostAssessmentTasks tasks)
    {
        _context = context;
        _access = access;
        _catalog = catalog;
        _tasks = tasks;
    }

    public async Task<GetPostAssessmentFormOptionsUseCaseOutput> ExecuteAsync(GetPostAssessmentFormOptionsUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var domains = await _catalog.DomainsAsync(organizationId);
        var domainById = domains.ToDictionary(d => d.CategoryId);
        var courses = (await _catalog.CoursesAsync(organizationId)).ToDictionary(c => c.Code, StringComparer.OrdinalIgnoreCase);
        var competencies = await _catalog.CompetenciesAsync(organizationId);
        var departmentIds = await _context.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == organizationId && d.Status != Statuses.MasterData.Archived)
            .Select(d => d.Id)
            .ToListAsync();
        var heads = await _tasks.HeadUsersAsync(organizationId, departmentIds);

        return new GetPostAssessmentFormOptionsUseCaseOutput
        {
            Courses = courses.Values
                .Select(c => PostAssessmentCampaignReader.CourseDto(c.Code, c.CategoryId, c.Tier, courses, domainById))
                .OrderBy(c => c.DomainNumber).ThenBy(c => c.Tier)
                .ToList(),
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
            Domains = domains
                .Select(d => new PostAssessmentDomainOptionDto
                {
                    CategoryId = d.CategoryId,
                    Number = d.Number,
                    Name = d.Name,
                    Competencies = competencies.Where(c => c.CategoryId == d.CategoryId)
                        .Select(c => new PostAssessmentCompetencyOptionDto { Id = c.Id, Code = c.Code, Name = c.Name })
                        .ToList(),
                })
                .Where(d => d.Competencies.Count > 0)
                .ToList(),
        };
    }
}
