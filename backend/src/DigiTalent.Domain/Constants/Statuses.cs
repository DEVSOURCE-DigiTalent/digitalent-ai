namespace DigiTalent.Domain.Constants;

/// <summary>
/// Giá trị cột status (lưu varchar). PHẢI khớp CHECK constraint trong
/// docs/database/DigiTalent_AI_Canonical_v2_3.sql — sửa SQL trước rồi mới sửa ở đây.
/// </summary>
public static class Statuses
{
    /// <summary>users.status</summary>
    public static class User
    {
        public const string Active = "ACTIVE";
        public const string Inactive = "INACTIVE";
        public const string Locked = "LOCKED";
    }

    /// <summary>employees.status</summary>
    public static class Employee
    {
        public const string Active = "ACTIVE";
        public const string Inactive = "INACTIVE";
        public const string Transferred = "TRANSFERRED";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>
    /// Dữ liệu danh mục: departments, job_families, job_positions.
    /// ARCHIVED thay cho xóa cứng (không xóa dòng đã được tham chiếu).
    /// </summary>
    public static class MasterData
    {
        public const string Active = "ACTIVE";
        public const string Inactive = "INACTIVE";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>organizations.status, roles.status</summary>
    public static class Simple
    {
        public const string Active = "ACTIVE";
        public const string Inactive = "INACTIVE";
    }

    /// <summary>organizations.status — SUSPENDED is set by Platform Admin and blocks sign-in for the members.</summary>
    public static class Organization
    {
        public const string Active = "ACTIVE";
        public const string Inactive = "INACTIVE";
        public const string Suspended = "SUSPENDED";
    }

    /// <summary>subscriptions.status</summary>
    public static class Subscription
    {
        public const string Active = "ACTIVE";
        public const string Expired = "EXPIRED";
        public const string PaymentRequired = "PAYMENT_REQUIRED";
        public const string Cancelled = "CANCELLED";
    }

    /// <summary>training_batches.status</summary>
    public static class TrainingBatch
    {
        public const string Draft = "DRAFT";
        public const string Active = "ACTIVE";
        public const string Completed = "COMPLETED";
        public const string Cancelled = "CANCELLED";
    }

    /// <summary>task_submissions.status</summary>
    public static class TaskSubmission
    {
        public const string Submitted = "SUBMITTED";
        public const string UnderReview = "UNDER_REVIEW";
        public const string Superseded = "SUPERSEDED";
    }

    /// <summary>competencies.status</summary>
    public static class Competency
    {
        public const string Draft = "DRAFT";
        public const string Active = "ACTIVE";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>competencies.competency_type</summary>
    public static class CompetencyType
    {
        public const string CoreDigital = "CORE_DIGITAL";
        public const string Professional = "PROFESSIONAL";
        public const string Internal = "INTERNAL";
        public const string Behavioural = "BEHAVIOURAL";
    }

    /// <summary>position_requirement_sets.status</summary>
    public static class PositionRequirementSet
    {
        public const string Draft = "DRAFT";
        public const string Active = "ACTIVE";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>courses.status</summary>
    public static class Course
    {
        public const string Draft = "DRAFT";
        public const string Review = "REVIEW";
        public const string Published = "PUBLISHED";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>course_payments.status (schema v3.16)</summary>
    public static class CoursePayment
    {
        public const string Pending = "PENDING";
        public const string Paid = "PAID";
        public const string Cancelled = "CANCELLED";
        public const string Expired = "EXPIRED";
        public const string Failed = "FAILED";
    }

    /// <summary>course_payments.provider (schema v3.16)</summary>
    public static class CoursePaymentProvider
    {
        public const string PayOS = "PAYOS";
        /// <summary>No gateway (demo / development only): the courses open at once.</summary>
        public const string None = "NONE";
    }

    /// <summary>course_competencies.coverage_type</summary>
    public static class CourseCoverageType
    {
        public const string Primary = "PRIMARY";
        public const string Secondary = "SECONDARY";
        public const string Supporting = "SUPPORTING";
    }

