namespace DigiTalent.Application.Common.Interfaces;

/// <summary>
/// Thời hạn lưu bản ghi bài làm có giám sát (canonical v3.17): xóa tệp ghi hình của các phiên đã kết thúc quá hạn và đã được
/// chấm. Hàng ghi hình, sự kiện giám sát và báo cáo hành vi được giữ lại.
/// </summary>
public interface IProctoringRetentionService
{
    /// <summary>Xóa các tệp quá hạn tính đến <paramref name="now"/>; trả về số đoạn ghi đã xóa.</summary>
    Task<int> PurgeAsync(DateTimeOffset now, CancellationToken cancellationToken = default);
}
