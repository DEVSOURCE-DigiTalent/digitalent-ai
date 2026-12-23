using System.Collections.Concurrent;
using DigiTalent.Application.Common.Realtime;
using DigiTalent.Infrastructure.Realtime;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace DigiTalent.Tests.Realtime;

public class RealtimeBroadcasterTests
{
    private sealed class RecordingSender : IRealtimeSignalSender
    {
        public ConcurrentQueue<(string Group, bool Session)> Sent { get; } = new();
        public bool Failing { get; set; }

        public Task SendDataChangedAsync(string group, bool session, CancellationToken cancellationToken)
        {
            if (Failing)
            {
                throw new InvalidOperationException("hub down");
            }

            Sent.Enqueue((group, session));
            return Task.CompletedTask;
        }
    }

    private static RealtimeBroadcaster Build(RecordingSender sender)
        => new(sender, NullLogger<RealtimeBroadcaster>.Instance, TimeSpan.FromMilliseconds(40));

    private static Dictionary<string, bool> Audience(params (string Group, bool Session)[] items)
        => items.ToDictionary(i => i.Group, i => i.Session);

    [Fact]
    public async Task Changes_inside_the_window_become_one_signal_per_group()
    {
        var sender = new RecordingSender();
        var broadcaster = Build(sender);

        for (var i = 0; i < 20; i++)
        {
            broadcaster.Enqueue(Audience(("org_a", i == 5), ("platform", false)));
        }

        await broadcaster.IdleAsync();

        sender.Sent.Should().BeEquivalentTo(new[] { ("org_a", true), ("platform", false) });
    }

    [Fact]
    public async Task A_signal_for_everyone_replaces_the_narrower_ones()
    {
        var sender = new RecordingSender();
        var broadcaster = Build(sender);

        broadcaster.Enqueue(Audience(("org_a", true), (RealtimeGroups.Everyone, false)));

        await broadcaster.IdleAsync();

        sender.Sent.Should().Equal((RealtimeGroups.Everyone, true));
    }

    [Fact]
    public async Task A_later_change_is_sent_in_a_new_window_even_after_a_failed_send()
    {
        var sender = new RecordingSender { Failing = true };
        var broadcaster = Build(sender);
        broadcaster.Enqueue(Audience(("org_a", false)));
        await broadcaster.IdleAsync();

        sender.Failing = false;
        broadcaster.Enqueue(Audience(("org_b", false)));
        await broadcaster.IdleAsync();

        sender.Sent.Should().Equal(("org_b", false));
    }
}
