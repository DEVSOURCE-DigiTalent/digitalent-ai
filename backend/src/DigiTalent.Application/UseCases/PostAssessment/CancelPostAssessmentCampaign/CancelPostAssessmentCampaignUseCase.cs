using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>The owner cancels an opened campaign with a reason: every task not published is cancelled with the
/// papers still out; the heads and the employees are told.</summary>
public class CancelPostAssessmentCampaignUseCase : IUseCase<CancelPostAssessmentCampaignUseCaseInput, PostAssessmentCampaignDetailDto>
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentTasks _tasks;
    private readonly PostAssessmentCampaignReader _reader;
    private readonly PostAssessmentAssignments _assignments;
    private readonly IAuditService _audit;
    private readonly TimeProvider _clock;

    public CancelPostAssessmentCampaignUseCase(IApplicationDbContext context, PostAssessmentAccess access, PostAssessmentTasks tasks,
        PostAssessmentCampaignReader reader, PostAssessmentAssignments assignments, IAuditService audit, TimeProvider clock)
    {
        _context = context;
        _access = access;
        _tasks = tasks;
        _reader = reader;
        _assignments = assignments;
        _audit = audit;
        _clock = clock;
    }

    public async Task<PostAssessmentCampaignDetailDto> ExecuteAsync(CancelPostAssessmentCampaignUseCaseInput input)
    {
        var organizationId = await _access.OrganizationAsync();
        var (name, oldStatus, reason) = await _context.InSerializableTransactionAsync(() => CancelAsync(organizationId, input));

        await _audit.LogAsync(PostAssessments.AuditAction.CampaignCancelled, PostAssessments.CampaignEntity, input.CampaignId,
            oldValues: new { status = oldStatus }, newValues: new { Status = Statuses.PostAssessmentCampaign.Cancelled, reason },
            entityLabel: name);
        return await _reader.DetailAsync(organizationId, input.CampaignId);
    }

    private async Task<(string Name, string OldStatus, string Reason)> CancelAsync(Guid organizationId,
        CancelPostAssessmentCampaignUseCaseInput input)
    {
        var campaign = await _access.CampaignForUpdateAsync(organizationId, input.CampaignId);
        if (campaign.Status is not (Statuses.PostAssessmentCampaign.Scheduled or Statuses.PostAssessmentCampaign.Open))
        {
            throw new ConflictException(campaign.Status == Statuses.PostAssessmentCampaign.Draft
                    ? "Bản nháp không cần hủy: lưu trữ để bỏ."
                    : "Đợt không còn chạy.", "status", "CAMPAIGN_NOT_OPEN");
        }

        var told = campaign.Tasks
            .Where(t => t.Status is Statuses.PostAssessmentTask.Open or Statuses.PostAssessmentTask.Assigned)
            .ToList();
        var oldStatus = campaign.Status;
        campaign.Status = Statuses.PostAssessmentCampaign.Cancelled;
        campaign.CancelledAt = _clock.GetUtcNow();
        campaign.CancelReason = input.Reason.Trim();
        foreach (var task in campaign.Tasks.Where(t => t.Status != Statuses.PostAssessmentTask.Published))
        {
            task.Status = Statuses.PostAssessmentTask.Cancelled;
        }
        await _tasks.NotifyCancelledAsync(campaign, told);
        var papers = await _context.TaskAssignments
            .Where(a => a.CampaignId == campaign.Id
                        && (a.Status == Statuses.TaskAssignment.Assigned || a.Status == Statuses.TaskAssignment.InProgress))
            .ToListAsync();
        foreach (var paper in papers)
        {
            paper.Status = Statuses.TaskAssignment.Cancelled;
            paper.CancelReason = campaign.CancelReason;
        }
        await _assignments.NotifyCancelledAsync(papers, $"đợt “{campaign.Name}” đã hủy. {campaign.CancelReason}");
        await _context.SaveChangesAsync();
        return (campaign.Name, oldStatus, campaign.CancelReason);
    }
}
