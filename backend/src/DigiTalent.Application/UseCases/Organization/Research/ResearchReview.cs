using System.Text.Json;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Learning.CourseUpdates;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Organization.Research;

/// <summary>
/// A course the company has just bought waits for a review before employees learn it. The reviewer is whoever customises
/// the company's courses (<see cref="CourseUpdateDeciders"/>): the R&amp;D accounts when R&amp;D is in charge, otherwise the
/// owner. The course stays closed until the reviewer approves the standard content or applies a company version ("Tùy chỉnh
/// khóa học"), or the owner opens it from the course page — it never opens by itself. The wait lives in system_settings
/// <c>rnd.review.{code}</c> (no new table); while it lasts the learner sees
/// <see cref="DigiTalent.Application.UseCases.Pulse.PulseBlockReason.ResearchReview"/>.
/// </summary>
public static class ResearchReview
{
    public const string Prefix = "rnd.review.";
    public const string RequestType = "RND_REVIEW_REQUESTED";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    /// <summary>When the course was bought. Waits written before 2026-12-01 also carry an opening day, no longer used.</summary>
    public sealed record State(DateTimeOffset PurchasedAt);

    /// <summary>
    /// Starts the review of the paid courses the company has just bought and tells the reviewers (R&amp;D, else the owner);
    /// returns when the wait started, or null when nothing waits. Changes are tracked; the caller saves.
    /// </summary>
    public static async Task<DateTimeOffset?> StartAsync(IApplicationDbContext context, Guid organizationId,
        IReadOnlyCollection<string> courseCodes, DateTimeOffset now)
    {
        var deciders = await CourseUpdateDeciders.ForAsync(context, organizationId);
        var codes = courseCodes.Where(CourseOwnership.IsPaid).Select(CourseCodes.Canonical)
            .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (codes.Count == 0) return null;

        var keys = codes.Select(code => Prefix + code).ToList();
        var settings = await context.SystemSettings
            .Where(s => s.OrganizationId == organizationId && keys.Contains(s.Key)).ToListAsync();
        foreach (var code in codes)
        {
            var setting = settings.FirstOrDefault(s => s.Key == Prefix + code);
            if (setting == null)
            {
                setting = new SystemSetting { OrganizationId = organizationId, Key = Prefix + code };
                context.SystemSettings.Add(setting);
            }
            setting.Value = JsonSerializer.Serialize(new State(now), JsonOptions);
            setting.Description = "Khóa vừa mua chờ duyệt nội dung trước khi mở cho nhân viên.";
        }

        var names = await NamesAsync(context, organizationId, codes);
        foreach (var userId in deciders.UserIds)
        {
            context.Notifications.Add(new Notification
            {
                RecipientUserId = userId,
                Type = RequestType,
                Title = deciders.DecidedBy == CourseUpdateDeciders.Research
                    ? $"Khóa mới mua cần R&D duyệt: {names}"
                    : $"Khóa mới mua cần bạn duyệt: {names}",
                Message = $"Công ty vừa mua {names}. Vào Tùy chỉnh khóa học: duyệt dùng bản chuẩn, hoặc sửa rồi áp dụng bản doanh nghiệp. "
                          + "Nhân viên học được sau khi khóa được duyệt.",
                RelatedEntityType = "courses",
            });
        }
        return now;
    }

    /// <summary>The courses of an organization still waiting for a review, by canonical code, with when they were bought.</summary>
    public static async Task<Dictionary<string, DateTimeOffset>> PendingAsync(IApplicationDbContext context, Guid organizationId)
    {
        var settings = await context.SystemSettings.AsNoTracking()
            .Where(s => s.OrganizationId == organizationId && s.Key.StartsWith(Prefix))
            .Select(s => new { s.Key, s.Value }).ToListAsync();
        var pending = new Dictionary<string, DateTimeOffset>(StringComparer.OrdinalIgnoreCase);
        foreach (var setting in settings)
            if (Read(setting.Value) is { } state)
                pending[setting.Key[Prefix.Length..]] = state.PurchasedAt;
        return pending;
    }

    /// <summary>Ends the wait of courses (approved, applied or opened by the owner). Returns whether any was waiting; the caller saves.</summary>
    public static async Task<bool> CloseAsync(IApplicationDbContext context, Guid organizationId, IReadOnlyCollection<string> courseCodes)
    {
        var keys = courseCodes.Select(code => Prefix + CourseCodes.Canonical(code)).Distinct().ToList();
        var settings = await context.SystemSettings
            .Where(s => s.OrganizationId == organizationId && keys.Contains(s.Key)).ToListAsync();
        context.SystemSettings.RemoveRange(settings);
        return settings.Count > 0;
    }

    private static async Task<string> NamesAsync(IApplicationDbContext context, Guid organizationId, IReadOnlyCollection<string> codes)
    {
        var aliases = codes.SelectMany(CourseCodes.Aliases).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var rows = await context.Courses.AsNoTracking()
            .Where(c => c.OrganizationId == organizationId && aliases.Contains(c.Code))
            .Select(c => new { c.Code, c.Title, c.VersionNo }).ToListAsync();
        var titles = rows.GroupBy(r => CourseCodes.Canonical(r.Code), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.MaxBy(r => r.VersionNo)!.Title, StringComparer.OrdinalIgnoreCase);
        return string.Join(", ", codes.Select(code => titles.GetValueOrDefault(CourseCodes.Canonical(code), code)));
    }

    private static State? Read(string value)
    {
        try { return JsonSerializer.Deserialize<State>(value, JsonOptions); }
        catch (JsonException) { return null; }
    }
}
