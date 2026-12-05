using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.IndividualCommerce;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.IndividualCommerce;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using Xunit;

namespace DigiTalent.Tests.IndividualCommerce;

/// <summary>
/// Rules of the individual sign-up, purchase and PayOS webhook (IT-11 / IT-12) that the happy-path flow in
/// <see cref="IndividualCommerceServiceTests"/> does not reach. PayOS and e-mail are test doubles.
/// </summary>
[Trait("Category", "Unit")]
public sealed class IndividualCommerceRulesTests
{
    private const string Password = "Password123!";

    [Theory]
    [InlineData(" ", "a@example.com", Password, true, "TRIAL", "REQUIRED")]
    [InlineData("An", "not-an-email", Password, true, "TRIAL", "INVALID_EMAIL")]
    [InlineData("An", "a@example.com", "short", true, "TRIAL", "PASSWORD_TOO_SHORT")]
    [InlineData("An", "a@example.com", Password, false, "TRIAL", "TERMS_REQUIRED")]
    [InlineData("An", "a@example.com", Password, true, "GIFT", "INVALID_INTENT")]
    [InlineData("An", "a@example.com", Password, true, "PURCHASE", "PLAN_REQUIRED")]
    public async Task StartRegistrationAsync_InvalidRequest_ThrowsBadRequestWithItsCode(
        string name, string email, string password, bool acceptTerms, string intent, string code)
    {
        // Arrange
        using var fixture = new Fixture();

        // Act
        var act = () => fixture.Service.StartRegistrationAsync(new StartIndividualRegistrationRequest(name, email, password, acceptTerms, intent, null, null, null, null));

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == code);
    }

    [Fact]
    public async Task StartRegistrationAsync_UnknownPlan_ThrowsInvalidPlan()
    {
        // Arrange
        using var fixture = new Fixture();
        var request = new StartIndividualRegistrationRequest("An", "a@example.com", Password, true, "PURCHASE", null, null, null, new PlanSelectionDto("IND_GOLD", "MONTH"));

        // Act
        var act = () => fixture.Service.StartRegistrationAsync(request);

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "INVALID_PLAN");
    }

    [Fact]
    public async Task StartRegistrationAsync_SameEmailAgain_CancelsTheEarlierPendingRegistration()
    {
        // Arrange
        using var fixture = new Fixture();
        var first = await fixture.StartAsync("again@example.com");

        // Act
        var second = await fixture.StartAsync("AGAIN@example.com");

        // Assert
        var rows = await fixture.Db.IndividualRegistrations.ToListAsync();
        rows.Single(r => r.Id == first.RegistrationId).State.Should().Be(IndividualRegistrationStates.Cancelled);
        rows.Single(r => r.Id == second.RegistrationId).State.Should().Be(IndividualRegistrationStates.Pending);
    }

    [Fact]
    public async Task VerifyRegistrationAsync_PurchaseIntent_CreatesAFreeAccountAndADraftThenOpensCheckout()
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("buyer@example.com", "PURCHASE", new PlanSelectionDto("IND_PLUS", "YEAR"));

        // Act
        var verified = await fixture.Service.VerifyRegistrationAsync(start.RegistrationId,
            new VerifyIndividualRegistrationRequest(start.RegistrationAccessToken, fixture.Email.LastOtp, null));

        // Assert
        verified.User.Subscription!.PlanCode.Should().Be("IND_FREE");
        verified.User.OnboardingStatus.Should().Be("payment");
        verified.PurchaseDraft!.Amount.Should().Be(1_190_000);
        verified.NextPath.Should().Be($"/checkout?draft={verified.PurchaseDraft.Id}");
        (await fixture.Db.UserSubscriptions.AnyAsync()).Should().BeFalse();
    }

    [Fact]
    public async Task VerifyRegistrationAsync_MagicLink_VerifiesWithoutTheCode()
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("magic@example.com");

        // Act
        var verified = await fixture.Service.VerifyRegistrationAsync(start.RegistrationId,
            new VerifyIndividualRegistrationRequest(null, null, null, Token: fixture.Email.LastMagicToken));

        // Assert
        verified.User.Email.Should().Be("magic@example.com");
        (await fixture.Db.IndividualEmailVerificationChallenges.SingleAsync()).ConsumedAt.Should().NotBeNull();
    }

    [Fact]
    public async Task VerifyRegistrationAsync_UnknownMagicLink_ThrowsInvalidToken()
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("magic@example.com");

        // Act
        var act = () => fixture.Service.VerifyRegistrationAsync(start.RegistrationId, new VerifyIndividualRegistrationRequest(null, null, "forged-token"));

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "INVALID_TOKEN");
    }

    [Fact]
    public async Task VerifyRegistrationAsync_UnknownRegistration_ThrowsNotFound()
    {
        // Arrange
        using var fixture = new Fixture();

        // Act
        var act = () => fixture.Service.VerifyRegistrationAsync(Guid.NewGuid(), new VerifyIndividualRegistrationRequest("t", "123456", null));

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task VerifyRegistrationAsync_AlreadyVerified_ThrowsConflict()
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("twice@example.com");
        var request = new VerifyIndividualRegistrationRequest(start.RegistrationAccessToken, fixture.Email.LastOtp, null);
        await fixture.Service.VerifyRegistrationAsync(start.RegistrationId, request);

        // Act
        var act = () => fixture.Service.VerifyRegistrationAsync(start.RegistrationId, request);

        // Assert
        await act.Should().ThrowAsync<ConflictException>();
    }

    [Fact]
    public async Task VerifyRegistrationAsync_ExpiredRegistration_ThrowsBadRequest()
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("late@example.com");
        (await fixture.Db.IndividualRegistrations.SingleAsync()).ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(-1);
        await fixture.Db.SaveChangesAsync();

        // Act
        var act = () => fixture.Service.VerifyRegistrationAsync(start.RegistrationId, new VerifyIndividualRegistrationRequest(start.RegistrationAccessToken, fixture.Email.LastOtp, null));

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
    }

    [Theory]
    [InlineData(null, "123456", "TOKEN_REQUIRED")]
    [InlineData("wrong-session", "123456", "INVALID_SESSION")]
    [InlineData("<session>", " ", "OTP_REQUIRED")]
    public async Task VerifyRegistrationAsync_MissingOrWrongSessionOrCode_ThrowsBadRequestWithItsCode(string? session, string otp, string code)
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("session@example.com");
        var token = session == "<session>" ? start.RegistrationAccessToken : session;

        // Act
        var act = () => fixture.Service.VerifyRegistrationAsync(start.RegistrationId, new VerifyIndividualRegistrationRequest(token, otp, null));

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == code);
    }

    [Fact]
    public async Task VerifyRegistrationAsync_AfterTheMaximumWrongCodes_ThrowsMaxAttemptsExceeded()
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("guess@example.com");
        (await fixture.Db.IndividualEmailVerificationChallenges.SingleAsync()).AttemptCount = 5;
        await fixture.Db.SaveChangesAsync();

        // Act
        var act = () => fixture.Service.VerifyRegistrationAsync(start.RegistrationId, new VerifyIndividualRegistrationRequest(start.RegistrationAccessToken, fixture.Email.LastOtp, null));

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "MAX_ATTEMPTS_EXCEEDED");
    }

    [Fact]
    public async Task VerifyRegistrationAsync_ExpiredCode_ThrowsOtpExpired()
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("slow@example.com");
        (await fixture.Db.IndividualEmailVerificationChallenges.SingleAsync()).ExpiresAt = DateTimeOffset.UtcNow.AddSeconds(-1);
        await fixture.Db.SaveChangesAsync();

        // Act
        var act = () => fixture.Service.VerifyRegistrationAsync(start.RegistrationId, new VerifyIndividualRegistrationRequest(start.RegistrationAccessToken, fixture.Email.LastOtp, null));

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "OTP_EXPIRED");
    }

    [Fact]
    public async Task ResendVerificationAsync_AfterTheCooldown_InvalidatesTheOldCodeAndSendsANewOne()
    {
        // Arrange
        using var fixture = new Fixture(resendCooldownSeconds: 0);
        var start = await fixture.StartAsync("resend@example.com");

        // Act
        var resent = await fixture.Service.ResendVerificationAsync(start.RegistrationId, new ResendIndividualVerificationRequest(start.RegistrationAccessToken));

        // Assert
        resent.MaskedEmail.Should().Be(start.MaskedEmail);
        fixture.Email.Verifications.Should().HaveCount(2);
        var challenges = await fixture.Db.IndividualEmailVerificationChallenges.ToListAsync();
        challenges.Should().HaveCount(2).And.ContainSingle(c => c.InvalidatedAt != null);
    }

    [Fact]
    public async Task ResendVerificationAsync_WithinTheCooldown_ThrowsBadRequest()
    {
        // Arrange
        using var fixture = new Fixture(resendCooldownSeconds: 600);
        var start = await fixture.StartAsync("hurry@example.com");

        // Act
        var act = () => fixture.Service.ResendVerificationAsync(start.RegistrationId, new ResendIndividualVerificationRequest(start.RegistrationAccessToken));

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
        fixture.Email.Verifications.Should().ContainSingle();
    }

    [Fact]
    public async Task ResendVerificationAsync_WrongSessionToken_ThrowsNotFound()
    {
        // Arrange
        using var fixture = new Fixture(resendCooldownSeconds: 0);
        var start = await fixture.StartAsync("stranger@example.com");

        // Act
        var act = () => fixture.Service.ResendVerificationAsync(start.RegistrationId, new ResendIndividualVerificationRequest("someone-else"));

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task GetRegistrationStatusAsync_ValidSession_ReturnsTheMaskedEmailAndState()
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("status@example.com");

        // Act
        var status = await fixture.Service.GetRegistrationStatusAsync(start.RegistrationId, start.RegistrationAccessToken);

        // Assert
        status.State.Should().Be("pending");
        status.MaskedEmail.Should().Be(start.MaskedEmail).And.NotContain("status@");
    }

    [Fact]
    public async Task GetRegistrationStatusAsync_WrongSession_ThrowsNotFound()
    {
        // Arrange
        using var fixture = new Fixture();
        var start = await fixture.StartAsync("status@example.com");

        // Act
        var act = () => fixture.Service.GetRegistrationStatusAsync(start.RegistrationId, "guess");

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task CreatePurchaseDraftAsync_UnknownCycle_ThrowsBadRequest()
    {
        // Arrange
        using var fixture = new Fixture();

        // Act
        var act = () => fixture.Service.CreatePurchaseDraftAsync(Guid.NewGuid(), new CreatePurchaseDraftRequest("IND_PLUS", "WEEK"));

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task CreatePurchaseDraftAsync_SecondDraft_CancelsThePreviousDraft()
    {
        // Arrange
        using var fixture = new Fixture();
        var userId = Guid.NewGuid();
        var first = await fixture.Service.CreatePurchaseDraftAsync(userId, new CreatePurchaseDraftRequest("IND_PLUS", "MONTH"));

        // Act
        var second = await fixture.Service.CreatePurchaseDraftAsync(userId, new CreatePurchaseDraftRequest("IND_PRO", "YEAR"));

        // Assert
        (await fixture.Db.PurchaseDrafts.SingleAsync(d => d.Id == first.Id)).Status.Should().Be(PurchaseDraftStatuses.Cancelled);
        (await fixture.Service.GetActivePurchaseDraftAsync(userId))!.Id.Should().Be(second.Id);
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task GetPurchaseDraftAsync_DraftOfAnotherUser_ThrowsNotFound()
    {
        // Arrange
        using var fixture = new Fixture();
        var draft = await fixture.Service.CreatePurchaseDraftAsync(Guid.NewGuid(), new CreatePurchaseDraftRequest("IND_PLUS", "MONTH"));

        // Act
        var act = () => fixture.Service.GetPurchaseDraftAsync(Guid.NewGuid(), draft.Id);

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task GetPurchaseDraftAsync_OwnDraft_ReturnsItsPrice()
    {
        // Arrange
        using var fixture = new Fixture();
        var userId = Guid.NewGuid();
        var draft = await fixture.Service.CreatePurchaseDraftAsync(userId, new CreatePurchaseDraftRequest("IND_PRO", "MONTH"));

        // Act
        var read = await fixture.Service.GetPurchaseDraftAsync(userId, draft.Id);

        // Assert
        read.Amount.Should().Be(299_000);
        read.Status.Should().Be(PurchaseDraftStatuses.Draft);
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task CreateOrderAsync_DraftOfAnotherUser_ThrowsNotFound()
    {
        // Arrange
        using var fixture = new Fixture();
        var draft = await fixture.Service.CreatePurchaseDraftAsync(Guid.NewGuid(), new CreatePurchaseDraftRequest("IND_PLUS", "MONTH"));

        // Act
        var act = () => fixture.Service.CreateOrderAsync(Guid.NewGuid(), new CreateIndividualOrderRequest(draft.Id));

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
        fixture.PayOS.Verify(p => p.CreatePaymentLinkAsync(It.IsAny<long>(), It.IsAny<long>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), default), Times.Never);
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task CreateOrderAsync_ExpiredDraft_ThrowsBadRequestWithoutAPaymentLink()
    {
        // Arrange
        using var fixture = new Fixture();
        var userId = Guid.NewGuid();
        var draft = await fixture.Service.CreatePurchaseDraftAsync(userId, new CreatePurchaseDraftRequest("IND_PLUS", "MONTH"));
        (await fixture.Db.PurchaseDrafts.SingleAsync()).ExpiresAt = DateTimeOffset.UtcNow.AddMinutes(-1);
        await fixture.Db.SaveChangesAsync();

        // Act
        var act = () => fixture.Service.CreateOrderAsync(userId, new CreateIndividualOrderRequest(draft.Id));

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
        fixture.PayOS.Verify(p => p.CreatePaymentLinkAsync(It.IsAny<long>(), It.IsAny<long>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), default), Times.Never);
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task CreateOrderAsync_CancelledDraft_ThrowsBadRequest()
    {
        // Arrange
        using var fixture = new Fixture();
        var userId = Guid.NewGuid();
        var first = await fixture.Service.CreatePurchaseDraftAsync(userId, new CreatePurchaseDraftRequest("IND_PLUS", "MONTH"));
        await fixture.Service.CreatePurchaseDraftAsync(userId, new CreatePurchaseDraftRequest("IND_PLUS", "YEAR"));

        // Act
        var act = () => fixture.Service.CreateOrderAsync(userId, new CreateIndividualOrderRequest(first.Id));

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task GetOrderAsync_OwnOrder_ReturnsThePaymentDetails()
    {
        // Arrange
        using var fixture = new Fixture();
        var (userId, order) = await fixture.PendingOrderAsync();

        // Act
        var read = await fixture.Service.GetOrderAsync(userId, order.Id);

        // Assert
        read.Status.Should().Be(OrderStatuses.Pending);
        read.PlanCode.Should().Be("IND_PLUS");
        read.Payment.CheckoutUrl.Should().Be($"https://pay.example.test/{order.OrderCode}");
        read.Payment.TransferContent.Should().Be(order.Code);
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task GetOrderAsync_OrderOfAnotherUser_ThrowsNotFound()
    {
        // Arrange
        using var fixture = new Fixture();
        var (_, order) = await fixture.PendingOrderAsync();

        // Act
        var act = () => fixture.Service.GetOrderAsync(Guid.NewGuid(), order.Id);

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task GetActiveOrderAsync_PendingOrder_ReturnsIt_AndNothingForAnotherUser()
    {
        // Arrange
        using var fixture = new Fixture();
        var (userId, order) = await fixture.PendingOrderAsync();

        // Act
        var own = await fixture.Service.GetActiveOrderAsync(userId);
        var other = await fixture.Service.GetActiveOrderAsync(Guid.NewGuid());

        // Assert
        own!.Id.Should().Be(order.Id);
        other.Should().BeNull();
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task GetActivePurchaseDraftAsync_NoDraft_ReturnsNull()
    {
        // Arrange
        using var fixture = new Fixture();

        // Act
        var draft = await fixture.Service.GetActivePurchaseDraftAsync(Guid.NewGuid());

        // Assert
        draft.Should().BeNull();
    }

    [Fact]
    [Trait("Case", "IT-12")]
    public async Task HandlePayOSWebhookAsync_InvalidSignature_ReturnsFalseAndLeavesTheOrderPending()
    {
        // Arrange
        using var fixture = new Fixture();
        var (userId, order) = await fixture.PendingOrderAsync();
        fixture.PayOS.Setup(p => p.VerifyWebhookSignature(It.IsAny<string>(), It.IsAny<string>())).Returns(false);

        // Act
        var accepted = await fixture.Service.HandlePayOSWebhookAsync(Webhook(order.OrderCode, order.Amount, "forged"), "{}");

        // Assert
        accepted.Should().BeFalse();
        (await fixture.Db.Orders.SingleAsync()).Status.Should().Be(OrderStatuses.Pending);
        (await fixture.Db.UserSubscriptions.AnyAsync(s => s.UserId == userId)).Should().BeFalse();
        (await fixture.Db.PaymentEvents.AnyAsync()).Should().BeFalse();
    }

    [Fact]
    [Trait("Case", "IT-12")]
    public async Task HandlePayOSWebhookAsync_AmountDiffersFromTheOrder_ReturnsFalseAndActivatesNothing()
    {
        // Arrange
        using var fixture = new Fixture();
        var (userId, order) = await fixture.PendingOrderAsync();
        fixture.SignatureIsValid();

        // Act
        var accepted = await fixture.Service.HandlePayOSWebhookAsync(Webhook(order.OrderCode, order.Amount - 1000), "{}");

        // Assert
        accepted.Should().BeFalse();
        (await fixture.Db.Orders.SingleAsync()).Status.Should().Be(OrderStatuses.Pending);
        (await fixture.Db.UserSubscriptions.AnyAsync(s => s.UserId == userId)).Should().BeFalse();
    }

    [Fact]
    [Trait("Case", "IT-12")]
    public async Task HandlePayOSWebhookAsync_UnknownOrderCode_AcknowledgesWithoutChanges()
    {
        // Arrange
        using var fixture = new Fixture();
        fixture.SignatureIsValid();

        // Act
        var accepted = await fixture.Service.HandlePayOSWebhookAsync(Webhook(987654321, 149_000), "{}");

        // Assert
        accepted.Should().BeTrue();
        (await fixture.Db.PaymentEvents.AnyAsync()).Should().BeFalse();
    }

    [Fact]
    [Trait("Case", "IT-12")]
    public async Task HandlePayOSWebhookAsync_OrderAlreadyPaidWithoutEvent_AcknowledgesWithoutASecondSubscription()
    {
        // Arrange
        using var fixture = new Fixture();
        var (userId, order) = await fixture.PendingOrderAsync();
        (await fixture.Db.Orders.SingleAsync()).Status = OrderStatuses.Paid;
        await fixture.Db.SaveChangesAsync();
        fixture.SignatureIsValid();

        // Act
        var accepted = await fixture.Service.HandlePayOSWebhookAsync(Webhook(order.OrderCode, order.Amount), "{}");

        // Assert
        accepted.Should().BeTrue();
        (await fixture.Db.UserSubscriptions.AnyAsync(s => s.UserId == userId)).Should().BeFalse();
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task HandlePayOSWebhookAsync_ActiveSubscription_ExtendsItByTheBoughtCycle()
    {
        // Arrange
        using var fixture = new Fixture();
        var (userId, order) = await fixture.PendingOrderAsync(cycle: "YEAR");
        var periodEnd = DateTimeOffset.UtcNow.AddDays(10);
        fixture.Db.UserSubscriptions.Add(new UserSubscription
        {
            UserId = userId, PlanCode = "IND_PLUS", Status = UserSubscriptionStatuses.Active, BillingCycle = "MONTH",
            CurrentPeriodStart = DateTimeOffset.UtcNow.AddDays(-20), CurrentPeriodEnd = periodEnd,
        });
        await fixture.Db.SaveChangesAsync();
        fixture.SignatureIsValid();

        // Act
        var accepted = await fixture.Service.HandlePayOSWebhookAsync(Webhook(order.OrderCode, order.Amount), "{\"raw\":true}");

        // Assert
        accepted.Should().BeTrue();
        var subscription = await fixture.Db.UserSubscriptions.SingleAsync(s => s.UserId == userId);
        subscription.CurrentPeriodEnd.Should().Be(periodEnd.AddDays(365));
        subscription.BillingCycle.Should().Be("YEAR");
        (await fixture.Db.PaymentEvents.SingleAsync()).RawPayload.Should().Be("{\"raw\":true}");
    }

    [Fact]
    [Trait("Case", "IT-11")]
    public async Task HandlePayOSWebhookAsync_PaidOrderOfAKnownUser_SendsTheReceipt()
    {
        // Arrange
        using var fixture = new Fixture();
        var (_, order) = await fixture.PendingOrderAsync();
        fixture.SignatureIsValid();

        // Act
        await fixture.Service.HandlePayOSWebhookAsync(Webhook(order.OrderCode, order.Amount), "{}");

        // Assert
        fixture.Email.Receipts.Should().ContainSingle()
            .Which.Should().Be(("payer@example.com", order.OrderCode.ToString(), order.Amount));
    }

    [Fact]
    public async Task GetUserSubscriptionAsync_TrialPastItsEnd_ReportsTrialExpiredWithoutACourseLimit()
    {
        // Arrange
        using var fixture = new Fixture();
        var userId = Guid.NewGuid();
        fixture.Db.UserSubscriptions.Add(new UserSubscription
        {
            UserId = userId, PlanCode = "IND_PLUS", Status = UserSubscriptionStatuses.Trialing, BillingCycle = "TRIAL",
            TrialStartedAt = DateTimeOffset.UtcNow.AddDays(-8), TrialEndsAt = DateTimeOffset.UtcNow.AddDays(-1),
        });
        await fixture.Db.SaveChangesAsync();

        // Act
        var subscription = await fixture.Service.GetUserSubscriptionAsync(userId);

        // Assert
        subscription!.Status.Should().Be("trial_expired");
        subscription.TrialCourseLimit.Should().BeNull();
    }

    [Fact]
    public async Task GetUserSubscriptionAsync_RunningTrial_ReportsTheCourseLimit()
    {
        // Arrange
        using var fixture = new Fixture();
        var userId = Guid.NewGuid();
        fixture.Db.UserSubscriptions.Add(new UserSubscription
        {
            UserId = userId, PlanCode = "IND_PLUS", Status = UserSubscriptionStatuses.Trialing, BillingCycle = "TRIAL",
            TrialStartedAt = DateTimeOffset.UtcNow, TrialEndsAt = DateTimeOffset.UtcNow.AddDays(7),
        });
        await fixture.Db.SaveChangesAsync();

        // Act
        var subscription = await fixture.Service.GetUserSubscriptionAsync(userId);

        // Assert
        subscription!.Status.Should().Be("trialing");
        subscription.TrialCourseLimit.Should().Be(3);
    }

    [Fact]
    public async Task GetUserSubscriptionAsync_NoSubscription_ReturnsNull()
    {
        // Arrange
        using var fixture = new Fixture();

        // Act
        var subscription = await fixture.Service.GetUserSubscriptionAsync(Guid.NewGuid());

        // Assert
        subscription.Should().BeNull();
    }

    private static PayOSWebhookRequest Webhook(long orderCode, long amount, string signature = "valid") => new()
    {
        Code = "00",
        Desc = "success",
        Data = new PayOSWebhookData { OrderCode = orderCode, Amount = amount, PaymentLinkId = $"pl_{orderCode}" },
        Signature = signature,
    };

    private sealed class Fixture : IDisposable
    {
        public AppDbContext Db { get; } = new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        public CapturingEmailSender Email { get; } = new();
        public Mock<IPayOSService> PayOS { get; } = new();
        public IndividualCommerceService Service { get; }

        public Fixture(int resendCooldownSeconds = 60)
        {
            var options = Options.Create(new IndividualCommerceOptions
            {
                Security = new SecurityOptions
                {
                    EmailVerificationPepper = "test-pepper",
                    OtpPepper = "test-otp-pepper",
                    ResendCooldownSeconds = resendCooldownSeconds,
                },
            });
            var hasher = new Mock<IPasswordHasher>();
            hasher.Setup(h => h.Hash(It.IsAny<string>())).Returns("hashed");
            var jwt = new Mock<IJwtTokenService>();
            jwt.Setup(j => j.CreateToken(It.IsAny<User>(), It.IsAny<IEnumerable<string>>(), null, null))
                .Returns(new JwtTokenResult { AccessToken = "jwt", RefreshToken = "refresh", ExpiresAt = DateTimeOffset.UtcNow.AddHours(8) });
            PayOS.Setup(p => p.CreatePaymentLinkAsync(It.IsAny<long>(), It.IsAny<long>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), default))
                .ReturnsAsync((long code, long _, string _, string _, string _, CancellationToken _) =>
                    new PayOSCreatePaymentResult($"https://pay.example.test/{code}", $"qr-{code}", $"pl_{code}"));
            Service = new IndividualCommerceService(Db, hasher.Object, jwt.Object, new OtpHashingService(options), Email,
                new IndividualPlanCatalog(), PayOS.Object,
                Mock.Of<IAppUrlResolver>(r => r.GetFrontendBaseUrl() == "http://localhost:5173"),
                options, NullLogger<IndividualCommerceService>.Instance);
        }

        public Task<StartIndividualRegistrationResponse> StartAsync(string email, string intent = "TRIAL", PlanSelectionDto? plan = null) =>
            Service.StartRegistrationAsync(new StartIndividualRegistrationRequest("Nguyen An", email, Password, true, intent, null, null, null, plan));

        public void SignatureIsValid() =>
            PayOS.Setup(p => p.VerifyWebhookSignature(It.IsAny<string>(), "valid")).Returns(true);

        public async Task<(Guid UserId, IndividualOrderDto Order)> PendingOrderAsync(string cycle = "MONTH")
        {
            // The order's user is a required navigation: PostgreSQL enforces it by FK, InMemory needs the row.
            var userId = Guid.NewGuid();
            Db.Users.Add(new User { Id = userId, Email = "payer@example.com", DisplayName = "Payer", PasswordHash = "hash" });
            await Db.SaveChangesAsync();

            var draft = await Service.CreatePurchaseDraftAsync(userId, new CreatePurchaseDraftRequest("IND_PLUS", cycle));
            return (userId, await Service.CreateOrderAsync(userId, new CreateIndividualOrderRequest(draft.Id)));
        }

        public void Dispose() => Db.Dispose();
    }

    private sealed class CapturingEmailSender : IIndividualEmailSender
    {
        public List<(string Email, string Otp, string Link)> Verifications { get; } = new();
        public List<(string Email, string OrderCode, long Amount)> Receipts { get; } = new();
        public string LastOtp => Verifications[^1].Otp;
        public string LastMagicToken => Verifications[^1].Link.Split("token=")[1];

        public Task SendVerificationEmailAsync(string email, string name, string otp, string link, CancellationToken ct = default)
        {
            Verifications.Add((email, otp, link));
            return Task.CompletedTask;
        }

        public Task SendReceiptEmailAsync(string email, string name, string orderCode, long amount, string plan, CancellationToken ct = default)
        {
            Receipts.Add((email, orderCode, amount));
            return Task.CompletedTask;
        }

        public Task SendPasswordResetEmailAsync(string email, string name, string resetLink, CancellationToken ct = default) =>
            Task.CompletedTask;
    }
}