    /// <summary>enrollments.status</summary>
    public static class Enrollment
    {
        public const string NotStarted = "NOT_STARTED";
        public const string InProgress = "IN_PROGRESS";
        public const string ReadyForAssessment = "READY_FOR_ASSESSMENT";
        public const string Completed = "COMPLETED";
        public const string Cancelled = "CANCELLED";
    }

    /// <summary>competency_evidences.source_type</summary>
    public static class EvidenceSourceType
    {
        public const string PracticalTask = "PRACTICAL_TASK";
        public const string ManualOverride = "MANUAL_OVERRIDE";
        public const string Migration = "MIGRATION";
    }

    /// <summary>competency_evidences.status</summary>
    public static class EvidenceStatus
    {
        public const string Pending = "PENDING";
        public const string Confirmed = "CONFIRMED";
        public const string Rejected = "REJECTED";
        public const string Superseded = "SUPERSEDED";
    }

    /// <summary>skill_gap_items.severity (NULL = đã đạt yêu cầu)</summary>
    public static class SkillGapSeverity
    {
        public const string High = "HIGH";
        public const string Medium = "MEDIUM";
        public const string Low = "LOW";
    }

    /// <summary>skill_gap_runs.generated_by</summary>
    public static class SkillGapGeneratedBy
    {
        public const string System = "SYSTEM";
        public const string UserRequest = "USER_REQUEST";
    }

    /// <summary>member_invitations.status</summary>
    public static class MemberInvitation
    {
        public const string Pending = "PENDING";
        public const string Accepted = "ACCEPTED";
        public const string Revoked = "REVOKED";
    }

    /// <summary>scoring_configs.config_type</summary>
    public static class ScoringConfigType
    {
        public const string RecommendationWeights = "RECOMMENDATION_WEIGHTS";
        public const string TrainingRisk = "TRAINING_RISK";
        public const string Readiness = "READINESS";
    }

    /// <summary>course_modules.status, lessons.status</summary>
    public static class CourseContent
    {
        public const string Active = "ACTIVE";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>lessons.completion_rule</summary>
    public static class LessonCompletionRule
    {
        public const string View = "VIEW";
        public const string ManualComplete = "MANUAL_COMPLETE";
        public const string PassCheck = "PASS_CHECK";
        public const string SubmitActivity = "SUBMIT_ACTIVITY";
    }

    /// <summary>lesson_progress.status</summary>
    public static class LessonProgress
    {
        public const string NotStarted = "NOT_STARTED";
        public const string InProgress = "IN_PROGRESS";
        public const string Completed = "COMPLETED";
    }

    /// <summary>learning_materials.material_type</summary>
    public static class LearningMaterialType
    {
        public const string File = "FILE";
        public const string Link = "LINK";
    }

    /// <summary>course_assignments.status</summary>
    public static class CourseAssignment
    {
        public const string Active = "ACTIVE";
        public const string Cancelled = "CANCELLED";
    }

    /// <summary>course_assignments.assignment_source</summary>
    public static class CourseAssignmentSource
    {
        public const string Manual = "MANUAL";
        public const string SkillGap = "SKILL_GAP";
        public const string Department = "DEPARTMENT";
        public const string Position = "POSITION";
    }

    /// <summary>question_banks.status</summary>
    public static class QuestionBank
    {
        public const string Active = "ACTIVE";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>questions.status</summary>
    public static class Question
    {
        public const string Draft = "DRAFT";
        public const string Approved = "APPROVED";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>questions.question_type</summary>
    public static class QuestionType
    {
        public const string MultipleChoice = "MULTIPLE_CHOICE";
        public const string TrueFalse = "TRUE_FALSE";
    }

    /// <summary>assessments.status</summary>
    public static class Assessment
    {
        public const string Draft = "DRAFT";
        public const string Published = "PUBLISHED";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>assessments.assessment_type</summary>
    public static class AssessmentType
    {
        public const string Practice = "PRACTICE";
        public const string Quiz = "QUIZ";
        public const string Final = "FINAL";
    }

