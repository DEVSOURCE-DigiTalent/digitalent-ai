using DigiTalent.Application.Common.Realtime;
using DigiTalent.Infrastructure;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace DigiTalent.Tests.Realtime;

public class RealtimeRegistrationTests
{
    /// <summary>Seeder, công cụ dòng lệnh và test dựng AddInfrastructure mà không có lớp Api (không hub, không người dùng).</summary>
    [Fact]
    public void A_host_without_the_api_layer_can_still_publish_changes()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:DefaultConnection"] = "Host=unused" })
            .Build();
        var services = new ServiceCollection().AddLogging().AddInfrastructure(configuration);
        using var provider = services.BuildServiceProvider();
        using var scope = provider.CreateScope();

        var sink = scope.ServiceProvider.GetRequiredService<IDataChangeSink>();

        var publish = () => sink.Publish(new[] { new DataChange(typeof(object), Guid.NewGuid(), null) });
        publish.Should().NotThrow();
    }
}
