using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Application.UseCases.Pulse;

/// <summary>
/// Exam recordings are kept 90 days: after the decision of a course final or a pre-assessment, after the publication of
/// the survey report for a trial assessment, and after the end of an exam that will never be decided (session abandoned
/// or replaced, enrollment cancelled while the final waited, an old pre-assessment no longer decided). Then the file is
/// deleted and the segment keeps its row without a path, so the reviewer page says the video was deleted; the result,
/// the event log and the behavior report stay. A file that cannot be deleted keeps its path and is tried at the next run.
/// </summary>
public static class ProctoringRetention
{
    public const int RetentionDays = 90;

    /// <summary>What the retention of one session depends on.</summary>
    public sealed record SessionFacts(
        string Status,
        DateTimeOffset? EndedAt,
        bool LinkedToExam,
        DateTimeOffset? DecidedAt,
        bool NeverDecided);

    /// <summary>When the recordings of a session may be deleted; null = keep (exam running or still waiting for its decision).</summary>
    public static DateTimeOffset? DeleteFrom(SessionFacts facts)
    {
        if (facts.Status == Statuses.ProctoringSession.Recording || facts.EndedAt is null) return null;
        if (facts.DecidedAt is { } decided) return decided.AddDays(RetentionDays);
        if (!facts.LinkedToExam || facts.NeverDecided) return facts.EndedAt.Value.AddDays(RetentionDays);
        return null;
    }

    /// <summary>Deletes the files of every expired recording and clears their path. Returns the number of files removed.</summary>
    public static async Task<int> PurgeExpiredAsync(
        IApplicationDbContext context,
        IFileStorageService storage,
        DateTimeOffset now,
        ILogger? logger = null,
        CancellationToken cancellationToken = default)
    {
        var cutoff = now.AddDays(-RetentionDays);

        // Every decision or publication comes after the end of the exam: only sessions ended before the cutoff can be expired
        var sessions = await context.ProctoringSessions.AsNoTracking()
            .Where(s => s.Status != Statuses.ProctoringSession.Recording && s.EndedAt != null && s.EndedAt <= cutoff)
            .Where(s => context.ProctoringRecordings.Any(r => r.SessionId == s.Id && r.StoragePath != null))
            .Select(s => new { s.Id, s.Status, s.EndedAt })
            .ToListAsync(cancellationToken);
        if (sessions.Count == 0) return 0;

        var ids = sessions.Select(s => s.Id).ToList();
        var finals = await (
                from f in context.CourseFinalSubmissions.AsNoTracking()
                join e in context.Enrollments.AsNoTracking() on f.EnrollmentId equals e.Id
                where f.ProctoringSessionId != null && ids.Contains(f.ProctoringSessionId.Value)
                select new { SessionId = f.ProctoringSessionId!.Value, f.ReviewedAt, Dropped = e.Status == Statuses.Enrollment.Cancelled })
            .ToListAsync(cancellationToken);
        var preAssessments = await context.CoursePreAssessments.AsNoTracking()
            .Where(p => p.ProctoringSessionId != null && ids.Contains(p.ProctoringSessionId.Value))
            .Select(p => new { SessionId = p.ProctoringSessionId!.Value, p.ReviewedAt })
            .ToListAsync(cancellationToken);
        var trials = await (
                from a in context.TrialAssessments.AsNoTracking()
                join w in context.TrialWorkspaces.AsNoTracking() on a.OrganizationId equals w.OrganizationId into workspaces
                from w in workspaces.DefaultIfEmpty()
                where ids.Contains(a.ProctoringSessionId)
                select new { SessionId = a.ProctoringSessionId, PublishedAt = w == null ? null : w.ReportPublishedAt })
            .ToListAsync(cancellationToken);

        var expired = sessions.Where(s =>
        {
            var final = finals.Where(f => f.SessionId == s.Id).ToList();
            var pre = preAssessments.Where(p => p.SessionId == s.Id).ToList();
            var trial = trials.Where(t => t.SessionId == s.Id).ToList();
            var decided = final.Select(f => f.ReviewedAt)
                .Concat(pre.Select(p => p.ReviewedAt))
                .Concat(trial.Select(t => t.PublishedAt))
                .Where(d => d != null)
                .DefaultIfEmpty(null)
                .Max();
            var facts = new SessionFacts(
                s.Status,
                s.EndedAt,
                LinkedToExam: final.Count + pre.Count + trial.Count > 0,
                DecidedAt: decided,
                // A final whose enrollment was cancelled leaves the queue; a pre-assessment can no longer be decided (skip test replaced it)
                NeverDecided: trial.Count == 0 && (final.Count > 0 ? final.All(f => f.ReviewedAt == null && f.Dropped) : pre.Count > 0));
            return DeleteFrom(facts) is { } from && from <= now;
        }).Select(s => s.Id).ToList();
        if (expired.Count == 0) return 0;

        var recordings = await context.ProctoringRecordings
            .Where(r => expired.Contains(r.SessionId) && r.StoragePath != null)
            .ToListAsync(cancellationToken);
        var removed = 0;
        foreach (var recording in recordings)
        {
            try
            {
                // false = the file was already gone: the row is marked all the same
                await storage.DeleteAsync(recording.StoragePath!, cancellationToken);
                recording.StoragePath = null;
                recording.PurgedAt = now;
                removed++;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger?.LogWarning(ex, "Exam recording {RecordingId} not deleted; tried again at the next run.", recording.Id);
            }
        }

        if (removed > 0) await context.SaveChangesAsync(cancellationToken);
        return removed;
    }
}
