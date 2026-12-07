using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Organization.Research;
using DigiTalent.Domain.Entities;
using PaymentStatus = DigiTalent.Domain.Constants.Statuses.CoursePayment;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments;

/// <summary>A course payment as the checkout page shows it.</summary>
public class CoursePaymentDto
{
    public Guid Id { get; set; }
    public long OrderCode { get; set; }
    /// <summary>PAYOS, or NONE when there is no gateway (demo: the courses opened at once).</summary>
    public string Provider { get; set; } = string.Empty;
    /// <summary>PENDING / PAID / CANCELLED / EXPIRED / FAILED.</summary>
    public string Status { get; set; } = string.Empty;
    public long Amount { get; set; }
    public string Currency { get; set; } = "VND";
    /// <summary>The transfer description payOS puts in the VietQR code.</summary>
    public string Description { get; set; } = string.Empty;
    public List<CoursePaymentLineDto> Lines { get; set; } = new();
    public string? CheckoutUrl { get; set; }
    /// <summary>The VietQR payload (EMVCo text) to draw as a QR code.</summary>
    public string? QrCode { get; set; }
    public string? AccountBin { get; set; }
    public string? AccountNumber { get; set; }
    public string? AccountName { get; set; }
    public string? BuyerName { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? PaidAt { get; set; }
    public long? PaidAmount { get; set; }
    public DateTimeOffset? CancelledAt { get; set; }
    public string? CancelReason { get; set; }
    public string? FailureCode { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>Paid: the new courses wait for the company's review before employees learn them (when the wait started).</summary>
    public DateTimeOffset? ReviewPendingSince { get; set; }

    public static async Task<CoursePaymentDto> FromAsync(IApplicationDbContext context, CoursePayment payment)
    {
        DateTimeOffset? reviewPendingSince = null;
        if (payment.Status == PaymentStatus.Paid)
        {
            var pending = await ResearchReview.PendingAsync(context, payment.OrganizationId);
            var waits = payment.Lines.Where(line => pending.ContainsKey(line.Code)).Select(line => pending[line.Code]).ToList();
            reviewPendingSince = waits.Count == 0 ? null : waits.Min();
        }

        return new CoursePaymentDto
        {
            Id = payment.Id,
            OrderCode = payment.OrderCode,
            Provider = payment.Provider,
            Status = payment.Status,
            Amount = payment.Amount,
            Currency = payment.Currency,
            Description = payment.Description,
            Lines = payment.Lines.Select(line => new CoursePaymentLineDto
            {
                Code = line.Code,
                Title = line.Title,
                Amount = line.Amount,
                BoughtWith = line.BoughtWith,
            }).ToList(),
            // The link and the QR code only matter while the payment can still be paid.
            CheckoutUrl = payment.Status == PaymentStatus.Pending ? payment.CheckoutUrl : null,
            QrCode = payment.Status == PaymentStatus.Pending ? payment.QrCode : null,
            AccountBin = payment.AccountBin,
            AccountNumber = payment.AccountNumber,
            AccountName = payment.AccountName,
            BuyerName = payment.BuyerName,
            ExpiresAt = payment.ExpiresAt,
            PaidAt = payment.PaidAt,
            PaidAmount = payment.PaidAmount,
            CancelledAt = payment.CancelledAt,
            CancelReason = payment.CancelReason,
            FailureCode = payment.FailureCode,
            CreatedAt = payment.CreatedAt,
            ReviewPendingSince = reviewPendingSince,
        };
    }
}

public class CoursePaymentLineDto
{
    public string Code { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public long Amount { get; set; }
    public string? BoughtWith { get; set; }
}
