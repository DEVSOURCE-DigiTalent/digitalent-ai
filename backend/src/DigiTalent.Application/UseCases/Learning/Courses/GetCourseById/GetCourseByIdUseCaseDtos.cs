namespace DigiTalent.Application.UseCases.Learning.Courses;

public class GetCourseByIdUseCaseInput
{
    public Guid Id { get; set; }
}

public class LessonDto
{
    public Guid Id { get; set; }
    public string? Code { get; set; }
    public string Title { get; set; } = string.Empty;
    public string LessonType { get; set; } = string.Empty;
    public int? EstimatedMinutes { get; set; }
    public int SortOrder { get; set; }
    public bool IsRequired { get; set; }
    public string CompletionRule { get; set; } = string.Empty;
}

public class CourseModuleDto
{
    public int QuizQuestionCount { get; set; }
    public Guid Id { get; set; }
    public string? Code { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public int? EstimatedMinutes { get; set; }
    public int SortOrder { get; set; }
    public bool IsRequired { get; set; }
    public int LessonsCount { get; set; }
    public List<LessonDto> Lessons { get; set; } = new();
}

public class CourseDetailDto
{
    public DigiTalent.Application.UseCases.Platform.Catalog.PlatformCourseFinalDto? Final { get; set; }
    public Guid Id { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string? Purpose { get; set; }
    public int Level { get; set; }
    public short? EntryLevel { get; set; }
    public int? EstimatedDurationMinutes { get; set; }
    public bool CertificateEnabled { get; set; }
    public int? CertificateValidityDays { get; set; }
    public string Status { get; set; } = string.Empty;
    public Guid? CategoryId { get; set; }
    public string? CategoryName { get; set; }
    public Guid? PrerequisiteCourseId { get; set; }
    public string? PrerequisiteTitle { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>Price of the course for the whole organization; 0 for Basic.</summary>
    public long Price { get; set; }
    /// <summary>The organization bought this paid course (once, for every employee).</summary>
    public bool IsPurchased { get; set; }
    /// <summary>A paid course DigiTalent paused for sale ("Tạm ngưng bán"): it cannot be bought now; once bought it is learned as usual.</summary>
    public bool SalesPaused { get; set; }
    /// <summary>Bought, waiting for the company's review (R&amp;D, else the owner) before employees learn it: when it was bought (null = not waiting).</summary>
    public DateTimeOffset? ReviewPendingSince { get; set; }
    /// <summary>Employees with an active assignment to the course.</summary>
    public int AssignedCount { get; set; }
    public bool HasLicense { get; set; }

    public List<CourseModuleDto> Modules { get; set; } = new();
}
