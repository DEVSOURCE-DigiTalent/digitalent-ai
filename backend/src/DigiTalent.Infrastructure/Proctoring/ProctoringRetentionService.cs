using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DigiTalent.Infrastructure.Proctoring;

/// <summary>
/// Xóa tệp ghi hình bài làm quá thời hạn lưu (<see cref="ProctoringOptions.RetentionDays"/>). Một đoạn ghi bị xóa khi phiên của nó
/// đã kết thúc quá hạn và bài không còn chờ chấm (bài cuối khóa chưa có quyết định, bài đánh giá dùng thử mentor chưa công bố).
/// Tệp lỗi khi xóa được giữ nguyên để lần chạy sau thử lại; mỗi lần chạy có xóa thì ghi một dòng nhật ký kiểm tra.
/// </summary>
public sealed class ProctoringRetentionService(
    IApplicationDbContext context,
    IFileStorageService storage,
    IAuditService audit,
    IOptions<ProctoringOptions> options,
    ILogger<ProctoringRetentionService> logger) : IProctoringRetentionService
{
    public const string AuditAction = "PROCTORING_RECORDINGS_PURGED";
    private const int BatchSize = 100;

    public async Task<int> PurgeAsync(DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var days = options.Value.RetentionDays;
        if (days <= 0)
        {
            return 0;
        }

        var cutoff = now.AddDays(-days);
        var purged = 0;
        var skipped = new HashSet<Guid>();
        while (!cancellationToken.IsCancellationRequested)
        {
            var batch = await Due(cutoff).Where(r => !skipped.Contains(r.Id)).OrderBy(r => r.CreatedAt).Take(BatchSize).ToListAsync(cancellationToken);
            if (batch.Count == 0)
            {
                break;
            }

            foreach (var recording in batch)
            {
                try
                {
                    await storage.DeleteAsync(recording.StoragePath!, cancellationToken);
                    recording.StoragePath = null;
                    recording.PurgedAt = now;
                    purged++;
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    skipped.Add(recording.Id);
                    logger.LogWarning(ex, "Could not delete proctoring recording {RecordingId}; it stays for the next run.", recording.Id);
                }
            }

            await context.SaveChangesAsync(cancellationToken);
        }

        if (purged > 0)
        {
            await audit.LogAsync(AuditAction, "ProctoringRecording", null, null, new { count = purged, retentionDays = days, cutoff }, null, cancellationToken);
        }

        return purged;
    }

    private IQueryable<DigiTalent.Domain.Entities.ProctoringRecording> Due(DateTimeOffset cutoff)
    {
        var waiting = context.CourseFinalSubmissions.Where(s => s.ProctoringSessionId != null && s.Decision == null).Select(s => s.ProctoringSessionId!.Value)
            .Union(context.CoursePreAssessments.Where(a => a.ProctoringSessionId != null && a.Decision == null).Select(a => a.ProctoringSessionId!.Value))
            .Union(context.TrialAssessments.Where(t => t.ReviewedAt == null).Select(t => t.ProctoringSessionId));
        var expired = context.ProctoringSessions
            .Where(s => s.Status != Statuses.ProctoringSession.Recording && s.EndedAt != null && s.EndedAt < cutoff && !waiting.Contains(s.Id))
            .Select(s => s.Id);
        return context.ProctoringRecordings.Where(r => r.PurgedAt == null && r.StoragePath != null && expired.Contains(r.SessionId));
    }
}
