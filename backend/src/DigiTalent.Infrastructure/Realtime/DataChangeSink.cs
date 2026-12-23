using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.Realtime;
using DigiTalent.Domain.Constants.Authorization;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Infrastructure.Realtime;

/// <summary>Gắn người thao tác của request hiện tại vào thay đổi rồi đưa cho bộ phát. Scoped.</summary>
public sealed class DataChangeSink : IDataChangeSink
{
    private readonly ICurrentUser? _currentUser;
    private readonly RealtimeBroadcaster _broadcaster;
    private readonly ILogger<DataChangeSink> _logger;

    public DataChangeSink(RealtimeBroadcaster broadcaster, ILogger<DataChangeSink> logger, ICurrentUser? currentUser = null)
    {
        _currentUser = currentUser;
        _broadcaster = broadcaster;
        _logger = logger;
    }

    public void Publish(IReadOnlyCollection<DataChange> changes)
    {
        try
        {
            var actor = new RealtimeActor(
                _currentUser?.UserId,
                _currentUser?.OrganizationId,
                _currentUser is not null && (_currentUser.IsInRole(Roles.PlatformAdmin) || _currentUser.IsInRole(Roles.Mentor)));

            _broadcaster.Enqueue(RealtimeAudience.For(changes, actor));
        }
        catch (Exception ex)
        {
            // Dữ liệu đã lưu: lỗi báo realtime không được làm hỏng request.
            _logger.LogWarning(ex, "Realtime publish failed.");
        }
    }
}