    /// <summary>assessment_attempts.status</summary>
    public static class AssessmentAttempt
    {
        public const string Started = "STARTED";
        public const string Submitted = "SUBMITTED";
        public const string Scored = "SCORED";
    }

    /// <summary>certificate_templates.status</summary>
    public static class CertificateTemplate
    {
        public const string Draft = "DRAFT";
        public const string Active = "ACTIVE";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>certificates.status</summary>
    public static class Certificate
    {
        public const string Valid = "VALID";
        public const string Expired = "EXPIRED";
        public const string Revoked = "REVOKED";
    }

    /// <summary>practical_task_templates.status</summary>
    public static class TaskTemplate
    {
        public const string Draft = "DRAFT";
        public const string Active = "ACTIVE";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>task_assignments.status</summary>
    public static class TaskAssignment
    {
        public const string Assigned = "ASSIGNED";
        /// <summary>Đánh giá sau học: nhân viên đã bấm "Bắt đầu" (v3.20).</summary>
        public const string InProgress = "IN_PROGRESS";
        public const string Submitted = "SUBMITTED";
        public const string NeedsRevision = "NEEDS_REVISION";
        public const string Passed = "PASSED";
        public const string Failed = "FAILED";
        public const string Cancelled = "CANCELLED";
        /// <summary>Đánh giá sau học: the grade is final, not published yet (v3.21).</summary>
        public const string Graded = "GRADED";
        /// <summary>Đánh giá sau học: not handed in by its due date when the results were published (v3.21).</summary>
        public const string Expired = "EXPIRED";

        public static readonly string[] All = { Assigned, InProgress, Submitted, NeedsRevision, Passed, Failed, Cancelled, Graded, Expired };
    }

    /// <summary>task_evaluations.status (canonical v3.21): a grade being written, waiting for its approver, or final.</summary>
    public static class TaskEvaluation
    {
        public const string Draft = "DRAFT";
        /// <summary>Written by R&amp;D or a mentor: the person who runs the task approves it.</summary>
        public const string AwaitingApproval = "AWAITING_APPROVAL";
        public const string Final = "FINAL";

        public static readonly string[] All = { Draft, AwaitingApproval, Final };
    }

    /// <summary>post_assessment_support_requests.status (canonical v3.21).</summary>
    public static class SupportRequest
    {
        public const string Open = "OPEN";
        /// <summary>A mentor request the Platform Admin gave to a mentor, who has not taken it yet.</summary>
        public const string Assigned = "ASSIGNED";
        public const string InProgress = "IN_PROGRESS";
        public const string Done = "DONE";
        public const string Declined = "DECLINED";
        public const string Cancelled = "CANCELLED";

        public static readonly string[] All = { Open, Assigned, InProgress, Done, Declined, Cancelled };
        /// <summary>Not answered yet: at most one per task and target.</summary>
        public static readonly string[] Live = { Open, Assigned, InProgress };
    }

    /// <summary>task_evaluations.verdict, competency_evaluation_results.verdict</summary>
    public static class TaskVerdict
    {
        public const string Passed = "PASSED";
        public const string NeedsRevision = "NEEDS_REVISION";
        public const string Failed = "FAILED";
    }

    /// <summary>platform_courses.sales_status, platform_catalog_courses.sales_status</summary>
    public static class PlatformCourseSales
    {
        public const string Open = "OPEN";
        public const string Paused = "PAUSED";

        public static bool IsValid(string? value) => value is Open or Paused;
    }

    /// <summary>platform_frameworks.status</summary>
    public static class PlatformFramework
    {
        public const string Draft = "DRAFT";
        public const string Published = "PUBLISHED";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>platform_framework_domains.status — "xóa lĩnh vực" archives it (only while it has no course).</summary>
    public static class PlatformFrameworkDomain
    {
        public const string Active = "ACTIVE";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>platform_catalog_versions.status — one DRAFT and one CURRENT at most.</summary>
    public static class PlatformCatalogVersion
    {
        public const string Draft = "DRAFT";
        public const string Current = "CURRENT";
        public const string Retired = "RETIRED";
    }

