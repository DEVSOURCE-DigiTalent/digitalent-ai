using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// Saves the course info in the draft: title, outcome, domain (any framework), level, price and sales status.
/// Basic courses are always free, Intermediate / Advanced cost at least <see cref="DigiTalent.Domain.Constants.PlatformCatalog.MinPaidPrice"/>.
/// The code can change only while the course has never been published. Only a change of content (title, outcome,
/// domain, level) marks the course EDITED: a new price or sales status alone does not (see
/// <see cref="PlatformCourseFingerprint"/>), it is written to the audit log like a save of the price page.
/// </summary>
public class UpdatePlatformCatalogCourseUseCase : IUseCase<UpdatePlatformCatalogCourseUseCaseInput, PlatformCatalogCourseDetail>
{
    private readonly IApplicationDbContext _context;
    private readonly PlatformCatalogEditor _editor;
    private readonly PlatformCourseContentReader _reader;
    private readonly IAuditService _auditService;

    public UpdatePlatformCatalogCourseUseCase(
        IApplicationDbContext context, PlatformCatalogEditor editor, PlatformCourseContentReader reader, IAuditService auditService)
    {
        _context = context;
        _editor = editor;
        _reader = reader;
        _auditService = auditService;
    }

    public async Task<PlatformCatalogCourseDetail> ExecuteAsync(UpdatePlatformCatalogCourseUseCaseInput input)
    {
        var course = await _editor.DraftCourseAsync(input.VersionNo, input.CourseId);
        var before = (course.Title, course.Outcome, course.DomainId, course.Level);
        var sale = (course.Price, course.SalesStatus);
        await _editor.ApplyInfoAsync(course, input.Code, input.Title, input.Outcome, input.DomainId, input.Level, input.Price, input.SalesStatus);
        if (before != (course.Title, course.Outcome, course.DomainId, course.Level))
        {
            PlatformCatalogEditor.MarkEdited(course);
        }

        await _context.SaveChangesAsync();

        var code = await _context.PlatformCourses.AsNoTracking().Where(c => c.Id == course.CourseId).Select(c => c.Code).FirstAsync();
        if (PlatformPriceAudit.Of(code, sale, course) is { } change)
        {
            var draft = await _editor.DraftAsync(input.VersionNo);
            await PlatformPriceAudit.LogAsync(_context, _auditService, draft, new[] { change }, "COURSE_INFO");
        }

        return await _reader.ReadAsync(input.VersionNo, input.CourseId);
    }
}
