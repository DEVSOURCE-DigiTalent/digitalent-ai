using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Common;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Organizations;

public static class PlatformOrganizationReader
{
    /// <summary>
    /// Every organization with its owner, people counts and course orders (in-memory aggregation:
    /// the number of organizations is small).
    /// </summary>
    public static async Task<List<PlatformOrganizationItem>> ReadAllAsync(IApplicationDbContext context)
    {
        var organizations = await context.Organizations.AsNoTracking().ToListAsync();
        var departmentCounts = await context.Departments.AsNoTracking()
            .Where(d => d.Status != Statuses.MasterData.Archived)
            .GroupBy(d => d.OrganizationId)
            .Select(g => new { OrganizationId = g.Key, Count = g.Count() })
            .ToListAsync();
        var employeeCounts = await context.Employees.AsNoTracking()
            .Where(e => e.Status != Statuses.Employee.Archived)
            .GroupBy(e => e.OrganizationId)
            .Select(g => new { OrganizationId = g.Key, Count = g.Count() })
            .ToListAsync();
        var userRoles = await (
            from user in context.Users.AsNoTracking()
            join userRole in context.UserRoles on user.Id equals userRole.UserId into roles
            from userRole in roles.DefaultIfEmpty()
            join role in context.Roles on userRole.RoleId equals role.Id into roleRows
            from role in roleRows.DefaultIfEmpty()
            where user.OrganizationId != null
            select new { user.Id, user.OrganizationId, user.DisplayName, user.Email, user.CreatedAt, RoleCode = role == null ? null : role.Code })
            .ToListAsync();
        var orders = (await (
                from order in context.CourseOrders.AsNoTracking()
                join course in context.PlatformCourses.AsNoTracking() on order.CourseId equals course.Id
                select new { order.OrganizationId, course.Code, order.Amount, order.CreatedAt })
            .ToListAsync())
            .Select(o => new { o.OrganizationId, Code = CourseCodes.Canonical(o.Code), o.Amount, o.CreatedAt })
            .ToList();
        var subscriptions = (await context.Subscriptions.AsNoTracking().ToListAsync())
            .GroupBy(s => s.OrganizationId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(s => s.CreatedAt).First());
        var usage = await ReadCourseUsageAsync(context, null);

        return organizations.Select(o =>
        {
            var members = userRoles.Where(u => u.OrganizationId == o.Id).ToList();
            var owner = members.Where(u => u.RoleCode == Roles.Owner).OrderBy(u => u.CreatedAt).FirstOrDefault();
            var purchased = orders.Where(s => s.OrganizationId == o.Id).ToList();
            var purchasedCodes = purchased.Select(s => s.Code).ToHashSet(StringComparer.Ordinal);
            var coursesPurchased = purchasedCodes.Count;
            var subscription = subscriptions.GetValueOrDefault(o.Id);
            var organizationUsage = usage.Where(u => u.OrganizationId == o.Id).ToList();
            var used = organizationUsage.Where(u => u.IsActive).ToList();
            return new PlatformOrganizationItem
            {
                Id = o.Id,
                Code = o.Code,
                Name = o.Name,
                Status = o.Status,
                Stage = coursesPurchased > 0 ? PlatformOrganizationStages.Paid : PlatformOrganizationStages.Trial,
                OwnerName = owner?.DisplayName,
                OwnerEmail = owner?.Email,
                DepartmentCount = departmentCounts.FirstOrDefault(d => d.OrganizationId == o.Id)?.Count ?? 0,
                EmployeeCount = employeeCounts.FirstOrDefault(e => e.OrganizationId == o.Id)?.Count ?? 0,
                ManagerCount = members.Where(u => u.RoleCode == Roles.Manager).Select(u => u.Id).Distinct().Count(),
                UserCount = members.Select(u => u.Id).Distinct().Count(),
                CoursesPurchased = coursesPurchased,
                PurchasedCoursesStarted = organizationUsage.Where(u => u.HasStarted && purchasedCodes.Contains(u.CourseCode))
                    .Select(u => u.CourseCode).Distinct().Count(),
                Revenue = purchased.Sum(s => s.Amount),
                FirstPurchaseAt = purchased.Count == 0 ? null : purchased.Min(s => s.CreatedAt),
                SetupCompleted = o.SetupCompletedAt != null,
                CreatedAt = o.CreatedAt,
                PlanCode = subscription?.PlanCode,
                PlanName = subscription?.PlanName,
                PlanStatus = subscription?.Status,
                PlanCycle = subscription?.Cycle,
                SeatLimit = subscription?.SeatLimit,
                PlanRenewsAt = subscription?.RenewsAt,
                CoursesInUseByLevel = Enumerable.Range(PlatformCatalog.MinLevel, PlatformCatalog.MaxLevel)
                    .Select(level => used.Where(u => u.Level == level).Select(u => u.CourseCode).Distinct().Count())
                    .ToArray(),
                ParticipantCount = used.Select(u => u.EmployeeId).Distinct().Count(),
            };
        }).ToList();
    }

