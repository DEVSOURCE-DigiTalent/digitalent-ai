using DigiTalent.Application.Common.Realtime;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Infrastructure.Realtime;

/// <summary>
/// Gộp tín hiệu trong một khoảng ngắn để một loạt lần lưu chỉ thành một tin cho mỗi nhóm. Singleton.
/// </summary>
public sealed class RealtimeBroadcaster
{
    public static readonly TimeSpan DefaultWindow = TimeSpan.FromMilliseconds(800);

    private readonly IRealtimeSignalSender _sender;
    private readonly ILogger<RealtimeBroadcaster> _logger;
    private readonly TimeSpan _window;
    private readonly object _gate = new();
    private Dictionary<string, bool> _pending = new();
    private Task _flush = Task.CompletedTask;
    private bool _scheduled;

    public RealtimeBroadcaster(IRealtimeSignalSender sender, ILogger<RealtimeBroadcaster> logger)
        : this(sender, logger, DefaultWindow)
    {
    }

    public RealtimeBroadcaster(IRealtimeSignalSender sender, ILogger<RealtimeBroadcaster> logger, TimeSpan window)
    {
        _sender = sender;
        _logger = logger;
        _window = window;
    }

    public void Enqueue(IReadOnlyDictionary<string, bool> audience)
    {
        if (audience.Count == 0)
        {
            return;
        }

        lock (_gate)
        {
            foreach (var (group, session) in audience)
            {
                _pending[group] = session || (_pending.TryGetValue(group, out var already) && already);
            }

            if (!_scheduled)
            {
                _scheduled = true;
                _flush = FlushLaterAsync();
            }
        }
    }

    /// <summary>Chờ đợt đang hẹn gửi xong (dùng cho test).</summary>
    public Task IdleAsync()
    {
        lock (_gate)
        {
            return _flush;
        }
    }

    private async Task FlushLaterAsync()
    {
        await Task.Delay(_window).ConfigureAwait(false);

        Dictionary<string, bool> batch;
        lock (_gate)
        {
            batch = _pending;
            _pending = new Dictionary<string, bool>();
            _scheduled = false;
        }

        if (batch.ContainsKey(RealtimeGroups.Everyone))
        {
            batch = new Dictionary<string, bool> { [RealtimeGroups.Everyone] = batch.Values.Any(v => v) };
        }

        foreach (var (group, session) in batch)
        {
            try
            {
                await _sender.SendDataChangedAsync(group, session, CancellationToken.None).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Realtime signal to {Group} failed.", group);
            }
        }
    }
}
