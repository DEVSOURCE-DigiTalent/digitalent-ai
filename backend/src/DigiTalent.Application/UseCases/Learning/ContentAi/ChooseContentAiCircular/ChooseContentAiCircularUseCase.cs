using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Organization.Research;
using DigiTalent.Application.UseCases.Platform.Circulars;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Learning.ContentAi;

/// <summary>
/// "AI quét theo …" for the whole company: every course and every R&amp;D account scans with that circular from now on.
/// Only a published circular can be chosen; null goes back to the default (the choice is removed). Chosen by whoever
/// edits the company's courses (R&amp;D, or the owner of a company without R&amp;D).
/// </summary>
public class ChooseContentAiCircularUseCase(IApplicationDbContext context, ICurrentUser currentUser, IAuditService audit)
    : IUseCase<ChooseContentAiCircularUseCaseInput, ContentAiCircularOptionsDto>
{
    public async Task<ContentAiCircularOptionsDto> ExecuteAsync(ChooseContentAiCircularUseCaseInput input)
    {
        var organizationId = currentUser.OrganizationId
            ?? throw new BadRequestException("Tài khoản DigiTalent chọn thông tư ngay trên trình soạn, không lưu cho công ty.",
                "circularId", "CIRCULAR_CHOICE_NO_COMPANY");
        var access = await EnterpriseResearch.AccessAsync(context, organizationId, currentUser.UserId);
        if (!access.CanView) throw new ForbiddenException(access.Reason!);
        if (!access.CanEdit) throw new ForbiddenException(EnterpriseResearch.ResearchInChargeMessage);

        string? label = null;
        if (input.CircularId is { } id)
        {
            var circular = await context.PlatformCirculars.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id && c.Status == CircularStatus.Published)
                           ?? throw new BadRequestException(ContentAiCirculars.NotAvailableMessage, "circularId", "CIRCULAR_NOT_AVAILABLE");
            label = CircularRules.DisplayName(circular.DocumentNumber);
        }

        var setting = await context.SystemSettings
            .FirstOrDefaultAsync(s => s.OrganizationId == organizationId && s.Key == CircularRules.CompanySettingKey);
        var previous = setting?.Value;
        if (input.CircularId is { } chosen)
        {
            if (setting == null)
            {
                setting = new SystemSetting
                {
                    OrganizationId = organizationId,
                    Key = CircularRules.CompanySettingKey,
                    Description = "Thông tư AI dùng để gợi ý và kiểm tra nội dung khóa học của công ty",
                };
                context.SystemSettings.Add(setting);
            }
            setting.Value = CircularRules.WriteChoice(chosen);
            setting.UpdatedByUserId = currentUser.UserId;
        }
        else if (setting != null)
        {
            context.SystemSettings.Remove(setting);
        }
        await context.SaveChangesAsync();

        await audit.LogAsync("CONTENT_AI_CIRCULAR_CHOSEN", "system_settings", setting?.Id,
            oldValues: new { circularId = CircularRules.ReadChoice(previous) },
            newValues: new { circularId = input.CircularId, circular = label ?? "mặc định" },
            entityLabel: label ?? "Thông tư mặc định");
        return await ContentAiCircularOptions.ReadAsync(context, currentUser);
    }
}
