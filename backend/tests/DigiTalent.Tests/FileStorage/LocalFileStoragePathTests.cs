using System.Text;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Infrastructure.FileStorage;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.FileStorage;

/// <summary>
/// A storage path or folder must never reach a file outside the storage root, whatever the separator or form
/// (the old code removed ".." and trimmed slashes, which let an absolute "C:/..." path through on Windows).
/// </summary>
public sealed class LocalFileStoragePathTests : IDisposable
{
    private const string SecretText = "secret outside the storage root";

    private readonly string _workDir = Path.Combine(Path.GetTempPath(), "dt-storage-" + Guid.NewGuid().ToString("N"));
    private readonly string _root;
    private readonly string _secretPath;
    private readonly LocalFileStorageService _storage;

    public LocalFileStoragePathTests()
    {
        _root = Path.Combine(_workDir, "root");
        Directory.CreateDirectory(_root);
        _secretPath = Path.Combine(_workDir, "secret.txt");
        File.WriteAllText(_secretPath, SecretText);
        // An absolute LocalBasePath wins over AppContext.BaseDirectory in Path.Combine, so the root is the temp folder.
        _storage = new LocalFileStorageService(new FileStorageSettings { LocalBasePath = _root });
    }

    public void Dispose()
    {
        try { Directory.Delete(_workDir, recursive: true); } catch (IOException) { /* temp folder, best effort */ }
    }

    private static string ReadAll(Stream stream)
    {
        using var reader = new StreamReader(stream, Encoding.UTF8);
        return reader.ReadToEnd();
    }

    [Theory]
    [InlineData("../secret.txt")]
    [InlineData("..\\secret.txt")]
    [InlineData("a/../../secret.txt")]
    [InlineData("a\\..\\..\\secret.txt")]
    [InlineData("platform-assets/../../secret.txt")]
    public async Task Download_rejects_parent_traversal(string path)
    {
        var act = () => _storage.DownloadAsync(path);

        await act.Should().ThrowAsync<BadRequestException>();
    }

    [Fact]
    public async Task Download_rejects_an_absolute_path_to_a_file_outside_the_root()
    {
        var forward = _secretPath.Replace('\\', '/');

        var act1 = () => _storage.DownloadAsync(_secretPath);
        var act2 = () => _storage.DownloadAsync(forward);

        // Never the secret: BadRequest for a drive-rooted path, NotFound where the leading slash is simply trimmed.
        await act1.Should().ThrowAsync<Exception>();
        await act2.Should().ThrowAsync<Exception>();
    }

    [Theory]
    [InlineData("C:/Windows/win.ini")]
    [InlineData("C:\\Windows\\win.ini")]
    [InlineData("d:secret.txt")]
    public async Task Download_rejects_drive_letter_paths(string path)
    {
        var act = () => _storage.DownloadAsync(path);

        await act.Should().ThrowAsync<BadRequestException>();
    }

    [Fact]
    public async Task Download_treats_encoded_dots_as_a_plain_name_and_does_not_find_the_secret()
    {
        var act = () => _storage.DownloadAsync("%2e%2e/secret.txt");

        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Theory]
    [InlineData("platform-assets/202612/a.png")]
    [InlineData("/platform-assets/202612/a.png")]
    [InlineData("platform-assets\\202612\\a.png")]
    public async Task Download_accepts_a_nested_relative_path(string path)
    {
        var directory = Path.Combine(_root, "platform-assets", "202612");
        Directory.CreateDirectory(directory);
        await File.WriteAllTextAsync(Path.Combine(directory, "a.png"), "image bytes");

        await using var stream = await _storage.DownloadAsync(path);

        ReadAll(stream).Should().Be("image bytes");
    }

    [Fact]
    public async Task Download_keeps_two_dots_inside_a_file_name()
    {
        await File.WriteAllTextAsync(Path.Combine(_root, "a..b.txt"), "dots");

        await using var stream = await _storage.DownloadAsync("a..b.txt");

        ReadAll(stream).Should().Be("dots");
    }

    [Fact]
    public async Task Delete_and_append_reject_traversal_and_leave_the_outside_file_alone()
    {
        var delete = () => _storage.DeleteAsync("../secret.txt");
        var append = () => _storage.AppendAsync("../secret.txt", new MemoryStream(Encoding.UTF8.GetBytes("x")));

        await delete.Should().ThrowAsync<BadRequestException>();
        await append.Should().ThrowAsync<BadRequestException>();
        File.ReadAllText(_secretPath).Should().Be(SecretText);
    }

    [Theory]
    [InlineData("../outside")]
    [InlineData("..\\outside")]
    [InlineData("a/../../outside")]
    [InlineData("C:/outside")]
    public async Task Upload_rejects_a_folder_that_leaves_the_root(string folder)
    {
        var act = () => _storage.UploadAsync(new MemoryStream(new byte[] { 1, 2, 3 }), "x.bin", "application/octet-stream", folder);

        await act.Should().ThrowAsync<BadRequestException>();
        Directory.Exists(Path.Combine(_workDir, "outside")).Should().BeFalse();
        Directory.GetFileSystemEntries(_root).Should().BeEmpty("a rejected upload creates nothing, not even a folder");
    }

    [Fact]
    public async Task Upload_stores_under_the_root_and_returns_a_relative_key()
    {
        var key = await _storage.UploadAsync(new MemoryStream(Encoding.UTF8.GetBytes("hello")), "clip.mp4", "video/mp4", "platform-assets/sign-language");

        key.Should().StartWith("platform-assets/sign-language/").And.EndWith(".mp4").And.NotContain("\\");
        File.Exists(Path.Combine(_root, key.Replace('/', Path.DirectorySeparatorChar))).Should().BeTrue();
        await using var stream = await _storage.DownloadAsync(key);
        ReadAll(stream).Should().Be("hello");
    }

    [Theory]
    [InlineData("clip.mp4")]
    [InlineData("so do (final).PNG")]
    [InlineData("anh.p:ng")]
    [InlineData("a.<b>")]
    [InlineData("tệp.tiếng-việt.pdf")]
    public async Task Upload_then_download_works_whatever_the_client_file_name(string fileName)
    {
        var key = await _storage.UploadAsync(new MemoryStream(Encoding.UTF8.GetBytes("data")), fileName, "application/octet-stream", "platform-assets");

        await using var stream = await _storage.DownloadAsync(key);

        ReadAll(stream).Should().Be("data");
    }
}
