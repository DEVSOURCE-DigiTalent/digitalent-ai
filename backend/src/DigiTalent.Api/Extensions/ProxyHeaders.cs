using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace DigiTalent.Api.Extensions;

/// <summary>
/// Đọc địa chỉ người dùng thật từ X-Forwarded-For / X-Forwarded-Proto khi API chạy sau nginx.
/// Chỉ tin header khi gói tin đến từ mạng nội bộ (loopback, 10/8, 172.16/12, 192.168/16, fc00::/7 = mạng Docker);
/// người ngoài tự gửi header này thì bị bỏ qua. <c>ForwardLimit = 1</c> lấy mục nginx vừa thêm (cuối chuỗi),
/// nên một dòng "X-Forwarded-For: 1.2.3.4" giả của người dùng không đổi được địa chỉ bị đếm.
/// Thêm mạng tin cậy khác bằng <c>ForwardedHeaders:KnownNetworks</c> (danh sách CIDR, ví dụ "100.64.0.0/10").
/// </summary>
public static class ProxyHeaders
{
    private static readonly string[] PrivateNetworks =
    [
        "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7",
    ];

    public static ForwardedHeadersOptions Options(IConfiguration config)
    {
        var options = new ForwardedHeadersOptions
        {
            ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto,
            ForwardLimit = 1,
        };

        var extra = config.GetSection("ForwardedHeaders:KnownNetworks").Get<string[]>() ?? [];
        foreach (var cidr in PrivateNetworks.Concat(extra))
        {
            options.KnownNetworks.Add(Parse(cidr));
        }

        return options;
    }

    private static Microsoft.AspNetCore.HttpOverrides.IPNetwork Parse(string cidr)
    {
        var parts = cidr.Split('/', 2);
        if (parts.Length != 2 || !IPAddress.TryParse(parts[0], out var address) || !int.TryParse(parts[1], out var prefix))
        {
            throw new InvalidOperationException($"ForwardedHeaders:KnownNetworks có mục không hợp lệ: '{cidr}' (cần dạng 10.0.0.0/8).");
        }

        return new Microsoft.AspNetCore.HttpOverrides.IPNetwork(address, prefix);
    }
}
