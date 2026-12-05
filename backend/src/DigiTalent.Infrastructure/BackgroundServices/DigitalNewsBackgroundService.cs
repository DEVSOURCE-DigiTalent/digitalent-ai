using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.News;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Infrastructure.BackgroundServices;

/// <summary>
/// Reads the official news sources of the digital-competency news page (<see cref="DigitalNewsIngestion"/>) shortly
/// after start-up, then every <see cref="DigitalNewsOptions.RefreshMinutes"/> minutes. Off when DigitalNews:Enabled is false.
/// </summary>
public sealed class DigitalNewsBackgroundService(
    IServiceProvider services,
    DigitalNewsOptions options,
    TimeProvider time,
    ILogger<DigitalNewsBackgroundService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Enabled)
        {
            logger.LogInformation("Digital news: background reading is off (DigitalNews:Enabled = false).");
            return;
        }

        var interval = TimeSpan.FromMinutes(Math.Clamp(options.RefreshMinutes, 15, 24 * 60));
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(40), stoppingToken);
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
                var reader = scope.ServiceProvider.GetRequiredService<INewsFeedReader>();
                var result = await DigitalNewsIngestion.RunAsync(context, reader, time.GetUtcNow(), stoppingToken);
                if (result.Ran)
                {
                    if (result.NewArticles > 0) scope.ServiceProvider.GetRequiredService<DigitalNewsCorpusCache>().Invalidate();
                    logger.LogInformation(
                        "Digital news: {Succeeded}/{Sources} sources read, {Failed} failed, {New} new articles.",
                        result.Succeeded, result.Sources, result.Failed, result.NewArticles);
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Digital news read failed.");
            }

            try
            {
                await Task.Delay(interval, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                return;
            }
        }
    }
}
