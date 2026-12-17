using System.Text.Json.Serialization;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class PaperQuestionInput
{
    /// <summary>Made by the page, kept by the server.</summary>
    public Guid Id { get; set; }
    public Guid? CompetencyId { get; set; }
    public string? Text { get; set; }
    public decimal Points { get; set; }
    public List<PaperOptionDto>? Options { get; set; }
}

public class PaperRubricItemInput
{
    public Guid Id { get; set; }
    public Guid? CompetencyId { get; set; }
    public string? Title { get; set; }
    public string? Description { get; set; }
    public decimal MaxPoints { get; set; }
}

public class UpdatePaperSectionUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
    [JsonIgnore]
    public Guid SectionId { get; set; }
    public string? Title { get; set; }
    public string? Prompt { get; set; }
    public PaperSettingsDto? Settings { get; set; }
    public List<PaperQuestionInput>? Questions { get; set; }
    public List<PaperRubricItemInput>? Rubric { get; set; }
}

/// <summary>
/// The block saves itself while it is being written, so unfinished content is accepted (the paper's missing list says
/// what is left); only what could never be stored or shown is refused.
/// </summary>
public class UpdatePaperSectionUseCaseValidator : AbstractValidator<UpdatePaperSectionUseCaseInput>
{
    private static readonly string PointsMessage = $"Điểm từ 0,25 đến {PostAssessments.MaxPoints:0}, theo bước 0,25.";

    public UpdatePaperSectionUseCaseValidator()
    {
        RuleFor(x => x.Title)
            .MaximumLength(PostAssessments.NameMaxLength).WithMessage($"Tên khối tối đa {PostAssessments.NameMaxLength} ký tự.")
            .Must(PostAssessmentText.IsOneLine).WithMessage("Tên khối chỉ gồm một dòng chữ.");
        RuleFor(x => x.Prompt)
            .MaximumLength(PostAssessments.PromptMaxLength).WithMessage($"Đề bài tối đa {PostAssessments.PromptMaxLength} ký tự.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);

        RuleFor(x => x.Questions)
            .Must(q => q == null || q.Count <= PostAssessments.MaxQuestions)
            .WithMessage($"Một khối có tối đa {PostAssessments.MaxQuestions} câu hỏi.");
        RuleForEach(x => x.Questions).NotNull().WithMessage("Câu hỏi không hợp lệ.").ChildRules(question =>
        {
            question.RuleFor(q => q.Text)
                .MaximumLength(PostAssessments.QuestionMaxLength).WithMessage($"Câu hỏi tối đa {PostAssessments.QuestionMaxLength} ký tự.")
                .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);
            question.RuleFor(q => q.Points).Must(IsPoints).WithMessage(PointsMessage);
            question.RuleFor(q => q.Options)
                .Must(o => o == null || o.Count <= PostAssessments.MaxOptions)
                .WithMessage($"Mỗi câu có tối đa {PostAssessments.MaxOptions} phương án.");
            question.RuleForEach(q => q.Options).NotNull().WithMessage("Phương án không hợp lệ.").ChildRules(option =>
            {
                option.RuleFor(o => o.Text)
                    .MaximumLength(PostAssessments.OptionMaxLength)
                    .WithMessage($"Phương án tối đa {PostAssessments.OptionMaxLength} ký tự.")
                    .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);
            });
        });

        RuleFor(x => x.Rubric)
            .Must(r => r == null || r.Count <= PostAssessments.MaxRubricItems)
            .WithMessage($"Một khối có tối đa {PostAssessments.MaxRubricItems} mục chấm.");
        RuleForEach(x => x.Rubric).NotNull().WithMessage("Mục chấm không hợp lệ.").ChildRules(item =>
        {
            item.RuleFor(i => i.Title)
                .MaximumLength(PostAssessments.NameMaxLength).WithMessage($"Tên mục chấm tối đa {PostAssessments.NameMaxLength} ký tự.")
                .Must(PostAssessmentText.IsOneLine).WithMessage("Tên mục chấm chỉ gồm một dòng chữ.");
            item.RuleFor(i => i.Description)
                .MaximumLength(PostAssessments.RubricTextMaxLength)
                .WithMessage($"Mô tả tối đa {PostAssessments.RubricTextMaxLength} ký tự.")
                .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);
            item.RuleFor(i => i.MaxPoints).Must(IsPoints).WithMessage(PointsMessage);
        });
    }

    private static bool IsPoints(decimal points) => points > 0 && points <= PostAssessments.MaxPoints && points * 4 % 1 == 0;
}

