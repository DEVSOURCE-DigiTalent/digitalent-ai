namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// A new circular (always a draft). Its framework comes from <see cref="Content"/> (a JSON file imported in the
/// browser), else from <see cref="BasedOnId"/> (an amending circular starts as a copy of the one it amends), else empty.
/// </summary>
public class CreatePlatformCircularUseCaseInput : CircularInfoInput
{
    public Guid? BasedOnId { get; set; }
    public CircularContent? Content { get; set; }
}
