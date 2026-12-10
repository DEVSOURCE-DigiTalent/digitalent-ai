using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Authorization;

/// <summary>
/// BR-18: a Confirmed Level changes only when a Mentor publishes Passed on a course final. No other endpoint may set a
/// level, pass a course or issue a certificate — the Owner's manual override and the old manager evaluation are gone.
/// </summary>
public class ConfirmedLevelEndpointsTests
{
    [Theory]
    [InlineData("api/v1/competency-evidences/manual")]
    [InlineData("api/v1/learning/enrollments/{enrollmentId}/evaluate")]
    [InlineData("api/v1/learning/enrollments/{enrollmentId}/submit")]
    [InlineData("api/v1/learning/pending-evaluations")]
    public void No_endpoint_sets_a_level_outside_the_mentor_decision(string route) =>
        EndpointCatalog.All.Should().NotContain(e => string.Equals(e.Route, route, StringComparison.OrdinalIgnoreCase));
}