    private sealed record CourseUsageRow(Guid OrganizationId, Guid EmployeeId, string CourseCode, string CourseTitle, int Level,
        string Status, bool IsActive, bool HasStarted);

    /// <summary>
    /// Enrollments matched to platform courses by canonical code, with separate flags for current use and past starts.
    /// </summary>
    private static async Task<List<CourseUsageRow>> ReadCourseUsageAsync(IApplicationDbContext context, Guid? organizationId)
    {
        var catalog = (await context.PlatformCourses.AsNoTracking()
                .Select(c => new { c.Code, c.Title, c.Level }).ToListAsync())
            .GroupBy(c => CourseCodes.Canonical(c.Code))
            .ToDictionary(g => g.Key, g => g.OrderByDescending(c => c.Code == g.Key).First());
        var knownCodes = catalog.Values.SelectMany(c => CourseCodes.Aliases(c.Code)).ToArray();
        var rows = await (
                from enrollment in context.Enrollments.AsNoTracking()
                join employee in context.Employees on enrollment.EmployeeId equals employee.Id
                join course in context.Courses on enrollment.CourseId equals course.Id
                where knownCodes.Contains(course.Code)
                      && (organizationId == null || employee.OrganizationId == organizationId)
                select new { employee.OrganizationId, EmployeeId = employee.Id, EmployeeStatus = employee.Status,
                    course.Code, enrollment.Status, enrollment.StartedAt })
            .ToListAsync();
        return rows.Select(r =>
        {
            var code = CourseCodes.Canonical(r.Code);
            var course = catalog[code];
            var isActive = r.Status != Statuses.Enrollment.Cancelled && r.EmployeeStatus != Statuses.Employee.Archived;
            var hasStarted = r.StartedAt.HasValue || r.Status is Statuses.Enrollment.InProgress
                or Statuses.Enrollment.ReadyForAssessment or Statuses.Enrollment.Completed;
            return new CourseUsageRow(r.OrganizationId, r.EmployeeId, code, course.Title, course.Level, r.Status, isActive, hasStarted);
        }).ToList();
    }

