using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.Extensions.Logging;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>Stores and deletes the bytes behind the files of a paper and of an answer.</summary>
public class AssessmentFiles
{
    public const string Bucket = "post-assessments";

    private readonly IFileStorageService _storage;
    private readonly ILogger<AssessmentFiles> _logger;

    public AssessmentFiles(IFileStorageService storage, ILogger<AssessmentFiles> logger)
    {
        _storage = storage;
        _logger = logger;
    }

    /// <summary>Writes the content and returns its row, not added to the context yet.</summary>
    public async Task<FileObject> StoreAsync(Guid organizationId, Guid? userId, Stream content, CheckedUpload upload, long length, string folder)
    {
        var path = await _storage.UploadAsync(content, upload.FileName, upload.ContentType, folder);
        return Row(organizationId, userId, path, upload, length);
    }

    public static FileObject Row(Guid organizationId, Guid? userId, string path, CheckedUpload upload, long length) => new()
    {
        OrganizationId = organizationId,
        Bucket = Bucket,
        ObjectKey = path,
        OriginalName = upload.FileName,
        MimeType = upload.ContentType,
        SizeBytes = length,
        AccessLevel = Statuses.FileAccessLevel.Private,
        UploadedByUserId = userId,
    };

    public static FileObject CopyOf(FileObject file) => new()
    {
        Id = file.Id,
        OrganizationId = file.OrganizationId,
        Bucket = file.Bucket,
        ObjectKey = file.ObjectKey,
        OriginalName = file.OriginalName,
        MimeType = file.MimeType,
        SizeBytes = file.SizeBytes,
        AccessLevel = file.AccessLevel,
        UploadedByUserId = file.UploadedByUserId,
    };

    /// <summary>Best effort: a file that cannot be deleted now is only wasted space.</summary>
    public async Task DeleteContentAsync(string path)
    {
        try
        {
            await _storage.DeleteAsync(path);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex, "Post-assessment: a stored file could not be deleted");
        }
    }
}
