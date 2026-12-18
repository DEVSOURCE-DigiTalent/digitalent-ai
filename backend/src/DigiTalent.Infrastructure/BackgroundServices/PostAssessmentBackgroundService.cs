using DigiTalent.Application.UseCases.PostAssessment;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Infrastructure.BackgroundServices;

/// <summary>Đánh giá sau học: every hour, opens the campaigns whose start day has come (<see cref="PostAssessmentScheduler"/>).</summary>
public sealed class PostAssessmentBackgroundService(
    IServiceProvider services,
    TimeProvider time,
    ILogger<PostAssessmentBackgroundService> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(50), time, stoppingToken);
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
                var scheduler = scope.ServiceProvider.GetRequiredService<PostAssessmentScheduler>();
                var opened = await scheduler.OpenDueAsync(stoppingToken);
                if (opened > 0)
                {
                    logger.LogInformation("Post-assessment: opened {Count} scheduled campaign(s)", opened);
                }
                var closed = await scheduler.CloseFinishedAsync(stoppingToken);
                if (closed > 0)
                {
                    logger.LogInformation("Post-assessment: closed {Count} finished campaign(s)", closed);
                }
                var reminded = await scope.ServiceProvider.GetRequiredService<PostAssessmentReminders>().SendAsync(stoppingToken);
                if (reminded > 0)
                {
                    logger.LogInformation("Post-assessment: reminded {Count} person(s) of a due date", reminded);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Post-assessment: the hourly run failed");
            }

            try
            {
                await Task.Delay(Interval, time, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return;
            }
        }
    }
}
