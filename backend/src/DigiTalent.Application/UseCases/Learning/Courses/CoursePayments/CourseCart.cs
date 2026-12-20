using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments;

/// <summary>
/// The paid courses an organization asks to buy, priced as the course list shows them. Basic courses are free
/// (BASIC_COURSE_IS_FREE), a course already bought cannot be bought again (409), and an Advanced course brings the
/// Intermediate course of its domain when the organization does not have it. A course whose sales are paused cannot be
/// bought (COURSE_SALES_PAUSED), nor an Advanced course that would bring a paused Intermediate one. Lines are lower
/// level first.
/// </summary>
public static class CourseCart
{
    public static async Task<List<CoursePaymentLine>> BuildAsync(
        IApplicationDbContext context, Guid organizationId, IReadOnlyCollection<Guid> courseIds)
    {
        var ids = courseIds.Distinct().ToList();
        var courses = await context.Courses.AsNoTracking()
            .Where(c => ids.Contains(c.Id) && c.OrganizationId == organizationId)
            .Select(c => new { c.Id, c.Code, c.Title })
            .ToListAsync();
        var missing = ids.FirstOrDefault(id => courses.All(c => c.Id != id));
        if (missing != Guid.Empty) throw new NotFoundException($"Course '{missing}' not found.");

        var asked = new List<string>();
        foreach (var course in courses)
        {
            if (!CourseOwnership.IsPaid(course.Code))
            {
                throw new BadRequestException("Khóa học Cơ bản được mở miễn phí, không cần mua.", "courseIds", "BASIC_COURSE_IS_FREE");
            }
            if (await CourseOwnership.IsPurchasedAsync(context, organizationId, course.Code))
            {
                throw new ConflictException($"Doanh nghiệp đã mua khóa {course.Title}, mọi nhân viên đều học được.");
            }
            var code = CourseCodes.Canonical(course.Code);
            if (!asked.Contains(code, StringComparer.OrdinalIgnoreCase)) asked.Add(code);
        }

        // code → the Advanced course it was added for (null when asked for).
        var codes = asked.ToDictionary(code => code, _ => (string?)null, StringComparer.OrdinalIgnoreCase);
        foreach (var code in asked)
        {
            var lower = CourseOwnership.BoughtWith(code);
            if (lower != null && !codes.ContainsKey(lower) && !await CourseOwnership.IsPurchasedAsync(context, organizationId, lower))
            {
                codes[lower] = code;
            }
        }

        var paused = await CourseOwnership.PausedCodesAsync(context);
        foreach (var (code, boughtWith) in codes)
        {
            if (!paused.Contains(code)) continue;
            var title = (await ListedCourseAsync(context, code)).Title;
            throw new BadRequestException(
                boughtWith == null
                    ? $"Khóa {title} đang tạm ngưng bán nên chưa mua được. Doanh nghiệp đã mua vẫn học bình thường."
                    : $"Khóa Nâng cao {(await ListedCourseAsync(context, boughtWith)).Title} cần mua kèm khóa {title}, nhưng khóa này đang tạm ngưng bán.",
                "courseIds",
                CourseOwnership.SalesPausedCode);
        }

        var lines = new List<CoursePaymentLine>();
        foreach (var (code, boughtWith) in codes.OrderBy(pair => pair.Key[..2], StringComparer.OrdinalIgnoreCase)
                     .ThenBy(pair => LevelOf(pair.Key)))
        {
            var listed = await ListedCourseAsync(context, code);
            lines.Add(new CoursePaymentLine
            {
                Code = code,
                PlatformCourseId = listed.Id,
                Title = listed.Title,
                Amount = await CourseOwnership.PriceAsync(context, code),
                BoughtWith = boughtWith,
            });
        }
        return lines;
    }

    /// <summary>2 for an Intermediate (-I) course, 3 for an Advanced (-A) one, 1 otherwise.</summary>
    public static short LevelOf(string code)
    {
        var canonical = CourseCodes.Canonical(code);
        return canonical.EndsWith("-A", StringComparison.OrdinalIgnoreCase) ? (short)3
            : canonical.EndsWith("-I", StringComparison.OrdinalIgnoreCase) ? (short)2
            : (short)1;
    }

    /// <summary>The platform course listed under a standard code (the M-code row over a historical A-code row).</summary>
    private static async Task<PlatformCourse> ListedCourseAsync(IApplicationDbContext context, string code)
    {
        var canonical = CourseCodes.Canonical(code);
        var codes = CourseCodes.Aliases(canonical);
        return await context.PlatformCourses.AsNoTracking()
            .Where(pc => codes.Contains(pc.Code))
            .OrderByDescending(pc => pc.Code == canonical)
            .ThenBy(pc => pc.Id)
            .FirstOrDefaultAsync()
            ?? throw new NotFoundException($"Khóa học chuẩn '{canonical}' chưa được niêm yết trên nền tảng.");
    }
}
