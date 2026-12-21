using DigiTalent.Api.Controllers;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc;
using Xunit;

namespace DigiTalent.Tests.FileStorage;

/// <summary>
/// Files are served only through use cases that check who may see them (task attachments, lesson materials,
/// platform assets, signed recording links). A generic route that reads any storage path must not come back.
/// </summary>
public class NoOpenFileEndpointTests
{
    [Fact]
    public void No_controller_exposes_a_generic_files_route()
    {
        var routes = typeof(AuthController).Assembly.GetTypes()
            .Where(type => typeof(ControllerBase).IsAssignableFrom(type) && !type.IsAbstract)
            .SelectMany(type => type.GetCustomAttributes(typeof(RouteAttribute), inherit: true).Cast<RouteAttribute>())
            .Select(route => route.Template.TrimEnd('/').ToLowerInvariant())
            .ToList();

        routes.Should().NotContain("api/v1/files");
    }
}
