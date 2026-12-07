namespace DigiTalent.Application.UseCases.Learning.Courses.CoursePayments;

/// <summary>Settings section <c>CoursePayments</c>: how organizations pay for courses (payOS keys live in IndividualCommerce:PayOS).</summary>
public class CoursePaymentOptions
{
    public const string SectionName = "CoursePayments";

    /// <summary>
    /// Without payOS keys, open the courses at once with a NONE payment (demo / development only). False everywhere
    /// else: no keys → PAYMENT_NOT_CONFIGURED, never a course for free.
    /// </summary>
    public bool AllowWithoutGateway { get; set; }

    /// <summary>How long a payOS link stays payable.</summary>
    public int ExpiresInMinutes { get; set; } = 30;

    /// <summary>How often the reconciliation job asks payOS about payments still waiting (a missed webhook).</summary>
    public int ReconcileIntervalSeconds { get; set; } = 120;
}
