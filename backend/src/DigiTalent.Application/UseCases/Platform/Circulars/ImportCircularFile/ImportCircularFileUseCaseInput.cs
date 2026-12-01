namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>The uploaded file (the controller opens it; the use case reads it once).</summary>
public class ImportCircularFileUseCaseInput
{
    public Stream Content { get; set; } = Stream.Null;
    public string FileName { get; set; } = string.Empty;
    public long Length { get; set; }
}
