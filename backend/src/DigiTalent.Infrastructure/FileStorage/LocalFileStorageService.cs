using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;

namespace DigiTalent.Infrastructure.FileStorage;

public class LocalFileStorageService : IFileStorageService
{
    private readonly FileStorageSettings _settings;

    public LocalFileStorageService(FileStorageSettings settings)
    {
        _settings = settings;
    }

    public async Task<string> UploadAsync(Stream content, string fileName, string contentType, string folder = "general", CancellationToken cancellationToken = default)
    {
        var sanitizedFolder = NormalizeRelativePath(folder);
        var dateFolder = DateTime.UtcNow.ToString("yyyyMM");
        var relativeDirectory = sanitizedFolder.Length == 0 ? dateFolder : $"{sanitizedFolder}/{dateFolder}";
        var directory = ResolveFullPath(relativeDirectory);

        Directory.CreateDirectory(directory);

        var extension = SafeExtension(fileName);
        var uniqueFileName = $"{Guid.NewGuid():N}{extension}";
        var fullPath = Path.Combine(directory, uniqueFileName);

        await using var fileStream = new FileStream(fullPath, FileMode.Create, FileAccess.Write, FileShare.None, 4096, true);
        await content.CopyToAsync(fileStream, cancellationToken);

        return $"{relativeDirectory}/{uniqueFileName}";
    }

    public async Task AppendAsync(string storagePath, Stream content, CancellationToken cancellationToken = default)
    {
        var fullPath = ResolveFullPath(storagePath);

        if (!File.Exists(fullPath))
        {
            throw new NotFoundException($"Storage file '{storagePath}' not found.");
        }

        await using var fileStream = new FileStream(fullPath, FileMode.Append, FileAccess.Write, FileShare.Read, 4096, true);
        await content.CopyToAsync(fileStream, cancellationToken);
    }

    public Task<Stream> DownloadAsync(string storagePath, CancellationToken cancellationToken = default)
    {
        var fullPath = ResolveFullPath(storagePath);

        if (!File.Exists(fullPath))
        {
            throw new NotFoundException($"Storage file '{storagePath}' not found.");
        }

        Stream stream = new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.Read, 4096, true);
        return Task.FromResult(stream);
    }

    public Task<bool> DeleteAsync(string storagePath, CancellationToken cancellationToken = default)
    {
        var fullPath = ResolveFullPath(storagePath);

        if (File.Exists(fullPath))
        {
            File.Delete(fullPath);
            return Task.FromResult(true);
        }

        return Task.FromResult(false);
    }

    public Task<string> GetDownloadUrlAsync(string storagePath, TimeSpan? expiresIn = null, CancellationToken cancellationToken = default)
    {
        var sanitized = NormalizeRelativePath(storagePath);
        return Task.FromResult($"/api/v1/files/{sanitized}");
    }

    /// <summary>
    /// Cleans a storage key or folder: both separators accepted, leading slashes dropped, empty and "." parts removed.
    /// Anything that could leave the storage root (a ".." part, a drive letter or stream marker ":") is a 400,
    /// not silently rewritten. ".." inside a name ("a..b.png") is fine.
    /// </summary>
    private static string NormalizeRelativePath(string? path)
    {
        var parts = (path ?? string.Empty)
            .Replace('\\', '/')
            .Split('/', StringSplitOptions.RemoveEmptyEntries)
            .Where(part => part != ".")
            .ToArray();

        if (parts.Any(part => part == ".." || part.Contains(':') || part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0))
        {
            throw new BadRequestException("Đường dẫn tệp không hợp lệ.", "storagePath", "INVALID_PATH");
        }

        return string.Join('/', parts);
    }

    /// <summary>
    /// The client chooses the file name, so its extension is kept only when it is plain (".png", ".mp4"); anything else
    /// (":", "&lt;", spaces, very long) would make the stored key fail <see cref="NormalizeRelativePath"/> on the way back.
    /// </summary>
    private static string SafeExtension(string fileName)
    {
        var extension = Path.GetExtension(fileName ?? string.Empty);
        return extension.Length is > 1 and <= 11 && extension.Skip(1).All(char.IsAsciiLetterOrDigit) ? extension : string.Empty;
    }

    /// <summary>Absolute path of a storage key, guaranteed to be inside the storage root.</summary>
    private string ResolveFullPath(string storagePath)
    {
        var relative = NormalizeRelativePath(storagePath);
        var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, _settings.LocalBasePath));
        var rootWithSeparator = root.EndsWith(Path.DirectorySeparatorChar) ? root : root + Path.DirectorySeparatorChar;
        var fullPath = Path.GetFullPath(Path.Combine(root, relative));

        if (relative.Length == 0 || !fullPath.StartsWith(rootWithSeparator, FileNameComparison))
        {
            throw new BadRequestException("Đường dẫn tệp không hợp lệ.", "storagePath", "INVALID_PATH");
        }

        return fullPath;
    }

    private static readonly StringComparison FileNameComparison =
        OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
}
