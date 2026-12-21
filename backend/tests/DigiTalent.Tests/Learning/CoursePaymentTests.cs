using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.IndividualCommerce;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CancelCoursePayment;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CreateCoursePayment;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.GetCoursePayment;
using DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.HandlePayOSWebhook;
using DigiTalent.Application.UseCases.Learning.Courses.PurchaseCourse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.IndividualCommerce;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Learning;

/// <summary>
/// Mua khóa học qua payOS (spec docs/specs/2026-12-07-payos-course-checkout.md): bấm mua chỉ tạo giao dịch chờ;
/// khóa mở khi payOS xác nhận đã nhận đủ tiền (webhook có chữ ký đúng, hoặc hỏi payOS), và chỉ mở một lần.
/// </summary>
public class CoursePaymentTests : IDisposable
{
    private const string ChecksumKey = "course-payment-test-checksum";

    private readonly AppDbContext _context;
    private readonly Guid _orgId = Guid.NewGuid();
    private readonly Guid _userId = Guid.NewGuid();
    private readonly Guid _dataId = Guid.NewGuid();
    private readonly Mock<ICurrentUser> _currentUser = new();
    private readonly Mock<IPayOSService> _gateway = new();
    private readonly Mock<IAuditService> _audit = new();
    private readonly CoursePaymentOptions _options = new();

