using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.IndividualCommerce;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using PaymentProvider = DigiTalent.Domain.Constants.Statuses.CoursePaymentProvider;
using PaymentStatus = DigiTalent.Domain.Constants.Statuses.CoursePayment;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments;

/// <summary>
/// Moves a course payment on from what payOS says — the signed webhook, the checkout page asking, or the
/// reconciliation job. Money received always wins: a payment paid after it was cancelled or expired still opens its
/// courses. The PAID status and the courses are saved together under the row's optimistic lock, so when two callers
/// race only one opens the courses; the other sees <see cref="Outcome.AlreadyHandled"/>.
/// </summary>
public static class CoursePaymentSettlement
{
    public enum Outcome
    {
        /// <summary>This call recorded the payment as paid and opened its courses.</summary>
        Paid,
        /// <summary>Nothing new: still waiting, or another caller recorded it first.</summary>
        Unchanged,
        /// <summary>The status changed without money (cancelled, expired or failed on payOS).</summary>
        Closed,
        /// <summary>Less money than the payment asks: kept waiting, logged for a refund or a top-up.</summary>
        Underpaid,
        AlreadyHandled,
    }

    /// <summary>Records the money of a payment and opens its courses (one SaveChanges).</summary>
    public static async Task<Outcome> MarkPaidAsync(IApplicationDbContext context, CoursePayment payment, long paidAmount,
        string? reference, DateTimeOffset? paidAt, DateTimeOffset now, ILogger? logger = null)
    {
        if (payment.Status == PaymentStatus.Paid) return Outcome.AlreadyHandled;
        if (paidAmount < payment.Amount)
        {
            logger?.LogWarning("Course payment {OrderCode}: {Paid} VND received for {Amount} VND, kept waiting.",
                payment.OrderCode, paidAmount, payment.Amount);
            return Outcome.Underpaid;
        }

        if (payment.Status != PaymentStatus.Pending)
        {
            logger?.LogWarning("Course payment {OrderCode} paid while {Status}: the courses open anyway.", payment.OrderCode, payment.Status);
        }
        payment.Status = PaymentStatus.Paid;
        payment.PaidAt = paidAt ?? now;
        payment.PaidAmount = paidAmount;
        payment.ProviderReference = Truncate(reference, 100) ?? payment.ProviderReference;
        payment.RowVersion++;
        await CoursePurchaseFulfilment.FulfilAsync(context, payment, now);
        if (!await TrySaveAsync(context, payment, logger)) return Outcome.AlreadyHandled;

        logger?.LogInformation("Course payment {OrderCode} paid: {Amount} VND, {Count} courses.",
            payment.OrderCode, paidAmount, payment.Lines.Count);
        return Outcome.Paid;
    }

    /// <summary>Asks payOS about a payment still waiting and records what it says.</summary>
    public static async Task<Outcome> SyncAsync(IApplicationDbContext context, IPayOSService gateway, CoursePayment payment,
        DateTimeOffset now, ILogger? logger = null, CancellationToken cancellationToken = default)
    {
        if (payment.Status == PaymentStatus.Paid || payment.Provider != PaymentProvider.PayOS
            || !gateway.IsConfigured)
        {
            return Outcome.Unchanged;
        }

        var info = await gateway.GetPaymentLinkAsync(payment.OrderCode, cancellationToken);
        if (info.Status == PayOSLinkStatus.Paid || (info.AmountPaid > 0 && info.AmountPaid >= payment.Amount))
        {
            return await MarkPaidAsync(context, payment, Math.Max(info.AmountPaid, info.Status == PayOSLinkStatus.Paid ? info.Amount : 0),
                info.Reference, info.PaidAt, now, logger);
        }

        var closed = info.Status switch
        {
            PayOSLinkStatus.Cancelled => PaymentStatus.Cancelled,
            PayOSLinkStatus.Expired => PaymentStatus.Expired,
            PayOSLinkStatus.Failed => PaymentStatus.Failed,
            _ => null,
        };
        if (closed == null || payment.Status != PaymentStatus.Pending) return Outcome.Unchanged;

        payment.Status = closed;
        if (closed == PaymentStatus.Cancelled)
        {
            payment.CancelledAt ??= now;
            payment.CancelReason ??= "Đã hủy trên trang thanh toán payOS.";
        }
        if (closed == PaymentStatus.Failed) payment.FailureCode ??= "PAYOS_FAILED";
        payment.RowVersion++;
        return await TrySaveAsync(context, payment, logger) ? Outcome.Closed : Outcome.AlreadyHandled;
    }

    /// <summary>A new payOS orderCode: 14 digits from the clock (never an individual order's 8–11 digits), unused.</summary>
    public static async Task<long> NewOrderCodeAsync(IApplicationDbContext context, DateTimeOffset now)
    {
        for (var attempt = 0; ; attempt++)
        {
            var code = now.ToUnixTimeMilliseconds() * 10 + System.Security.Cryptography.RandomNumberGenerator.GetInt32(0, 10) + attempt * 7;
            var used = await context.CoursePayments.AnyAsync(p => p.OrderCode == code)
                       || await context.Orders.AnyAsync(o => o.OrderCode == code);
            if (!used) return code;
        }
    }

    private static async Task<bool> TrySaveAsync(IApplicationDbContext context, CoursePayment payment, ILogger? logger)
    {
        try
        {
            await context.SaveChangesAsync();
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            // Another caller (webhook, page, job) recorded this payment first; its save holds. Drop what this call
            // added (orders, review, notices) so no later SaveChanges opens the courses a second time.
            logger?.LogInformation("Course payment {OrderCode} was updated by another caller first.", payment.OrderCode);
            context.DiscardChanges();
            return false;
        }
    }

    private static string? Truncate(string? value, int max) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Length > max ? value[..max] : value;
}
