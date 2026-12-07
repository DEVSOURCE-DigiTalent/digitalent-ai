using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.IndividualCommerce;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using PaymentStatus = DigiTalent.Domain.Constants.Statuses.CoursePayment;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.GetCoursePayment;

public class GetCoursePaymentUseCaseInput
{
    public Guid Id { get; set; }
}

/// <summary>
/// A payment of the caller's organization. While it waits, payOS is asked first, so the checkout page sees the money
/// arrive even when payOS cannot reach the webhook (local development) — the courses then open here.
/// </summary>
public class GetCoursePaymentUseCase : IUseCase<GetCoursePaymentUseCaseInput, CoursePaymentDto>
{
    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;
    private readonly IPayOSService _gateway;
    private readonly TimeProvider _time;
    private readonly ILogger<GetCoursePaymentUseCase> _logger;

    public GetCoursePaymentUseCase(IApplicationDbContext context, ICurrentUser currentUser, IPayOSService gateway,
        TimeProvider time, ILogger<GetCoursePaymentUseCase> logger)
    {
        _context = context;
        _currentUser = currentUser;
        _gateway = gateway;
        _time = time;
        _logger = logger;
    }

    public async Task<CoursePaymentDto> ExecuteAsync(GetCoursePaymentUseCaseInput input)
    {
        var organizationId = _currentUser.GetRequiredOrganizationId();
        var payment = await _context.CoursePayments
            .FirstOrDefaultAsync(p => p.Id == input.Id && p.OrganizationId == organizationId)
            ?? throw new NotFoundException($"Course payment '{input.Id}' not found.");

        if (payment.Status == PaymentStatus.Pending)
        {
            try
            {
                var outcome = await CoursePaymentSettlement.SyncAsync(_context, _gateway, payment, _time.GetUtcNow(), _logger);
                if (outcome == CoursePaymentSettlement.Outcome.AlreadyHandled)
                {
                    payment = await _context.CoursePayments.AsNoTracking().FirstAsync(p => p.Id == input.Id);
                }
            }
            catch (PayOSException ex)
            {
                // payOS unreachable: show what is known; the webhook or the reconciliation job will settle it.
                _logger.LogInformation(ex, "Course payment {OrderCode}: payOS could not be asked.", payment.OrderCode);
            }
        }
        return await CoursePaymentDto.FromAsync(_context, payment);
    }
}
