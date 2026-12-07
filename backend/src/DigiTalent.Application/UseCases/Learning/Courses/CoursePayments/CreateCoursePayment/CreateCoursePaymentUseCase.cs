using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.IndividualCommerce;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using PaymentProvider = DigiTalent.Domain.Constants.Statuses.CoursePaymentProvider;
using PaymentStatus = DigiTalent.Domain.Constants.Statuses.CoursePayment;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CreateCoursePayment;

/// <summary>
/// The organization pays for a cart of paid courses. With payOS: a PENDING payment and a real payOS link + VietQR
/// code; the courses open only when the money arrives (<see cref="CoursePaymentSettlement"/>). The organization keeps
/// one payment waiting: an older one still waiting is checked with payOS (it may be paid) and cancelled. Without payOS
/// keys: refused (PAYMENT_NOT_CONFIGURED) unless CoursePayments:AllowWithoutGateway, then the courses open at once.
/// </summary>
public class CreateCoursePaymentUseCase : IUseCase<CreateCoursePaymentUseCaseInput, CoursePaymentDto>
{
    public const string ReplacedReason = "Thay bằng giao dịch mới.";

    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly IPayOSService _gateway;
    private readonly IAppUrlResolver _urls;
    private readonly IAuditService _audit;
    private readonly CoursePaymentOptions _options;
    private readonly TimeProvider _time;
    private readonly ILogger<CreateCoursePaymentUseCase> _logger;

    public CreateCoursePaymentUseCase(IApplicationDbContext context, ICurrentUser currentUser, IPayOSService gateway,
        IAppUrlResolver urls, IAuditService audit, IOptions<CoursePaymentOptions> options, TimeProvider time,
        ILogger<CreateCoursePaymentUseCase> logger)
    {
        _context = context;
        _currentUser = currentUser;
        _gateway = gateway;
        _urls = urls;
        _audit = audit;
        _options = options.Value;
        _time = time;
        _logger = logger;
    }

    public async Task<CoursePaymentDto> ExecuteAsync(CreateCoursePaymentUseCaseInput input)
    {
        var organizationId = _currentUser.GetRequiredOrganizationId();
        var userId = _currentUser.UserId ?? throw new ForbiddenException("Cần đăng nhập để thanh toán.");
        if (!_gateway.IsConfigured && !_options.AllowWithoutGateway)
        {
            throw new BadRequestException("Chưa cấu hình cổng thanh toán payOS, chưa mua được khóa học.", "payment", "PAYMENT_NOT_CONFIGURED");
        }

        var now = _time.GetUtcNow();
        if (_gateway.IsConfigured) await CloseWaitingPaymentsAsync(organizationId, now);

        var lines = await CourseCart.BuildAsync(_context, organizationId, input.CourseIds);
        var payment = new CoursePayment
        {
            OrganizationId = organizationId,
            OrderCode = await CoursePaymentSettlement.NewOrderCodeAsync(_context, now),
            Amount = lines.Sum(line => line.Amount),
            Currency = "VND",
            Lines = lines,
            Note = Blank(input.Note),
            BuyerName = Blank(input.BuyerName),
            BuyerEmail = Blank(input.BuyerEmail),
            BuyerPhone = Blank(input.BuyerPhone),
            CreatedByUserId = userId,
        };
        // payOS shows it on the transfer; banks not linked to payOS keep 9 characters.
        payment.Description = $"DTK{payment.OrderCode % 1_000_000:D6}";

        if (!_gateway.IsConfigured)
        {
            payment.Provider = PaymentProvider.None;
            payment.Status = PaymentStatus.Pending;
            payment.ExpiresAt = now;
            _context.CoursePayments.Add(payment);
            await CoursePaymentSettlement.MarkPaidAsync(_context, payment, payment.Amount, "NO_GATEWAY", now, now, _logger);
            await AuditAsync(payment);
            return await CoursePaymentDto.FromAsync(_context, payment);
        }

        payment.Provider = PaymentProvider.PayOS;
        payment.Status = PaymentStatus.Pending;
        payment.ExpiresAt = now.AddMinutes(Math.Clamp(_options.ExpiresInMinutes, 5, 24 * 60));
        _context.CoursePayments.Add(payment);
        await _context.SaveChangesAsync();

        var checkoutPage = $"{_urls.GetFrontendBaseUrl().TrimEnd('/')}/enterprise/courses/checkout?payment={payment.Id}";
        try
        {
            var link = await _gateway.CreatePaymentLinkAsync(new PayOSPaymentRequest(
                payment.OrderCode,
                payment.Amount,
                payment.Description,
                ReturnUrl: checkoutPage,
                CancelUrl: checkoutPage + "&cancelled=1",
                payment.ExpiresAt,
                lines.Select(line => new PayOSItem(ItemName(line), 1, line.Amount)).ToList(),
                payment.BuyerName,
                payment.BuyerEmail,
                payment.BuyerPhone));
            payment.CheckoutUrl = link.CheckoutUrl;
            payment.QrCode = link.QrCode;
            payment.PaymentLinkId = link.PaymentLinkId;
            payment.AccountBin = link.Bin;
            payment.AccountNumber = link.AccountNumber;
            payment.AccountName = link.AccountName;
            await _context.SaveChangesAsync();
        }
        catch (PayOSException ex)
        {
            _logger.LogWarning(ex, "Course payment {OrderCode}: payOS did not create the link ({Code}).", payment.OrderCode, ex.Code);
            payment.Status = PaymentStatus.Failed;
            var failure = string.IsNullOrWhiteSpace(ex.Code) ? "PAYOS_UNREACHABLE" : $"PAYOS_{ex.Code}";
            payment.FailureCode = failure.Length > 50 ? failure[..50] : failure;
            await _context.SaveChangesAsync();
            throw new BadRequestException("Cổng thanh toán payOS chưa tạo được mã thanh toán, vui lòng thử lại sau ít phút.",
                "payment", "PAYMENT_GATEWAY_ERROR");
        }

        await AuditAsync(payment);
        return await CoursePaymentDto.FromAsync(_context, payment);
    }

