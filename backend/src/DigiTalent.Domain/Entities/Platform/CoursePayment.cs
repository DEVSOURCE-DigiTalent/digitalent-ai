using DigiTalent.Domain.Common;

namespace DigiTalent.Domain.Entities;

/// <summary>
/// Table course_payments (schema v3.16): one payment of an organization for a cart of paid courses. The courses open
/// (<see cref="CourseOrder"/> rows) only once the payment is PAID — confirmed by a signed payOS webhook or by asking
/// payOS. <see cref="Lines"/> keeps the cart as it was priced (jsonb).
/// </summary>
public class CoursePayment : BaseEntity
{
    public Guid OrganizationId { get; set; }
    /// <summary>The payOS orderCode (positive, ≤ 2^53 − 1), unique and never one of an individual order.</summary>
    public long OrderCode { get; set; }
    public string Provider { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public long Amount { get; set; }
    public string Currency { get; set; } = "VND";
    public string Description { get; set; } = string.Empty;
    public List<CoursePaymentLine> Lines { get; set; } = new();
    public string? Note { get; set; }
    public string? BuyerName { get; set; }
    public string? BuyerEmail { get; set; }
    public string? BuyerPhone { get; set; }
    public string? PaymentLinkId { get; set; }
    public string? CheckoutUrl { get; set; }
    public string? QrCode { get; set; }
    public string? AccountBin { get; set; }
    public string? AccountNumber { get; set; }
    public string? AccountName { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? PaidAt { get; set; }
    public long? PaidAmount { get; set; }
    public string? ProviderReference { get; set; }
    public DateTimeOffset? CancelledAt { get; set; }
    public string? CancelReason { get; set; }
    public string? FailureCode { get; set; }
    /// <summary>Optimistic lock: the webhook, the checkout page and the reconciliation job may all record PAID.</summary>
    public int RowVersion { get; set; }
    public Guid CreatedByUserId { get; set; }
}

/// <summary>One course of a payment's cart, priced when the payment was created.</summary>
public class CoursePaymentLine
{
    /// <summary>Canonical course code (M1-I, M1-A).</summary>
    public string Code { get; set; } = string.Empty;
    public Guid PlatformCourseId { get; set; }
    public string Title { get; set; } = string.Empty;
    public long Amount { get; set; }
    /// <summary>The Advanced course this Intermediate course is bought with, when it was added for it.</summary>
    public string? BoughtWith { get; set; }
}
