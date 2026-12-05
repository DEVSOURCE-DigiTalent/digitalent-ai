using DigiTalent.Application;
using DigiTalent.Infrastructure;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Xunit;

namespace DigiTalent.Tests.Pulse;

/// <summary>
/// IT-20: exam recordings (proctoring_recordings + their files) must be deleted 90 days after the exam.
/// The API registers no job that does it, so the check stays skipped until the job exists; it then has to be
/// replaced by a PostgreSQL test that seeds a 91-day-old recording and expects its row and file gone.
/// </summary>
[Trait("Category", "Unit")]
[Trait("Case", "IT-20")]
public class ProctoringRecordingRetentionTests
{
    [Fact(Skip = "Known defect IT-20: no background job deletes proctoring recordings after 90 days; "
        + "DependencyInjection registers no retention service and nothing calls IFileStorageService.DeleteAsync for recordings.")]
    public void AddInfrastructure_HostedServices_IncludeTheRecordingRetentionJob()
    {
        // Arrange
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:DefaultConnection"] = "Host=unused;Database=unused_test" })
            .Build();
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddApplication();

        // Act
        services.AddInfrastructure(configuration);

        // Assert
        services.Where(d => d.ServiceType == typeof(IHostedService))
            .Select(d => d.ImplementationType?.Name ?? string.Empty)
            .Should().Contain(name => name.Contains("Recording") && name.Contains("Retention"));
    }
}
