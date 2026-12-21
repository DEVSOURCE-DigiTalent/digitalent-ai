using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>A ready-made paper: the blocks with their prompts; the author only adapts the text.</summary>
public sealed record PaperPreset(string Code, string Title, string Description, string Instructions, IReadOnlyList<PaperPresetBlock> Blocks);

public sealed record PaperPresetBlock(string Kind, string Title, string Prompt, PaperSettingsDto? Settings = null);

public static class PaperPresets
{
    public static readonly IReadOnlyList<PaperPreset> All = new[]
    {
        new PaperPreset("WORK_PRODUCT", "Sản phẩm công việc thật",
            "Nộp file đã làm trong công việc (Word, PDF, Excel, PowerPoint), kèm phần kể kết quả.",
            "Chọn một việc bạn đã làm sau khi học xong khóa. Không đưa mật khẩu, số thẻ hay thông tin riêng của khách hàng vào file.",
            new PaperPresetBlock[]
            {
                new(PostAssessments.SectionKind.FileUpload, "Sản phẩm bạn đã làm",
                    "Tải lên báo cáo, bảng tính, kế hoạch hoặc tài liệu bạn đã làm bằng kỹ năng học được từ khóa.",
                    new PaperSettingsDto { DocumentTypes = new() { AssessmentFileRules.Word, AssessmentFileRules.Pdf, AssessmentFileRules.Excel, AssessmentFileRules.PowerPoint } }),
                new(PostAssessments.SectionKind.Essay, "Kết quả mang lại",
                    "1. Bạn áp dụng kỹ năng vào việc gì?\n2. Trước đây bạn làm việc đó như thế nào?\n3. Kết quả thay đổi ra sao (thời gian, số lỗi, phản hồi của người dùng)?"),
            }),
        new PaperPreset("PRESENTATION", "Thuyết trình bằng video",
            "Mỗi người quay một video trình bày, có thể kèm file slide.",
            "Trình bày như đang nói với đồng nghiệp trong phòng. Bạn được quay lại nhiều lần trước khi nộp.",
            new PaperPresetBlock[]
            {
                new(PostAssessments.SectionKind.VideoPresentation, "Video thuyết trình",
                    "Trình bày một việc bạn đã làm tốt hơn nhờ khóa học:\n- Vấn đề ban đầu là gì?\n- Bạn đã làm từng bước như thế nào?\n- Kết quả và bài học cho đồng nghiệp.",
                    new PaperSettingsDto { Source = PostAssessments.RecordingSource.Camera, MaxMinutes = 5 }),
                new(PostAssessments.SectionKind.FileUpload, "File slide",
                    "Tải lên file slide hoặc tài liệu bạn dùng khi trình bày.",
                    new PaperSettingsDto { DocumentTypes = new() { AssessmentFileRules.PowerPoint, AssessmentFileRules.Pdf }, MaxFiles = 1 }),
            }),
        new PaperPreset("CUSTOMER_CALL", "Xử lý cuộc gọi của khách hàng",
            "Nghe audio cuộc gọi, trả lời bằng giọng nói rồi viết kế hoạch xử lý.",
            "Đặt mình vào vai người nhận cuộc gọi.",
            new PaperPresetBlock[]
            {
                new(PostAssessments.SectionKind.AudioScenario, "Trả lời khách hàng",
                    "Nghe cuộc gọi của khách hàng. Ghi âm câu trả lời của bạn như đang nói chuyện trực tiếp với họ.",
                    new PaperSettingsDto { AnswerMode = PostAssessments.AnswerMode.Audio, MaxMinutes = 3 }),
                new(PostAssessments.SectionKind.Essay, "Kế hoạch xử lý",
                    "Sau cuộc gọi, bạn sẽ làm những bước nào, báo cho ai và trong bao lâu?"),
            }),
        new PaperPreset("VIDEO_CASE", "Tình huống qua video",
            "Xem video tình huống, rồi nêu cách xử lý.",
            "Xem hết video trước khi trả lời. Bạn xem lại được nhiều lần.",
            new PaperPresetBlock[]
            {
                new(PostAssessments.SectionKind.VideoScenario, "Xử lý tình huống",
                    "Xem video tình huống rồi trả lời:\n1. Vấn đề nằm ở đâu?\n2. Bạn sẽ xử lý như thế nào, theo thứ tự nào?\n3. Làm gì để tình huống không lặp lại?"),
            }),
        new PaperPreset("KNOWLEDGE_PRACTICE", "Kiến thức và thực hành",
            "Câu trắc nghiệm kiểm tra nhanh, sau đó là một bài làm thật.",
            "Làm phần trắc nghiệm trước, sau đó làm bài thực hành.",
            new PaperPresetBlock[]
            {
                new(PostAssessments.SectionKind.MultipleChoice, "Kiểm tra nhanh", string.Empty),
                new(PostAssessments.SectionKind.FileUpload, "Bài thực hành",
                    "Làm bài theo yêu cầu dưới đây rồi tải file lên:\n(Viết yêu cầu của bài thực hành)"),
            }),
    };
}

