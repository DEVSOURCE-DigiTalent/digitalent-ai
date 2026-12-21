using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Competency.Common;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>A course of the person's position they completed, and when (the latest completion that counts).</summary>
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
    /// <summary>Every course the position requires, with the day it was completed.</summary>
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
    /// <summary>Active members with an account who have not completed every course of their position yet.</summary>
    public int NotCompletedCount { get; init; }
    /// <summary>Members who head a department: they are in the owner's "Các trưởng phòng" task instead.</summary>
    public int HeadsElsewhereCount { get; init; }
}

public sealed class PostAssessmentPools
{
    public Dictionary<Guid, PostAssessmentDepartmentPool> Departments { get; init; } = new();
    /// <summary>Heads of (or members heading a department within) the participating departments who finished their path.</summary>
    public List<PostAssessmentPerson> Managers { get; init; } = new();
    public int ManagersNotCompletedCount { get; init; }
}

/// <summary>
/// Who a campaign may assess, computed on read (spec §5, §23, Q25). Since v3.23 the owner no longer picks courses: a
/// campaign looks at how people work once their training for the job is done.
/// <list type="bullet">
/// <item>an active employee with an account that can sign in (<see cref="LoginPolicy.CanSignIn"/>), in a
/// participating department;</item>
/// <item>who holds an active position and completed <b>every</b> course that position requires — per domain, Cơ bản up to
/// the level set in Khung năng lực số, else the position standard (<see cref="PositionTargetsReader"/>) — any revision of
/// a course, a completion later cancelled by a content update still counts;</item>
/// <item>never an owner;</item>
/// <item>a department head (of any active department) is not assessed by a head: they go to the owner's MANAGERS task when
/// they head or belong to a participating department.</item>
/// </list>
/// A position that requires no course leaves nobody to assess: there is no training to look back on.
/// </summary>
public class PostAssessmentEligibility
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentCatalog _catalog;

    public PostAssessmentEligibility(IApplicationDbContext context, PostAssessmentCatalog catalog)
    {
        _context = context;
        _catalog = catalog;
    }

    public async Task<PostAssessmentPools> ComputeAsync(Guid organizationId, IReadOnlyCollection<Guid> departmentIds)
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
            .Where(p => p.OrganizationId == organizationId && positionIds.Contains(p.Id) && p.Status == Statuses.MasterData.Active)
            .ToDictionaryAsync(p => p.Id, p => p.Name);
        var paths = await PositionPathsAsync(organizationId, positions.Keys.ToList());
        var completions = await CompletionsAsync(organizationId, employees.Select(e => e.Id).ToList());

        // The courses of the person's position, each with its completion; null = not done (no position, nothing
        // required, or a course still to finish).
        List<PostAssessmentCompletion>? FinishedPath(Guid employeeId, Guid? positionId)
        {
            if (positionId is not { } id || !paths.TryGetValue(id, out var path) || path.Count == 0)
            {
                return null;
            }
            var done = completions.GetValueOrDefault(employeeId);
            if (done == null || path.Any(code => !done.ContainsKey(code)))
            {
                return null;
            }
            return path.Select(code => new PostAssessmentCompletion(code, done[code])).ToList();
        }

        var activeDepartments = departments.Where(d => d.Status != Statuses.MasterData.Archived).ToList();
        var employeeById = employees.ToDictionary(e => e.Id);
        var finished = employees
            .Select(e => (e.Id, Path: FinishedPath(e.Id, e.JobPositionId)))
            .Where(row => row.Path != null)
            .ToDictionary(row => row.Id, row => row.Path!);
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
                Completed = finished[e.Id],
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
                Eligible = regular.Where(e => finished.ContainsKey(e.Id))
                    .Select(e => Person(e.Id))
                    .OrderBy(p => p.FullName, StringComparer.CurrentCulture)
                    .ToList(),
                NotCompletedCount = regular.Count(e => !finished.ContainsKey(e.Id)),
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
            Managers = heads.Where(e => finished.ContainsKey(e.Id))
                .Select(e => Person(e.Id))
                .OrderBy(p => p.FullName, StringComparer.CurrentCulture)
                .ToList(),
            ManagersNotCompletedCount = heads.Count(e => !finished.ContainsKey(e.Id)),
        };
    }

    /// <summary>
    /// Per position: the canonical codes of the courses it requires — in each domain, Cơ bản up to the position's level
    /// (the course page's "Bắt buộc"). Courses not bought count too: nobody can have finished them, so nobody of that
    /// position is assessed until the company buys and people learn them.
    /// </summary>
    public async Task<Dictionary<Guid, List<string>>> PositionPathsAsync(Guid organizationId, IReadOnlyCollection<Guid> positionIds)
    {
        if (positionIds.Count == 0)
        {
            return new Dictionary<Guid, List<string>>();
        }
        var targets = await new PositionTargetsReader(_context).LoadAsync(organizationId, positionIds);
        var catalog = await _catalog.CoursesAsync(organizationId);
        return targets.ToDictionary(
            row => row.Key,
            row => catalog
                .Where(course => course.Tier >= 1 && row.Value.Levels.GetValueOrDefault(course.CategoryId) >= course.Tier)
                .Select(course => course.Code)
                .ToList());
    }

    /// <summary>Per employee: canonical course code → latest completion (any revision of the code).</summary>
    private async Task<Dictionary<Guid, Dictionary<string, DateTimeOffset>>> CompletionsAsync(Guid organizationId,
        IReadOnlyCollection<Guid> employeeIds)
    {
        if (employeeIds.Count == 0)
        {
            return new Dictionary<Guid, Dictionary<string, DateTimeOffset>>();
        }
        var rows = await (
                from enrollment in _context.Enrollments.AsNoTracking()
                join course in _context.Courses.AsNoTracking() on enrollment.CourseId equals course.Id
                where course.OrganizationId == organizationId && employeeIds.Contains(enrollment.EmployeeId)
                      && (enrollment.CompletedAt != null || enrollment.Status == Statuses.Enrollment.Completed)
                select new { enrollment.EmployeeId, course.Code, enrollment.CompletedAt, enrollment.UpdatedAt })
            .ToListAsync();

        return rows
            .GroupBy(r => r.EmployeeId)
            .ToDictionary(
                g => g.Key,
                g => g.GroupBy(r => CourseCodes.Canonical(r.Code), StringComparer.OrdinalIgnoreCase)
                    .ToDictionary(c => c.Key, c => c.Max(r => r.CompletedAt ?? r.UpdatedAt), StringComparer.OrdinalIgnoreCase));
    }
}
