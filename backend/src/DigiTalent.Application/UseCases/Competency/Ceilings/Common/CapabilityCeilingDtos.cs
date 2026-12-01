namespace DigiTalent.Application.UseCases.Competency.Ceilings;

/// <summary>
/// Khung năng lực số của tổ chức (OW-05): 6 lĩnh vực × 3 cấp = 18 khóa, khóa doanh nghiệp đã có, và mức cần đạt từng lĩnh
/// vực của 5 vị trí chuẩn (dùng chung ở mọi phòng ban; chưa đặt thì theo đề xuất của hệ thống).
/// </summary>
public class CapabilityCeilingsDto
{
    /// <summary>Danh mục Digital AI (số cấp của mỗi lĩnh vực).</summary>
    public int PlatformMaxLevel { get; set; }

    /// <summary>true = chủ doanh nghiệp đã đặt mức cho ít nhất một vị trí.</summary>
    public bool IsConfigured { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
    public string? UpdatedByName { get; set; }

    public List<CeilingLevelDto> Levels { get; set; } = new();
    public List<CeilingDomainDto> Domains { get; set; } = new();
    /// <summary>5 vị trí chuẩn theo thứ tự danh mục (vị trí doanh nghiệp đã ngừng dùng không có).</summary>
    public List<CeilingPositionDto> Positions { get; set; } = new();

    /// <summary>Số khóa nằm dưới phạm vi doanh nghiệp.</summary>
    public int OrganizationCourseCount { get; set; }

    /// <summary>Số ô của phạm vi Digital AI (lĩnh vực × cấp).</summary>
    public int PlatformCourseCount { get; set; }
}

public class CeilingLevelDto
{
    public int Level { get; set; }
    public string Name { get; set; } = string.Empty;
}

public class CeilingDomainDto
{
    public Guid CategoryId { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int SortOrder { get; set; }

    /// <summary>Phạm vi doanh nghiệp ở lĩnh vực này (0–3).</summary>
    public int OrganizationCeiling { get; set; }

    /// <summary>Cấp độ tối đa doanh nghiệp được phép thiết lập dựa trên bản quyền đã mua (mặc định 1 - Cơ bản trong gói dùng thử).</summary>
    public int MaxAllowedCeiling { get; set; } = 1;

    /// <summary>Mức yêu cầu cao nhất của các vị trí đang có bộ yêu cầu ACTIVE.</summary>
    public int SuggestedCeiling { get; set; }

    /// <summary>Khóa chuẩn của từng cấp (null nếu tổ chức chưa có khóa đã xuất bản ở cấp đó).</summary>
    public List<CeilingCourseDto> Courses { get; set; } = new();
}

public class CeilingCourseDto
{
    public int Level { get; set; }
    public Guid? CourseId { get; set; }
    public string? Code { get; set; }
    public string? Title { get; set; }
    /// <summary>Năng lực và cấp đích thực tế của khóa đã xuất bản, từ course_competencies.</summary>
    public List<CeilingCourseCompetencyDto> Competencies { get; set; } = new();

    /// <summary>Khóa học đã mở cho cả doanh nghiệp (Cấp 1 luôn mở, Cấp 2/3 khi doanh nghiệp đã mua hoặc được cấp).</summary>
    public bool IsUnlocked { get; set; } = true;
    /// <summary>Giá mua khóa cho cả doanh nghiệp (0 với khóa Cơ bản).</summary>
    public long Price { get; set; }
    /// <summary>Đã mua, đang chờ doanh nghiệp duyệt nội dung (R&amp;D hoặc chủ doanh nghiệp): thời điểm mua (null = không chờ).</summary>
    public DateTimeOffset? ReviewPendingSince { get; set; }
}

public class CeilingCourseCompetencyDto
{
    public Guid CompetencyId { get; set; }
    public int TargetLevel { get; set; }
}

public class CeilingPositionDto
{
    /// <summary>null = doanh nghiệp chưa có dòng vị trí này (được tạo khi lưu mức).</summary>
    public Guid? PositionId { get; set; }
    /// <summary>Mã chuẩn: CEO, HR, MARKETING, SALES_CRM, ACCOUNTANT.</summary>
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    /// <summary>Nhân viên đang làm vị trí này (mọi phòng ban).</summary>
    public int EmployeeCount { get; set; }
    /// <summary>Phòng ban có nhân viên đang làm vị trí này.</summary>
    public List<string> Departments { get; set; } = new();
    /// <summary>Có đề xuất của hệ thống (mẫu TT02 của vị trí) cho mọi lĩnh vực.</summary>
    public bool HasSuggestion { get; set; }

    /// <summary>true khi chủ doanh nghiệp đã đặt mức cho ít nhất một lĩnh vực của vị trí.</summary>
    public bool IsCustomized { get; set; }

    /// <summary>Số khóa nằm trong mức cần đạt của vị trí.</summary>
    public int CourseCount { get; set; }
    public List<CeilingValueDto> Ceilings { get; set; } = new();
}

public class CeilingValueDto
{
    public Guid CategoryId { get; set; }

    /// <summary>Mức cần đạt hiệu lực: mức chủ doanh nghiệp đặt, không thì chuẩn vị trí (đề xuất của hệ thống).</summary>
    public int Level { get; set; }

    /// <summary>Đề xuất của hệ thống: mẫu TT02 của vị trí.</summary>
    public int Suggested { get; set; }
    public bool IsCustomized { get; set; }
}

/// <summary>Một ô nhập liệu khi lưu phạm vi: lĩnh vực và cấp.</summary>
public class CeilingInputItem
{
    public Guid CategoryId { get; set; }
    public int Level { get; set; }
}