/// <summary>What a block is called when its author gives it no title.</summary>
public static class PaperBlocks
{
    public static string LabelOf(string kind) => kind switch
    {
        PostAssessments.SectionKind.MultipleChoice => "Trắc nghiệm",
        PostAssessments.SectionKind.Essay => "Tự luận",
        PostAssessments.SectionKind.FileUpload => "Nộp file",
        PostAssessments.SectionKind.VideoPresentation => "Video thuyết trình",
        PostAssessments.SectionKind.AudioScenario => "Tình huống audio",
        PostAssessments.SectionKind.VideoScenario => "Tình huống video",
        _ => kind,
    };

    /// <summary>The file types a block's own file may be; empty = the block takes none.</summary>
    public static IReadOnlyCollection<string> MaterialTypesOf(string kind) => kind switch
    {
        PostAssessments.SectionKind.AudioScenario => new[] { AssessmentFileRules.Audio },
        PostAssessments.SectionKind.VideoScenario => new[] { AssessmentFileRules.Video },
        PostAssessments.SectionKind.MultipleChoice => Array.Empty<string>(),
        _ => AssessmentFileRules.DocumentTypes,
    };

    /// <summary>Scenario blocks are nothing without their audio / video.</summary>
    public static bool NeedsMaterial(string kind) =>
        kind is PostAssessments.SectionKind.AudioScenario or PostAssessments.SectionKind.VideoScenario;

    public static bool IsGradedByPeople(string kind) => kind != PostAssessments.SectionKind.MultipleChoice;

    /// <summary>
    /// A line of a ready-made prompt the author must replace, such as "(Viết yêu cầu của bài thực hành)": a prompt that
    /// still holds one is not written yet.
    /// </summary>
    public static bool HasPlaceholder(string? prompt) =>
        prompt != null && System.Text.RegularExpressions.Regex.IsMatch(prompt, @"\(\s*Viết\s[^)]*\)");
}

/// <summary>
/// Why a paper cannot be handed out yet (R12), in the order its author meets the blocks. Since v3.22 (spec §22) a paper
/// carries no score sheet nor criteria: the grader concludes Đạt / Chưa đạt with a comment.
/// </summary>
public static class PaperChecker
{
    public const string NoSection = "NO_SECTION";
    public const string PromptMissing = "PROMPT_MISSING";
    public const string MaterialMissing = "MATERIAL_MISSING";
    public const string QuestionMissing = "QUESTION_MISSING";
    public const string QuestionInvalid = "QUESTION_INVALID";

    public static List<PaperProblemDto> Problems(IReadOnlyList<PaperSection> sections)
    {
        if (sections.Count == 0)
        {
            return new List<PaperProblemDto> { new(null, NoSection, "Bài chưa có khối nào.") };
        }
        return sections.SelectMany(SectionProblems).ToList();
    }

    private static IEnumerable<PaperProblemDto> SectionProblems(PaperSection section)
    {
        PaperProblemDto Problem(string code, string message) => new(section.Id, code, message);

        if (section.Kind == PostAssessments.SectionKind.MultipleChoice)
        {
            if (section.Questions.Count == 0)
            {
                yield return Problem(QuestionMissing, "Chưa có câu hỏi.");
            }
            foreach (var (question, index) in section.Questions.OrderBy(q => q.SortOrder).Select((q, i) => (q, i + 1)))
            {
                if (QuestionProblem(question) is { } problem)
                {
                    yield return Problem(QuestionInvalid, $"Câu {index}: {problem}");
                }
            }
            yield break;
        }

        if (!PostAssessmentText.HasWords(section.Prompt))
        {
            yield return Problem(PromptMissing, "Chưa có đề bài.");
        }
        else if (PaperBlocks.HasPlaceholder(section.Prompt))
        {
            yield return Problem(PromptMissing, "Đề bài còn dòng mẫu trong ngoặc “(Viết …)”: thay bằng yêu cầu thật.");
        }
        if (PaperBlocks.NeedsMaterial(section.Kind) && section.MaterialFileId == null)
        {
            yield return Problem(MaterialMissing, section.Kind == PostAssessments.SectionKind.AudioScenario
                ? "Chưa có file audio tình huống."
                : "Chưa có video tình huống.");
        }
    }

    private static string? QuestionProblem(PaperQuestion question)
    {
        if (!PostAssessmentText.HasWords(question.QuestionText))
        {
            return "chưa có nội dung.";
        }
        var options = PaperOptions.Parse(question.Options);
        if (options.Count < PostAssessments.MinOptions)
        {
            return $"cần ít nhất {PostAssessments.MinOptions} phương án.";
        }
        if (options.Any(o => string.IsNullOrWhiteSpace(o.Text)))
        {
            return "có phương án để trống.";
        }
        if (options.Select(o => o.Text.Trim().ToLowerInvariant()).Distinct().Count() != options.Count)
        {
            return "có hai phương án giống nhau.";
        }
        return options.Count(o => o.IsCorrect == true) != 1 ? "chọn đúng một đáp án." : null;
    }
}
