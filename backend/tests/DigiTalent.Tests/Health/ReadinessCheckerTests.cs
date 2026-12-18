using DigiTalent.Api.Health;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Health;

public class ReadinessCheckerTests
{
    private const long OneGb = 1024L * 1024 * 1024;

    private static ReadinessChecker Checker(
        Func<CancellationToken, Task>? database = null, Func<long>? freeBytes = null, long minFree = OneGb, TimeSpan? timeout = null) =>
        new(database ?? (_ => Task.CompletedTask), freeBytes ?? (() => 10 * OneGb), minFree, timeout ?? TimeSpan.FromSeconds(2));

    [Fact]
    public async Task Ready_WhenDatabaseAnswersAndDiskHasRoom()
    {
        var result = await Checker().CheckAsync(CancellationToken.None);

        result.IsReady.Should().BeTrue();
        result.Checks["database"].Should().Be("ok");
        result.Checks["disk"].Should().Be("ok");
    }

    [Fact]
    public async Task NotReady_WhenDatabaseThrows_AndTheErrorTextIsNotExposed()
    {
        var result = await Checker(database: _ => throw new InvalidOperationException("password=secret host=db.internal")).CheckAsync(CancellationToken.None);

        result.IsReady.Should().BeFalse();
        result.Checks["database"].Should().Be("fail");
        result.Checks.Values.Should().NotContain(v => v.Contains("secret") || v.Contains("db.internal"));
        result.Checks["disk"].Should().Be("ok", "one failing check does not hide the others");
    }

    [Fact]
    public async Task NotReady_WhenDatabaseDoesNotAnswerInTime()
    {
        var slow = Checker(database: async ct => await Task.Delay(TimeSpan.FromSeconds(30), ct), timeout: TimeSpan.FromMilliseconds(200));

        var result = await slow.CheckAsync(CancellationToken.None);

        result.IsReady.Should().BeFalse();
        result.Checks["database"].Should().Be("fail");
    }

    [Theory]
    [InlineData(OneGb - 1, false)]
    [InlineData(OneGb, true)]
    [InlineData(0L, false)]
    public async Task Disk_IsOkOnlyFromTheMinimumUp(long free, bool expectedReady)
    {
        var result = await Checker(freeBytes: () => free).CheckAsync(CancellationToken.None);

        result.IsReady.Should().Be(expectedReady);
        result.Checks["disk"].Should().Be(expectedReady ? "ok" : "low");
    }

    [Fact]
    public async Task NotReady_WhenTheDiskCannotBeRead()
    {
        var result = await Checker(freeBytes: () => throw new IOException("no such drive")).CheckAsync(CancellationToken.None);

        result.IsReady.Should().BeFalse();
        result.Checks["disk"].Should().Be("fail");
    }
}
