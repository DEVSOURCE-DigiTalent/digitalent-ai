using System.Text.Json;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.IndividualCommerce;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.HandlePayOSWebhook;

public class HandlePayOSWebhookUseCaseInput
{
    /// <summary>The request body exactly as payOS sent it (the signature covers its <c>data</c> object).</summary>
    public string RawBody { get; set; } = string.Empty;
}

public class HandlePayOSWebhookUseCaseOutput
{
    /// <summary>False: not a payOS webhook or a wrong signature (answered 400, nothing changed).</summary>
    public bool Accepted { get; set; }
    public string Message { get; set; } = string.Empty;
}

/// <summary>
/// The one payOS webhook URL (api/v1/payment-webhooks/payos) serves both kinds of order. The signature is checked on
/// the <c>data</c> object as sent. An orderCode of a course payment settles it here (paid → courses open, once); any
/// other code goes to the individual plans' handler; an unknown code is accepted (payOS's test call when the webhook
/// URL is confirmed).
/// </summary>
public class HandlePayOSWebhookUseCase : IUseCase<HandlePayOSWebhookUseCaseInput, HandlePayOSWebhookUseCaseOutput>
{
    private static readonly JsonSerializerOptions ReadJson = new() { PropertyNameCaseInsensitive = true };

    private readonly IApplicationDbContext _context;
    private readonly IPayOSService _gateway;
    private readonly IndividualCommerceService _individual;
    private readonly TimeProvider _time;
    private readonly ILogger<HandlePayOSWebhookUseCase> _logger;

    public HandlePayOSWebhookUseCase(IApplicationDbContext context, IPayOSService gateway, IndividualCommerceService individual,
        TimeProvider time, ILogger<HandlePayOSWebhookUseCase> logger)
    {
        _context = context;
        _gateway = gateway;
        _individual = individual;
        _time = time;
        _logger = logger;
    }

    public async Task<HandlePayOSWebhookUseCaseOutput> ExecuteAsync(HandlePayOSWebhookUseCaseInput input)
    {
        JsonElement root;
        try
        {
            using var document = JsonDocument.Parse(input.RawBody);
            root = document.RootElement.Clone();
        }
        catch (JsonException)
        {
            return Refuse("Invalid JSON payload.");
        }
        if (root.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("signature", out var signatureElement) || signatureElement.ValueKind != JsonValueKind.String)
        {
            return Refuse("Invalid webhook payload.");
        }
        if (!_gateway.VerifyWebhookData(data, signatureElement.GetString()!))
        {
            _logger.LogWarning("payOS webhook refused: wrong signature.");
            return Refuse("Invalid signature.");
        }
        if (!data.TryGetProperty("orderCode", out var orderCodeElement) || !orderCodeElement.TryGetInt64(out var orderCode))
        {
            return Refuse("Missing orderCode.");
        }

        var payment = await _context.CoursePayments.FirstOrDefaultAsync(p => p.OrderCode == orderCode);
        if (payment == null)
        {
            var request = JsonSerializer.Deserialize<PayOSWebhookRequest>(input.RawBody, ReadJson);
            if (request == null) return Refuse("Invalid webhook payload.");
            var handled = await _individual.HandlePayOSWebhookAsync(request, input.RawBody);
            return handled ? Accept("Webhook processed successfully.") : Refuse("Webhook processing failed or invalid signature.");
        }

        var succeeded = (Text(root, "code") == "00")
                        && (Text(data, "code") is null or "00")
                        && (!root.TryGetProperty("success", out var success) || success.ValueKind != JsonValueKind.False);
        var amount = data.TryGetProperty("amount", out var amountElement) && amountElement.TryGetInt64(out var paid) ? paid : 0;
        var reference = Text(data, "reference");
        var now = _time.GetUtcNow();

        var outcome = succeeded
            ? await CoursePaymentSettlement.MarkPaidAsync(_context, payment, amount, reference, PaidAt(data), now, _logger)
            : CoursePaymentSettlement.Outcome.Unchanged;
        if (outcome is CoursePaymentSettlement.Outcome.Paid or CoursePaymentSettlement.Outcome.Underpaid
            || !succeeded)
        {
            await LogEventAsync(orderCode, amount, reference ?? Text(data, "paymentLinkId"), input.RawBody,
                outcome == CoursePaymentSettlement.Outcome.Paid ? "PROCESSED" : outcome == CoursePaymentSettlement.Outcome.Underpaid ? "UNDERPAID" : "IGNORED");
        }
        return Accept(outcome == CoursePaymentSettlement.Outcome.Paid ? "Course payment paid." : "Webhook received.");
    }

    /// <summary>Keeps the webhook as sent (payment_events), once per order × bank reference.</summary>
    private async Task LogEventAsync(long orderCode, long amount, string? eventId, string rawBody, string status)
    {
        var id = eventId is { Length: > 150 } ? eventId[..150] : eventId;
        if (await _context.PaymentEvents.AnyAsync(e => e.Provider == "payos" && e.OrderCode == orderCode && e.ProviderEventId == id)) return;
        _context.PaymentEvents.Add(new PaymentEvent
        {
            Provider = "payos",
            ProviderEventId = id,
            OrderCode = orderCode,
            Amount = amount,
            Currency = "VND",
            RawPayload = rawBody,
            SignatureValid = true,
            ProcessingStatus = status,
            ProcessedAt = _time.GetUtcNow(),
        });
        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateException ex)
        {
            // The same event logged by a webhook retry at the same moment.
            _logger.LogInformation(ex, "payOS webhook event {OrderCode} already logged.", orderCode);
            _context.DiscardChanges();
        }
    }

    /// <summary>payOS writes the bank time as "yyyy-MM-dd HH:mm:ss" in Vietnam time.</summary>
    private static DateTimeOffset? PaidAt(JsonElement data)
    {
        var text = Text(data, "transactionDateTime");
        if (string.IsNullOrWhiteSpace(text)) return null;
        return DateTime.TryParse(text, System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.None, out var local)
            ? new DateTimeOffset(DateTime.SpecifyKind(local, DateTimeKind.Unspecified), TimeSpan.FromHours(7)).ToUniversalTime()
            : null;
    }

    private static string? Text(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static HandlePayOSWebhookUseCaseOutput Accept(string message) => new() { Accepted = true, Message = message };
    private static HandlePayOSWebhookUseCaseOutput Refuse(string message) => new() { Accepted = false, Message = message };
}
