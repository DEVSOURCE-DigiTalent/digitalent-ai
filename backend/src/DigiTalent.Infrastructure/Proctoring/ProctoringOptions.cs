namespace DigiTalent.Infrastructure.Proctoring;

/// <summary>Cấu hình mục "Proctoring" (appsettings / biến môi trường Proctoring__RetentionDays).</summary>
public sealed class ProctoringOptions
{
    public const string SectionName = "Proctoring";

    /// <summary>Số ngày giữ tệp ghi hình kể từ khi phiên kết thúc. Giá trị không dương = không xóa gì (tránh xóa sạch do cấu hình sai).</summary>
    public int RetentionDays { get; set; } = 90;
}
