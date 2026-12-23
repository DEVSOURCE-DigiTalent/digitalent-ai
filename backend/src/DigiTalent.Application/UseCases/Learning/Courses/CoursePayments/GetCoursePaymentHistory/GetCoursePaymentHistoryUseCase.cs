using System.Globalization;
using DigiTalent.Application.Common;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.Models;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Entities;
using FluentValidation;
using Microsoft.EntityFrameworkCore;
using PaymentStatus = DigiTalent.Domain.Constants.Statuses.CoursePayment;

namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.GetCoursePaymentHistory;

public class GetCoursePaymentHistoryUseCaseInput
{
    /// <summary>PAID, PENDING or UNPAID (cancelled, expired or failed); empty = every payment.</summary>
    public string? Status { get; set; }
    public int PageIndex { get; set; } = 1;
    public int PageSize { get; set; } = 10;
}

public class GetCoursePaymentHistoryUseCaseValidator : AbstractValidator<GetCoursePaymentHistoryUseCaseInput>
{
    public const string Unpaid = "UNPAID";

    public GetCoursePaymentHistoryUseCaseValidator()
    {
        RuleFor(x => x.PageIndex).GreaterThanOrEqualTo(1).WithMessage("Trang bắt đầu từ 1.");
        RuleFor(x => x.PageSize).InclusiveBetween(1, 100).WithMessage("Mỗi trang từ 1 đến 100 giao dịch.");
        RuleFor(x => x.Status)
            .Must(status => string.IsNullOrEmpty(status) || status == PaymentStatus.Paid || status == PaymentStatus.Pending || status == Unpaid)
            .WithMessage("Trạng thái lọc không hợp lệ.");
    }
}

/// <summary>One payment in the history: what was bought, how much, what became of it and who started it.</summary>
public class CoursePaymentHistoryItem
{
    public Guid Id { get; set; }
    public long OrderCode { get; set; }
    public string Provider { get; set; } = string.Empty;
    public string Status { get; set; } = string.Empty;
    public long Amount { get; set; }
    public long? PaidAmount { get; set; }
    public string Description { get; set; } = string.Empty;
    public List<CoursePaymentLineDto> Lines { get; set; } = new();
    public string? BuyerName { get; set; }
    public string? BuyerEmail { get; set; }
    public string? CreatedByName { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
    public DateTimeOffset? PaidAt { get; set; }
    public DateTimeOffset? CancelledAt { get; set; }
    public string? CancelReason { get; set; }
}

/// <summary>A page of the history; the totals cover every payment of the organization, whatever the filter.</summary>
public class CoursePaymentHistoryDto : PagedList<CoursePaymentHistoryItem>
{
    public long TotalPaid { get; set; }
    public int PaidCount { get; set; }
    public int PendingCount { get; set; }
    public int UnpaidCount { get; set; }

    /// <summary>Every month with paid money, oldest first.</summary>
    public List<CoursePaymentMonth> Months { get; set; } = new();

    /// <summary>Canonical codes of the courses the organization bought that no payment here covers (before payOS).</summary>
    public List<string> OtherCourseCodes { get; set; } = new();
}

/// <summary>What one month paid for; a payment belongs to the month it was made in (Vietnam time).</summary>
public class CoursePaymentMonth
{
    /// <summary>yyyy-MM.</summary>
    public string Month { get; set; } = string.Empty;
    public long Amount { get; set; }
    public int Count { get; set; }
    public List<string> CourseCodes { get; set; } = new();
}

/// <summary>The course payments of the caller's organization, newest first.</summary>
public class GetCoursePaymentHistoryUseCase : IUseCase<GetCoursePaymentHistoryUseCaseInput, CoursePaymentHistoryDto>
{
    private static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);

    private readonly IApplicationDbContext _context;
    private readonly ICurrentUser _currentUser;

    public GetCoursePaymentHistoryUseCase(IApplicationDbContext context, ICurrentUser currentUser)
    {
        _context = context;
        _currentUser = currentUser;
    }

