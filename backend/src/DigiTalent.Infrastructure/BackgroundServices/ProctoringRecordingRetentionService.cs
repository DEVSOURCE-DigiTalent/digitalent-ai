using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Pulse;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Infrastructure.BackgroundServices;

/// <summary>
/// Once a day: deletes the exam recordings kept longer than 90 days after their decision (<see cref="ProctoringRetention"/>).
/// </summary>
public sealed class ProctoringRecordingRetentionService(IServiceProvider services, TimeProvider time, ILogger<ProctoringRecordingRetentionService> logger)
    : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromDays(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(TimeSpan.FromMinutes(2), stoppingToken);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = services.CreateAsyncScope();
                var context = scope.ServiceProvider.GetRequiredService<IApplicationDbContext>();
                var storage = scope.ServiceProvider.GetRequiredService<IFileStorageService>();
                var removed = await ProctoringRetention.PurgeExpiredAsync(context, storage, time.GetUtcNow(), logger, stoppingToken);
                if (removed > 0) logger.LogInformation("Exam recordings: {Count} files deleted after {Days} days.", removed, ProctoringRetention.RetentionDays);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Exam recording retention run failed.");
            }

            try
            {
                await Task.Delay(Interval, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return;
            }
        }
    }
}