    /// <summary>
    /// platform_circulars.status (schema v3.14): DRAFT = only Platform Admin sees it (and may test the AI with it),
    /// PUBLISHED = companies may pick it, ARCHIVED = no longer used (companies that picked it fall back to the default).
    /// </summary>
    public static class PlatformCircular
    {
        public const string Draft = "DRAFT";
        public const string Published = "PUBLISHED";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>news_sources.status (schema v3.15): only ACTIVE sources are read; ARCHIVED ones stay for their articles.</summary>
    public static class NewsSource
    {
        public const string Active = "ACTIVE";
        public const string Paused = "PAUSED";
        public const string Archived = "ARCHIVED";

        public static readonly string[] All = { Active, Paused, Archived };
    }

    /// <summary>news_articles.status (schema v3.15): HIDDEN articles are kept but never shown.</summary>
    public static class NewsArticle
    {
        public const string Visible = "VISIBLE";
        public const string Hidden = "HIDDEN";

        public static readonly string[] All = { Visible, Hidden };
    }

    /// <summary>sign_glosses.status — only PUBLISHED signs are used for learners (schema v3.12).</summary>
    public static class SignGloss
    {
        public const string Draft = "DRAFT";
        public const string Published = "PUBLISHED";
        public const string Archived = "ARCHIVED";
    }

    /// <summary>
    /// platform_sign_language_tracks.status — state of the sign-language video draft (schema v3.13). No row = NONE.
    /// PUBLISHED = the draft is what learners see; learners keep the published output while the draft changes.
    /// </summary>
    public static class SignLanguageTrack
    {
        /// <summary>Reserved for an AI ordering pass; the dictionary matching of the MVP runs inside the request.</summary>
        public const string Analyzing = "ANALYZING";
        public const string MissingGlosses = "MISSING_GLOSSES";
        public const string ReadyToRender = "READY_TO_RENDER";
        public const string Rendering = "RENDERING";
        public const string Ready = "READY";
        public const string Failed = "FAILED";
        public const string Published = "PUBLISHED";

        public static readonly string[] All = { Analyzing, MissingGlosses, ReadyToRender, Rendering, Ready, Failed, Published };
    }

    /// <summary>platform_asset_captions.status — state of the caption draft (schema v3.11).</summary>
    public static class PlatformAssetCaption
    {
        public const string Processing = "PROCESSING";
        public const string Ready = "READY";
        public const string Failed = "FAILED";
    }

    /// <summary>file_objects.access_level</summary>
    public static class FileAccessLevel
    {
        public const string Private = "PRIVATE";
        public const string Internal = "INTERNAL";
        public const string PublicVerify = "PUBLIC_VERIFY";
    }

    /// <summary>course_final_submissions.decision</summary>
    public static class FinalSubmissionDecision
    {
        public const string Passed = "PASSED";
        public const string NotYet = "NOT_YET";
    }

    /// <summary>course_final_submissions.support_action</summary>
    public static class FinalSupportAction
    {
        public const string Coaching = "COACHING";
        public const string FreshCycle = "FRESH_CYCLE";
        public const string Pause = "PAUSE";
    }

    /// <summary>proctoring_sessions.kind — loại bài làm có giám sát.</summary>
    public static class ProctoringKind
    {
        public const string PreAssessment = "PRE_ASSESSMENT";
        public const string Final = "FINAL";
        /// <summary>Bài đánh giá tổng hợp của doanh nghiệp dùng thử (v3.5): không thuộc khóa nào (course_id NULL).</summary>
        public const string TrialAssessment = "TRIAL_ASSESSMENT";

        /// <summary>Các loại bài gắn với một khóa (trang Pulse của nhân viên).</summary>
        public static readonly string[] All = { PreAssessment, Final };
    }

