using DigiTalent.Application.Common.Interfaces;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Infrastructure.BackgroundServices;

/// <summary>Once a day: deletes exam recording files past <c>Proctoring:RetentionDays</c> (<see cref="IProctoringRetentionService"/>).</summary>
public sealed class ProctoringRecordingRetentionBackgroundService(
    IServiceProvider services, TimeProvider time, ILogger<ProctoringRecordingRetentionBackgroundService> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromHours(24);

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
                var purged = await scope.ServiceProvider.GetRequiredService<IProctoringRetentionService>().PurgeAsync(time.GetUtcNow(), stoppingToken);
                if (purged > 0) logger.LogInformation("Proctoring retention: {Count} recording files deleted.", purged);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Proctoring retention run failed.");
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
