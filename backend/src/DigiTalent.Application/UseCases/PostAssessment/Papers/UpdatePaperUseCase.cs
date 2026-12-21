using System.Text.Json.Serialization;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using FluentValidation;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class UpdatePaperUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
    public string? Title { get; set; }
    public string? Instructions { get; set; }
}

public class UpdatePaperUseCaseValidator : AbstractValidator<UpdatePaperUseCaseInput>
{
    public UpdatePaperUseCaseValidator()
    {
        RuleFor(x => x.Title).Cascade(CascadeMode.Stop)
            .Must(PostAssessmentText.HasWords).WithMessage("Nhập tên bài.")
            .MaximumLength(PostAssessments.NameMaxLength).WithMessage($"Tên bài tối đa {PostAssessments.NameMaxLength} ký tự.")
            .Must(PostAssessmentText.IsOneLine).WithMessage("Tên bài chỉ gồm một dòng chữ.");
        RuleFor(x => x.Instructions)
            .MaximumLength(PostAssessments.ObjectiveMaxLength)
            .WithMessage($"Lời dặn tối đa {PostAssessments.ObjectiveMaxLength} ký tự.")
            .Must(PostAssessmentText.IsStorable).WithMessage(PostAssessmentText.InvalidCharacterMessage);
    }
}

/// <summary>The name of the paper and what its author tells everyone before they start.</summary>
public class UpdatePaperUseCase : IUseCase<UpdatePaperUseCaseInput, PaperDto>
{
    private readonly PaperEditor _editor;

    public UpdatePaperUseCase(PaperEditor editor)
    {
        _editor = editor;
    }

    public Task<PaperDto> ExecuteAsync(UpdatePaperUseCaseInput input) => _editor.EditAsync(input.TaskId, (_, paper) =>
    {
        paper.Title = input.Title!.Trim();
        paper.Description = (input.Instructions ?? string.Empty).Trim();
        return Task.CompletedTask;
    });
}

public class AddPaperSectionUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
    public string? Kind { get; set; }
    /// <summary>Where the block goes, from 0; null = at the end.</summary>
    public int? Index { get; set; }
}

/// <summary>Adds an empty block of a kind, ready to write in.</summary>
public class AddPaperSectionUseCase : IUseCase<AddPaperSectionUseCaseInput, PaperDto>
{
    private readonly PaperEditor _editor;

    public AddPaperSectionUseCase(PaperEditor editor)
    {
        _editor = editor;
    }

    public Task<PaperDto> ExecuteAsync(AddPaperSectionUseCaseInput input)
    {
        if (input.Kind == null || !PostAssessments.SectionKind.All.Contains(input.Kind))
        {
            throw new BadRequestException("Chọn loại khối.", "kind", "SECTION_KIND_INVALID");
        }
        return _editor.EditAsync(input.TaskId, (work, paper) => _editor.AddSectionAsync(work, paper, input.Kind, input.Index));
    }
}

public class MovePaperSectionUseCaseInput
{
    [JsonIgnore]
    public Guid TaskId { get; set; }
    [JsonIgnore]
    public Guid SectionId { get; set; }
    public int ToIndex { get; set; }
}

public class MovePaperSectionUseCase : IUseCase<MovePaperSectionUseCaseInput, PaperDto>
{
    private readonly PaperEditor _editor;

    public MovePaperSectionUseCase(PaperEditor editor)
    {
        _editor = editor;
    }

    public Task<PaperDto> ExecuteAsync(MovePaperSectionUseCaseInput input) => _editor.EditAsync(input.TaskId, (work, _) =>
    {
        var section = work.Section(input.SectionId);
        work.Sections.Remove(section);
        work.Sections.Insert(Math.Clamp(input.ToIndex, 0, work.Sections.Count), section);
        PaperEditor.Renumber(work.Sections);
        return Task.CompletedTask;
    });
}

public class RemovePaperSectionUseCaseInput
{
    public Guid TaskId { get; set; }
    public Guid SectionId { get; set; }
    /// <summary>True = put a removed block back where it was ("Hoàn tác").</summary>
    public bool Restore { get; set; }
}

/// <summary>Takes a block out of the paper (kept as ARCHIVED) or puts it back.</summary>
public class RemovePaperSectionUseCase : IUseCase<RemovePaperSectionUseCaseInput, PaperDto>
{
    private readonly PaperEditor _editor;

    public RemovePaperSectionUseCase(PaperEditor editor)
    {
        _editor = editor;
    }

    public Task<PaperDto> ExecuteAsync(RemovePaperSectionUseCaseInput input) => _editor.EditAsync(input.TaskId, async (work, paper) =>
    {
        if (input.Restore)
        {
            await _editor.RestoreSectionAsync(work, paper, input.SectionId);
            return;
        }
        var section = work.Section(input.SectionId);
        section.Status = Statuses.PaperSection.Archived; // keeps its sort order: where "Hoàn tác" puts it back
        work.Sections.Remove(section);
        PaperEditor.Renumber(work.Sections);
    });
}
