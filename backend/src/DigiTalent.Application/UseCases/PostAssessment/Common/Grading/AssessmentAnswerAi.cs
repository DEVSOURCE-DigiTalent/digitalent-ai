namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>One line of the score sheet sent to the AI: numbered, without any identifier of the company.</summary>
public sealed record AssessmentRubricAiItem(int Number, string Title, string Description, decimal MaxPoints, string? Competency, int? TargetLevel);

/// <summary>
/// What the AI reads to suggest points for an answer written by an employee (spec §10, Q23): the block, its prompt, the
/// score sheet and the answer — the person's name, email and code already replaced by "[Người làm bài]". No company,
/// department or position.
/// </summary>
public sealed record AssessmentAnswerAiInput(string BlockKind, string Prompt, IReadOnlyList<AssessmentRubricAiItem> Rubric, string Answer);

public sealed record AssessmentRubricAiScore(int Number, decimal Points, string Reason);

/// <summary>The AI's answer, before the caller keeps only the lines it was sent, within their points.</summary>
public sealed record AssessmentAnswerAiResult(IReadOnlyList<AssessmentRubricAiScore> Items, string Summary, string Model);
