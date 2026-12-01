using System.Text.Json;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Learning.CourseUpdates;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Organization.Research;

/// <summary>
/// A course the company has just bought waits for a review before employees learn it. The reviewer is whoever customises
/// the company's courses (<see cref="CourseUpdateDeciders"/>): the R&amp;D accounts when R&amp;D is in charge, otherwise the
/// owner. The reviewer either approves the standard content or applies a company version ("Tùy chỉnh khóa học"); both open
/// the course, and the owner may also open it at once from the course page. So that nobody waits for ever, the course opens
/// with the standard content by itself <see cref="ReviewDays"/> days after the purchase (the reviewer is reminded one day
/// before, the reviewer and the owners are told when it opens). The wait lives in system_settings <c>rnd.review.{code}</c>
/// (no new table); while it lasts the learner sees
/// <see cref="DigiTalent.Application.UseCases.Pulse.PulseBlockReason.ResearchReview"/> with the day the course opens at the latest.
/// </summary>
public static class ResearchReview
{
    public const string Prefix = "rnd.review.";
    public const int ReviewDays = 7;
    public const string RequestType = "RND_REVIEW_REQUESTED";
    public const string ReminderType = "RND_REVIEW_REMINDER";
    public const string OpenedType = "RND_REVIEW_OPENED";

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public sealed record State(DateTimeOffset PurchasedAt, DateTimeOffset OpensAt, bool Reminded = false);

    /// <summary>
    /// Starts the review of the paid courses the company has just bought and tells the reviewers (R&amp;D, else the owner);
    /// returns the day the courses open at the latest, or null when nothing waits. Changes are tracked; the caller saves.
    /// </summary>
    public static async Task<DateTimeOffset?> StartAsync(IApplicationDbContext context, Guid organizationId,
        IReadOnlyCollection<string> courseCodes, DateTimeOffset now)
    {
        var deciders = await CourseUpdateDeciders.ForAsync(context, organizationId);
        var codes = courseCodes.Where(CourseOwnership.IsPaid).Select(CourseCodes.Canonical)
            .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (codes.Count == 0) return null;

        var opensAt = now.AddDays(ReviewDays);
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
            setting.Value = JsonSerializer.Serialize(new State(now, opensAt), JsonOptions);
            setting.Description = "Khóa vừa mua chờ R&D duyệt trước khi mở cho nhân viên.";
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
                Message = $"Công ty vừa mua {names}. Vào Tùy chỉnh khóa học: duyệt dùng bản chuẩn, hoặc sửa rồi áp dụng bản doanh nghiệp "
                          + $"trước ngày {CourseRelearn.Day(opensAt)}; quá hạn khóa tự mở bản chuẩn cho nhân viên.",
                RelatedEntityType = "courses",
            });
        }
        return opensAt;
    }

    /// <summary>The courses of an organization still waiting for R&amp;D, by canonical code, with the day they open at the latest.</summary>
    public static async Task<Dictionary<string, DateTimeOffset>> PendingAsync(IApplicationDbContext context, Guid organizationId)
    {
        var settings = await context.SystemSettings.AsNoTracking()
            .Where(s => s.OrganizationId == organizationId && s.Key.StartsWith(Prefix))
            .Select(s => new { s.Key, s.Value }).ToListAsync();
        var pending = new Dictionary<string, DateTimeOffset>(StringComparer.OrdinalIgnoreCase);
        foreach (var setting in settings)
            if (Read(setting.Value) is { } state)
                pending[setting.Key[Prefix.Length..]] = state.OpensAt;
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

    /// <summary>Hourly: reminds the reviewers one day before the end of the wait, then opens the course with the standard content.</summary>
    public static async Task<int> ProcessAsync(IApplicationDbContext context, DateTimeOffset now)
    {
        var settings = await context.SystemSettings
            .Where(s => s.OrganizationId != null && s.Key.StartsWith(Prefix)).ToListAsync();
        var handled = 0;
        foreach (var setting in settings)
        {
            var organizationId = setting.OrganizationId!.Value;
            var code = setting.Key[Prefix.Length..];
            var state = Read(setting.Value);
            if (state == null)
            {
                context.SystemSettings.Remove(setting);
                await context.SaveChangesAsync();
                continue;
            }

            var names = await NamesAsync(context, organizationId, new[] { code });
            var reviewers = (await CourseUpdateDeciders.ForAsync(context, organizationId)).UserIds;
            if (now >= state.OpensAt)
            {
                context.SystemSettings.Remove(setting);
                foreach (var userId in reviewers.Concat(await OwnersAsync(context, organizationId)).Distinct())
                    context.Notifications.Add(new Notification
                    {
                        RecipientUserId = userId,
                        Type = OpenedType,
                        Title = $"Khóa {names} đã mở cho nhân viên",
                        Message = $"Khóa {names} chưa được duyệt trong {ReviewDays} ngày nên đã tự mở bản chuẩn DigiTalent cho nhân viên. "
                                  + "Vẫn có thể sửa và áp dụng bản doanh nghiệp sau ở Tùy chỉnh khóa học.",
                        RelatedEntityType = "courses",
                    });
                handled++;
            }
            else if (!state.Reminded && state.OpensAt - now <= TimeSpan.FromDays(1))
            {
                foreach (var userId in reviewers)
                    context.Notifications.Add(new Notification
                    {
                        RecipientUserId = userId,
                        Type = ReminderType,
                        Title = $"Còn 1 ngày để duyệt khóa {names}",
                        Message = $"Khóa {names} tự mở bản chuẩn cho nhân viên ngày {CourseRelearn.Day(state.OpensAt)} nếu chưa được duyệt.",
                        RelatedEntityType = "courses",
                    });
                setting.Value = JsonSerializer.Serialize(state with { Reminded = true }, JsonOptions);
                handled++;
            }
            else
            {
                continue;
            }
            await context.SaveChangesAsync();
        }
        return handled;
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

    private static Task<List<Guid>> OwnersAsync(IApplicationDbContext context, Guid organizationId) => (
            from user in context.Users.AsNoTracking()
            join userRole in context.UserRoles.AsNoTracking() on user.Id equals userRole.UserId
            join role in context.Roles.AsNoTracking() on userRole.RoleId equals role.Id
            where user.OrganizationId == organizationId && user.Status == Statuses.User.Active && role.Code == Roles.Owner
            select user.Id)
        .Distinct().ToListAsync();

    private static State? Read(string value)
    {
        try { return JsonSerializer.Deserialize<State>(value, JsonOptions); }
        catch (JsonException) { return null; }
    }
}
