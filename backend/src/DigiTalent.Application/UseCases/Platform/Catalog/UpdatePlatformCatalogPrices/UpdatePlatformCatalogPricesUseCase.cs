using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// Đơn giá: sets the course price (paid once per organization) and sales status of several courses in the draft catalog version at once. The
/// version in use keeps its prices until the draft is published. Basic courses stay free.
/// </summary>
public class UpdatePlatformCatalogPricesUseCase : IUseCase<UpdatePlatformCatalogPricesUseCaseInput, PlatformCatalogVersionDetail>
{
    private readonly IApplicationDbContext _context;
    private readonly PlatformCatalogEditor _editor;
    private readonly IAuditService _auditService;

    public UpdatePlatformCatalogPricesUseCase(IApplicationDbContext context, PlatformCatalogEditor editor, IAuditService auditService)
    {
        _context = context;
        _editor = editor;
        _auditService = auditService;
    }

    public async Task<PlatformCatalogVersionDetail> ExecuteAsync(UpdatePlatformCatalogPricesUseCaseInput input)
    {
        var draft = await _editor.DraftAsync(input.VersionNo);
        var courseIds = input.Items.Select(i => i.CourseId).ToList();
        var courses = await _context.PlatformCatalogCourses
            .Where(c => c.VersionId == draft.Id && courseIds.Contains(c.CourseId))
            .ToListAsync();
        var identities = await _context.PlatformCourses.Where(c => courseIds.Contains(c.Id)).ToDictionaryAsync(c => c.Id);

        var changes = new List<PlatformPriceAudit.Change>();
        foreach (var item in input.Items)
        {
            var course = courses.FirstOrDefault(c => c.CourseId == item.CourseId)
                ?? throw new NotFoundException("Khóa học không có trong phiên bản này.");
            if (course.Level != PlatformCatalog.MinLevel && item.Price < PlatformCatalog.MinPaidPrice)
            {
                var code = identities[course.CourseId].Code;
                throw new BadRequestException($"{code}: {PlatformCatalog.PaidPriceTooLowMessage}", "price", PlatformCatalog.PaidPriceTooLowCode);
            }
            var price = course.Level == PlatformCatalog.MinLevel ? 0 : item.Price;
            if (course.Price == price && course.SalesStatus == item.SalesStatus) continue;

            var identity = identities[course.CourseId];
            changes.Add(new PlatformPriceAudit.Change(identity.Code, course.Price, price, course.SalesStatus, item.SalesStatus));
            course.Price = price;
            course.SalesStatus = item.SalesStatus;
            if (identity.PublishedAt == null)
            {
                // An unpublished course has no version in use: keep its identity in step with the draft.
                identity.Price = price;
            }

            // A price is not content: the course stays NEW / EDITED / UNCHANGED as its content is, so organizations are
            // never asked to update a course (nor their employees to learn it again) for a new price.
        }

        if (changes.Count > 0)
        {
            await _context.SaveChangesAsync();
            await PlatformPriceAudit.LogAsync(_context, _auditService, draft, changes, "PRICE_PAGE");
        }

        return await PlatformCatalogVersionReader.ReadDetailAsync(_context, input.VersionNo);
    }
}
