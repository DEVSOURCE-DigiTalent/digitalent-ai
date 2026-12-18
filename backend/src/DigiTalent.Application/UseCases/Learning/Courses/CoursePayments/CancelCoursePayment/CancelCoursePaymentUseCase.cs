using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.IndividualCommerce;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using PaymentProvider = DigiTalent.Domain.Constants.Statuses.CoursePaymentProvider;
using PaymentStatus = DigiTalent.Domain.Constants.Statuses.CoursePayment;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CancelCoursePayment;

public class CancelCoursePaymentUseCaseInput
{
    public Guid Id { get; set; }
    public string? Reason { get; set; }
}

public class CancelCoursePaymentUseCaseValidator : AbstractValidator<CancelCoursePaymentUseCaseInput>
{
    public CancelCoursePaymentUseCaseValidator()
    {
        RuleFor(x => x.Reason).MaximumLength(500);
    }
}

/// <summary>
/// The buyer gives up a payment still waiting. payOS is asked first: a payment already paid is not cancelled (its
/// courses open instead). The payOS link is cancelled too; if payOS cannot, the payment is cancelled here anyway and a
/// later transfer still opens the courses (money wins).
/// </summary>
public class CancelCoursePaymentUseCase : IUseCase<CancelCoursePaymentUseCaseInput, CoursePaymentDto>
{
    public const string DefaultReason = "Người mua hủy giao dịch.";

    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly IPayOSService _gateway;
    private readonly IAuditService _audit;
    private readonly TimeProvider _time;
    private readonly ILogger<CancelCoursePaymentUseCase> _logger;

    public CancelCoursePaymentUseCase(IApplicationDbContext context, ICurrentUser currentUser, IPayOSService gateway,
        IAuditService audit, TimeProvider time, ILogger<CancelCoursePaymentUseCase> logger)
    {
        _context = context;
        _currentUser = currentUser;
        _gateway = gateway;
        _audit = audit;
        _time = time;
        _logger = logger;
    }

    public async Task<CoursePaymentDto> ExecuteAsync(CancelCoursePaymentUseCaseInput input)
    {
        var organizationId = _currentUser.GetRequiredOrganizationId();
        var payment = await _context.CoursePayments
            .FirstOrDefaultAsync(p => p.Id == input.Id && p.OrganizationId == organizationId)
            ?? throw new NotFoundException($"Course payment '{input.Id}' not found.");
        if (payment.Status != PaymentStatus.Pending) return await CoursePaymentDto.FromAsync(_context, payment);

        var now = _time.GetUtcNow();
        var reason = string.IsNullOrWhiteSpace(input.Reason) ? DefaultReason : input.Reason.Trim();
        if (payment.Provider == PaymentProvider.PayOS && _gateway.IsConfigured)
        {
            try
            {
                var outcome = await CoursePaymentSettlement.SyncAsync(_context, _gateway, payment, now, _logger);
                if (outcome == CoursePaymentSettlement.Outcome.AlreadyHandled || payment.Status != PaymentStatus.Pending)
                {
                    var current = await _context.CoursePayments.AsNoTracking().FirstAsync(p => p.Id == input.Id);
                    return await CoursePaymentDto.FromAsync(_context, current);
                }
                await _gateway.CancelPaymentLinkAsync(payment.OrderCode, reason);
            }
            catch (PayOSException ex)
            {
                _logger.LogWarning(ex, "Course payment {OrderCode}: payOS could not cancel the link.", payment.OrderCode);
            }
        }

        payment.Status = PaymentStatus.Cancelled;
        payment.CancelledAt = now;
        payment.CancelReason = reason.Length > 500 ? reason[..500] : reason;
        payment.RowVersion++;
        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateConcurrencyException)
        {
            // Paid (webhook) at the same moment: the payment stays paid.
            _context.DiscardChanges();
            var current = await _context.CoursePayments.AsNoTracking().FirstAsync(p => p.Id == input.Id);
            return await CoursePaymentDto.FromAsync(_context, current);
        }

        await _audit.LogAsync("COURSE_PAYMENT_CANCELLED", "course_payments", payment.Id,
            newValues: new { payment.OrderCode, reason }, entityLabel: payment.OrderCode.ToString());
        return await CoursePaymentDto.FromAsync(_context, payment);
    }
}
