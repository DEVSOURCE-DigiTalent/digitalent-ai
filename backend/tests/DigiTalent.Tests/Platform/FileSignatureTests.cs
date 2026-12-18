using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Catalog;
using DigiTalent.Domain.Constants;
using DigiTalent.Infrastructure.Auth;
using DigiTalent.Infrastructure.Content;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Platform;

public class FileSignatureTests
{
    private static readonly JwtSettings TestJwt = new()
    {
        SigningKey = "unit-test-signing-key-with-more-than-32-chars",
        Issuer = "DigiTalent.Tests",
        Audience = "DigiTalent.Tests",
    };

    public static byte[] Pad(params byte[] head) => head.Concat(new byte[Math.Max(0, 16 - head.Length)]).ToArray();

    public static readonly byte[] Png = Pad(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A);
    public static readonly byte[] Jpeg = Pad(0xFF, 0xD8, 0xFF, 0xE0);
    public static readonly byte[] Gif = Pad("GIF89a"u8.ToArray());
    public static readonly byte[] Webp = Pad("RIFF"u8.ToArray().Concat(new byte[] { 1, 2, 3, 4 }).Concat("WEBP"u8.ToArray()).ToArray());
    public static readonly byte[] Mp4 = Pad(0, 0, 0, 0x18, (byte)'f', (byte)'t', (byte)'y', (byte)'p', (byte)'i', (byte)'s', (byte)'o', (byte)'m');
    public static readonly byte[] Webm = Pad(0x1A, 0x45, 0xDF, 0xA3);
    public static readonly byte[] Pdf = Pad("%PDF-1.7\n"u8.ToArray());
    public static readonly byte[] Exe = Pad(0x4D, 0x5A, 0x90, 0x00, 0x03);
    public static readonly byte[] Html = Pad("<html><script>"u8.ToArray());

    [Theory]
    [MemberData(nameof(RealHeaders))]
    public void Matches_Accepts_RealHeaders(string kind, byte[] head) =>
        FileSignature.Matches(kind, head).Should().BeTrue();

    public static IEnumerable<object[]> RealHeaders() => new[]
    {
        new object[] { PlatformCatalog.AssetKind.Image, Png },
        new object[] { PlatformCatalog.AssetKind.Image, Jpeg },
        new object[] { PlatformCatalog.AssetKind.Image, Gif },
        new object[] { PlatformCatalog.AssetKind.Image, Webp },
        new object[] { PlatformCatalog.AssetKind.Video, Mp4 },
        new object[] { PlatformCatalog.AssetKind.Video, Webm },
        new object[] { PlatformCatalog.AssetKind.Pdf, Pdf },
    };

    [Theory]
    [MemberData(nameof(WrongContent))]
    public void Matches_Rejects_ContentOfAnotherKind(string kind, byte[] head) =>
        FileSignature.Matches(kind, head).Should().BeFalse();

    public static IEnumerable<object[]> WrongContent() => new[]
    {
        new object[] { PlatformCatalog.AssetKind.Image, Exe },
        new object[] { PlatformCatalog.AssetKind.Image, Html },
        new object[] { PlatformCatalog.AssetKind.Image, Pdf },
        new object[] { PlatformCatalog.AssetKind.Video, Png },
        new object[] { PlatformCatalog.AssetKind.Video, Exe },
        new object[] { PlatformCatalog.AssetKind.Pdf, Exe },
        new object[] { PlatformCatalog.AssetKind.Pdf, Mp4 },
        new object[] { "OTHER", Png },
    };

    [Theory]
    [InlineData(0)]
    [InlineData(5)]
    [InlineData(11)]
    public void Matches_Rejects_ShortInput(int length) =>
        FileSignature.Matches(PlatformCatalog.AssetKind.Image, Png.AsSpan(0, length)).Should().BeFalse();

    // ----- Upload through the API --------------------------------------------------------------------------

