namespace DigiTalent.Application.UseCases.Platform.Circulars;

public class ExportPlatformCircularWordUseCaseInput
{
    public Guid Id { get; set; }
}

/// <summary>A file the controller hands back as a download.</summary>
public class CircularFileDto
{
    public byte[] Content { get; set; } = Array.Empty<byte>();
    public string ContentType { get; set; } = "application/octet-stream";
    public string FileName { get; set; } = string.Empty;
}
