using DigiTalent.Api.Hubs;
using DigiTalent.Application.Common.Realtime;
using Microsoft.AspNetCore.SignalR;

namespace DigiTalent.Api.Services;

/// <summary>Gửi "DataChanged" để trình duyệt tự tải lại. Tin không mang dữ liệu nghiệp vụ.</summary>
public sealed class SignalRSignalSender : IRealtimeSignalSender
{
    private readonly IHubContext<NotificationHub> _hubContext;

    public SignalRSignalSender(IHubContext<NotificationHub> hubContext) => _hubContext = hubContext;

    public Task SendDataChangedAsync(string group, bool session, CancellationToken cancellationToken)
    {
        var clients = group == RealtimeGroups.Everyone ? _hubContext.Clients.All : _hubContext.Clients.Group(group);
        return clients.SendAsync("DataChanged", new { session }, cancellationToken);
    }
}