    public async Task<CoursePaymentHistoryDto> ExecuteAsync(GetCoursePaymentHistoryUseCaseInput input)
    {
        var organizationId = _currentUser.GetRequiredOrganizationId();
        var payments = _context.CoursePayments.AsNoTracking().Where(p => p.OrganizationId == organizationId);

        var totals = await payments
            .GroupBy(p => p.Status)
            .Select(group => new { Status = group.Key, Count = group.Count(), Paid = group.Sum(p => p.PaidAmount ?? 0) })
            .ToListAsync();
        var paid = totals.FirstOrDefault(t => t.Status == PaymentStatus.Paid);
        var pending = totals.FirstOrDefault(t => t.Status == PaymentStatus.Pending)?.Count ?? 0;

        var filtered = Filter(payments, input.Status);
        var rows = await filtered
            .OrderByDescending(p => p.CreatedAt).ThenByDescending(p => p.OrderCode)
            .Skip((input.PageIndex - 1) * input.PageSize)
            .Take(input.PageSize)
            .ToListAsync();

        var startedBy = rows.Select(p => p.CreatedByUserId).Distinct().ToList();
        var names = await _context.Users.AsNoTracking()
            .Where(u => startedBy.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.DisplayName);

        // Each paid course is bought once, so an organization has at most a handful of paid payments.
        var months = Months(await payments.Where(p => p.Status == PaymentStatus.Paid).OrderBy(p => p.CreatedAt).ToListAsync());
        var bought = await CourseOwnership.PurchasedCodesAsync(_context, organizationId);
        bought.ExceptWith(months.SelectMany(m => m.CourseCodes));

        return new CoursePaymentHistoryDto
        {
            Items = rows.Select(p => ToItem(p, names.GetValueOrDefault(p.CreatedByUserId))).ToList(),
            PageIndex = input.PageIndex,
            PageSize = input.PageSize,
            TotalItems = await filtered.CountAsync(),
            TotalPaid = paid?.Paid ?? 0,
            PaidCount = paid?.Count ?? 0,
            PendingCount = pending,
            UnpaidCount = totals.Sum(t => t.Count) - (paid?.Count ?? 0) - pending,
            Months = months,
            OtherCourseCodes = bought.Order(StringComparer.Ordinal).ToList(),
        };
    }

    private static List<CoursePaymentMonth> Months(IEnumerable<CoursePayment> paid) => paid
        .GroupBy(p => p.CreatedAt.ToOffset(VietnamOffset).ToString("yyyy-MM", CultureInfo.InvariantCulture))
        .Select(month => new CoursePaymentMonth
        {
            Month = month.Key,
            Amount = month.Sum(p => p.PaidAmount ?? 0),
            Count = month.Count(),
            CourseCodes = month.SelectMany(p => p.Lines).Select(line => CourseCodes.Canonical(line.Code)).Distinct().ToList(),
        })
        .ToList();

    private static IQueryable<CoursePayment> Filter(IQueryable<CoursePayment> payments, string? status) => status switch
    {
        null or "" => payments,
        GetCoursePaymentHistoryUseCaseValidator.Unpaid =>
            payments.Where(p => p.Status != PaymentStatus.Paid && p.Status != PaymentStatus.Pending),
        _ => payments.Where(p => p.Status == status),
    };

    private static CoursePaymentHistoryItem ToItem(CoursePayment payment, string? createdByName) => new()
    {
        Id = payment.Id,
        OrderCode = payment.OrderCode,
        Provider = payment.Provider,
        Status = payment.Status,
        Amount = payment.Amount,
        PaidAmount = payment.PaidAmount,
        Description = payment.Description,
        Lines = payment.Lines.Select(line => new CoursePaymentLineDto
        {
            Code = line.Code,
            Title = line.Title,
            Amount = line.Amount,
            BoughtWith = line.BoughtWith,
        }).ToList(),
        BuyerName = payment.BuyerName,
        BuyerEmail = payment.BuyerEmail,
        CreatedByName = createdByName,
        CreatedAt = payment.CreatedAt,
        ExpiresAt = payment.ExpiresAt,
        PaidAt = payment.PaidAt,
        CancelledAt = payment.CancelledAt,
        CancelReason = payment.CancelReason,
    };
}
