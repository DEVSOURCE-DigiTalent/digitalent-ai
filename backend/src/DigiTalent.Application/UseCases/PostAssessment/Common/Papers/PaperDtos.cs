namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>How an employee answers a block; only the fields its kind uses are filled.</summary>
public sealed class PaperSettingsDto
{
    /// <summary>CHOICE | TEXT | FILE | AUDIO | VIDEO.</summary>
    public string? AnswerMode { get; set; }
    /// <summary>FILE: WORD | PDF | EXCEL | POWERPOINT | IMAGE.</summary>
    public List<string>? DocumentTypes { get; set; }
    /// <summary>FILE: 1–5.</summary>
    public int? MaxFiles { get; set; }
    /// <summary>VIDEO: CAMERA | SCREEN | BOTH.</summary>
    public string? Source { get; set; }
    /// <summary>AUDIO, VIDEO: longest recording, 1–30.</summary>
    public int? MaxMinutes { get; set; }
    /// <summary>AUDIO, VIDEO: a file recorded elsewhere (a phone) is accepted too.</summary>
    public bool? AllowUpload { get; set; }
}

/// <summary>A stored file with a signed link (path relative to the API root).</summary>
public sealed class AssessmentFileDto
{
    public Guid Id { get; init; }
    public string FileName { get; init; } = string.Empty;
    public string ContentType { get; init; } = string.Empty;
    public long SizeBytes { get; init; }
    public string Url { get; init; } = string.Empty;
}

public sealed class PaperOptionDto
{
    public Guid Id { get; set; }
    public string Text { get; set; } = string.Empty;
    /// <summary>Null when the reader must not see it (the employee's page).</summary>
    public bool? IsCorrect { get; set; }
}

public sealed class PaperQuestionDto
{
    public Guid Id { get; init; }
    public Guid? CompetencyId { get; init; }
    public string Text { get; init; } = string.Empty;
    public decimal Points { get; init; }
    public List<PaperOptionDto> Options { get; init; } = new();
}

public sealed class PaperRubricItemDto
{
    public Guid Id { get; init; }
    public Guid? CompetencyId { get; init; }
    public string Title { get; init; } = string.Empty;
    public string Description { get; init; } = string.Empty;
    public decimal MaxPoints { get; init; }
}

public sealed class PaperSectionDto
{
    public Guid Id { get; init; }
    /// <summary><see cref="Domain.Constants.PostAssessments.SectionKind"/>.</summary>
    public string Kind { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public string Prompt { get; init; } = string.Empty;
    public PaperSettingsDto Settings { get; init; } = new();
    public AssessmentFileDto? Material { get; init; }
    public List<PaperQuestionDto> Questions { get; init; } = new();
    public List<PaperRubricItemDto> Rubric { get; init; } = new();
    public decimal Points { get; init; }
}

/// <summary>Something that keeps the paper from being handed out; <see cref="SectionId"/> null = the whole paper.</summary>
public sealed record PaperProblemDto(Guid? SectionId, string Code, string Message);

public sealed class PaperDto
{
    public Guid Id { get; init; }
    public Guid TaskId { get; init; }
    public string Title { get; init; } = string.Empty;
    public string Instructions { get; init; } = string.Empty;
    /// <summary>Handed out: nothing can be changed any more.</summary>
    public bool Locked { get; init; }
    /// <summary>The caller may change it now.</summary>
    public bool CanEdit { get; init; }
    public decimal TotalPoints { get; init; }
    public List<PaperSectionDto> Sections { get; init; } = new();
    public List<PaperProblemDto> Problems { get; init; } = new();
    public DateTimeOffset UpdatedAt { get; init; }
}

/// <summary>The paper of a task in one line (task page).</summary>
public sealed class PaperSummaryDto
{
    public Guid Id { get; init; }
    public string Title { get; init; } = string.Empty;
    public bool Locked { get; init; }
    public decimal TotalPoints { get; init; }
    public List<string> SectionKinds { get; init; } = new();
    public int ProblemCount { get; init; }
}

/// <summary>An employee's paper as the person in charge follows it.</summary>
public sealed class AssignmentDto
{
    public Guid Id { get; init; }
    public Guid EmployeeId { get; init; }
    public string FullName { get; init; } = string.Empty;
    public string EmployeeCode { get; init; } = string.Empty;
    public string DepartmentName { get; init; } = string.Empty;
    public string? PositionName { get; init; }
    /// <summary>ASSIGNED | IN_PROGRESS | SUBMITTED | GRADED | PASSED | FAILED | EXPIRED | CANCELLED (late: see <see cref="Overdue"/>).</summary>
    public string Status { get; init; } = string.Empty;
    public DateTimeOffset AssignedAt { get; init; }
    public DateTimeOffset DueAt { get; init; }
    /// <summary>The due date was moved for this person.</summary>
    public bool Reopened { get; init; }
    public bool Overdue { get; init; }
    public DateTimeOffset? StartedAt { get; init; }
    public DateTimeOffset? SubmittedAt { get; init; }
    public string? CancelReason { get; init; }
    /// <summary>The caller's own paper: they follow it on the employee side, never here.</summary>
    public bool IsSelf { get; init; }
    /// <summary>DRAFT | AWAITING_APPROVAL | FINAL; null = nobody started grading.</summary>
    public string? EvaluationStatus { get; init; }
    /// <summary>The total of a grade completed (not of a draft).</summary>
    public decimal? Score { get; init; }
    public string? Verdict { get; init; }
    /// <summary>R&amp;D or a mentor grading this paper for the person who runs the task; null = that person grades.</summary>
    public Guid? ReviewerUserId { get; init; }
    public string? ReviewerName { get; init; }
    public DateTimeOffset? PublishedAt { get; init; }
}

/// <summary>A document or a recording that is part of an answer.</summary>
public sealed class AnswerFileDto
{
    public Guid Id { get; init; }
    /// <summary>FILE | CAMERA | SCREEN | AUDIO.</summary>
    public string Kind { get; init; } = string.Empty;
    public long? DurationMs { get; init; }
    public AssessmentFileDto? File { get; init; }
}