    private static AppDbContext CreateDb() =>
        new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase($"signature-{Guid.NewGuid():N}").Options);

    private static ICurrentUser FakeUser(Guid userId)
    {
        var mock = new Mock<ICurrentUser>();
        mock.Setup(u => u.UserId).Returns(userId);
        return mock.Object;
    }

    [Fact]
    public async Task Upload_RejectsAnExecutableNamedPng_AndStoresNothing()
    {
        await using var db = CreateDb();
        var storage = new Mock<IFileStorageService>();
        var reader = new PlatformCourseContentReader(db, new PlatformAssetUrlSigner(TestJwt, TimeProvider.System));
        var useCase = new UploadPlatformAssetUseCase(db, storage.Object, FakeUser(Guid.NewGuid()), reader);

        var act = () => useCase.ExecuteAsync(new UploadPlatformAssetUseCaseInput
        {
            Content = new MemoryStream(Exe.Concat(new byte[100]).ToArray()),
            FileName = "logo.png",
            ContentType = "image/png",
            Length = 116,
        });

        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("FILE_CONTENT_MISMATCH");
        storage.Verify(s => s.UploadAsync(It.IsAny<Stream>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
        (await db.PlatformAssets.CountAsync()).Should().Be(0);
    }

    [Fact]
    public async Task Upload_KeepsTheWholeFile_AfterReadingTheHead()
    {
        await using var db = CreateDb();
        var received = new MemoryStream();
        var storage = new Mock<IFileStorageService>();
        storage.Setup(s => s.UploadAsync(It.IsAny<Stream>(), It.IsAny<string>(), It.IsAny<string>(), "platform-assets", It.IsAny<CancellationToken>()))
            .Returns(async (Stream s, string _, string _, string _, CancellationToken _) => { await s.CopyToAsync(received); return "platform-assets/202612/a.png"; });
        var reader = new PlatformCourseContentReader(db, new PlatformAssetUrlSigner(TestJwt, TimeProvider.System));
        var useCase = new UploadPlatformAssetUseCase(db, storage.Object, FakeUser(Guid.NewGuid()), reader);
        var bytes = Png.Concat(Enumerable.Range(0, 200).Select(i => (byte)i)).ToArray();

        await useCase.ExecuteAsync(new UploadPlatformAssetUseCaseInput { Content = new MemoryStream(bytes), FileName = "a.png", ContentType = "image/png", Length = bytes.Length });

        received.ToArray().Should().Equal(bytes);
    }

    // ----- Direct (presigned) upload ----------------------------------------------------------------------

    [Fact]
    public async Task CompleteDirectUpload_RejectsMismatchedContent_AndRemovesTheObject()
    {
        await using var db = CreateDb();
        var userId = Guid.NewGuid();
        var clock = TimeProvider.System;
        var signer = new PlatformAssetUploadSigner(TestJwt, clock);
        var reader = new PlatformCourseContentReader(db, new PlatformAssetUrlSigner(TestJwt, clock));
        var direct = new Mock<IDirectFileStorageService>();
        direct.Setup(s => s.SupportsDirectAccess).Returns(true);
        direct.Setup(s => s.GetPresignedUploadUrlAsync(It.IsAny<string>(), "image/png", It.IsAny<TimeSpan>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync("https://storage.example/upload");
        var presigned = await new PresignPlatformAssetUseCase(FakeUser(userId), clock, direct.Object, signer)
            .ExecuteAsync(new PresignPlatformAssetUseCaseInput { FileName = "logo.png", ContentType = "image/png", SizeBytes = 5000 });
        signer.TryVerify(presigned.UploadToken!, out var ticket);
        direct.Setup(s => s.GetMetadataAsync(ticket!.StorageKey, It.IsAny<CancellationToken>())).ReturnsAsync(new StoredObjectMetadata(5000, "image/png"));
        direct.Setup(s => s.ReadHeadAsync(ticket!.StorageKey, It.IsAny<int>(), It.IsAny<CancellationToken>())).ReturnsAsync(Exe);
        var storage = new Mock<IFileStorageService>();
        storage.Setup(s => s.DeleteAsync(ticket!.StorageKey, It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var complete = new CompletePlatformAssetUploadUseCase(db, FakeUser(userId), reader, signer, direct.Object, storage.Object);
        var act = () => complete.ExecuteAsync(new CompletePlatformAssetUploadUseCaseInput { UploadToken = presigned.UploadToken! });

        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("FILE_CONTENT_MISMATCH");
        storage.Verify(s => s.DeleteAsync(ticket!.StorageKey, It.IsAny<CancellationToken>()), Times.Once);
        (await db.PlatformAssets.CountAsync()).Should().Be(0);
    }
}
