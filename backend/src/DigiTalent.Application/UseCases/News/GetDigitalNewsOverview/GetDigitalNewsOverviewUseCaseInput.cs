namespace DigiTalent.Application.UseCases.News.GetDigitalNewsOverview;

public class GetDigitalNewsOverviewUseCaseInput
{
    /// <summary>Window of the analysis: 7 or 30 days, compared with the window of the same length before it.</summary>
    public int Days { get; set; } = 7;
}
