namespace DigiTalent.Application.UseCases.Platform.Users;

public class SendPlatformUserPasswordResetUseCaseOutput
{
    public string Email { get; set; } = string.Empty;

    /// <summary>When the e-mailed link stops working.</summary>
    public DateTimeOffset ExpiresAt { get; set; }
}