    /// <summary>proctoring_sessions.status</summary>
    public static class ProctoringSession
    {
        public const string Recording = "RECORDING";
        public const string Submitted = "SUBMITTED";
        public const string Abandoned = "ABANDONED";
    }

    /// <summary>proctoring_recordings.track — SCREEN: toàn bộ màn hình; CAMERA: camera kèm âm thanh micro.</summary>
    public static class ProctoringTrack
    {
        public const string Screen = "SCREEN";
        public const string Camera = "CAMERA";

        public static readonly string[] All = { Screen, Camera };
    }

    /// <summary>proctoring_events.kind</summary>
    public static class ProctoringEvent
    {
        public const string Started = "STARTED";
        public const string TabHidden = "TAB_HIDDEN";
        public const string FocusLost = "FOCUS_LOST";
        public const string ShareStopped = "SHARE_STOPPED";
        public const string ShareResumed = "SHARE_RESUMED";
        public const string CameraStopped = "CAMERA_STOPPED";
        public const string CameraResumed = "CAMERA_RESUMED";
        public const string MicStopped = "MIC_STOPPED";
        public const string MicResumed = "MIC_RESUMED";
        public const string Submitted = "SUBMITTED";

        // Nhận diện khuôn mặt chạy trên trình duyệt người làm bài (canonical v3.4): video không được gửi đi để phân tích,
        // chỉ các khoảng đáng ngờ (bắt đầu + thời lượng) được ghi vào nhật ký.
        /// <summary>Không thấy khuôn mặt trước camera.</summary>
        public const string FaceMissing = "FACE_MISSING";
        /// <summary>Có từ hai khuôn mặt trở lên trước camera.</summary>
        public const string MultipleFaces = "MULTIPLE_FACES";
        /// <summary>Quay đầu / nhìn ra ngoài màn hình kéo dài.</summary>
        public const string LookingAway = "LOOKING_AWAY";
        /// <summary>Nhận diện khuôn mặt đã chạy trên trình duyệt (mô hình tải xong).</summary>
        public const string FaceCheckOn = "FACE_CHECK_ON";
        /// <summary>Trình duyệt không chạy được nhận diện khuôn mặt (không tải được mô hình…): phiên không có lớp thị giác.</summary>
        public const string FaceCheckOff = "FACE_CHECK_OFF";

        // Thao tác bàn phím, chuột và màn hình (canonical v3.10). Chỉ ghi số ký tự, không ghi nội dung đã sao chép / dán.
        /// <summary>Sao chép (hoặc cắt) chữ trên trang bài làm. Detail = "{nơi}:{số ký tự}" (<see cref="ProctoringEventDetail"/>).</summary>
        public const string Copy = "COPY";
        /// <summary>Dán chữ vào trang bài làm. Detail = "{nơi}:{số ký tự}".</summary>
        public const string Paste = "PASTE";
        /// <summary>Không gõ phím, không di chuột trên trang bài làm đang mở trong một khoảng dài (DurationMs).</summary>
        public const string Idle = "IDLE";
        /// <summary>Máy nối thêm màn hình (trình duyệt báo màn hình mở rộng) — chỉ một màn hình được chia sẻ.</summary>
        public const string SecondScreen = "SECOND_SCREEN";

        public static readonly string[] All =
        {
            Started, TabHidden, FocusLost, ShareStopped, ShareResumed, CameraStopped, CameraResumed, MicStopped, MicResumed, Submitted,
            FaceMissing, MultipleFaces, LookingAway, FaceCheckOn, FaceCheckOff,
            Copy, Paste, Idle, SecondScreen,
        };

        /// <summary>Sự kiện người chấm cần xem (rời bài làm, mất một nguồn ghi, khuôn mặt bất thường, sao chép / dán, màn hình phụ).</summary>
        public static readonly string[] Flagged =
        {
            TabHidden, FocusLost, ShareStopped, CameraStopped, MicStopped, FaceMissing, MultipleFaces, LookingAway,
            Copy, Paste, SecondScreen,
        };
    }

