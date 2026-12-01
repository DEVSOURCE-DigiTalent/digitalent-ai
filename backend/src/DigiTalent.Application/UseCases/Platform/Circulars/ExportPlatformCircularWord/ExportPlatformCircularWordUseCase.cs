using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// "Tải xuống → Word": the saved circular as a .docx to read, share or print (the editor's unsaved changes are not in
/// it). Named after its number: thong-tu-02-2025-tt-bgddt.docx.
/// </summary>
public class ExportPlatformCircularWordUseCase(IApplicationDbContext context, ICircularDocumentWriter writer, TimeProvider? time = null)
    : IUseCase<ExportPlatformCircularWordUseCaseInput, CircularFileDto>
{
    public const string WordContentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    public async Task<CircularFileDto> ExecuteAsync(ExportPlatformCircularWordUseCaseInput input)
    {
        var circular = await context.PlatformCirculars.AsNoTracking().FirstOrDefaultAsync(c => c.Id == input.Id)
                       ?? throw new NotFoundException("Không tìm thấy thông tư.");
        var basedOn = circular.BasedOnId is { } basedOnId
            ? await context.PlatformCirculars.AsNoTracking().Where(c => c.Id == basedOnId).Select(c => c.DocumentNumber).FirstOrDefaultAsync()
            : null;

        var document = new CircularDocument(
            CircularRules.DisplayName(circular.DocumentNumber),
            circular.Title,
            circular.Issuer,
            circular.IssuedOn,
            circular.EffectiveOn,
            basedOn != null ? CircularRules.DisplayName(basedOn) : null,
            circular.ChangeNote,
            circular.Status != CircularStatus.Draft,
            circular.Revision,
            (time ?? TimeProvider.System).GetUtcNow(),
            CircularRules.Parse(circular.Content));

        return new CircularFileDto
        {
            Content = writer.Word(document),
            ContentType = WordContentType,
            FileName = CircularRules.FileName(circular.DocumentNumber, ".docx"),
        };
    }
}
