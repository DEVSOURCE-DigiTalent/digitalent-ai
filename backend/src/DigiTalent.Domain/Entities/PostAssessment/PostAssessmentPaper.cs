using DigiTalent.Domain.Common;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Table practical_task_sections (schema v3.20): one block of a post-assessment paper (<see cref="PracticalTaskTemplate"/>
/// of kind POST_ASSESSMENT). What the employee gets (prompt, file of the block) and how they answer (<see cref="Settings"/>).
/// </summary>
public class PaperSection : BaseEntity
{
    public Guid TemplateId { get; set; }
    /// <summary><see cref="PostAssessments.SectionKind"/>.</summary>
    public string Kind { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    /// <summary>Plain text; empty while the block is being written.</summary>
    public string Prompt { get; set; } = string.Empty;
    /// <summary>jsonb: answerMode, documentTypes, maxFiles, source, maxMinutes, allowUpload.</summary>
    public string Settings { get; set; } = "{}";
    /// <summary>The audio / video of a scenario, or a file to work from.</summary>
    public Guid? MaterialFileId { get; set; }
    public int SortOrder { get; set; }
    /// <summary><see cref="Statuses.PaperSection"/>.</summary>
    public string Status { get; set; } = Statuses.PaperSection.Active;

    public List<PaperQuestion> Questions { get; set; } = new();
}

/// <summary>
/// Table practical_task_questions (schema v3.20): a multiple-choice question of a block, written by the company or copied
/// from a course (a copy: the course may change without touching the paper).
/// </summary>
public class PaperQuestion : BaseEntity
{
    public Guid SectionId { get; set; }
    public string QuestionText { get; set; } = string.Empty;
    /// <summary>jsonb <c>[{"id":"…","text":"…","isCorrect":true}]</c>.</summary>
    public string Options { get; set; } = "[]";
    public int SortOrder { get; set; }
}

/// <summary>
/// Table task_answer_files (schema v3.20): a document, or a recording uploaded piece by piece while it runs
/// (<see cref="ChunkCount"/> is the concurrency token). A video answer keeps its latest complete take.
/// </summary>
public class TaskAnswerFile : BaseEntity
{
    public Guid AssignmentId { get; set; }
    public Guid SectionId { get; set; }
    /// <summary><see cref="PostAssessments.AnswerFileKind"/>.</summary>
    public string Kind { get; set; } = string.Empty;
    /// <summary>0 = a document; 1, 2… = the n-th recording (or ready-made video) of the block.</summary>
    public int TakeNo { get; set; }
    /// <summary><see cref="Statuses.AnswerFile"/>.</summary>
    public string Status { get; set; } = string.Empty;
    public string ContentType { get; set; } = string.Empty;
    public Guid? FileObjectId { get; set; }
    public int ChunkCount { get; set; }
    public long? DurationMs { get; set; }
}

/// <summary>Table task_section_responses (schema v3.20): the answer to one block in a submission.</summary>
public class TaskSectionResponse : BaseEntity
{
    public Guid SubmissionId { get; set; }
    public Guid SectionId { get; set; }
    public string? AnswerText { get; set; }
    /// <summary>
    /// Multiple choice: the questions answered right, counted by the server (v3.22: one per question, shown to the grader
    /// for reference only). Null for the other blocks.
    /// </summary>
    public decimal? AutoPoints { get; set; }
    /// <summary>Multiple choice: the number of questions; 0 for the other blocks.</summary>
    public decimal MaxPoints { get; set; }
}

/// <summary>Table task_choice_answers (schema v3.20): the option picked for a question.</summary>
public class TaskChoiceAnswer
{
    public Guid ResponseId { get; set; }
    public Guid QuestionId { get; set; }
    /// <summary>Null = left blank.</summary>
    public Guid? OptionId { get; set; }
    public bool IsCorrect { get; set; }
    /// <summary>1 when right, 0 otherwise (v3.22: questions carry no points of their own).</summary>
    public decimal Points { get; set; }
}
