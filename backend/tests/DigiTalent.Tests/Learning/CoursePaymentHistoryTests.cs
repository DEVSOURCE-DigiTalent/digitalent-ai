using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.GetCoursePaymentHistory;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Learning;

/// <summary>Lịch sử thanh toán: the organization reads its own course payments, newest first.</summary>
public class CoursePaymentHistoryTests : IDisposable
{
    private readonly AppDbContext _context;
    private readonly Guid _orgId = Guid.NewGuid();
    private readonly Guid _userId = Guid.NewGuid();
    private readonly Mock<ICurrentUser> _currentUser = new();
    private long _orderCode = 26122300000000;

    public CoursePaymentHistoryTests()
    {
        _context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        _currentUser.Setup(c => c.GetRequiredOrganizationId()).Returns(_orgId);
        _context.Users.Add(new User { Id = _userId, Email = "owner@example.com", DisplayName = "Trần Chủ" });
        _context.SaveChanges();
    }

    public void Dispose() => _context.Dispose();

    private CoursePayment Add(string status, long amount, int minutesAgo, Guid? organizationId = null)
    {
        var payment = new CoursePayment
        {
            OrganizationId = organizationId ?? _orgId,
            OrderCode = ++_orderCode,
            Provider = Statuses.CoursePaymentProvider.PayOS,
            Status = status,
            Amount = amount,
            Description = "DTK000001",
            Lines = { new CoursePaymentLine { Code = "M1-I", Title = "Khóa M1-I", Amount = amount } },
            PaidAmount = status == Statuses.CoursePayment.Paid ? amount : null,
            CreatedByUserId = _userId,
        };
        _context.CoursePayments.Add(payment);
        _context.SaveChanges();
        // SaveChanges stamps CreatedAt with the current time; set the order the test needs.
        payment.CreatedAt = DateTimeOffset.UtcNow.AddMinutes(-minutesAgo);
        _context.SaveChanges();
        return payment;
    }

    private Task<CoursePaymentHistoryDto> ReadAsync(string? status = null, int page = 1, int size = 10) =>
        new GetCoursePaymentHistoryUseCase(_context, _currentUser.Object)
            .ExecuteAsync(new GetCoursePaymentHistoryUseCaseInput { Status = status, PageIndex = page, PageSize = size });

    [Fact]
    public async Task ReturnsTheOrganizationsPayments_NewestFirst_WithWhoStartedThem()
    {
        var older = Add(Statuses.CoursePayment.Paid, 399_000, minutesAgo: 60);
        var newer = Add(Statuses.CoursePayment.Cancelled, 699_000, minutesAgo: 5);
        Add(Statuses.CoursePayment.Paid, 111_000, minutesAgo: 1, organizationId: Guid.NewGuid());

        var history = await ReadAsync();

        history.Items.Select(i => i.Id).Should().Equal(newer.Id, older.Id);
        history.TotalItems.Should().Be(2);
        history.Items[0].CreatedByName.Should().Be("Trần Chủ");
        history.Items[1].Lines.Single().Title.Should().Be("Khóa M1-I");
    }

    [Fact]
    public async Task SumsOnlyPaidMoney_AndCountsEachGroup_WhateverTheFilter()
    {
        Add(Statuses.CoursePayment.Paid, 399_000, 10);
        Add(Statuses.CoursePayment.Paid, 699_000, 9);
        Add(Statuses.CoursePayment.Pending, 399_000, 8);
        Add(Statuses.CoursePayment.Cancelled, 399_000, 7);
        Add(Statuses.CoursePayment.Expired, 399_000, 6);
        Add(Statuses.CoursePayment.Failed, 399_000, 5);

        var history = await ReadAsync(status: "PENDING");

        history.TotalPaid.Should().Be(1_098_000);
        history.PaidCount.Should().Be(2);
        history.PendingCount.Should().Be(1);
        history.UnpaidCount.Should().Be(3);
        history.TotalItems.Should().Be(1);
    }

