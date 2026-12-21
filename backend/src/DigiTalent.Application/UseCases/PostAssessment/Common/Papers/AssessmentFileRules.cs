using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>An upload that passed: a clean name and the content type it will be served with (ours, not the browser's).</summary>
public sealed record CheckedUpload(string FileName, string ContentType);

/// <summary>
/// The files people may upload. The extension picks the type and the first bytes must agree with it: a renamed program
/// is refused here, not opened by the person who grades.
/// </summary>
public static class AssessmentFileRules
{
    public const string Word = "WORD";
    public const string Pdf = "PDF";
    public const string Excel = "EXCEL";
    public const string PowerPoint = "POWERPOINT";
    public const string Image = "IMAGE";
    /// <summary>Not a document type an author picks: the files of scenarios and recordings made elsewhere.</summary>
    public const string Audio = "AUDIO";
    public const string Video = "VIDEO";

    public const string TypeCode = "FILE_TYPE_NOT_ALLOWED";
    public const string SizeCode = "FILE_TOO_LARGE";
    public const string ContentCode = "FILE_CONTENT_MISMATCH";

    public static readonly string[] DocumentTypes = { Word, Pdf, Excel, PowerPoint, Image };
    public static readonly string[] DefaultDocumentTypes = { Word, Pdf };

    private sealed record FileKind(string Type, string ContentType, Func<byte[], bool> Matches);

    private static readonly Dictionary<string, FileKind> Kinds = new(StringComparer.OrdinalIgnoreCase)
    {
        [".docx"] = new(Word, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", IsZip),
        [".doc"] = new(Word, "application/msword", IsOldOffice),
        [".pdf"] = new(Pdf, "application/pdf", h => StartsWith(h, "%PDF"u8)),
        [".xlsx"] = new(Excel, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", IsZip),
        [".xls"] = new(Excel, "application/vnd.ms-excel", IsOldOffice),
        [".pptx"] = new(PowerPoint, "application/vnd.openxmlformats-officedocument.presentationml.presentation", IsZip),
        [".ppt"] = new(PowerPoint, "application/vnd.ms-powerpoint", IsOldOffice),
        [".png"] = new(Image, "image/png", h => StartsWith(h, new byte[] { 0x89, 0x50, 0x4E, 0x47 })),
        [".jpg"] = new(Image, "image/jpeg", IsJpeg),
        [".jpeg"] = new(Image, "image/jpeg", IsJpeg),
        [".mp3"] = new(Audio, "audio/mpeg", h => StartsWith(h, "ID3"u8) || (h.Length > 1 && h[0] == 0xFF && (h[1] & 0xE0) == 0xE0)),
        [".wav"] = new(Audio, "audio/wav", h => StartsWith(h, "RIFF"u8)),
        [".m4a"] = new(Audio, "audio/mp4", IsMp4),
        [".ogg"] = new(Audio, "audio/ogg", h => StartsWith(h, "OggS"u8)),
        [".weba"] = new(Audio, "audio/webm", IsWebm),
        [".mp4"] = new(Video, "video/mp4", IsMp4),
        [".mov"] = new(Video, "video/quicktime", IsMp4),
        [".webm"] = new(Video, "video/webm", IsWebm),
    };

    /// <summary>Checks an upload against the types allowed here; the stream is left at its start.</summary>
    public static async Task<CheckedUpload> CheckAsync(Stream content, string? fileName, long length, IReadOnlyCollection<string> allowed)
    {
        var name = Path.GetFileName((fileName ?? string.Empty).Trim().Replace('\\', '/'));
        name = new string(name.Where(c => !char.IsControl(c)).ToArray());
        if (!Kinds.TryGetValue(Path.GetExtension(name), out var kind) || !allowed.Contains(kind.Type))
        {
            throw new BadRequestException($"Chỉ nhận {Describe(allowed)}.", "file", TypeCode);
        }
        var limit = kind.Type switch
        {
            Video => PostAssessments.MaxVideoBytes,
            Audio => PostAssessments.MaxAudioBytes,
            _ => PostAssessments.MaxDocumentBytes,
        };
        if (length > limit)
        {
            throw new BadRequestException($"File tối đa {limit / (1024 * 1024)} MB.", "file", SizeCode);
        }

        var header = new byte[16];
        var read = await content.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false);
        content.Position = 0;
        if (read == 0 || !kind.Matches(header[..read]))
        {
            throw new BadRequestException("Nội dung file không đúng với đuôi file. Hãy lưu lại file rồi tải lên.", "file", ContentCode);
        }

        var extension = Path.GetExtension(name).ToLowerInvariant();
        var stem = Path.GetFileNameWithoutExtension(name);
        return new CheckedUpload(string.Concat(stem.AsSpan(0, Math.Min(stem.Length, 180)), extension), kind.ContentType);
    }

    /// <summary>"file Word, PDF", for messages.</summary>
    public static string Describe(IEnumerable<string> types) => "file " + string.Join(", ", types.Select(t => t switch
    {
        Word => "Word",
        Pdf => "PDF",
        Excel => "Excel",
        PowerPoint => "PowerPoint",
        Image => "ảnh (PNG, JPG)",
        Audio => "audio (MP3, M4A, WAV, OGG)",
        Video => "video (MP4, WebM, MOV)",
        _ => t,
    }));

    /// <summary>The recordings a browser makes: webm (Chromium, Firefox), mp4 (Safari), ogg (Firefox audio).</summary>
    public static bool IsRecordingType(string kind, string? contentType)
    {
        var type = (contentType ?? string.Empty).Split(';')[0].Trim().ToLowerInvariant();
        return kind == PostAssessments.AnswerFileKind.Audio
            ? type is "audio/webm" or "audio/mp4" or "audio/ogg"
            : type is "video/webm" or "video/mp4";
    }

    public static string RecordingExtension(string contentType) => contentType.Split(';')[0].Trim().ToLowerInvariant() switch
    {
        "video/mp4" => ".mp4",
        "audio/mp4" => ".m4a",
        "audio/ogg" => ".ogg",
        "audio/webm" => ".weba",
        _ => ".webm",
    };

    /// <summary>Shown in the browser; every other document is downloaded.</summary>
    public static bool OpensInBrowser(string contentType) =>
        contentType == "application/pdf" || contentType.StartsWith("audio/") || contentType.StartsWith("video/") || contentType.StartsWith("image/");

    private static bool StartsWith(byte[] header, ReadOnlySpan<byte> signature) => header.AsSpan().StartsWith(signature);
    private static bool IsZip(byte[] h) => StartsWith(h, new byte[] { 0x50, 0x4B, 0x03, 0x04 });
    private static bool IsOldOffice(byte[] h) => StartsWith(h, new byte[] { 0xD0, 0xCF, 0x11, 0xE0 });
    private static bool IsJpeg(byte[] h) => StartsWith(h, new byte[] { 0xFF, 0xD8, 0xFF });
    private static bool IsWebm(byte[] h) => StartsWith(h, new byte[] { 0x1A, 0x45, 0xDF, 0xA3 });
    private static bool IsMp4(byte[] h) => h.Length >= 8 && h.AsSpan(4, 4) is var box
        && (box.SequenceEqual("ftyp"u8) || box.SequenceEqual("moov"u8) || box.SequenceEqual("mdat"u8) || box.SequenceEqual("wide"u8)
            || box.SequenceEqual("free"u8));
}