    /// <summary>
    /// Ghi chú của sự kiện sao chép / dán: "{nơi}:{số ký tự}", nơi = ESSAY (ô tự luận) | QUESTION (đề, câu hỏi) | PAGE (chỗ khác).
    /// </summary>
    public static class ProctoringEventDetail
    {
        public const string Essay = "ESSAY";
        public const string Question = "QUESTION";
        public const string Page = "PAGE";

        public static readonly string[] Places = { Essay, Question, Page };

        /// <summary>Nơi và số ký tự của một ghi chú sao chép / dán; null khi ghi chú không đúng dạng.</summary>
        public static (string Place, int Chars)? ParseClipboard(string? detail)
        {
            if (string.IsNullOrWhiteSpace(detail)) return null;
            var parts = detail.Split(':');
            return parts.Length == 2 && Places.Contains(parts[0]) && int.TryParse(parts[1], out var chars) && chars >= 0
                ? (parts[0], chars)
                : null;
        }
    }

    /// <summary>proctoring_behavior_reports.status (canonical v3.10).</summary>
    public static class BehaviorReport
    {
        /// <summary>Đã lưu phần tổng hợp từ nhật ký, đang chờ AI phân tích.</summary>
        public const string Pending = "PENDING";
        /// <summary>AI đã phân tích xong.</summary>
        public const string Ready = "READY";
        /// <summary>AI không phân tích được (ErrorCode); báo cáo vẫn có phần tổng hợp từ nhật ký.</summary>
        public const string Failed = "FAILED";

        public static readonly string[] All = { Pending, Ready, Failed };
    }

    /// <summary>post_assessment_campaigns.status (canonical v3.19).</summary>
    public static class PostAssessmentCampaign
    {
        /// <summary>Being written by the owner; nobody else sees it.</summary>
        public const string Draft = "DRAFT";
        /// <summary>Opened, waiting for its start day (the heads get their task then).</summary>
        public const string Scheduled = "SCHEDULED";
        public const string Open = "OPEN";
        public const string Closed = "CLOSED";
        public const string Cancelled = "CANCELLED";
        public const string Archived = "ARCHIVED";

        public static readonly string[] All = { Draft, Scheduled, Open, Closed, Cancelled, Archived };
    }

    /// <summary>practical_task_sections.status (canonical v3.20).</summary>
    public static class PaperSection
    {
        public const string Active = "ACTIVE";
        /// <summary>Taken out of the paper.</summary>
        public const string Archived = "ARCHIVED";
    }

    /// <summary>task_answer_files.status (canonical v3.20).</summary>
    public static class AnswerFile
    {
        public const string Uploading = "UPLOADING";
        public const string Ready = "READY";
        /// <summary>Replaced or taken out by the employee: the stored bytes are gone, the row stays.</summary>
        public const string Removed = "REMOVED";
    }

    /// <summary>post_assessment_manager_tasks.status (canonical v3.19).</summary>
    public static class PostAssessmentTask
    {
        /// <summary>The campaign waits for its start day.</summary>
        public const string Waiting = "WAITING";
        /// <summary>The person in charge has it and has not handed out the paper yet.</summary>
        public const string Open = "OPEN";
        public const string Assigned = "ASSIGNED";
        public const string Skipped = "SKIPPED";
        public const string Published = "PUBLISHED";
        /// <summary>The campaign was cancelled or the department left it.</summary>
        public const string Cancelled = "CANCELLED";

        public static readonly string[] All = { Waiting, Open, Assigned, Skipped, Published, Cancelled };
    }

    /// <summary>Mức rủi ro: proctoring_behavior_reports.risk_level / ai_level.</summary>
    public static class RiskLevel
    {
        public const string Low = "LOW";
        public const string Medium = "MEDIUM";
        public const string High = "HIGH";

        public static readonly string[] All = { Low, Medium, High };
    }
}
