using System.Threading.RateLimiting;
using DigiTalent.Application.Trial;
using DigiTalent.Infrastructure.Trial;
using Microsoft.AspNetCore.RateLimiting;

namespace DigiTalent.Api.Extensions;

public static class EnterpriseTrialExtensions
{
    public static IServiceCollection AddEnterpriseTrial(this IServiceCollection services, IConfiguration config, IHostEnvironment environment)
    {
        var devEnv = environment.IsDevelopment() || config.GetValue<bool>("EnterpriseTrial:DevelopmentEnvironment");
        var options = (config.GetSection("EnterpriseTrial").Get<TrialOptions>() ?? new()) with { DevelopmentEnvironment = devEnv };
        options.Validate();
        services.AddSingleton(options);
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton<ITrialCatalog, DevelopmentTrialCatalog>();
        var smtp = config.GetSection("IndividualCommerce:Smtp");
        var smtpReady = !string.IsNullOrWhiteSpace(smtp["Host"]) &&
                        !string.IsNullOrWhiteSpace(smtp["UserName"]) &&
                        !string.IsNullOrWhiteSpace(smtp["Password"]) &&
                        !string.IsNullOrWhiteSpace(smtp["FromEmail"]);
        if (smtpReady)
        {
            services.AddSingleton<ITrialEmailSender, SmtpTrialEmailSender>();
        }
        else if (options.DevelopmentEnvironment && options.EnableDevelopmentCapture)
        {
            services.AddSingleton<ITrialEmailSender, DevelopmentCaptureTrialEmailSender>();
        }
        else
        {
            services.AddSingleton<ITrialEmailSender, UnavailableTrialEmailSender>();
        }
        services.AddScoped<TrialService>();
        services.AddRateLimiter(limits =>
        {
            limits.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            limits.AddPolicy("enterprise-trial", context => RateLimitPartition.GetFixedWindowLimiter(
                context.User.FindFirst("sub")?.Value ?? context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
            limits.AddPolicy(AuthRateLimitPolicies.Email, context =>
                AuthRateLimitPolicies.PartitionFor(context, AuthRateLimitPolicies.EmailPermitLimit));
            limits.AddPolicy(AuthRateLimitPolicies.Login, context =>
                AuthRateLimitPolicies.PartitionFor(context, AuthRateLimitPolicies.LoginPermitLimit));
        });
        return services;
    }
}