    public CoursePaymentTests()
    {
        _context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        _currentUser.Setup(c => c.GetRequiredOrganizationId()).Returns(_orgId);
        _currentUser.Setup(c => c.OrganizationId).Returns(_orgId);
        _currentUser.Setup(c => c.UserId).Returns(_userId);
        _gateway.Setup(g => g.IsConfigured).Returns(true);
        _gateway.Setup(g => g.CreatePaymentLinkAsync(It.IsAny<PayOSPaymentRequest>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((PayOSPaymentRequest r, CancellationToken _) =>
                new PayOSPaymentLink($"https://pay.payos.vn/web/{r.OrderCode}", $"000201QR{r.OrderCode}", $"pl{r.OrderCode}", "970422", "0123456789", "DIGITALENT"));

        _context.CompetencyCategories.Add(new CompetencyCategory { Id = _dataId, OrganizationId = _orgId, Code = "TT02_D1", Name = "Khai thác dữ liệu", SortOrder = 1 });
        var competency = new DigiTalent.Domain.Entities.Competency { Id = Guid.NewGuid(), CategoryId = _dataId, Code = "TT02-1.1", Name = "Năng lực 1.1" };
        _context.Competencies.Add(competency);
        foreach (var (level, suffix) in new[] { (1, "F"), (2, "I"), (3, "A") })
        {
            var code = $"M1-{suffix}";
            var course = new Course { OrganizationId = _orgId, Code = code, VersionNo = 1, Title = $"Khóa {code}", Status = Statuses.Course.Published, CreatedByUserId = _userId };
            _context.Courses.Add(course);
            _context.CourseCompetencies.Add(new CourseCompetency { CourseId = course.Id, CompetencyId = competency.Id, TargetLevel = (short)level, CoverageType = "PRIMARY" });
            _context.PlatformCourses.Add(new PlatformCourse { Code = code, Level = (short)level, Title = $"Khóa {code}", SalesStatus = Statuses.PlatformCourseSales.Open });
        }
        _context.SaveChanges();
    }

    public void Dispose() => _context.Dispose();

    private Guid CourseId(string code) => _context.Courses.Single(c => c.Code == code).Id;

    private CreateCoursePaymentUseCase Create(IPayOSService? gateway = null) => new(_context, _currentUser.Object, gateway ?? _gateway.Object,
        Mock.Of<IAppUrlResolver>(u => u.GetFrontendBaseUrl() == "https://app.test"), _audit.Object, Options.Create(_options),
        TimeProvider.System, NullLogger<CreateCoursePaymentUseCase>.Instance);

    private GetCoursePaymentUseCase Get() => new(_context, _currentUser.Object, _gateway.Object, TimeProvider.System,
        NullLogger<GetCoursePaymentUseCase>.Instance);

    private CancelCoursePaymentUseCase Cancel() => new(_context, _currentUser.Object, _gateway.Object, _audit.Object, TimeProvider.System,
        NullLogger<CancelCoursePaymentUseCase>.Instance);

    /// <summary>The real payOS client (signatures only): its HTTP calls are never made in these tests.</summary>
    private static PayOSService RealPayOS() => new(new HttpClient(), Options.Create(new IndividualCommerceOptions
    {
        PayOS = new PayOSOptions { ClientId = "client", ApiKey = "key", ChecksumKey = ChecksumKey, ApiUrl = "https://payos.stub.test" },
    }), NullLogger<PayOSService>.Instance);

    private HandlePayOSWebhookUseCase Webhook() => new(_context, RealPayOS(), null!, TimeProvider.System,
        NullLogger<HandlePayOSWebhookUseCase>.Instance);

    private void PayOSSays(long orderCode, string status, long amountPaid) =>
        _gateway.Setup(g => g.GetPaymentLinkAsync(orderCode, It.IsAny<CancellationToken>()))
            .ReturnsAsync(new PayOSPaymentInfo(status, amountPaid, amountPaid, "FT26341", null));

    private Task<CoursePaymentDto> BuyAdvancedAsync() =>
        Create().ExecuteAsync(new CreateCoursePaymentUseCaseInput { CourseIds = { CourseId("M1-A") }, BuyerName = "Nguyễn An", Note = "HD-1" });

    [Fact]
    public async Task Create_RefusesACoursePausedForSale_AndAnAdvancedCourseThatWouldBringOne()
    {
        var intermediate = _context.PlatformCourses.Single(c => c.Code == "M1-I");
        intermediate.PublishedAt = DateTimeOffset.UtcNow;
        intermediate.SalesStatus = Statuses.PlatformCourseSales.Paused;
        _context.SaveChanges();

        var alone = () => Create().ExecuteAsync(new CreateCoursePaymentUseCaseInput { CourseIds = { CourseId("M1-I") }, BuyerName = "Nguyễn An" });
        (await alone.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("COURSE_SALES_PAUSED");
        var bundled = BuyAdvancedAsync;
        (await bundled.Should().ThrowAsync<BadRequestException>()).Which.Message.Should().Contain("cần mua kèm");

        _context.CoursePayments.Should().BeEmpty();
        _gateway.Verify(g => g.CreatePaymentLinkAsync(It.IsAny<PayOSPaymentRequest>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task Create_WithPayOS_WaitsForTheMoneyAndOpensNothing()
    {
        var payment = await BuyAdvancedAsync();

        payment.Status.Should().Be(Statuses.CoursePayment.Pending);
        payment.Provider.Should().Be(Statuses.CoursePaymentProvider.PayOS);
        payment.Lines.Select(l => (l.Code, l.BoughtWith)).Should().Equal(("M1-I", "M1-A"), ("M1-A", null));
        payment.Amount.Should().Be(PlatformCatalog.DefaultPrice(2) + PlatformCatalog.DefaultPrice(3));
        payment.CheckoutUrl.Should().Be($"https://pay.payos.vn/web/{payment.OrderCode}");
        payment.QrCode.Should().NotBeNullOrEmpty();
        payment.Description.Length.Should().BeLessThanOrEqualTo(9, "banks not linked to payOS keep 9 characters");
        (await _context.CourseOrders.CountAsync()).Should().Be(0, "nothing opens before payOS confirms the money");
        _gateway.Verify(g => g.CreatePaymentLinkAsync(It.Is<PayOSPaymentRequest>(r =>
            r.Amount == payment.Amount && r.OrderCode == payment.OrderCode && r.Items.Count == 2
            && r.ReturnUrl == $"https://app.test/enterprise/courses/checkout?payment={payment.Id}"
            && r.CancelUrl.EndsWith("&cancelled=1") && r.BuyerName == "Nguyễn An"), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Get_WhenPayOSSaysPaid_OpensTheCoursesOnce()
    {
        var created = await BuyAdvancedAsync();
        PayOSSays(created.OrderCode, PayOSLinkStatus.Paid, created.Amount);

        var paid = await Get().ExecuteAsync(new GetCoursePaymentUseCaseInput { Id = created.Id });
        await Get().ExecuteAsync(new GetCoursePaymentUseCaseInput { Id = created.Id });

        paid.Status.Should().Be(Statuses.CoursePayment.Paid);
        paid.PaidAmount.Should().Be(created.Amount);
        paid.QrCode.Should().BeNull("a paid payment shows no code to pay again");
        var orders = await (from order in _context.CourseOrders
                            join course in _context.PlatformCourses on order.CourseId equals course.Id
                            select new { course.Code, order.PaymentId, order.Reason }).ToListAsync();
        orders.Should().BeEquivalentTo(new[]
        {
            new { Code = "M1-I", PaymentId = (Guid?)created.Id, Reason = "HD-1 (mua kèm khóa Nâng cao M1-A)" },
            new { Code = "M1-A", PaymentId = (Guid?)created.Id, Reason = "HD-1" },
        });
        (await _context.CapabilityCeilings.SingleAsync(c => c.CompetencyCategoryId == _dataId)).CeilingLevel.Should().Be(3);
        (await _context.Notifications.CountAsync(n => n.Type == CoursePurchaseFulfilment.PaidNotificationType && n.RecipientUserId == _userId))
            .Should().Be(1);
    }

    [Fact]
    public async Task Webhook_SignedByPayOS_OpensTheCourses_AndARetryChangesNothing()
    {
        var created = await BuyAdvancedAsync();
        var body = WebhookBody(created.OrderCode, created.Amount);

        var first = await Webhook().ExecuteAsync(new HandlePayOSWebhookUseCaseInput { RawBody = body });
        _context.ChangeTracker.Clear();
        var retry = await Webhook().ExecuteAsync(new HandlePayOSWebhookUseCaseInput { RawBody = body });

        first.Accepted.Should().BeTrue();
        retry.Accepted.Should().BeTrue();
        var payment = await _context.CoursePayments.AsNoTracking().SingleAsync();
        payment.Status.Should().Be(Statuses.CoursePayment.Paid);
        payment.ProviderReference.Should().Be("FT26341");
        payment.PaidAt.Should().Be(new DateTimeOffset(2026, 12, 7, 3, 15, 0, TimeSpan.Zero), "payOS writes the bank time in Vietnam time");
        (await _context.CourseOrders.CountAsync()).Should().Be(2);
        (await _context.PaymentEvents.CountAsync(e => e.OrderCode == created.OrderCode && e.ProcessingStatus == "PROCESSED")).Should().Be(1);
    }

    [Fact]
    public async Task Webhook_WithAWrongSignature_IsRefusedAndOpensNothing()
    {
        var created = await BuyAdvancedAsync();
        var body = JsonNode.Parse(WebhookBody(created.OrderCode, created.Amount))!.AsObject();
        body["data"]!["amount"] = created.Amount * 2;

        var result = await Webhook().ExecuteAsync(new HandlePayOSWebhookUseCaseInput { RawBody = body.ToJsonString() });

        result.Accepted.Should().BeFalse();
        (await _context.CoursePayments.SingleAsync()).Status.Should().Be(Statuses.CoursePayment.Pending);
        (await _context.CourseOrders.CountAsync()).Should().Be(0);
    }

    [Fact]
    public async Task Webhook_WithLessMoney_KeepsThePaymentWaiting()
    {
        var created = await BuyAdvancedAsync();

        var result = await Webhook().ExecuteAsync(new HandlePayOSWebhookUseCaseInput { RawBody = WebhookBody(created.OrderCode, created.Amount - 1000) });

        result.Accepted.Should().BeTrue();
        (await _context.CoursePayments.SingleAsync()).Status.Should().Be(Statuses.CoursePayment.Pending);
        (await _context.CourseOrders.CountAsync()).Should().Be(0);
        (await _context.PaymentEvents.SingleAsync()).ProcessingStatus.Should().Be("UNDERPAID");
    }

    [Fact]
    public async Task Webhook_PaidAfterTheBuyerCancelled_StillOpensTheCourses()
    {
        var created = await BuyAdvancedAsync();
        PayOSSays(created.OrderCode, PayOSLinkStatus.Pending, 0);
        await Cancel().ExecuteAsync(new CancelCoursePaymentUseCaseInput { Id = created.Id });
        _context.ChangeTracker.Clear();

        await Webhook().ExecuteAsync(new HandlePayOSWebhookUseCaseInput { RawBody = WebhookBody(created.OrderCode, created.Amount) });

        (await _context.CoursePayments.SingleAsync()).Status.Should().Be(Statuses.CoursePayment.Paid, "the money was received");
        (await _context.CourseOrders.CountAsync()).Should().Be(2);
    }

    [Fact]
    public async Task Cancel_WhenPayOSAlreadyReceivedTheMoney_OpensInsteadOfCancelling()
    {
        var created = await BuyAdvancedAsync();
        PayOSSays(created.OrderCode, PayOSLinkStatus.Paid, created.Amount);

        var result = await Cancel().ExecuteAsync(new CancelCoursePaymentUseCaseInput { Id = created.Id });

        result.Status.Should().Be(Statuses.CoursePayment.Paid);
        _gateway.Verify(g => g.CancelPaymentLinkAsync(It.IsAny<long>(), It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
        (await _context.CourseOrders.CountAsync()).Should().Be(2);
    }

    [Fact]
    public async Task Cancel_WhileWaiting_CancelsThePayOSLinkToo()
    {
        var created = await BuyAdvancedAsync();
        PayOSSays(created.OrderCode, PayOSLinkStatus.Pending, 0);

        var result = await Cancel().ExecuteAsync(new CancelCoursePaymentUseCaseInput { Id = created.Id, Reason = "Đổi giỏ" });

        result.Status.Should().Be(Statuses.CoursePayment.Cancelled);
        result.CancelReason.Should().Be("Đổi giỏ");
        _gateway.Verify(g => g.CancelPaymentLinkAsync(created.OrderCode, "Đổi giỏ", It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Create_ReplacesTheOrganizationsPaymentStillWaiting()
    {
        var older = await BuyAdvancedAsync();
        PayOSSays(older.OrderCode, PayOSLinkStatus.Pending, 0);

        var newer = await Create().ExecuteAsync(new CreateCoursePaymentUseCaseInput { CourseIds = { CourseId("M1-I") } });

        newer.Status.Should().Be(Statuses.CoursePayment.Pending);
        (await _context.CoursePayments.SingleAsync(p => p.Id == older.Id)).Status.Should().Be(Statuses.CoursePayment.Cancelled);
        _gateway.Verify(g => g.CancelPaymentLinkAsync(older.OrderCode, CreateCoursePaymentUseCase.ReplacedReason, It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task Create_WhenPayOSFails_KeepsAFailedPaymentAndTellsTheBuyer()
    {
        _gateway.Setup(g => g.CreatePaymentLinkAsync(It.IsAny<PayOSPaymentRequest>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new PayOSException("payOS: Đơn thanh toán đã tồn tại", "231"));

        var action = () => BuyAdvancedAsync();

        (await action.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("PAYMENT_GATEWAY_ERROR");
        var payment = await _context.CoursePayments.SingleAsync();
        payment.Status.Should().Be(Statuses.CoursePayment.Failed);
        payment.FailureCode.Should().Be("PAYOS_231");
        (await _context.CourseOrders.CountAsync()).Should().Be(0);
    }

    [Fact]
    public async Task Create_WithoutPayOSKeys_IsRefused_UnlessTheSettingsAllowIt()
    {
        var noGateway = Mock.Of<IPayOSService>(g => g.IsConfigured == false);
        var refused = () => Create(noGateway).ExecuteAsync(new CreateCoursePaymentUseCaseInput { CourseIds = { CourseId("M1-I") } });
        (await refused.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("PAYMENT_NOT_CONFIGURED");
        (await _context.CourseOrders.CountAsync()).Should().Be(0);

        _options.AllowWithoutGateway = true;
        var demo = await Create(noGateway).ExecuteAsync(new CreateCoursePaymentUseCaseInput { CourseIds = { CourseId("M1-I") } });

        demo.Status.Should().Be(Statuses.CoursePayment.Paid);
        demo.Provider.Should().Be(Statuses.CoursePaymentProvider.None);
        (await _context.CourseOrders.SingleAsync()).PaymentId.Should().Be(demo.Id);
    }

    [Fact]
    public async Task Create_RefusesBasicAndOwnedCourses()
    {
        var basic = () => Create().ExecuteAsync(new CreateCoursePaymentUseCaseInput { CourseIds = { CourseId("M1-F") } });
        (await basic.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("BASIC_COURSE_IS_FREE");

        _context.CourseOrders.Add(new CourseOrder { OrganizationId = _orgId, CourseId = _context.PlatformCourses.Single(c => c.Code == "M1-I").Id, Amount = 1 });
        await _context.SaveChangesAsync();
        var owned = () => Create().ExecuteAsync(new CreateCoursePaymentUseCaseInput { CourseIds = { CourseId("M1-I") } });
        await owned.Should().ThrowAsync<ConflictException>();

        var advanced = await BuyAdvancedAsync();
        advanced.Lines.Select(l => l.Code).Should().Equal("M1-A");
    }

    [Fact]
    public async Task DirectPurchase_IsRefusedWhenPayOSIsConfigured()
    {
        var action = () => new PurchaseCourseUseCase(_context, _currentUser.Object, _gateway.Object)
            .ExecuteAsync(new PurchaseCourseInput { CourseId = CourseId("M1-I") });

        (await action.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("PAYMENT_REQUIRED");
        (await _context.CourseOrders.CountAsync()).Should().Be(0);
    }

    [Fact]
    public void SignedDataString_FollowsPayOSRules()
    {
        using var document = JsonDocument.Parse("""
            {"orderCode":123,"amount":3000,"description":"VQRIO123","reference":"TF230204212323","counterAccountName":null,
             "virtualAccountName":"","success":true,"note":"null","items":[{"quantity":1,"name":"A"}]}
            """);

        PayOSService.SignedDataString(document.RootElement).Should().Be(
            "amount=3000&counterAccountName=&description=VQRIO123&items=[{\"name\":\"A\",\"quantity\":1}]&note=&orderCode=123"
            + "&reference=TF230204212323&success=true&virtualAccountName=");
    }

    /// <summary>A webhook body as payOS posts it, signed independently of the code under test.</summary>
    private static string WebhookBody(long orderCode, long amount)
    {
        var fields = new SortedDictionary<string, string?>(StringComparer.Ordinal)
        {
            ["orderCode"] = orderCode.ToString(),
            ["amount"] = amount.ToString(),
            ["description"] = "DTK123456",
            ["accountNumber"] = "0123456789",
            ["reference"] = "FT26341",
            ["transactionDateTime"] = "2026-12-07 10:15:00",
            ["currency"] = "VND",
            ["paymentLinkId"] = $"pl{orderCode}",
            ["code"] = "00",
            ["desc"] = "success",
            ["counterAccountBankId"] = "",
            ["counterAccountBankName"] = "",
            ["counterAccountName"] = null,
            ["counterAccountNumber"] = null,
            ["virtualAccountName"] = "",
            ["virtualAccountNumber"] = "",
        };
        var signed = string.Join("&", fields.Select(f => $"{f.Key}={f.Value ?? ""}"));
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(ChecksumKey));
        var signature = Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes(signed))).ToLowerInvariant();

        var data = new JsonObject();
        foreach (var (key, value) in fields)
        {
            data[key] = key is "orderCode" or "amount" ? JsonValue.Create(long.Parse(value!)) : value == null ? null : JsonValue.Create(value);
        }
        return new JsonObject { ["code"] = "00", ["desc"] = "success", ["success"] = true, ["data"] = data, ["signature"] = signature }.ToJsonString();
    }
}