/// <summary>Saves one block whole: its text, how it is answered, its questions or its score sheet.</summary>
public class UpdatePaperSectionUseCase : IUseCase<UpdatePaperSectionUseCaseInput, PaperDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PaperEditor _editor;

    public UpdatePaperSectionUseCase(IApplicationDbContext context, PaperEditor editor)
    {
        _context = context;
        _editor = editor;
    }

    public Task<PaperDto> ExecuteAsync(UpdatePaperSectionUseCaseInput input) => _editor.EditAsync(input.TaskId, async (work, _) =>
    {
        var section = work.Section(input.SectionId);
        EnsureCriteria(work, input);
        section.Title = PostAssessmentText.HasWords(input.Title) ? input.Title!.Trim() : PaperBlocks.LabelOf(section.Kind);
        section.Prompt = (input.Prompt ?? string.Empty).Trim();
        section.Settings = PaperSettings.Serialize(PaperSettings.Normalize(section.Kind, input.Settings));

        if (PaperBlocks.IsGradedByPeople(section.Kind))
        {
            if (input.Rubric != null)
            {
                await SaveRubricAsync(section, input.Rubric);
            }
        }
        else if (input.Questions != null)
        {
            await SaveQuestionsAsync(section, input.Questions);
        }
    });

    /// <summary>A block only measures what the campaign assesses.</summary>
    private static void EnsureCriteria(PaperWork work, UpdatePaperSectionUseCaseInput input)
    {
        var allowed = work.Criteria.Select(c => c.CompetencyId).ToHashSet();
        var used = (input.Questions ?? new()).Select(q => q.CompetencyId)
            .Concat((input.Rubric ?? new()).Select(r => r.CompetencyId))
            .OfType<Guid>();
        if (used.Any(id => !allowed.Contains(id)))
        {
            throw new BadRequestException("Chỉ chọn được tiêu chí của đợt này.", "competencyId", "CRITERION_NOT_IN_CAMPAIGN");
        }
    }

    private async Task SaveQuestionsAsync(PaperSection section, IReadOnlyList<PaperQuestionInput> inputs)
    {
        var existing = section.Questions.ToDictionary(q => q.Id);
        var ids = await UsableIdsAsync(inputs.Select(q => q.Id).ToList(), existing.Keys,
            ids => _context.PaperQuestions.AsNoTracking().Where(q => ids.Contains(q.Id)).Select(q => q.Id));
        var kept = new HashSet<Guid>();
        for (var i = 0; i < inputs.Count; i++)
        {
            if (!existing.TryGetValue(ids[i], out var row))
            {
                row = new PaperQuestion { Id = ids[i], SectionId = section.Id };
                section.Questions.Add(row);
                _context.PaperQuestions.Add(row);
            }
            kept.Add(row.Id);
            row.CompetencyId = inputs[i].CompetencyId;
            row.QuestionText = (inputs[i].Text ?? string.Empty).Trim();
            row.Points = inputs[i].Points;
            row.Options = PaperOptions.Serialize(Options(inputs[i].Options ?? new()));
            row.SortOrder = i;
        }
        foreach (var gone in existing.Values.Where(q => !kept.Contains(q.Id)))
        {
            section.Questions.Remove(gone);
            _context.PaperQuestions.Remove(gone);
        }
    }

    private async Task SaveRubricAsync(PaperSection section, IReadOnlyList<PaperRubricItemInput> inputs)
    {
        var existing = section.RubricItems.ToDictionary(r => r.Id);
        var ids = await UsableIdsAsync(inputs.Select(r => r.Id).ToList(), existing.Keys,
            ids => _context.PaperRubricItems.AsNoTracking().Where(r => ids.Contains(r.Id)).Select(r => r.Id));
        var kept = new HashSet<Guid>();
        for (var i = 0; i < inputs.Count; i++)
        {
            if (!existing.TryGetValue(ids[i], out var row))
            {
                row = new PaperRubricItem { Id = ids[i], SectionId = section.Id };
                section.RubricItems.Add(row);
                _context.PaperRubricItems.Add(row);
            }
            kept.Add(row.Id);
            row.CompetencyId = inputs[i].CompetencyId;
            row.Title = (inputs[i].Title ?? string.Empty).Trim();
            row.Description = (inputs[i].Description ?? string.Empty).Trim();
            row.MaxPoints = inputs[i].MaxPoints;
            row.SortOrder = i;
        }
        foreach (var gone in existing.Values.Where(r => !kept.Contains(r.Id)))
        {
            section.RubricItems.Remove(gone);
            _context.PaperRubricItems.Remove(gone);
        }
    }

    private static IEnumerable<PaperOptionDto> Options(IEnumerable<PaperOptionDto> options)
    {
        var seen = new HashSet<Guid>();
        return options.Select(o => new PaperOptionDto
        {
            Id = o.Id != Guid.Empty && seen.Add(o.Id) ? o.Id : Guid.NewGuid(),
            Text = (o.Text ?? string.Empty).Trim(),
            IsCorrect = o.IsCorrect == true,
        }).ToList();
    }

    /// <summary>The page's ids, replaced when missing, repeated, or already those of another block's row.</summary>
    private static async Task<List<Guid>> UsableIdsAsync(IReadOnlyList<Guid> wanted, IReadOnlyCollection<Guid> own,
        Func<List<Guid>, IQueryable<Guid>> taken)
    {
        var fresh = wanted.Where(id => id != Guid.Empty && !own.Contains(id)).Distinct().ToList();
        var elsewhere = fresh.Count == 0 ? new HashSet<Guid>() : (await taken(fresh).ToListAsync()).ToHashSet();
        var used = new HashSet<Guid>();
        return wanted.Select(id => id != Guid.Empty && !elsewhere.Contains(id) && used.Add(id) ? id : Guid.NewGuid()).ToList();
    }
}
