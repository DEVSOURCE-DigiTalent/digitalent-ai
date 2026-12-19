namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// One block of the paper sent to the AI, numbered. <see cref="Answer"/> is the text written by the employee (anonymised),
/// <see cref="Correct"/> / <see cref="Total"/> the questions right of a multiple-choice block, <see cref="Note"/> what the
/// AI cannot read (files, recordings) so it does not judge what it has not seen.
/// </summary>
public sealed record AssessmentPaperAiBlock(int Number, string Kind, string Title, string Prompt, string? Answer, int? Correct, int? Total,
    string? Note);

/// <summary>
/// What the AI reads to suggest a conclusion for a whole paper (spec §22, Q23): the campaign's objective, the course
/// titles, the paper and the answers — the person's name, email and code already replaced by "[Người làm bài]". No company,
/// department or position.
/// </summary>
public sealed record AssessmentPaperAiInput(string Objective, IReadOnlyList<string> Courses, string PaperTitle, string Instructions,
    IReadOnlyList<AssessmentPaperAiBlock> Blocks);

/// <summary>The AI's answer: PASSED | FAILED, a draft comment to the employee and the reasons, before the caller checks it.</summary>
public sealed record AssessmentPaperAiResult(string Verdict, string Comment, IReadOnlyList<string> Reasons, string Model);
