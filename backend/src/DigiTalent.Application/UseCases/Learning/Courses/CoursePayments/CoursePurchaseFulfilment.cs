using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Organization.Research;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments;

/// <summary>
/// Opens the courses of a payment that is paid: one <see cref="CourseOrder"/> per line the organization does not
/// own yet (every employee may then learn it), the company review of the new courses (<see cref="ResearchReview"/>),
/// the organization ceiling of their domains and a notice to the buyer. Adds rows only — the caller saves them in
/// the same SaveChanges as the PAID status, so the courses open once.
/// </summary>
public static class CoursePurchaseFulfilment
{
    public const string PaidNotificationType = "COURSE_PAYMENT_PAID";
    public const string DefaultReason = "Doanh nghiệp mua khóa học";

    public sealed record Result(List<string> OpenedCodes, DateTimeOffset? ReviewPendingSince);

    public static async Task<Result> FulfilAsync(IApplicationDbContext context, CoursePayment payment, DateTimeOffset now)
    {
        var organizationId = payment.OrganizationId;
        var reason = string.IsNullOrWhiteSpace(payment.Note) ? DefaultReason : payment.Note.Trim();
        var opened = new List<CoursePaymentLine>();
        foreach (var line in payment.Lines)
        {
            // Bought meanwhile (another payment, a grant): the course is open already, nothing to add.
            if (await CourseOwnership.IsPurchasedAsync(context, organizationId, line.Code)) continue;
            context.CourseOrders.Add(new CourseOrder
            {
                OrganizationId = organizationId,
                CourseId = line.PlatformCourseId,
                Amount = line.Amount,
                Reason = line.BoughtWith == null ? reason : $"{reason} (mua kèm khóa Nâng cao {line.BoughtWith})",
                CreatedByUserId = payment.CreatedByUserId,
                PaymentId = payment.Id,
            });
            opened.Add(line);
        }

        var codes = opened.Select(line => line.Code).ToList();
        var reviewPendingSince = codes.Count == 0 ? null : await ResearchReview.StartAsync(context, organizationId, codes, now);
        await RaiseCeilingsAsync(context, organizationId, payment.CreatedByUserId, opened);

        context.Notifications.Add(new Notification
        {
            RecipientUserId = payment.CreatedByUserId,
            Type = PaidNotificationType,
            Title = $"Đã nhận thanh toán {payment.Amount:N0} ₫ cho {payment.Lines.Count} khóa học",
            Message = opened.Count == 0
                ? "Các khóa trong giao dịch đã được doanh nghiệp mua trước đó."
                : $"Đã mở {string.Join(", ", opened.Select(line => line.Title))} cho doanh nghiệp."
                  + (reviewPendingSince != null ? " Khóa mới chờ duyệt nội dung rồi mới mở cho nhân viên." : string.Empty),
            RelatedEntityType = "course_payments",
            RelatedEntityId = payment.Id,
        });
        return new Result(codes, reviewPendingSince);
    }

    /// <summary>
    /// The organization ceiling of each domain rises to the highest level bought (organization rows of
    /// capability_ceilings, written only by purchases). One row per domain even when two levels are bought together.
    /// </summary>
    private static async Task RaiseCeilingsAsync(IApplicationDbContext context, Guid organizationId, Guid userId,
        IReadOnlyCollection<CoursePaymentLine> lines)
    {
        foreach (var domain in lines.GroupBy(line => line.Code[..2], StringComparer.OrdinalIgnoreCase))
        {
            var top = domain.OrderByDescending(line => CourseCart.LevelOf(line.Code)).First();
            var categoryId = await CategoryOfAsync(context, organizationId, top.Code);
            if (categoryId == Guid.Empty) continue;

            var level = CourseCart.LevelOf(top.Code);
            var ceiling = await context.CapabilityCeilings
                .FirstOrDefaultAsync(c => c.OrganizationId == organizationId && c.DepartmentId == null && c.CompetencyCategoryId == categoryId);
            if (ceiling == null)
            {
                context.CapabilityCeilings.Add(new CapabilityCeiling
                {
                    OrganizationId = organizationId,
                    CompetencyCategoryId = categoryId,
                    CeilingLevel = level,
                    UpdatedByUserId = userId,
                });
            }
            else if (ceiling.CeilingLevel < level)
            {
                ceiling.CeilingLevel = level;
                ceiling.UpdatedByUserId = userId;
            }
        }
    }

    /// <summary>The organization's competency category of a course: from the course's competencies, else by domain number.</summary>
    private static async Task<Guid> CategoryOfAsync(IApplicationDbContext context, Guid organizationId, string code)
    {
        var aliases = CourseCodes.Aliases(CourseCodes.Canonical(code));
        var categoryId = await (
            from course in context.Courses.AsNoTracking()
            join cc in context.CourseCompetencies.AsNoTracking() on course.Id equals cc.CourseId
            join competency in context.Competencies.AsNoTracking() on cc.CompetencyId equals competency.Id
            where course.OrganizationId == organizationId && aliases.Contains(course.Code)
            select competency.CategoryId).FirstOrDefaultAsync();
        if (categoryId != Guid.Empty) return categoryId;

        var canonical = CourseCodes.Canonical(code);
        var domainNumber = canonical.Length > 2 && char.IsDigit(canonical[1]) ? canonical[1] - '0' : 0;
        if (domainNumber == 0) return Guid.Empty;
        return await context.CompetencyCategories.AsNoTracking()
            .Where(c => c.OrganizationId == organizationId && (c.SortOrder == domainNumber || c.Code == $"TT02_D{domainNumber}"))
            .Select(c => c.Id)
            .FirstOrDefaultAsync();
    }
}
