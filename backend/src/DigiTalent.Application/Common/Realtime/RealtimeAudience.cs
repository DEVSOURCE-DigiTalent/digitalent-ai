using DigiTalent.Domain.Entities;

namespace DigiTalent.Application.Common.Realtime;

/// <summary>
/// Ai cần tải lại dữ liệu khi các dòng này đổi (spec docs/specs/2026-12-22-realtime-data-sync.md).
/// Kết quả: tên nhóm của hub → có cần đọc lại phiên đăng nhập không. Tín hiệu không mang dữ liệu:
/// gửi rộng hơn cần thiết chỉ tốn thêm một lần tải, mọi lần tải vẫn qua phân quyền của API.
/// </summary>
public static class RealtimeAudience
{
    /// <summary>Sổ sách nội bộ, không màn hình nào cần tải lại ngay vì chúng.</summary>
    private static readonly HashSet<string> Ignored = new()
    {
        "RefreshToken", "AuditLog", "PasswordResetToken", "IndividualEmailVerificationChallenge",
        "ProctoringEvent", "ProctoringRecording", "EmailOutboxItem", "PaymentEvent", "CertificateVerificationLog",
    };

    private static readonly HashSet<string> ForEveryone = new()
    {
        "NewsArticle", "NewsSource", "Role", "Permission", "RolePermission", "PlatformCourse", "PlatformCircular",
    };

    /// <summary>Đổi quyền, menu hoặc phạm vi của người đang đăng nhập.</summary>
    private static readonly HashSet<string> Identity = new()
    {
        "User", "UserRole", "Role", "RolePermission", "Organization", "Employee", "Subscription",
        "SubscriptionEntitlement", "UserSubscription", "CourseOrder", "TrialWorkspace", "SystemSetting",
    };

    public static IReadOnlyDictionary<string, bool> For(IEnumerable<DataChange> changes, RealtimeActor actor)
    {
        var audience = new Dictionary<string, bool>();
        var anyRelevant = false;
        var anySession = false;

        void Add(string group, bool session) =>
            audience[group] = session || (audience.TryGetValue(group, out var already) && already);

        foreach (var change in changes)
        {
            var name = change.EntityType.Name;
            if (Ignored.Contains(name))
            {
                continue;
            }

            anyRelevant = true;
            var session = Identity.Contains(name);
            anySession |= session;

            if (change.EntityType == typeof(Notification) && change.RecipientUserId is { } recipient)
            {
                Add(RealtimeGroups.User(recipient), session);
                continue;
            }

            Add(GroupFor(name, change, actor), session);

            if (!IsPlatformOnly(name))
            {
                Add(RealtimeGroups.Platform, session);
            }
        }

        if (anyRelevant && actor.UserId is { } userId)
        {
            Add(RealtimeGroups.User(userId), anySession);
        }

        return audience;
    }

    private static bool IsPlatformOnly(string name)
        => !ForEveryone.Contains(name) && (name.StartsWith("Platform", StringComparison.Ordinal) || name == "SignGloss");

    private static string GroupFor(string name, DataChange change, RealtimeActor actor)
    {
        if (ForEveryone.Contains(name))
        {
            return RealtimeGroups.Everyone;
        }

        if (IsPlatformOnly(name))
        {
            return RealtimeGroups.Platform;
        }

        if (change.OrganizationId is { } organizationId)
        {
            return RealtimeGroups.Organization(organizationId);
        }

        // Dòng con không mang tổ chức: suy từ người thao tác.
        if (actor.OrganizationId is { } actorOrganization)
        {
            return RealtimeGroups.Organization(actorOrganization);
        }

        return actor.UserId is { } userId && !actor.IsPlatformStaff
            ? RealtimeGroups.User(userId)
            : RealtimeGroups.Everyone;
    }
}
