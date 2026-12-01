namespace DigiTalent.Application.UseCases.Reports.GetCourseProgress;

/// <summary>How far the employees in scope are in the 18 standard courses of the organization.</summary>
/// <param name="Employees">Active employees in scope.</param>
/// <param name="Courses">The standard courses, domain then level, owned or not.</param>
/// <param name="Learners">
/// One row per employee × owned course the employee must learn (on the position's path) or has opened, with the
/// enrollment that counts (cancelled ones ignored). Courses not owned have no rows.
/// </param>
public sealed record GetCourseProgressOutput(
    int Employees,
    IReadOnlyList<CourseProgressCourse> Courses,
    IReadOnlyList<CourseProgressLearner> Learners);

/// <param name="CourseId">The current revision, for the course page.</param>
/// <param name="Level">1 Cơ bản (free), 2 Trung cấp, 3 Nâng cao.</param>
/// <param name="Owned">Basic, or bought by the organization.</param>
/// <param name="Required">Employees whose position requires the domain at this level or above.</param>
/// <param name="Completed">Of <paramref name="Required"/>: final approved.</param>
/// <param name="Review">Of <paramref name="Required"/>: final submitted, waiting for the decision.</param>
/// <param name="Learning">Of <paramref name="Required"/>: started, final not submitted.</param>
/// <param name="NotStarted">Of <paramref name="Required"/>: nothing opened yet.</param>
/// <param name="LearningProgress">Average share of modules passed (0–100) of the people learning; 0 without any.</param>
/// <param name="Beyond">Employees learning or done with it although their position does not require it.</param>
public sealed record CourseProgressCourse(
    Guid CourseId, string Code, string Title, int DomainNumber, int Level, bool Owned,
    int Required, int Completed, int Review, int Learning, int NotStarted, int LearningProgress, int Beyond);

/// <param name="Stage"><see cref="CourseProgressStages"/>.</param>
/// <param name="ProgressPercent">Share of modules passed (0–100); 100 once completed.</param>
/// <param name="Required">The course is on the path of the employee's position.</param>
/// <param name="LastActivityAt">Last page opened, start or completion; null when nothing was opened.</param>
public sealed record CourseProgressLearner(
    Guid EmployeeId, string Name, Guid? PositionId, string? PositionName, string CourseCode, string Stage,
    int ProgressPercent, bool Required, DateTimeOffset? LastActivityAt);

public static class CourseProgressStages
{
    public const string NotStarted = "NOT_STARTED";
    public const string Learning = "LEARNING";
    public const string Review = "REVIEW";
    public const string Completed = "COMPLETED";
}
