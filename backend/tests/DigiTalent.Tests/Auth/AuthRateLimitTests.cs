using System.Net;
using System.Reflection;
using System.Threading.RateLimiting;
using DigiTalent.Api.Controllers;
using DigiTalent.Api.Extensions;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace DigiTalent.Tests.Auth;

public class AuthRateLimitTests
{
    [Theory]
    [InlineData(nameof(AuthController.Login), AuthRateLimitPolicies.Login)]
    [InlineData(nameof(AuthController.ValidateResetToken), AuthRateLimitPolicies.Login)]
    [InlineData(nameof(AuthController.ResetPassword), AuthRateLimitPolicies.Login)]
    [InlineData(nameof(AuthController.VerifyEmail), AuthRateLimitPolicies.Login)]
    [InlineData(nameof(AuthController.ForgotPassword), AuthRateLimitPolicies.Email)]
    [InlineData(nameof(AuthController.SendEmailVerification), AuthRateLimitPolicies.Email)]
    [InlineData(nameof(AuthController.VerifyBusinessEmail), AuthRateLimitPolicies.Email)]
    public void Auth_actions_carry_their_rate_limit_policy(string action, string policy)
    {
        var method = typeof(AuthController).GetMethod(action)!;

        method.GetCustomAttribute<EnableRateLimitingAttribute>()!.PolicyName.Should().Be(policy);
    }

    [Fact]
    public void Login_policy_allows_its_limit_a_minute_per_address_then_refuses()
    {
        const int limit = AuthRateLimitPolicies.LoginPermitLimit;
        var first = PartitionFor("203.0.113.7");
        using var limiter = first.Factory(first.PartitionKey);

        var results = Enumerable.Range(0, limit + 2).Select(_ => limiter.AttemptAcquire().IsAcquired).ToList();

        results.Take(limit).Should().AllBeEquivalentTo(true);
        results.Skip(limit).Should().AllBeEquivalentTo(false);
    }

    [Fact]
    public void Login_policy_counts_each_address_on_its_own()
    {
        var a = PartitionFor("203.0.113.7");
        var b = PartitionFor("203.0.113.8");
        a.PartitionKey.Should().NotBe(b.PartitionKey);

        using var limiterA = a.Factory(a.PartitionKey);
        for (var i = 0; i < AuthRateLimitPolicies.LoginPermitLimit; i++) limiterA.AttemptAcquire();
        limiterA.AttemptAcquire().IsAcquired.Should().BeFalse();

        using var limiterB = b.Factory(b.PartitionKey);
        limiterB.AttemptAcquire().IsAcquired.Should().BeTrue();
    }

    [Fact]
    public async Task Address_forwarded_by_the_proxy_is_the_one_that_is_counted()
    {
        // nginx adds the real client address to X-Forwarded-For; without it every user shares the proxy address.
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse("172.18.0.2");
        context.Request.Headers["X-Forwarded-For"] = "198.51.100.23";

        await RunForwardedHeadersAsync(context);

        PartitionKey(context).Should().Be("198.51.100.23");
    }

    [Fact]
    public async Task A_client_sending_its_own_forwarded_header_is_not_believed_when_the_peer_is_public()
    {
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse("203.0.113.50");
        context.Request.Headers["X-Forwarded-For"] = "1.2.3.4";

        await RunForwardedHeadersAsync(context);

        PartitionKey(context).Should().Be("203.0.113.50");
    }

    [Fact]
    public async Task A_spoofed_first_hop_is_ignored_and_only_the_address_added_by_the_proxy_counts()
    {
        // Client sends "X-Forwarded-For: 1.2.3.4"; nginx appends the address it saw, so the header holds two entries.
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse("172.18.0.2");
        context.Request.Headers["X-Forwarded-For"] = "1.2.3.4, 198.51.100.23";

        await RunForwardedHeadersAsync(context);

        PartitionKey(context).Should().Be("198.51.100.23");
    }

    private static string PartitionKey(HttpContext context) =>
        AuthRateLimitPolicies.PartitionFor(context, AuthRateLimitPolicies.LoginPermitLimit).PartitionKey;

    private static RateLimitPartition<string> PartitionFor(string address)
    {
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse(address);
        return AuthRateLimitPolicies.PartitionFor(context, AuthRateLimitPolicies.LoginPermitLimit);
    }

    private static async Task RunForwardedHeadersAsync(HttpContext context)
    {
        var options = ProxyHeaders.Options(new Microsoft.Extensions.Configuration.ConfigurationBuilder().Build());
        var middleware = new ForwardedHeadersMiddleware(_ => Task.CompletedTask, NullLoggerFactory.Instance, Options.Create(options));
        await middleware.Invoke(context);
    }
}
