using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// Stores an image (JPG, PNG, WebP, GIF — 10 MB) or a video (MP4, WebM, MOV — 500 MB) for the course builder.
/// The kind comes from the content type; the file is then attached to a block or a slide.
/// </summary>
public class UploadPlatformAssetUseCase : IUseCase<UploadPlatformAssetUseCaseInput, PlatformAssetDto>
{
    private readonly IApplicationDbContext _context;
    private readonly IFileStorageService _storage;
    private readonly ICurrentUser _currentUser;
    private readonly PlatformCourseContentReader _reader;

    public UploadPlatformAssetUseCase(IApplicationDbContext context, IFileStorageService storage, ICurrentUser currentUser, PlatformCourseContentReader reader)
    {
        _context = context;
        _storage = storage;
        _currentUser = currentUser;
        _reader = reader;
    }

    public async Task<PlatformAssetDto> ExecuteAsync(UploadPlatformAssetUseCaseInput input)
    {
        var (kind, fileName, contentType) = PlatformCatalogAssetRules.Validate(input.FileName, input.ContentType, input.Length);
        await EnsureContentMatchesAsync(input.Content, kind);
        var key = await _storage.UploadAsync(input.Content, fileName, contentType, "platform-assets");
        var asset = new PlatformAsset
        {
            Kind = kind,
            FileName = fileName,
            ContentType = contentType,
            SizeBytes = input.Length,
            StorageKey = key,
            UploadedByUserId = _currentUser.UserId,
        };
        _context.PlatformAssets.Add(asset);
        await _context.SaveChangesAsync();
        return _reader.Asset(asset);
    }

    /// <summary>Reads the first bytes and puts the stream back at the start; the upload then sees the whole file.</summary>
    private static async Task EnsureContentMatchesAsync(Stream content, string kind)
    {
        if (!content.CanSeek)
        {
            throw new InvalidOperationException("The upload stream must be seekable so its first bytes can be checked.");
        }

        var head = new byte[FileSignature.HeadLength];
        content.Position = 0;
        var read = await content.ReadAtLeastAsync(head, head.Length, throwOnEndOfStream: false);
        content.Position = 0;

        if (!FileSignature.Matches(kind, head.AsSpan(0, read)))
        {
            throw new BadRequestException("Nội dung tệp không khớp loại đã chọn.", "file", "FILE_CONTENT_MISMATCH");
        }
    }
}
