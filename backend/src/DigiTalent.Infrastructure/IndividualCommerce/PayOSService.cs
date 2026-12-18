using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using DigiTalent.Application.IndividualCommerce;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DigiTalent.Infrastructure.IndividualCommerce;

/// <summary>
/// payOS merchant API v2 (api-merchant.payos.vn): payment links, their state, cancellation and webhook signatures.
/// Every request carries <c>x-client-id</c> / <c>x-api-key</c>; payOS answers <c>{code, desc, data}</c> with code "00" on success.
/// </summary>
public class PayOSService : IPayOSService
{
    /// <summary>payOS keeps the transfer description to 25 characters.</summary>
    public const int DescriptionMaxLength = 25;

    private static readonly JsonSerializerOptions RequestJson = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly HttpClient _httpClient;
    private readonly PayOSOptions _options;
    private readonly ILogger<PayOSService> _logger;

    public PayOSService(
        HttpClient httpClient,
        IOptions<IndividualCommerceOptions> options,
        ILogger<PayOSService> logger)
    {
        _httpClient = httpClient;
        _options = options.Value.PayOS;
        _logger = logger;
    }

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(_options.ClientId)
        && !string.IsNullOrWhiteSpace(_options.ApiKey)
        && !string.IsNullOrWhiteSpace(_options.ChecksumKey);

    public async Task<PayOSCreatePaymentResult> CreatePaymentLinkAsync(
        long orderCode,
        long amount,
        string description,
        string returnUrl,
        string cancelUrl,
        CancellationToken cancellationToken = default)
    {
        // PayOS description max length 25 characters
        var cleanDescription = description.Length > 25 ? description[..25] : description;

        // Alphabetically sorted query string for signature
        var signatureData = $"amount={amount}&cancelUrl={cancelUrl}&description={cleanDescription}&orderCode={orderCode}&returnUrl={returnUrl}";
        var signature = ComputeHmacSha256(signatureData, _options.ChecksumKey);

        var payload = new
        {
            orderCode,
            amount,
            description = cleanDescription,
            cancelUrl,
            returnUrl,
            signature
        };

        var requestUri = $"{_options.ApiUrl.TrimEnd('/')}/v2/payment-requests";
        using var requestMessage = new HttpRequestMessage(HttpMethod.Post, requestUri);
        requestMessage.Headers.Add("x-client-id", _options.ClientId);
        requestMessage.Headers.Add("x-api-key", _options.ApiKey);
        requestMessage.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

        try
        {
            var response = await _httpClient.SendAsync(requestMessage, cancellationToken);
            var responseJson = await response.Content.ReadAsStringAsync(cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                _logger.LogError("PayOS error HTTP {Status}: {Response}", response.StatusCode, responseJson);
                // Fallback / mock URL in case PayOS sandbox or API issues
                return FallbackPaymentResult(orderCode, amount);
            }

            var doc = JsonNode.Parse(responseJson);
            var code = doc?["code"]?.GetValue<string>();
            if (code != "00")
            {
                _logger.LogWarning("PayOS returned non-zero code {Code}: {Desc}", code, doc?["desc"]?.ToString());
                return FallbackPaymentResult(orderCode, amount);
            }

            var data = doc?["data"];
            var checkoutUrl = data?["checkoutUrl"]?.GetValue<string>() ?? string.Empty;
            var qrCode = data?["qrCode"]?.GetValue<string>();
            var paymentLinkId = data?["paymentLinkId"]?.GetValue<string>();

            return new PayOSCreatePaymentResult(checkoutUrl, qrCode, paymentLinkId);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to call PayOS API for order {OrderCode}", orderCode);
            return FallbackPaymentResult(orderCode, amount);
        }
    }

