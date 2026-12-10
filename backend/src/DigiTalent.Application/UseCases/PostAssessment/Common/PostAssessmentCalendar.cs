namespace DigiTalent.Application.UseCases.PostAssessment;

/// <summary>
/// Campaign dates are picked as days and stored as instants in Vietnam time (UTC+7, no daylight saving): the start at
/// 00:00 of its day, every due date at 23:59:59 of its day.
/// </summary>
public static class PostAssessmentCalendar
{
    public static readonly TimeSpan VietnamOffset = TimeSpan.FromHours(7);
    private static readonly TimeOnly EndOfDay = new(23, 59, 59);

    public static DateTimeOffset StartOf(DateOnly day) =>
        new DateTimeOffset(day.ToDateTime(TimeOnly.MinValue), VietnamOffset).ToUniversalTime();

    public static DateTimeOffset EndOf(DateOnly day) =>
        new DateTimeOffset(day.ToDateTime(EndOfDay), VietnamOffset).ToUniversalTime();

    /// <summary>The Vietnam calendar day an instant falls on.</summary>
    public static DateOnly DayOf(DateTimeOffset instant) => DateOnly.FromDateTime(instant.ToOffset(VietnamOffset).DateTime);
}
