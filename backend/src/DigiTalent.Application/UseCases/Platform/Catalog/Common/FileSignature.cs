using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.Platform.Catalog;

/// <summary>
/// Checks that the first bytes of an uploaded file are those of the kind it claims (image, video, PDF).
/// The content type and the file name come from the client, so they prove nothing on their own.
/// </summary>
public static class FileSignature
{
    /// <summary>How many leading bytes <see cref="Matches"/> needs.</summary>
    public const int HeadLength = 16;

    private const int MinimumLength = 12;

    // MP4 / MOV: size (4 bytes) then an atom name; "ftyp" in practice, older QuickTime files start with another atom.
    private static readonly string[] VideoAtoms = { "ftyp", "moov", "mdat", "wide", "free" };

    public static bool Matches(string kind, ReadOnlySpan<byte> head)
    {
        if (head.Length < MinimumLength)
        {
            return false;
        }

        return kind switch
        {
            PlatformCatalog.AssetKind.Image => IsImage(head),
            PlatformCatalog.AssetKind.Video => IsVideo(head),
            PlatformCatalog.AssetKind.Pdf => head.StartsWith("%PDF-"u8),
            _ => false,
        };
    }

    private static bool IsImage(ReadOnlySpan<byte> head) =>
        head.StartsWith(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }) // PNG
        || head.StartsWith(new byte[] { 0xFF, 0xD8, 0xFF })                              // JPEG
        || head.StartsWith("GIF87a"u8) || head.StartsWith("GIF89a"u8)                    // GIF
        || (head.StartsWith("RIFF"u8) && head.Slice(8, 4).SequenceEqual("WEBP"u8));      // WebP

    private static bool IsVideo(ReadOnlySpan<byte> head)
    {
        if (head.StartsWith(new byte[] { 0x1A, 0x45, 0xDF, 0xA3 })) // WebM (EBML)
        {
            return true;
        }

        var atom = head.Slice(4, 4);
        foreach (var name in VideoAtoms)
        {
            if (atom.SequenceEqual(System.Text.Encoding.ASCII.GetBytes(name)))
            {
                return true;
            }
        }

        return false;
    }
}