    public async Task<PayOSPaymentLink> CreatePaymentLinkAsync(PayOSPaymentRequest request, CancellationToken cancellationToken = default)
    {
        EnsureConfigured();
        var description = Truncate(request.Description, DescriptionMaxLength);
        // payOS signs only these five fields, sorted by name.
        var signature = ComputeHmacSha256(
            $"amount={request.Amount}&cancelUrl={request.CancelUrl}&description={description}&orderCode={request.OrderCode}&returnUrl={request.ReturnUrl}",
            _options.ChecksumKey);

        var payload = new
        {
            orderCode = request.OrderCode,
            amount = request.Amount,
            description,
            buyerName = Blank(request.BuyerName),
            buyerEmail = Blank(request.BuyerEmail),
            buyerPhone = Blank(request.BuyerPhone),
            items = request.Items.Select(item => new { name = item.Name, quantity = item.Quantity, price = item.Price }).ToList(),
            cancelUrl = request.CancelUrl,
            returnUrl = request.ReturnUrl,
            expiredAt = request.ExpiresAt.ToUnixTimeSeconds(),
            signature,
        };

        var data = await SendAsync(HttpMethod.Post, "/v2/payment-requests", payload, cancellationToken);
        var checkoutUrl = Text(data, "checkoutUrl");
        var qrCode = Text(data, "qrCode");
        if (string.IsNullOrWhiteSpace(checkoutUrl) || string.IsNullOrWhiteSpace(qrCode))
        {
            throw new PayOSException("payOS không trả về link thanh toán.");
        }
        return new PayOSPaymentLink(checkoutUrl, qrCode, Text(data, "paymentLinkId"),
            Text(data, "bin"), Text(data, "accountNumber"), Text(data, "accountName"));
    }

    public async Task<PayOSPaymentInfo> GetPaymentLinkAsync(long orderCode, CancellationToken cancellationToken = default)
    {
        EnsureConfigured();
        var data = await SendAsync(HttpMethod.Get, $"/v2/payment-requests/{orderCode}", null, cancellationToken);
        var status = (Text(data, "status") ?? string.Empty).ToUpperInvariant();
        if (status.Length == 0) throw new PayOSException("payOS không trả về trạng thái giao dịch.");

        string? reference = null;
        DateTimeOffset? paidAt = null;
        if (data.TryGetProperty("transactions", out var transactions) && transactions.ValueKind == JsonValueKind.Array)
        {
            foreach (var transaction in transactions.EnumerateArray())
            {
                reference ??= Text(transaction, "reference");
                if (paidAt == null && DateTimeOffset.TryParse(Text(transaction, "transactionDateTime"),
                        CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var at))
                {
                    paidAt = at;
                }
            }
        }
        return new PayOSPaymentInfo(status, Number(data, "amount"), Number(data, "amountPaid"), reference, paidAt);
    }

    public async Task CancelPaymentLinkAsync(long orderCode, string reason, CancellationToken cancellationToken = default)
    {
        EnsureConfigured();
        await SendAsync(HttpMethod.Post, $"/v2/payment-requests/{orderCode}/cancel",
            new { cancellationReason = Truncate(reason, 200) }, cancellationToken);
    }

    public bool VerifyWebhookSignature(string dataJson, string signature)
    {
        if (string.IsNullOrWhiteSpace(dataJson) || string.IsNullOrWhiteSpace(signature))
        {
            return false;
        }

        try
        {
            var jsonNode = JsonNode.Parse(dataJson);
            if (jsonNode is not JsonObject jsonObject)
            {
                return false;
            }

            // PayOS signature rule: sort fields alphabetically
            var sortedFields = jsonObject
                .OrderBy(kv => kv.Key, StringComparer.Ordinal)
                .Select(kv => $"{kv.Key}={kv.Value?.ToString() ?? string.Empty}");

            var dataString = string.Join("&", sortedFields);
            var computedSignature = ComputeHmacSha256(dataString, _options.ChecksumKey);

            return CryptographicOperations.FixedTimeEquals(
                Encoding.UTF8.GetBytes(computedSignature),
                Encoding.UTF8.GetBytes(signature.ToLowerInvariant()));
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error verifying PayOS signature");
            return false;
        }
    }

