using DigiTalent.Application.Common.Realtime;

namespace DigiTalent.Infrastructure.Realtime;

/// <summary>Dùng khi không có hub (seeder, công cụ dòng lệnh, test): không ai đang nghe.</summary>
public sealed class NoRealtimeSignalSender : IRealtimeSignalSender
{
    public Task SendDataChangedAsync(string group, bool session, CancellationToken cancellationToken) => Task.CompletedTask;
}