    public static async Task<PlatformOrganizationDetailOutput> ReadDetailAsync(IApplicationDbContext context, Guid organizationId)
    {
        var organization = (await ReadAllAsync(context)).FirstOrDefault(o => o.Id == organizationId)
            ?? throw new NotFoundException($"Organization '{organizationId}' not found.");

        var departments = await context.Departments.AsNoTracking()
            .Where(d => d.OrganizationId == organizationId && d.Status != Statuses.MasterData.Archived)
            .OrderBy(d => d.Name)
            .ToListAsync();
        var employees = await context.Employees.AsNoTracking()
            .Where(e => e.OrganizationId == organizationId && e.Status != Statuses.Employee.Archived)
            .ToListAsync();
        var positions = await context.JobPositions.AsNoTracking()
            .Where(p => p.OrganizationId == organizationId)
            .Select(p => new { p.Id, p.Name })
            .ToListAsync();
        var users = await (
            from user in context.Users.AsNoTracking()
            join userRole in context.UserRoles on user.Id equals userRole.UserId into roles
            from userRole in roles.DefaultIfEmpty()
            join role in context.Roles on userRole.RoleId equals role.Id into roleRows
            from role in roleRows.DefaultIfEmpty()
            where user.OrganizationId == organizationId
            select new { user.Id, user.DisplayName, user.Email, user.Status, RoleCode = role == null ? null : role.Code })
            .ToListAsync();

        var people = users.GroupBy(u => u.Id).Select(g =>
        {
            var user = g.First();
            var roleCodes = g.Select(u => u.RoleCode).Where(r => r != null).ToList();
            var employee = employees.FirstOrDefault(e => e.UserId == user.Id);
            return new PlatformOrganizationPersonItem
            {
                UserId = user.Id,
                FullName = employee?.FullName ?? user.DisplayName,
                Email = user.Email,
                Role = roleCodes.Contains(Roles.Owner) ? Roles.Owner
                    : roleCodes.Contains(Roles.Manager) ? Roles.Manager
                    : Roles.Employee,
                DepartmentName = employee == null ? null : departments.FirstOrDefault(d => d.Id == employee.DepartmentId)?.Name,
                PositionName = employee?.JobPositionId == null ? null : positions.FirstOrDefault(p => p.Id == employee.JobPositionId)?.Name,
                Status = user.Status,
            };
        })
        // Employee profiles that have no login account yet (invited later)
        .Concat(employees.Where(e => e.UserId == null).Select(e => new PlatformOrganizationPersonItem
        {
            FullName = e.FullName,
            Email = e.WorkEmail,
            Role = Roles.Employee,
            DepartmentName = departments.FirstOrDefault(d => d.Id == e.DepartmentId)?.Name,
            PositionName = e.JobPositionId == null ? null : positions.FirstOrDefault(p => p.Id == e.JobPositionId)?.Name,
            Status = e.Status,
        }))
        .OrderBy(p => p.Role == Roles.Owner ? 0 : p.Role == Roles.Manager ? 1 : 2)
        .ThenBy(p => p.FullName)
        .ToList();

        // One row per course (A- and M-codes are the same course), with the date of its first order.
        var purchasedCourses = (await (
                from order in context.CourseOrders.AsNoTracking()
                join course in context.PlatformCourses on order.CourseId equals course.Id
                where order.OrganizationId == organizationId
                select new { course.Code, course.Title, course.Level, order.CreatedAt })
            .ToListAsync())
            .GroupBy(o => CourseCodes.Canonical(o.Code))
            .Select(g =>
            {
                var first = g.OrderBy(o => o.CreatedAt).First();
                return new PlatformOrganizationPurchasedCourseItem
                {
                    CourseCode = g.Key,
                    CourseTitle = first.Title,
                    LevelName = PlatformCatalog.LevelName(first.Level),
                    PurchasedAt = first.CreatedAt,
                };
            })
            .OrderBy(c => c.CourseCode)
            .ToList();

        var orders = await PlatformCatalogReader.QueryOrders(context)
            .Where(o => o.OrganizationId == organizationId)
            .Take(50)
            .ToListAsync();

        var coursesInUse = (await ReadCourseUsageAsync(context, organizationId))
            .Where(u => u.IsActive)
            .GroupBy(u => u.CourseCode)
            .Select(g => new PlatformOrganizationCourseUsageItem
            {
                CourseCode = g.Key,
                CourseTitle = g.First().CourseTitle,
                Level = g.First().Level,
                LevelName = PlatformCatalog.LevelName((short)g.First().Level),
                Participants = g.Select(u => u.EmployeeId).Distinct().Count(),
                Completed = g.Where(u => u.Status == Statuses.Enrollment.Completed).Select(u => u.EmployeeId).Distinct().Count(),
            })
            .OrderBy(c => c.Level).ThenBy(c => c.CourseCode)
            .ToList();

        return new PlatformOrganizationDetailOutput
        {
            Organization = organization,
            Departments = departments.Select(d => new PlatformOrganizationDepartmentItem
            {
                Id = d.Id,
                Name = d.Name,
                ManagerName = d.ManagerEmployeeId == null ? null : employees.FirstOrDefault(e => e.Id == d.ManagerEmployeeId)?.FullName,
                EmployeeCount = employees.Count(e => e.DepartmentId == d.Id),
            }).ToList(),
            People = people,
            PurchasedCourses = purchasedCourses,
            Orders = orders,
            CoursesInUse = coursesInUse,
        };
    }
}