    public bool VerifyWebhookData(JsonElement data, string signature)
    {
        if (data.ValueKind != JsonValueKind.Object || string.IsNullOrWhiteSpace(signature)
            || string.IsNullOrWhiteSpace(_options.ChecksumKey))
        {
            return false;
        }

        var computed = ComputeHmacSha256(SignedDataString(data), _options.ChecksumKey);
        return CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(computed),
            Encoding.UTF8.GetBytes(signature.Trim().ToLowerInvariant()));
    }

    /// <summary>
    /// The string payOS signs for a data object (its SDKs' <c>convertObjToQueryStr</c> over the key-sorted object):
    /// <c>key=value</c> by ordinal key order, null and the strings "null" / "undefined" as empty, arrays as JSON of
    /// their key-sorted items.
    /// </summary>
    public static string SignedDataString(JsonElement data) =>
        string.Join("&", data.EnumerateObject()
            .OrderBy(property => property.Name, StringComparer.Ordinal)
            .Select(property => $"{property.Name}={SignedValue(property.Value)}"));

    private static string SignedValue(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.Null or JsonValueKind.Undefined => string.Empty,
        JsonValueKind.String => value.GetString() is "null" or "undefined" ? string.Empty : value.GetString() ?? string.Empty,
        JsonValueKind.True => "true",
        JsonValueKind.False => "false",
        JsonValueKind.Array => SortedJson(value),
        _ => value.GetRawText(),
    };

    private static string SortedJson(JsonElement value)
    {
        var buffer = new System.IO.MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer, new JsonWriterOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
        {
            WriteSorted(writer, value);
        }
        return Encoding.UTF8.GetString(buffer.ToArray());
    }

    private static void WriteSorted(Utf8JsonWriter writer, JsonElement value)
    {
        switch (value.ValueKind)
        {
            case JsonValueKind.Object:
                writer.WriteStartObject();
                foreach (var property in value.EnumerateObject().OrderBy(p => p.Name, StringComparer.Ordinal))
                {
                    writer.WritePropertyName(property.Name);
                    WriteSorted(writer, property.Value);
                }
                writer.WriteEndObject();
                break;
            case JsonValueKind.Array:
                writer.WriteStartArray();
                foreach (var item in value.EnumerateArray()) WriteSorted(writer, item);
                writer.WriteEndArray();
                break;
            default:
                value.WriteTo(writer);
                break;
        }
    }

    private async Task<JsonElement> SendAsync(HttpMethod method, string path, object? body, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(method, $"{_options.ApiUrl.TrimEnd('/')}{path}");
        request.Headers.Add("x-client-id", _options.ClientId);
        request.Headers.Add("x-api-key", _options.ApiKey);
        if (body != null)
        {
            request.Content = new StringContent(JsonSerializer.Serialize(body, RequestJson), Encoding.UTF8, "application/json");
        }

        string text;
        HttpResponseMessage response;
        try
        {
            response = await _httpClient.SendAsync(request, cancellationToken);
            text = await response.Content.ReadAsStringAsync(cancellationToken);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning(ex, "payOS {Method} {Path} could not be reached.", method, path);
            throw new PayOSException("Không kết nối được cổng thanh toán payOS.", inner: ex);
        }

        using (response)
        {
            JsonElement root;
            try
            {
                using var document = JsonDocument.Parse(text);
                root = document.RootElement.Clone();
            }
            catch (JsonException)
            {
                _logger.LogWarning("payOS {Method} {Path} answered HTTP {Status} without JSON.", method, path, (int)response.StatusCode);
                throw new PayOSException($"payOS trả lời HTTP {(int)response.StatusCode}.");
            }

            var code = Text(root, "code");
            if (!response.IsSuccessStatusCode || code != "00")
            {
                var desc = Text(root, "desc") ?? $"HTTP {(int)response.StatusCode}";
                _logger.LogWarning("payOS {Method} {Path} refused: HTTP {Status}, code {Code}, {Desc}.",
                    method, path, (int)response.StatusCode, code, desc);
                throw new PayOSException($"payOS: {desc}", code);
            }
            if (!root.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Object)
            {
                throw new PayOSException("payOS không trả về dữ liệu giao dịch.", code);
            }
            return data;
        }
    }

    private void EnsureConfigured()
    {
        if (!IsConfigured) throw new PayOSException("Chưa cấu hình khóa payOS.", "NOT_CONFIGURED");
    }

    private static string? Text(JsonElement element, string name) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(name, out var value)
            ? value.ValueKind switch
            {
                JsonValueKind.String => value.GetString(),
                JsonValueKind.Number => value.GetRawText(),
                _ => null,
            }
            : null;

    private static long Number(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out var number)
            ? number
            : 0;

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string Truncate(string value, int max) => value.Length > max ? value[..max] : value;

    private static string ComputeHmacSha256(string data, string key)
    {
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(key));
        var hash = hmac.ComputeHash(Encoding.UTF8.GetBytes(data));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    private PayOSCreatePaymentResult FallbackPaymentResult(long orderCode, long amount)
    {
        return new PayOSCreatePaymentResult(
            CheckoutUrl: $"https://pay.payos.vn/web/demo/{orderCode}",
            QrCode: $"00020101021238540010A00000072701240006970422011000000000000208QRIBFTTA5303704540{amount}5802VN62160812DT{orderCode}6304",
            PaymentLinkId: $"pl_{orderCode}"
        );
    }
}
