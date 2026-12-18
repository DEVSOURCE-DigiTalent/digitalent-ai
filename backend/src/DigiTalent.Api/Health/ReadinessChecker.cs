namespace DigiTalent.Api.Health;

/// <summary>What /health/ready answers: one word per check, never an error text (it is public).</summary>
public sealed record ReadinessResult(bool IsReady, IReadOnlyDictionary<string, string> Checks);

/// <summary>
/// Readiness = the API can really serve: the database answers within a timeout and the data disk has room.
/// /health stays the cheap liveness probe; a deploy waits for this one.
/// </summary>
public sealed class ReadinessChecker
{
    private readonly Func<CancellationToken, Task> _pingDatabase;
    private readonly Func<long> _freeDiskBytes;
    private readonly long _minFreeDiskBytes;
    private readonly TimeSpan _timeout;

    public ReadinessChecker(Func<CancellationToken, Task> pingDatabase, Func<long> freeDiskBytes, long minFreeDiskBytes, TimeSpan timeout)
    {
        _pingDatabase = pingDatabase;
        _freeDiskBytes = freeDiskBytes;
        _minFreeDiskBytes = minFreeDiskBytes;
        _timeout = timeout;
    }

    public async Task<ReadinessResult> CheckAsync(CancellationToken cancellationToken)
    {
        var checks = new Dictionary<string, string>
        {
            ["database"] = await DatabaseAsync(cancellationToken),
            ["disk"] = Disk(),
        };
        return new ReadinessResult(checks.Values.All(v => v == "ok"), checks);
    }

    private async Task<string> DatabaseAsync(CancellationToken cancellationToken)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(_timeout);
        try
        {
            await _pingDatabase(limit.Token);
            return "ok";
        }
        catch (Exception)
        {
            return "fail";
        }
    }

    private string Disk()
    {
        try
        {
            return _freeDiskBytes() >= _minFreeDiskBytes ? "ok" : "low";
        }
        catch (Exception)
        {
            return "fail";
        }
    }
}
