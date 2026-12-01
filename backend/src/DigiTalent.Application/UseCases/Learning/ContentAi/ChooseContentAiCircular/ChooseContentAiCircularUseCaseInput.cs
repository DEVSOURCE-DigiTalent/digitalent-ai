namespace DigiTalent.Application.UseCases.Learning.ContentAi;

public class ChooseContentAiCircularUseCaseInput
{
    /// <summary>A published circular; null = back to the default circular.</summary>
    public Guid? CircularId { get; set; }
}