    [Fact]
    public async Task UnpaidFilter_HoldsCancelledExpiredAndFailed()
    {
        Add(Statuses.CoursePayment.Paid, 399_000, 10);
        Add(Statuses.CoursePayment.Cancelled, 399_000, 7);
        Add(Statuses.CoursePayment.Expired, 399_000, 6);
        Add(Statuses.CoursePayment.Failed, 399_000, 5);

        var history = await ReadAsync(status: "UNPAID");

        history.Items.Select(i => i.Status).Should().BeEquivalentTo("CANCELLED", "EXPIRED", "FAILED");
    }

    [Fact]
    public async Task Pages()
    {
        for (var minute = 1; minute <= 5; minute++) Add(Statuses.CoursePayment.Paid, minute * 1000, minute);

        var second = await ReadAsync(page: 2, size: 2);

        second.Items.Select(i => i.Amount).Should().Equal(3000, 4000);
        second.TotalItems.Should().Be(5);
        second.TotalPages.Should().Be(3);
    }

    [Fact]
    public async Task Months_SumThePaidMoneyInVietnamTime_WithTheCoursesBought_WhateverTheFilter()
    {
        // 30/11 at 18:00 UTC is already 1 December in Vietnam.
        AddOn("2026-11-30T18:00:00Z", Statuses.CoursePayment.Paid, "M1-I", "M1-A");
        AddOn("2026-12-20T03:00:00Z", Statuses.CoursePayment.Paid, "M6-I");
        AddOn("2026-10-06T03:00:00Z", Statuses.CoursePayment.Paid, "M3-I");
        AddOn("2026-09-06T03:00:00Z", Statuses.CoursePayment.Cancelled, "M2-I");

        var history = await ReadAsync(status: "UNPAID");

        history.Months.Select(m => (m.Month, m.Amount, m.Count)).Should().Equal(("2026-10", 100_000, 1), ("2026-12", 300_000, 2));
        history.Months[1].CourseCodes.Should().Equal("M1-I", "M1-A", "M6-I");
    }

    [Fact]
    public async Task OtherCourses_AreTheBoughtOnesThatNoPaymentHereCovers()
    {
        AddOn("2026-12-20T03:00:00Z", Statuses.CoursePayment.Paid, "M1-I");
        Own("M1-I");
        Own("M4-I");
        Own("M5-I", Guid.NewGuid());

        var history = await ReadAsync();

        history.OtherCourseCodes.Should().Equal("M4-I");
    }

    private void AddOn(string createdAt, string status, params string[] codes)
    {
        var payment = Add(status, codes.Length * 100_000, minutesAgo: 0);
        payment.Lines = codes.Select(code => new CoursePaymentLine { Code = code, Title = code, Amount = 100_000 }).ToList();
        payment.CreatedAt = DateTimeOffset.Parse(createdAt);
        _context.SaveChanges();
    }

    private void Own(string code, Guid? organizationId = null)
    {
        var course = new PlatformCourse { Id = Guid.NewGuid(), Code = code, Title = code };
        _context.PlatformCourses.Add(course);
        _context.CourseOrders.Add(new CourseOrder { OrganizationId = organizationId ?? _orgId, CourseId = course.Id });
        _context.SaveChanges();
    }

    [Theory]
    [InlineData("SOMETHING", 1, 10, false)]
    [InlineData(null, 0, 10, false)]
    [InlineData(null, 1, 101, false)]
    [InlineData("UNPAID", 1, 100, true)]
    public void Validator_AcceptsOnlyKnownFiltersAndPageSizes(string? status, int page, int size, bool valid)
    {
        var input = new GetCoursePaymentHistoryUseCaseInput { Status = status, PageIndex = page, PageSize = size };

        new GetCoursePaymentHistoryUseCaseValidator().Validate(input).IsValid.Should().Be(valid);
    }
}
