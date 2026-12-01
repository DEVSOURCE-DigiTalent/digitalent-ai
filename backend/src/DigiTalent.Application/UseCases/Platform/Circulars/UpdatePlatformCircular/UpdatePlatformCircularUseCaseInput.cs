using System.Text.Json.Serialization;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>The whole circular as the editor has it: identity + framework, and the revision it was read at.</summary>
public class UpdatePlatformCircularUseCaseInput : CircularInfoInput
{
    [JsonIgnore]
    public Guid Id { get; set; }

    public int Revision { get; set; }
    public CircularContent Content { get; set; } = new();
}
