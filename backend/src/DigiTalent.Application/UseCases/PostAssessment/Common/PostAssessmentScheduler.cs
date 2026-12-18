using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// Run by the background job (hourly): a SCHEDULED campaign whose start has come opens, its waiting tasks open and the
/// people in charge are told. One transaction per campaign: one that fails is logged and tried again an hour later while the
/// others open, and one cancelled at that very moment stays cancelled.
/// </summary>
public class PostAssessmentScheduler
{
    private readonly IApplicationDbContext _context;
    private readonly PostAssessmentTasks _tasks;
    private readonly TimeProvider _clock;
    private readonly ILogger<PostAssessmentScheduler> _logger;

    public PostAssessmentScheduler(IApplicationDbContext context, PostAssessmentTasks tasks, TimeProvider clock,
        ILogger<PostAssessmentScheduler> logger)
    {
        _logger = logger;
        _context = context;
        _tasks = tasks;
        _clock = clock;
    }

    /// <returns>How many campaigns opened.</returns>
    public async Task<int> OpenDueAsync(CancellationToken cancellationToken = default)
    {
        var now = _clock.GetUtcNow();
        var dueIds = await _context.PostAssessmentCampaigns.AsNoTracking()
            .Where(c => c.Status == Statuses.PostAssessmentCampaign.Scheduled && c.StartsAt <= now)
            .Select(c => c.Id)
            .ToListAsync(cancellationToken);

        var opened = 0;
        foreach (var id in dueIds)
        {
            try
            {
                if (await _context.InSerializableTransactionAsync(() => OpenAsync(id, now, cancellationToken), cancellationToken))
                {
                    opened++;
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogError(ex, "Post-assessment: campaign {CampaignId} could not open on its start day", id);
            }
        }
        return opened;
    }

    /// <summary>A safety net: an open campaign whose tasks are all published, skipped or cancelled ends.</summary>
    /// <returns>How many campaigns closed.</returns>
    public async Task<int> CloseFinishedAsync(CancellationToken cancellationToken = default)
    {
        var now = _clock.GetUtcNow();
        var ids = await _context.PostAssessmentCampaigns.AsNoTracking()
            .Where(c => c.Status == Statuses.PostAssessmentCampaign.Open && c.Tasks.Any()
                        && c.Tasks.All(t => t.Status == Statuses.PostAssessmentTask.Published || t.Status == Statuses.PostAssessmentTask.Skipped
                                            || t.Status == Statuses.PostAssessmentTask.Cancelled))
            .Select(c => c.Id)
            .ToListAsync(cancellationToken);
        var closed = 0;
        foreach (var id in ids)
        {
            try
            {
                if (await _context.InSerializableTransactionAsync(async () =>
                    {
                        var campaign = await _context.PostAssessmentCampaigns.Include(c => c.Tasks)
                            .FirstOrDefaultAsync(c => c.Id == id, cancellationToken);
                        if (campaign == null || !PostAssessmentClosing.CloseIfFinished(campaign, now))
                        {
                            return false;
                        }
                        await _context.SaveChangesAsync(cancellationToken);
                        return true;
                    }, cancellationToken))
                {
                    closed++;
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogError(ex, "Post-assessment: campaign {CampaignId} could not close", id);
            }
        }
        return closed;
    }

    private async Task<bool> OpenAsync(Guid id, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var campaign = await _context.PostAssessmentCampaigns
            .Include(c => c.Tasks)
            .FirstOrDefaultAsync(c => c.Id == id && c.Status == Statuses.PostAssessmentCampaign.Scheduled, cancellationToken);
        if (campaign == null)
        {
            return false;
        }
        campaign.Status = Statuses.PostAssessmentCampaign.Open;
        var tasks = _tasks.OpenWaiting(campaign, now);
        await _tasks.NotifyOpenedAsync(campaign, tasks);
        await _context.SaveChangesAsync(cancellationToken);
        return true;
    }
}
