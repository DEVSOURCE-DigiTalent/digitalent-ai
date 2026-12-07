using System.Text.Json;

namespace DigiTalent.Application.IndividualCommerce;

public sealed record PayOSCreatePaymentResult(
    string CheckoutUrl,
    string? QrCode,
    string? PaymentLinkId);

/// <summary>A payment link to create on payOS (POST /v2/payment-requests).</summary>
public sealed record PayOSPaymentRequest(
    long OrderCode,
    long Amount,
    string Description,
    string ReturnUrl,
    string CancelUrl,
    DateTimeOffset ExpiresAt,
    IReadOnlyList<PayOSItem> Items,
    string? BuyerName = null,
    string? BuyerEmail = null,
    string? BuyerPhone = null);

public sealed record PayOSItem(string Name, int Quantity, long Price);

/// <summary>The link payOS created: where to pay and the bank account the VietQR code points to.</summary>
public sealed record PayOSPaymentLink(
    string CheckoutUrl,
    string QrCode,
    string? PaymentLinkId,
    string? Bin,
    string? AccountNumber,
    string? AccountName);

/// <summary>A payment link as payOS reports it (GET /v2/payment-requests/{orderCode}).</summary>
public sealed record PayOSPaymentInfo(
    string Status,
    long Amount,
    long AmountPaid,
    string? Reference,
    DateTimeOffset? PaidAt);

/// <summary>Statuses payOS reports for a payment link.</summary>
public static class PayOSLinkStatus
{
    public const string Pending = "PENDING";
    public const string Processing = "PROCESSING";
    public const string Paid = "PAID";
    public const string Cancelled = "CANCELLED";
    public const string Expired = "EXPIRED";
    public const string Failed = "FAILED";
}

/// <summary>payOS refused or could not be reached; <see cref="Code"/> is payOS's own code when it answered.</summary>
public sealed class PayOSException(string message, string? code = null, Exception? inner = null) : Exception(message, inner)
{
    public string? Code { get; } = code;
}

public interface IPayOSService
{
    /// <summary>Client id, API key and checksum key are all set: real payment links can be created.</summary>
    bool IsConfigured { get; }

    Task<PayOSCreatePaymentResult> CreatePaymentLinkAsync(
        long orderCode,
        long amount,
        string description,
        string returnUrl,
        string cancelUrl,
        CancellationToken cancellationToken = default);

    /// <summary>Creates a real payment link; throws <see cref="PayOSException"/> instead of inventing one.</summary>
    Task<PayOSPaymentLink> CreatePaymentLinkAsync(PayOSPaymentRequest request, CancellationToken cancellationToken = default);

    /// <summary>The link's state on payOS; throws <see cref="PayOSException"/> when payOS cannot say.</summary>
    Task<PayOSPaymentInfo> GetPaymentLinkAsync(long orderCode, CancellationToken cancellationToken = default);

    /// <summary>Cancels a link still waiting; throws <see cref="PayOSException"/> when payOS refuses.</summary>
    Task CancelPaymentLinkAsync(long orderCode, string reason, CancellationToken cancellationToken = default);

    bool VerifyWebhookSignature(string dataJson, string signature);

    /// <summary>
    /// Checks a webhook's <c>signature</c> against its <c>data</c> object exactly as payOS sent it: keys sorted,
    /// <c>key=value</c> joined by <c>&amp;</c>, null as empty, HMAC-SHA256 with the checksum key.
    /// </summary>
    bool VerifyWebhookData(JsonElement data, string signature);
}
