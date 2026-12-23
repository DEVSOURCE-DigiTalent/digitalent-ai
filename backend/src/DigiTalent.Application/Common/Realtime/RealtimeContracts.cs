namespace DigiTalent.Application.Common.Realtime;

/// <summary>Một dòng vừa được thêm, sửa hoặc xóa. Không mang dữ liệu của dòng.</summary>
public sealed record DataChange(Type EntityType, Guid? OrganizationId, Guid? RecipientUserId);

/// <summary>Người gây ra thay đổi; tác vụ nền không có <see cref="UserId"/>.</summary>
public sealed record RealtimeActor(Guid? UserId, Guid? OrganizationId, bool IsPlatformStaff);

/// <summary>AppDbContext gọi sau khi dữ liệu đã lưu thật. Cài đặt không được ném lỗi.</summary>
public interface IDataChangeSink
{
    void Publish(IReadOnlyCollection<DataChange> changes);
}

/// <summary>Gửi tín hiệu "DataChanged" tới một nhóm của hub.</summary>
public interface IRealtimeSignalSender
{
    Task SendDataChangedAsync(string group, bool session, CancellationToken cancellationToken);
}

public static class RealtimeGroups
{
    public const string Everyone = "*";

    /// <summary>Nhân sự DigiTalent (PLATFORM_ADMIN, MENTOR).</summary>
    public const string Platform = "platform";

    public static string User(Guid userId) => $"user_{userId}";

    public static string Organization(Guid organizationId) => $"org_{organizationId}";
}
