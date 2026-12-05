using System.Collections.Concurrent;

namespace DigiTalent.Application.UseCases.News;

/// <summary>
/// The AI analyses of the news, kept in memory for the whole server: the news is public, so every organization reads the
/// same analysis of a window (or of the same question). One analysis per key is made at a time, at most
/// <see cref="MaxRunning"/> at once, and a person may ask about searches only so often. Singleton.
/// </summary>
public sealed class DigitalNewsInsightCache
{
    /// <summary>AI analyses that may run at the same time (the others wait).</summary>
    public const int MaxRunning = 3;

    /// <summary>Analyses kept (the oldest is dropped first): the two windows plus recent questions.</summary>
    public const int MaxEntries = 64;

    /// <summary>A failed new analysis falls back on the last one only while it is younger than this.</summary>
    public static readonly TimeSpan MaxStale = TimeSpan.FromHours(24);

    public sealed record Entry(string Fingerprint, DateTimeOffset CreatedAt, NewsAiInsightDto Insight);

    private readonly ConcurrentDictionary<string, Entry> _entries = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, SemaphoreSlim> _gates = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<Guid, Queue<DateTimeOffset>> _questions = new();

    /// <summary>Limits the analyses running together.</summary>
    public SemaphoreSlim Running { get; } = new(MaxRunning, MaxRunning);

    /// <summary>The window, and the question folded without accents ("Lừa đảo" and "lua dao" share their analysis).</summary>
    public static string Key(int days, string? focus)
    {
        var phrase = string.IsNullOrWhiteSpace(focus) ? string.Empty : NewsQuery.Parse(focus).Phrase;
        return $"{days}|{phrase}";
    }

    public Entry? Get(string key) => _entries.TryGetValue(key, out var entry) ? entry : null;

    public void Put(string key, Entry entry)
    {
        _entries[key] = entry;
        if (_entries.Count <= MaxEntries) return;
        foreach (var old in _entries.OrderBy(e => e.Value.CreatedAt).Take(_entries.Count - MaxEntries).ToList())
        {
            _entries.TryRemove(old.Key, out _);
        }
    }

    /// <summary>One analysis of a key at a time: the others wait and then read it.</summary>
    public SemaphoreSlim GateFor(string key) => _gates.GetOrAdd(key, _ => new SemaphoreSlim(1, 1));

    /// <summary>
    /// Counts one question of <paramref name="userId"/> that the cache could not answer; false once the person asked
    /// <paramref name="perHour"/> of them within the last hour.
    /// </summary>
    public bool TryAsk(Guid userId, DateTimeOffset now, int perHour)
    {
        var asked = _questions.GetOrAdd(userId, _ => new Queue<DateTimeOffset>());
        lock (asked)
        {
            while (asked.Count > 0 && now - asked.Peek() >= TimeSpan.FromHours(1)) asked.Dequeue();
            if (asked.Count >= perHour) return false;
            asked.Enqueue(now);
            return true;
        }
    }
}