    /// <summary>One payment waits per organization: an older one is checked with payOS first (paid → courses open), else cancelled.</summary>
    private async Task CloseWaitingPaymentsAsync(Guid organizationId, DateTimeOffset now)
    {
        var waiting = await _context.CoursePayments
            .Where(p => p.OrganizationId == organizationId && p.Status == PaymentStatus.Pending && p.Provider == PaymentProvider.PayOS)
            .ToListAsync();
        foreach (var payment in waiting)
        {
            try
            {
                var outcome = await CoursePaymentSettlement.SyncAsync(_context, _gateway, payment, now, _logger);
                if (payment.Status != PaymentStatus.Pending || outcome == CoursePaymentSettlement.Outcome.AlreadyHandled) continue;
                await _gateway.CancelPaymentLinkAsync(payment.OrderCode, ReplacedReason);
            }
            catch (PayOSException ex)
            {
                // The old link may stay payable on payOS: if it is paid later, its courses still open (money wins).
                _logger.LogWarning(ex, "Course payment {OrderCode}: payOS could not cancel the replaced link.", payment.OrderCode);
            }
            payment.Status = PaymentStatus.Cancelled;
            payment.CancelledAt = now;
            payment.CancelReason = ReplacedReason;
            payment.RowVersion++;
            await _context.SaveChangesAsync();
        }
    }

    private Task AuditAsync(CoursePayment payment) => _audit.LogAsync(
        "COURSE_PAYMENT_CREATED", "course_payments", payment.Id,
        newValues: new { payment.OrderCode, payment.Provider, payment.Status, payment.Amount, codes = payment.Lines.Select(l => l.Code) },
        entityLabel: string.Join(", ", payment.Lines.Select(l => l.Code)));

    /// <summary>The course as a payOS item: its title, cut to what a receipt line shows.</summary>
    private static string ItemName(CoursePaymentLine line)
    {
        var name = line.Title.Trim();
        return name.Length > 100 ? name[..100] : name;
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}
