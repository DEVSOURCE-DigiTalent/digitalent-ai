using DigiTalent.Application.Common.Realtime;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace DigiTalent.Api.Hubs;

[Authorize]
public class NotificationHub : Hub
{
    public override async Task OnConnectedAsync()
    {
        var userId = Context.UserIdentifier;
        if (!string.IsNullOrEmpty(userId))
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"user_{userId}");
        }

        // Nhân sự DigiTalent thấy dữ liệu của mọi tổ chức nên nhận tín hiệu riêng
        if (Context.User?.FindAll("role").Any(c => c.Value is Roles.PlatformAdmin or Roles.Mentor) == true)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, RealtimeGroups.Platform);
        }

        var deptId = Context.User?.FindFirst("dept_id")?.Value;
        if (!string.IsNullOrEmpty(deptId))
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"dept_{deptId}");
        }

        var orgId = Context.User?.FindFirst("org")?.Value;
        if (!string.IsNullOrEmpty(orgId))
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"org_{orgId}");
        }

        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var userId = Context.UserIdentifier;
        if (!string.IsNullOrEmpty(userId))
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"user_{userId}");
        }

        await base.OnDisconnectedAsync(exception);
    }
}
