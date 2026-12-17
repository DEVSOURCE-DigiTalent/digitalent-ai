using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>A course of the campaign one person completed, and when (the latest completion that counts).</summary>
public sealed record PostAssessmentCompletion(string Code, DateTimeOffset CompletedAt);

/// <summary>Someone who may be assessed in a campaign.</summary>
public sealed class PostAssessmentPerson
{
    public Guid EmployeeId { get; init; }
    public Guid UserId { get; init; }
    public string FullName { get; init; } = string.Empty;
    public string EmployeeCode { get; init; } = string.Empty;
    public Guid DepartmentId { get; init; }
    public string DepartmentName { get; init; } = string.Empty;
    public string? PositionName { get; init; }
    public List<PostAssessmentCompletion> Completed { get; init; } = new();
}

/// <summary>One department of a campaign: its current head and the people its task covers.</summary>
public sealed class PostAssessmentDepartmentPool
{
    public Guid DepartmentId { get; init; }
    public string Name { get; init; } = string.Empty;
    public bool Archived { get; init; }
    public Guid? HeadEmployeeId { get; init; }
    public string? HeadName { get; init; }
    /// <summary>The head's account when it can sign in; null = nobody can take the task.</summary>
    public Guid? HeadUserId { get; init; }
    public List<PostAssessmentPerson> Eligible { get; init; } = new();
    /// <summary>Active members with an account who did not complete a course of the campaign (in time).</summary>
    public int NotCompletedCount { get; init; }
    /// <summary>Members who head a department: they are in the owner's "Các trưởng phòng" task instead.</summary>
    public int HeadsElsewhereCount { get; init; }
}

public sealed class PostAssessmentPools
{
    public Dictionary<Guid, PostAssessmentDepartmentPool> Departments { get; init; } = new();
    /// <summary>Heads of (or members heading a department within) the participating departments who completed a course.</summary>
    public List<PostAssessmentPerson> Managers { get; init; } = new();
    public int ManagersNotCompletedCount { get; init; }
}

/// <summary>
/// Who a campaign may assess, computed on read (spec §5, Q2, Q3, Q25):
/// <list type="bullet">
/// <item>an active employee with an account that can sign in (<see cref="LoginPolicy.CanSignIn"/>), in a
/// participating department;</item>
/// <item>who completed <b>at least one</b> course of the campaign — any revision of its code, a completion that was later
/// cancelled by a content update still counts — on or after <c>completed_from</c> when set;</item>
/// <item>never an owner;</item>
/// <item>a department head (of any active department) is not assessed by a head: they go to the owner's MANAGERS task when
/// they head or belong to a participating department.</item>
/// </list>
/// </summary>
public class PostAssessmentEligibility
{
    private readonly IApplicationDbContext _context;

