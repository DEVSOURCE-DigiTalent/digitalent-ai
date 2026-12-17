using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class UploadPaperMaterialUseCaseInput
{
    public Guid TaskId { get; set; }
    public Guid SectionId { get; set; }
    public Stream Content { get; set; } = Stream.Null;
    public string? FileName { get; set; }
    public long Length { get; set; }
}

/// <summary>
/// The file of a block: the audio / video of a scenario, or a document to work from. Checked before anything is stored;
/// a file left without its block (the paper was handed out meanwhile) is deleted again.
/// </summary>
public class UploadPaperMaterialUseCase : IUseCase<UploadPaperMaterialUseCaseInput, PaperDto>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly PostAssessmentAccess _access;
    private readonly PaperEditor _editor;
    private readonly AssessmentFiles _files;

    public UploadPaperMaterialUseCase(IApplicationDbContext context, ICurrentUser currentUser, PostAssessmentAccess access,
        PaperEditor editor, AssessmentFiles files)
    {
        _context = context;
        _currentUser = currentUser;
        _access = access;
        _editor = editor;
        _files = files;
    }

    public async Task<PaperDto> ExecuteAsync(UploadPaperMaterialUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var work = await _editor.LoadAsync(organizationId, input.TaskId, tracking: false);
        var paperId = (work.Paper ?? throw new NotFoundException("Nhiệm vụ này chưa có bài đánh giá.")).Id;
        PaperEditor.EnsureUnlocked(work.Paper);
        var kind = work.Section(input.SectionId).Kind;
        var allowed = PaperBlocks.MaterialTypesOf(kind);
        if (allowed.Count == 0)
        {
            throw new BadRequestException("Khối trắc nghiệm không có file đính kèm.", "file", AssessmentFileRules.TypeCode);
        }
        var upload = await AssessmentFileRules.CheckAsync(input.Content, input.FileName, input.Length, allowed);
        var file = await _files.StoreAsync(organizationId, _currentUser.UserId, input.Content, upload, input.Length,
            $"post-assessments/papers/{paperId:N}");
        try
        {
            return await _editor.EditAsync(input.TaskId, (current, _) =>
            {
                var section = current.Section(input.SectionId);
                _context.FileObjects.Add(AssessmentFiles.CopyOf(file)); // a retried transaction adds a fresh row
                section.MaterialFileId = file.Id;
                return Task.CompletedTask;
            });
        }
        catch
        {
            if (!await _context.FileObjects.AsNoTracking().AnyAsync(f => f.Id == file.Id))
            {
                await _files.DeleteContentAsync(file.ObjectKey);
            }
            throw;
        }
    }
}

public class RemovePaperMaterialUseCaseInput
{
    public Guid TaskId { get; set; }
    public Guid SectionId { get; set; }
}

/// <summary>Detaches the file. Its row and content stay: a copied paper may use the same file.</summary>
public class RemovePaperMaterialUseCase : IUseCase<RemovePaperMaterialUseCaseInput, PaperDto>
{
    private readonly PaperEditor _editor;

    public RemovePaperMaterialUseCase(PaperEditor editor)
    {
        _editor = editor;
    }

    public Task<PaperDto> ExecuteAsync(RemovePaperMaterialUseCaseInput input) => _editor.EditAsync(input.TaskId, (work, _) =>
    {
        work.Section(input.SectionId).MaterialFileId = null;
        return Task.CompletedTask;
    });
}
