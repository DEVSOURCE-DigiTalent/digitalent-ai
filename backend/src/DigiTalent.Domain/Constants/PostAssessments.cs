namespace DigiTalent.Domain.Constants;

/// <summary>
/// Đánh giá sau học (spec docs/specs/2026-12-07-post-learning-assessment.md, schema v3.17, v3.18): kinds, notification and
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
        /// <summary>An employee received a paper.</summary>
        public const string Assigned = "POST_ASSESSMENT_ASSIGNED";
        /// <summary>An employee may submit again until a new day.</summary>
        public const string Reopened = "POST_ASSESSMENT_REOPENED";
        /// <summary>An employee's paper was taken back (by the head, or the campaign was cancelled).</summary>
        public const string AssignmentCancelled = "POST_ASSESSMENT_ASSIGNMENT_CANCELLED";
        /// <summary>Whoever runs the task: an employee submitted.</summary>
        public const string Submitted = "POST_ASSESSMENT_SUBMITTED";
        /// <summary>Two days before a due date: the employee who has not submitted, the head who has not handed out.</summary>
        public const string DueSoon = "POST_ASSESSMENT_DUE_SOON";
        /// <summary>Whoever runs the task: R&amp;D or a mentor finished grading a paper.</summary>
        public const string ApprovalNeeded = "POST_ASSESSMENT_APPROVAL_NEEDED";
        /// <summary>The grader: the person who runs the task sent the grade back with a note.</summary>
        public const string Returned = "POST_ASSESSMENT_RETURNED";
        /// <summary>The employee: the results of their paper are out.</summary>
        public const string Published = "POST_ASSESSMENT_PUBLISHED";
        /// <summary>The company's R&amp;D accounts / the Platform Admins: a new request.</summary>
        public const string SupportRequested = "POST_ASSESSMENT_SUPPORT_REQUESTED";
        /// <summary>A mentor: the Platform Admin gave them a request.</summary>
        public const string SupportAssigned = "POST_ASSESSMENT_SUPPORT_ASSIGNED";
        /// <summary>Whoever sent a request: taken, done, sent back or declined.</summary>
        public const string SupportUpdated = "POST_ASSESSMENT_SUPPORT_UPDATED";
    }

    /// <summary>audit_logs.action.</summary>
    public static class AuditAction
    {
        public const string CampaignCreated = "POST_ASSESSMENT_CAMPAIGN_CREATED";
        public const string CampaignOpened = "POST_ASSESSMENT_CAMPAIGN_OPENED";
        public const string CampaignCancelled = "POST_ASSESSMENT_CAMPAIGN_CANCELLED";
        public const string CampaignArchived = "POST_ASSESSMENT_CAMPAIGN_ARCHIVED";
        public const string HandlerChanged = "POST_ASSESSMENT_HANDLER_CHANGED";
        public const string Assigned = "POST_ASSESSMENT_ASSIGNED";
        public const string Reopened = "POST_ASSESSMENT_REOPENED";
        public const string AssignmentCancelled = "POST_ASSESSMENT_ASSIGNMENT_CANCELLED";
        public const string TaskSkipped = "POST_ASSESSMENT_TASK_SKIPPED";
        public const string EvaluationCompleted = "POST_ASSESSMENT_EVALUATION_COMPLETED";
        public const string EvaluationApproved = "POST_ASSESSMENT_EVALUATION_APPROVED";
        public const string EvaluationReturned = "POST_ASSESSMENT_EVALUATION_RETURNED";
        public const string Published = "POST_ASSESSMENT_PUBLISHED";
        public const string ReviewerChanged = "POST_ASSESSMENT_REVIEWER_CHANGED";
        public const string SupportRequested = "POST_ASSESSMENT_SUPPORT_REQUESTED";
        public const string SupportCancelled = "POST_ASSESSMENT_SUPPORT_CANCELLED";
        public const string SupportAccepted = "POST_ASSESSMENT_SUPPORT_ACCEPTED";
        public const string SupportCompleted = "POST_ASSESSMENT_SUPPORT_COMPLETED";
        public const string SupportReturned = "POST_ASSESSMENT_SUPPORT_RETURNED";
        public const string SupportDeclined = "POST_ASSESSMENT_SUPPORT_DECLINED";
        public const string MentorAssigned = "POST_ASSESSMENT_MENTOR_ASSIGNED";
        public const string ReportExported = "POST_ASSESSMENT_REPORT_EXPORTED";
    }

    /// <summary>post_assessment_support_requests.target: who is asked for help.</summary>
    public static class SupportTarget
    {
        /// <summary>The company's own R&amp;D department.</summary>
        public const string Research = "RND";
        /// <summary>A DigiTalent mentor, assigned by a Platform Admin.</summary>
        public const string Mentor = "MENTOR";

        public static readonly string[] All = { Research, Mentor };
    }

    /// <summary>The conclusion of a grade (task_evaluations.verdict): no "needs revision", a paper is handed in once (Q9).</summary>
    public static class Verdict
    {
        public const string Passed = "PASSED";
        public const string Failed = "FAILED";

        public static readonly string[] All = { Passed, Failed };
    }

    /// <summary>practical_task_templates.kind (schema v3.18).</summary>
    public static class PaperKind
    {
        /// <summary>The essay of a course final, written with every course revision.</summary>
        public const string CourseFinal = "COURSE_FINAL";
        /// <summary>The practical tasks that existed before post-learning assessment.</summary>
        public const string Practical = "PRACTICAL";
        /// <summary>The paper of one campaign task, made of blocks.</summary>
        public const string PostAssessment = "POST_ASSESSMENT";

        public static readonly string[] All = { CourseFinal, Practical, PostAssessment };
    }

    /// <summary>practical_task_sections.kind: the blocks a paper is made of.</summary>
    public static class SectionKind
    {
        public const string MultipleChoice = "MULTIPLE_CHOICE";
        public const string Essay = "ESSAY";
        /// <summary>Word, PDF, Excel, PowerPoint files.</summary>
        public const string FileUpload = "FILE_UPLOAD";
        public const string VideoPresentation = "VIDEO_PRESENTATION";
        /// <summary>Listen to an audio, then say what to do.</summary>
        public const string AudioScenario = "AUDIO_SCENARIO";
        /// <summary>Watch a video, then say what to do.</summary>
        public const string VideoScenario = "VIDEO_SCENARIO";

        public static readonly string[] All = { MultipleChoice, Essay, FileUpload, VideoPresentation, AudioScenario, VideoScenario };
    }

    /// <summary>How the employee answers a block (settings.answerMode).</summary>
    public static class AnswerMode
    {
        public const string Choice = "CHOICE";
        public const string Text = "TEXT";
        public const string File = "FILE";
        public const string Audio = "AUDIO";
        public const string Video = "VIDEO";

        /// <summary>The ways to answer a kind offers; the first one is the default.</summary>
        public static IReadOnlyList<string> AllowedFor(string kind) => kind switch
        {
            SectionKind.MultipleChoice => new[] { Choice },
            SectionKind.Essay => new[] { Text },
            SectionKind.FileUpload => new[] { File },
            SectionKind.VideoPresentation => new[] { Video },
            SectionKind.AudioScenario => new[] { Text, Audio },
            SectionKind.VideoScenario => new[] { Text, Audio, Video },
            _ => Array.Empty<string>(),
        };
    }

    /// <summary>What a video answer records (settings.source); the microphone always.</summary>
    public static class RecordingSource
    {
        public const string Camera = "CAMERA";
        public const string Screen = "SCREEN";
        public const string Both = "BOTH";

        public static readonly string[] All = { Camera, Screen, Both };
    }

    /// <summary>task_answer_files.kind.</summary>
    public static class AnswerFileKind
    {
        public const string File = "FILE";
        public const string Camera = "CAMERA";
        public const string Screen = "SCREEN";
        public const string Audio = "AUDIO";

        public static readonly string[] All = { File, Camera, Screen, Audio };
    }

    /// <summary>Entity type written in notifications / audit logs.</summary>
    public const string CampaignEntity = "post_assessment_campaign";
    public const string TaskEntity = "post_assessment_manager_task";
    public const string AssignmentEntity = "post_assessment_assignment";
    public const string SupportRequestEntity = "post_assessment_support_request";

    public const int NameMaxLength = 200;
    public const int ObjectiveMaxLength = 4000;
    public const int ReasonMinLength = 10;
    public const int ReasonMaxLength = 500;
    public const int MaxCourses = 18;
    public const int MaxCriteria = 24;
    public const int RubricTextMaxLength = 2000;
    public const short DefaultPassPercent = 70;

    public const int MaxSections = 20;
    public const int MaxQuestions = 100;
    public const int MinOptions = 2;
    public const int MaxOptions = 6;
    public const int MaxRubricItems = 20;
    public const int PromptMaxLength = 8000;
    public const int QuestionMaxLength = 2000;
    public const int OptionMaxLength = 500;
    public const decimal MaxPoints = 100;
    public const int AnswerMaxLength = 20000;

    public const int DefaultMaxFiles = 3;
    public const int MaxFiles = 5;
    public const long MaxDocumentBytes = 50L * 1024 * 1024;
    public const long MaxAudioBytes = 50L * 1024 * 1024;
    public const long MaxVideoBytes = 500L * 1024 * 1024;

    public const int DefaultVideoMinutes = 5;
    public const int DefaultAudioMinutes = 3;
    public const int MaxRecordingMinutes = 30;
    /// <summary>A recording stops on its own at the limit; this covers the time the browser needs to close the file.</summary>
    public const int RecordingToleranceSeconds = 20;
    public const int MaxRecordingChunkBytes = 16 * 1024 * 1024;

    /// <summary>Days before a due date the people who have not done their part are reminded (Q15).</summary>
    public const int ReminderDays = 2;

    /// <summary>A grader's comment on one score line, the overall feedback, a note sent back with a grade.</summary>
    public const int CommentMaxLength = 2000;
    public const int FeedbackMaxLength = 4000;
    public const int NoteMaxLength = 1000;
    /// <summary>The highest level a criterion or a domain can reach: Cơ bản 1, Trung cấp 2, Nâng cao 3.</summary>
    public const short MaxLevel = 3;
    public const int SupportMessageMinLength = 10;
    public const int SupportMessageMaxLength = 2000;
}
