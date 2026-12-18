using System.Text.RegularExpressions;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// Who may see what (spec §4): the owner sees every campaign and task of the organization; a department head sees only
/// the tasks of the departments they head now (not handed to the owner, the campaign started), never a draft. Anything
/// outside → 404. The whole feature is closed while the organization is in the enterprise trial without a course bought.
/// </summary>
public class PostAssessmentAccess
{
    public const string TrialLockedMessage =
        "Đánh giá sau học mở khi doanh nghiệp mua khóa học đầu tiên.";
    public const string CampaignNotFoundMessage = "Không tìm thấy đợt đánh giá.";
    public const string TaskNotFoundMessage = "Không tìm thấy nhiệm vụ đánh giá.";

    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;

    public PostAssessmentAccess(IApplicationDbContext context, ICurrentUser currentUser)
    {
        _context = context;
        _currentUser = currentUser;
    }

    public bool IsOwner => _currentUser.IsAdmin;

    public Guid? CallerUserId => _currentUser.UserId;

    public Guid? CallerEmployeeId => _currentUser.EmployeeId;

    /// <summary>Null for platform staff (a mentor) — they reach a company's papers only through a request given to them.</summary>
    public Guid? CallerOrganizationId => _currentUser.OrganizationId;

    public bool IsResearch => _currentUser.IsInRole(Roles.Research);

    public bool IsMentor => _currentUser.IsInRole(Roles.Mentor);

    /// <summary>The caller's organization, once the trial lock is checked.</summary>
    public async Task<Guid> OrganizationAsync()
    {
        var organizationId = _currentUser.GetRequiredOrganizationId();
        if (await IsTrialLimitedAsync(_context, organizationId))
        {
            throw new ForbiddenException(TrialLockedMessage);
        }
        return organizationId;
    }

    /// <summary>In the enterprise trial (not converted) and no course bought yet — same rule as the owner's menu lock.</summary>
    public static async Task<bool> IsTrialLimitedAsync(IApplicationDbContext context, Guid organizationId)
    {
        var inTrial = await context.TrialWorkspaces.AsNoTracking()
            .AnyAsync(t => t.OrganizationId == organizationId && t.ConvertedAt == null);
        return inTrial && !await context.CourseOrders.AsNoTracking().AnyAsync(o => o.OrganizationId == organizationId);
    }

    /// <summary>Departments the caller heads now.</summary>
    public async Task<List<Guid>> HeadedDepartmentIdsAsync(Guid organizationId)
    {
        var employeeId = _currentUser.EmployeeId;
        if (employeeId == null)
        {
            return new List<Guid>();
        }
        return await _context.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == organizationId && d.ManagerEmployeeId == employeeId
                        && d.Status != Statuses.MasterData.Archived)
            .Select(d => d.Id)
            .ToListAsync();
    }

    /// <summary>Tasks the caller may read: every task for the owner, the current head's own tasks otherwise.</summary>
    public async Task<IQueryable<PostAssessmentManagerTask>> VisibleTasksAsync(Guid organizationId)
    {
        var tasks = _context.PostAssessmentManagerTasks.AsNoTracking().Where(t => t.OrganizationId == organizationId);
        if (IsOwner)
        {
            return tasks;
        }
        var headed = await HeadedDepartmentIdsAsync(organizationId);
        return tasks.Where(t => t.Kind == PostAssessments.TaskKind.Department && t.DepartmentId != null
                                && headed.Contains(t.DepartmentId.Value) && !t.HandledByOwner
                                && t.Status != Statuses.PostAssessmentTask.Waiting
                                && t.Status != Statuses.PostAssessmentTask.Cancelled);
    }

    /// <summary>Whether the caller is the one who works on the task (the owner for MANAGERS / handed-over tasks).</summary>
    public bool Handles(PostAssessmentManagerTask task, Guid? headUserId)
    {
        if (task.Kind == PostAssessments.TaskKind.Managers || task.HandledByOwner)
        {
            return IsOwner;
        }
        return headUserId != null && headUserId == _currentUser.UserId;
    }

    /// <summary>A campaign of the organization with its courses, departments, criteria and tasks (owner side) → 404.</summary>
    public async Task<PostAssessmentCampaign> CampaignForUpdateAsync(Guid organizationId, Guid campaignId)
    {
        return await _context.PostAssessmentCampaigns
                   .Include(c => c.Courses)
                   .Include(c => c.Departments)
                   .Include(c => c.Criteria)
                   .Include(c => c.Tasks)
                   .AsSplitQuery()
                   .FirstOrDefaultAsync(c => c.Id == campaignId && c.OrganizationId == organizationId)
               ?? throw new NotFoundException(CampaignNotFoundMessage);
    }
}

public sealed record PostAssessmentCourseRef(string Code, string Title, Guid CategoryId, int Tier, bool Owned);

public sealed record PostAssessmentDomainRef(Guid CategoryId, int Number, string Name);

public sealed record PostAssessmentCompetencyRef(Guid Id, string Code, string Name, Guid CategoryId);

/// <summary>The organization's standard courses (canonical codes), domains and competencies, as the campaign shows them.</summary>
public class PostAssessmentCatalog
{
    private static readonly Regex NumberPrefix = new(@"^\s*\d+\s*[.)]\s*", RegexOptions.Compiled);

    private readonly IApplicationDbContext _context;
    private readonly PulseCatalogReader _catalog;

    public PostAssessmentCatalog(IApplicationDbContext context, PulseCatalogReader catalog)
    {
        _context = context;
        _catalog = catalog;
    }

    public async Task<List<PostAssessmentCourseRef>> CoursesAsync(Guid organizationId)
    {
        var courses = await _catalog.LoadAsync(organizationId);
        var purchased = await CourseOwnership.PurchasedCodesAsync(_context, organizationId);
        return courses
            .Select(c =>
            {
                var code = CourseCodes.Canonical(c.Code);
                return new PostAssessmentCourseRef(code, c.Title, c.CategoryId, c.Tier,
                    !CourseOwnership.IsPaid(code) || purchased.Contains(code));
            })
            .GroupBy(c => c.Code, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .OrderBy(c => c.Code, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public async Task<List<PostAssessmentDomainRef>> DomainsAsync(Guid organizationId)
    {
        var categories = await _context.CompetencyCategories.AsNoTracking()
            .Where(c => c.OrganizationId == organizationId && c.Status != Statuses.MasterData.Archived)
            .OrderBy(c => c.SortOrder).ThenBy(c => c.Name)
            .Select(c => new { c.Id, c.SortOrder, c.Name })
            .ToListAsync();
        return categories.Select(c => new PostAssessmentDomainRef(c.Id, c.SortOrder, NumberPrefix.Replace(c.Name, string.Empty)))
            .ToList();
    }

    /// <summary>Active competencies of the organization's domains.</summary>
    public async Task<List<PostAssessmentCompetencyRef>> CompetenciesAsync(Guid organizationId)
    {
        return await (
                from competency in _context.Competencies.AsNoTracking()
                join category in _context.CompetencyCategories.AsNoTracking() on competency.CategoryId equals category.Id
                where category.OrganizationId == organizationId && category.Status != Statuses.MasterData.Archived
                      && competency.Status == Statuses.Competency.Active
                orderby category.SortOrder, competency.Code
                select new PostAssessmentCompetencyRef(competency.Id, competency.Code, competency.Name, competency.CategoryId))
            .ToListAsync();
    }
}
