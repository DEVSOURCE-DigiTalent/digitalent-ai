using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.IndividualCommerce;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using PaymentProvider = DigiTalent.Domain.Constants.Statuses.CoursePaymentProvider;
using PaymentStatus = DigiTalent.Domain.Constants.Statuses.CoursePayment;

namespace DigiTalent.Infrastructure.BackgroundServices;

/// <summary>
/// Every <see cref="CoursePaymentOptions.ReconcileIntervalSeconds"/>: asks payOS about the course payments still
/// waiting (oldest first, at most 20), so a payment whose webhook was lost still opens its courses, and a link that
/// expired or was cancelled on payOS is closed. One scope per payment (a lost race clears only its own tracker).
/// </summary>
public sealed class CoursePaymentReconciliationService(
    IServiceProvider services, TimeProvider time, IOptions<CoursePaymentOptions> options,
    ILogger<CoursePaymentReconciliationService> logger) : BackgroundService
{
    private const int BatchSize = 20;
    /// <summary>Leave a fresh payment to the buyer's page and the webhook.</summary>
    private static readonly TimeSpan MinimumAge = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var interval = TimeSpan.FromSeconds(Math.Max(30, options.Value.ReconcileIntervalSeconds));
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken);
        }
        catch (OperationCanceledException)
        {
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ReconcileAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Course payment reconciliation failed.");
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

    private async Task ReconcileAsync(CancellationToken stoppingToken)
    {
        List<Guid> waiting;
        await using (var scope = services.CreateAsyncScope())
        {
            if (!scope.ServiceProvider.GetRequiredService<IPayOSService>().IsConfigured) return;
            var context = scope.ServiceProvider.GetRequiredService<IApplicationDbContext>();
            var before = time.GetUtcNow() - MinimumAge;
            waiting = await context.CoursePayments.AsNoTracking()
                .Where(p => p.Status == PaymentStatus.Pending && p.Provider == PaymentProvider.PayOS && p.CreatedAt < before)
                .OrderBy(p => p.CreatedAt)
                .Select(p => p.Id)
                .Take(BatchSize)
                .ToListAsync(stoppingToken);
        }

        foreach (var id in waiting)
        {
            stoppingToken.ThrowIfCancellationRequested();
            await using var scope = services.CreateAsyncScope();
            var context = scope.ServiceProvider.GetRequiredService<IApplicationDbContext>();
            var gateway = scope.ServiceProvider.GetRequiredService<IPayOSService>();
            var payment = await context.CoursePayments.FirstOrDefaultAsync(p => p.Id == id, stoppingToken);
            if (payment == null || payment.Status != PaymentStatus.Pending) continue;
            try
            {
                var outcome = await CoursePaymentSettlement.SyncAsync(context, gateway, payment, time.GetUtcNow(), logger, stoppingToken);
                if (outcome != CoursePaymentSettlement.Outcome.Unchanged)
                {
                    logger.LogInformation("Course payment {OrderCode} reconciled: {Outcome}.", payment.OrderCode, outcome);
                }
            }
            catch (PayOSException ex)
            {
                logger.LogWarning(ex, "Course payment {OrderCode}: payOS could not be asked.", payment.OrderCode);
            }
        }
    }
}
