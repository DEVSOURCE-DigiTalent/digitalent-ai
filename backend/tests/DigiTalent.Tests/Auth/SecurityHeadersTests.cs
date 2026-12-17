using DigiTalent.Api.Extensions;
using FluentAssertions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace DigiTalent.Tests.Auth;

public class SecurityHeadersTests
{
    // Máy chủ thật chạy các hàm đăng ký bằng OnStarting trước khi gửi trả lời; DefaultHttpContext thì không.
    private sealed class FiringResponseFeature : HttpResponseFeature, IHttpResponseFeature
    {
        private readonly List<(Func<object, Task> Callback, object State)> _starting = [];

        void IHttpResponseFeature.OnStarting(Func<object, Task> callback, object state) => _starting.Add((callback, state));

        public async Task FireAsync()
        {
            foreach (var (callback, state) in Enumerable.Reverse(_starting))
            {
                await callback(state);
            }
        }
    }

    private static DefaultHttpContext NewContext()
    {
        var context = new DefaultHttpContext();
        context.Features.Set<IHttpResponseFeature>(new FiringResponseFeature());
        return context;
    }

    private static async Task<HttpContext> RunAsync(Func<HttpContext, Task> next)
    {
        var builder = new ApplicationBuilder(new ServiceCollection().BuildServiceProvider());
        builder.UseApiSecurityHeaders();
        builder.Run(new RequestDelegate(next));
        var pipeline = builder.Build();

        var context = NewContext();
        await pipeline(context);
        await ((FiringResponseFeature)context.Features.Get<IHttpResponseFeature>()!).FireAsync();
        return context;
    }

    [Fact]
    public async Task SuccessfulResponse_CarriesNosniff()
    {
        var context = await RunAsync(c => { c.Response.StatusCode = 200; return Task.CompletedTask; });

        context.Response.Headers["X-Content-Type-Options"].ToString().Should().Be("nosniff");
    }

    [Fact]
    public async Task ErrorResponse_CarriesNosniff()
    {
        var context = await RunAsync(c => { c.Response.StatusCode = 500; return Task.CompletedTask; });

        context.Response.Headers["X-Content-Type-Options"].ToString().Should().Be("nosniff");
    }

    [Fact]
    public async Task ResponseThatThrows_StillCarriesNosniffOnceHandlerWritesIt()
    {
        // Lỗi do middleware phía trên bắt và ghi trả lời: header đã đăng ký trước đó vẫn phải có mặt.
        var builder = new ApplicationBuilder(new ServiceCollection().BuildServiceProvider());
        builder.Use(async (c, next) =>
        {
            try { await next(c); }
            catch (InvalidOperationException) { c.Response.StatusCode = 500; }
        });
        builder.UseApiSecurityHeaders();
        builder.Run(_ => throw new InvalidOperationException("boom"));

        var context = NewContext();
        await builder.Build()(context);
        await ((FiringResponseFeature)context.Features.Get<IHttpResponseFeature>()!).FireAsync();

        context.Response.StatusCode.Should().Be(500);
        context.Response.Headers["X-Content-Type-Options"].ToString().Should().Be("nosniff");
    }
}