    public PostAssessmentEligibility(IApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<PostAssessmentPools> ComputeAsync(Guid organizationId, IReadOnlyCollection<string> courseCodes,
        DateOnly? completedFrom, IReadOnlyCollection<Guid> departmentIds)
    {
        var departments = await _context.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == organizationId)
            .Select(d => new { d.Id, d.Name, d.Status, d.ManagerEmployeeId })
            .ToListAsync();
        var employees = (await (
                from employee in _context.Employees.AsNoTracking()
                join user in _context.Users.AsNoTracking() on employee.UserId equals (Guid?)user.Id
                where employee.OrganizationId == organizationId && employee.Status == Statuses.Employee.Active
                      && user.Status != Statuses.User.Inactive
                select new
                {
                    employee.Id,
                    UserId = user.Id,
                    UserStatus = user.Status,
                    user.LockedUntil,
                    employee.FullName,
                    employee.EmployeeCode,
                    employee.DepartmentId,
                    employee.JobPositionId,
                })
            .ToListAsync())
            .Where(e => LoginPolicy.CanSignIn(e.UserStatus, e.LockedUntil))
            .ToList();
        var owners = (await (
                from userRole in _context.UserRoles.AsNoTracking()
                join role in _context.Roles.AsNoTracking() on userRole.RoleId equals role.Id
                join user in _context.Users.AsNoTracking() on userRole.UserId equals user.Id
                where user.OrganizationId == organizationId && role.Code == Roles.Owner
                select userRole.UserId)
            .ToListAsync()).ToHashSet();

        var positionIds = employees.Where(e => e.JobPositionId != null).Select(e => e.JobPositionId!.Value).Distinct().ToList();
        var positions = await _context.JobPositions.AsNoTracking()
            .Where(p => positionIds.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => p.Name);

        var completions = await CompletionsAsync(organizationId, courseCodes, completedFrom);

        var activeDepartments = departments.Where(d => d.Status != Statuses.MasterData.Archived).ToList();
        var employeeById = employees.ToDictionary(e => e.Id);
        var headIds = activeDepartments
            .Where(d => d.ManagerEmployeeId != null)
            .Select(d => d.ManagerEmployeeId!.Value)
            .ToHashSet();
        var departmentName = departments.ToDictionary(d => d.Id, d => d.Name);
        var participating = departmentIds.ToHashSet();
        var participatingHeadIds = departments.Where(d => participating.Contains(d.Id) && d.ManagerEmployeeId != null)
            .Select(d => d.ManagerEmployeeId!.Value).Distinct().ToList();
        // A head who cannot sign in keeps their name: the page says why nobody can take the task.
        var headNames = await _context.Employees.AsNoTracking()
            .Where(e => participatingHeadIds.Contains(e.Id))
            .ToDictionaryAsync(e => e.Id, e => e.FullName);

        PostAssessmentPerson Person(Guid employeeId)
        {
            var e = employeeById[employeeId];
            return new PostAssessmentPerson
            {
                EmployeeId = e.Id,
                UserId = e.UserId,
                FullName = e.FullName,
                EmployeeCode = e.EmployeeCode,
                DepartmentId = e.DepartmentId,
                DepartmentName = departmentName.GetValueOrDefault(e.DepartmentId) ?? string.Empty,
                PositionName = e.JobPositionId is { } p ? positions.GetValueOrDefault(p) : null,
                Completed = completions.GetValueOrDefault(e.Id) ?? new List<PostAssessmentCompletion>(),
            };
        }

        var candidates = employees.Where(e => !owners.Contains(e.UserId)).ToList();
        var pools = new Dictionary<Guid, PostAssessmentDepartmentPool>();
        foreach (var departmentId in participating)
        {
            var department = departments.FirstOrDefault(d => d.Id == departmentId);
            if (department == null)
            {
                continue;
            }
            var members = candidates.Where(e => e.DepartmentId == departmentId).ToList();
            var regular = members.Where(e => !headIds.Contains(e.Id)).ToList();
            var head = department.ManagerEmployeeId is { } headId ? employeeById.GetValueOrDefault(headId) : null;
            pools[departmentId] = new PostAssessmentDepartmentPool
            {
                DepartmentId = department.Id,
                Name = department.Name,
                Archived = department.Status == Statuses.MasterData.Archived,
                HeadEmployeeId = department.ManagerEmployeeId,
                HeadName = department.ManagerEmployeeId is { } namedId ? headNames.GetValueOrDefault(namedId) : null,
                HeadUserId = department.Status == Statuses.MasterData.Archived ? null : head?.UserId,
                Eligible = regular.Where(e => completions.ContainsKey(e.Id))
                    .Select(e => Person(e.Id))
                    .OrderBy(p => p.FullName, StringComparer.CurrentCulture)
                    .ToList(),
                NotCompletedCount = regular.Count(e => !completions.ContainsKey(e.Id)),
                HeadsElsewhereCount = members.Count(e => headIds.Contains(e.Id)),
            };
        }

        var heads = candidates
            .Where(e => headIds.Contains(e.Id)
                        && (participating.Contains(e.DepartmentId)
                            || activeDepartments.Any(d => d.ManagerEmployeeId == e.Id && participating.Contains(d.Id))))
            .ToList();

        return new PostAssessmentPools
        {
            Departments = pools,
            Managers = heads.Where(e => completions.ContainsKey(e.Id))
                .Select(e => Person(e.Id))
                .OrderBy(p => p.FullName, StringComparer.CurrentCulture)
                .ToList(),
            ManagersNotCompletedCount = heads.Count(e => !completions.ContainsKey(e.Id)),
        };
    }

    /// <summary>Per employee: the campaign's courses they completed (canonical code, latest completion that counts).</summary>
    private async Task<Dictionary<Guid, List<PostAssessmentCompletion>>> CompletionsAsync(Guid organizationId,
        IReadOnlyCollection<string> courseCodes, DateOnly? completedFrom)
    {
        var aliases = courseCodes.SelectMany(CourseCodes.Aliases).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (aliases.Count == 0)
        {
            return new Dictionary<Guid, List<PostAssessmentCompletion>>();
        }
        var courses = await _context.Courses.AsNoTracking()
            .Where(c => c.OrganizationId == organizationId && aliases.Contains(c.Code))
            .Select(c => new { c.Id, c.Code })
            .ToListAsync();
        var codeOf = courses.ToDictionary(c => c.Id, c => CourseCodes.Canonical(c.Code));
        var courseIds = codeOf.Keys.ToList();
        var rows = await _context.Enrollments.AsNoTracking()
            .Where(e => courseIds.Contains(e.CourseId) && (e.CompletedAt != null || e.Status == Statuses.Enrollment.Completed))
            .Select(e => new { e.EmployeeId, e.CourseId, e.CompletedAt, e.UpdatedAt })
            .ToListAsync();
        var from = completedFrom is { } day ? PostAssessmentCalendar.StartOf(day) : (DateTimeOffset?)null;

        return rows
            .Select(r => new { r.EmployeeId, Code = codeOf[r.CourseId], At = r.CompletedAt ?? r.UpdatedAt })
            .Where(r => from == null || r.At >= from)
            .GroupBy(r => r.EmployeeId)
            .ToDictionary(
                g => g.Key,
                g => g.GroupBy(r => r.Code)
                    .Select(c => new PostAssessmentCompletion(c.Key, c.Max(r => r.At)))
                    .OrderBy(c => c.Code, StringComparer.OrdinalIgnoreCase)
                    .ToList());
    }
}
