namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// Undo / redo in the course builder: puts a course of a draft back to a state the builder kept (the course as an
/// earlier edit returned it). Ids of modules, blocks and questions are kept, so open editors stay attached.
/// </summary>
public class RestorePlatformCatalogCourseUseCaseInput
{
    public int VersionNo { get; set; }
    public Guid CourseId { get; set; }

    /// <summary>
    /// ContentStamp of the course as the builder has it now. Another value means the course was changed elsewhere
    /// (another tab, another admin): the restore is refused with 409 COURSE_CHANGED instead of overwriting it.
    /// </summary>
    public string ExpectedStamp { get; set; } = string.Empty;

    public PlatformCourseSnapshot Course { get; set; } = new();
}

/// <summary>The whole content of a course as the builder sends it back.</summary>
public class PlatformCourseSnapshot
{
    /// <summary>Only applied while the course has never been published.</summary>
    public string? Code { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? Outcome { get; set; }
    public Guid DomainId { get; set; }
    public int Level { get; set; }
    public long Price { get; set; }
    public string SalesStatus { get; set; } = string.Empty;
    public PlatformFinalSnapshot Final { get; set; } = new();
    public List<PlatformModuleSnapshot> Modules { get; set; } = new();
}

public class PlatformFinalSnapshot
{
    public string Title { get; set; } = string.Empty;
    public string? PromptHtml { get; set; }
    public List<string> Criteria { get; set; } = new();
}

public class PlatformModuleSnapshot
{
    public Guid ModuleId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? QuizTitle { get; set; }
    public List<PlatformBlockSnapshot> Blocks { get; set; } = new();
    public List<PlatformQuestionSnapshot> Questions { get; set; } = new();
}

public class PlatformBlockSnapshot
{
    public Guid BlockId { get; set; }
    /// <summary>TEXT, SLIDE, IMAGE, VIDEO or PDF.</summary>
    public string Type { get; set; } = string.Empty;
    public string? BodyHtml { get; set; }
    public Guid? AssetId { get; set; }
    public string? Caption { get; set; }
    public string? AltText { get; set; }
    public List<PlatformSlideItemInput> Items { get; set; } = new();
}

public class PlatformQuestionSnapshot
{
    public Guid QuestionId { get; set; }
    public string? Text { get; set; }
    public string? Explanation { get; set; }
    /// <summary>A block of the same module, or null.</summary>
    public Guid? BlockId { get; set; }
    public bool IsFinalQuiz { get; set; }
    public List<PlatformOptionInput> Options { get; set; } = new();
}
