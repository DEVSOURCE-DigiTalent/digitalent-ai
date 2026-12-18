using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Catalog;
using DigiTalent.Infrastructure.Auth;
using DigiTalent.Infrastructure.Content;
using DigiTalent.Infrastructure.FileStorage;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Tests.Platform;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.FileStorage;

/// <summary>Skips the tests of a real MinIO unless DIGITALENT_TEST_MINIO_ENDPOINT is set (host:port of a disposable server).</summary>
public sealed class MinioFactAttribute : FactAttribute
{
    public const string EndpointVariable = "DIGITALENT_TEST_MINIO_ENDPOINT";
    public const string AccessKeyVariable = "DIGITALENT_TEST_MINIO_ACCESS_KEY";
    public const string SecretKeyVariable = "DIGITALENT_TEST_MINIO_SECRET_KEY";

    public MinioFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(EndpointVariable)))
        {
            Skip = $"No MinIO: set {EndpointVariable}, {AccessKeyVariable} and {SecretKeyVariable} to run the real object-storage tests.";
        }
    }
}

/// <summary>
/// The direct-upload path against a real MinIO: a ranged read of the head, the browser's presigned PUT, and the
/// completion check that drops an object whose bytes do not match its declared type (Task 3 of the hardening plan).
/// </summary>
[Trait("Category", "Minio")]
public sealed class MinioIntegrationTests : IDisposable
{
    private static readonly JwtSettings TestJwt = new()
    {
        SigningKey = "unit-test-signing-key-with-more-than-32-chars", Issuer = "DigiTalent.Tests", Audience = "DigiTalent.Tests",
    };

    private readonly MinioFileStorageService? _storage;
    private readonly HttpClient _http = new();

    public MinioIntegrationTests()
    {
        var endpoint = Environment.GetEnvironmentVariable(MinioFactAttribute.EndpointVariable);
        if (string.IsNullOrWhiteSpace(endpoint))
        {
            return;
        }

        _storage = new MinioFileStorageService(new FileStorageSettings
        {
            Provider = "Minio",
            MinioEndpoint = endpoint,
            MinioPublicEndpoint = $"http://{endpoint}",
            MinioAccessKey = Environment.GetEnvironmentVariable(MinioFactAttribute.AccessKeyVariable)!,
            MinioSecretKey = Environment.GetEnvironmentVariable(MinioFactAttribute.SecretKeyVariable)!,
            MinioBucketName = $"dt-test-{Guid.NewGuid():N}",
        });
    }

    public void Dispose()
    {
        _http.Dispose();
        _storage?.Dispose();
    }

    private static byte[] WithHead(byte[] head, int totalLength) =>
        head.Concat(Enumerable.Range(0, totalLength - head.Length).Select(i => (byte)(i % 251))).ToArray();

    private async Task PutAsync(string url, byte[] bytes, string contentType)
    {
        using var content = new ByteArrayContent(bytes);
        content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue(contentType);
        using var response = await _http.PutAsync(url, content);
        response.EnsureSuccessStatusCode();
    }

    [MinioFact]
    public async Task ReadHead_ReturnsOnlyTheFirstBytes_OfALargeObject_AndNullWhenMissing()
    {
        var bytes = WithHead(FileSignatureTests.Mp4, 5 * 1024 * 1024);
        var key = await _storage!.UploadAsync(new MemoryStream(bytes), "big.mp4", "video/mp4", "platform-assets");

        var head = await _storage.ReadHeadAsync(key, FileSignature.HeadLength);

        head.Should().Equal(bytes.Take(FileSignature.HeadLength));
        (await _storage.ReadHeadAsync("platform-assets/none/missing.mp4", FileSignature.HeadLength)).Should().BeNull();
    }

    [MinioFact]
    public async Task ReadHead_OfAnObjectShorterThanRequested_ReturnsWhatItHas()
    {
        var key = await _storage!.UploadAsync(new MemoryStream(new byte[] { 1, 2, 3, 4, 5 }), "tiny.bin", "application/octet-stream", "platform-assets");

        (await _storage.ReadHeadAsync(key, FileSignature.HeadLength)).Should().Equal(1, 2, 3, 4, 5);
    }

    private async Task<(CompletePlatformAssetUploadUseCase Complete, string Token, string Key, AppDbContext Db)> PresignAsync(
        string fileName, string contentType, int size)
    {
        var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase($"minio-{Guid.NewGuid():N}").Options);
        var userId = Guid.NewGuid();
        var user = new Mock<ICurrentUser>();
        user.Setup(u => u.UserId).Returns(userId);
        var signer = new PlatformAssetUploadSigner(TestJwt, TimeProvider.System);
        var reader = new PlatformCourseContentReader(db, new PlatformAssetUrlSigner(TestJwt, TimeProvider.System));

        var presigned = await new PresignPlatformAssetUseCase(user.Object, TimeProvider.System, _storage, signer)
            .ExecuteAsync(new PresignPlatformAssetUseCaseInput { FileName = fileName, ContentType = contentType, SizeBytes = size });
        presigned.Mode.Should().Be("DIRECT");
        signer.TryVerify(presigned.UploadToken!, out var ticket).Should().BeTrue();

        var complete = new CompletePlatformAssetUploadUseCase(db, user.Object, reader, signer, _storage, _storage);
        return (complete, presigned.UploadToken!, ticket!.StorageKey, db);
    }

    [MinioFact]
    public async Task DirectUpload_OfAnExecutableNamedPng_IsRejected_AndTheObjectIsDeleted()
    {
        var exe = WithHead(FileSignatureTests.Exe, 4096);
        var (complete, token, key, db) = await PresignAsync("logo.png", "image/png", exe.Length);
        var presigned = await _storage!.GetPresignedUploadUrlAsync(key, "image/png", TimeSpan.FromMinutes(5));
        await PutAsync(presigned!, exe, "image/png");
        (await _storage.GetMetadataAsync(key)).Should().NotBeNull("the browser PUT stored the object");

        var act = () => complete.ExecuteAsync(new CompletePlatformAssetUploadUseCaseInput { UploadToken = token });

        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("FILE_CONTENT_MISMATCH");
        (await _storage.GetMetadataAsync(key)).Should().BeNull("a rejected object is removed from storage");
        (await db.PlatformAssets.CountAsync()).Should().Be(0);
    }

    [MinioFact]
    public async Task DirectUpload_OfARealPng_IsAccepted()
    {
        var png = WithHead(FileSignatureTests.Png, 4096);
        var (complete, token, key, db) = await PresignAsync("logo.png", "image/png", png.Length);
        var url = await _storage!.GetPresignedUploadUrlAsync(key, "image/png", TimeSpan.FromMinutes(5));
        await PutAsync(url!, png, "image/png");

        var dto = await complete.ExecuteAsync(new CompletePlatformAssetUploadUseCaseInput { UploadToken = token });

        dto.Kind.Should().Be("IMAGE");
        (await db.PlatformAssets.CountAsync()).Should().Be(1);
        (await _storage.GetMetadataAsync(key)).Should().NotBeNull();
    }
}
