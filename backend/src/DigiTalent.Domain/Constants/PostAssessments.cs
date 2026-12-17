namespace DigiTalent.Domain.Constants;

/// <summary>
/// Đánh giá sau học (spec docs/specs/2026-12-07-post-learning-assessment.md, schema v3.17): kinds, notification and
/// audit names, limits. Statuses live in <see cref="Statuses.PostAssessmentCampaign"/> / <see cref="Statuses.PostAssessmentTask"/>.
/// </summary>
public static class PostAssessments
{
    /// <summary>post_assessment_manager_tasks.kind.</summary>
    public static class TaskKind
    {
        /// <summary>The work of one department, done by its current head (or the owner instead).</summary>
        public const string Department = "DEPARTMENT";
        /// <summary>The owner assesses the department heads directly.</summary>
        public const string Managers = "MANAGERS";

        public static readonly string[] All = { Department, Managers };
    }

    /// <summary>notifications.type.</summary>
    public static class NotificationType
    {
        /// <summary>A head (or the owner) received a campaign task.</summary>
        public const string TaskReceived = "POST_ASSESSMENT_TASK_RECEIVED";
        /// <summary>The owner: a department of an open campaign has no head.</summary>
        public const string NeedsManager = "POST_ASSESSMENT_NEEDS_MANAGER";
        /// <summary>A head lost a task: the owner took it over, or took the department out of the campaign.</summary>
        public const string TaskWithdrawn = "POST_ASSESSMENT_TASK_WITHDRAWN";
        /// <summary>A head who had a task: the owner cancelled the campaign.</summary>
        public const string CampaignCancelled = "POST_ASSESSMENT_CAMPAIGN_CANCELLED";
    }

    /// <summary>audit_logs.action.</summary>
    public static class AuditAction
    {
        public const string CampaignCreated = "POST_ASSESSMENT_CAMPAIGN_CREATED";
        public const string CampaignOpened = "POST_ASSESSMENT_CAMPAIGN_OPENED";
        public const string CampaignCancelled = "POST_ASSESSMENT_CAMPAIGN_CANCELLED";
        public const string CampaignArchived = "POST_ASSESSMENT_CAMPAIGN_ARCHIVED";
        public const string HandlerChanged = "POST_ASSESSMENT_HANDLER_CHANGED";
    }

    /// <summary>Entity type written in notifications / audit logs.</summary>
    public const string CampaignEntity = "post_assessment_campaign";
    public const string TaskEntity = "post_assessment_manager_task";

    public const int NameMaxLength = 200;
    public const int ObjectiveMaxLength = 4000;
    public const int ReasonMinLength = 10;
    public const int ReasonMaxLength = 500;
    public const int MaxCourses = 18;
    public const int MaxCriteria = 24;
    public const int RubricTextMaxLength = 2000;
    public const short DefaultPassPercent = 70;
}
