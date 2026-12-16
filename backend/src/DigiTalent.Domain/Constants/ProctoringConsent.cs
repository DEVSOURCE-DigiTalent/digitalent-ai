namespace DigiTalent.Domain.Constants;

/// <summary>
/// Phiên bản nội dung "đồng ý ghi hình" của bài làm có giám sát (canonical v3.17). Nhân viên đồng ý ghi toàn bộ màn hình,
/// camera và micro, chỉ người chấm xem, lưu theo thời hạn của hệ thống. Đổi nội dung thì tăng phiên bản: máy chủ chỉ nhận
/// đúng phiên bản hiện tại, nên trình duyệt cũ buộc phải hỏi lại.
/// </summary>
public static class ProctoringConsent
{
    public const string CurrentVersion = "2026-12-v1";
}
