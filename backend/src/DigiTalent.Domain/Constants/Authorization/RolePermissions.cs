namespace DigiTalent.Domain.Constants.Authorization;

/// <summary>
/// MA TRẬN QUYỀN MẶC ĐỊNH (chép từ ma trận quyền chuẩn trong doc 09 mục 6 & 7) — dùng để SEED bảng role_permissions.
///
/// Lúc chạy, quyền được đọc từ database (bảng role_permissions), KHÔNG đọc từ file này:
/// The four role policies are fixed for this release and seeded into role_permissions.
/// </summary>
public static class RolePermissions
{
    public static readonly IReadOnlyDictionary<string, string[]> Defaults = new Dictionary<string, string[]>
    {
        [Roles.Research] = new[]
        {
            Permissions.Research.ManageCourses,
            // R&D decides on the course versions DigiTalent publishes (the owner only when the company has no R&D).
            Permissions.Learning.ReviewCourseUpdate,
            Permissions.Account.ViewOwn,
            Permissions.Account.UpdateOwnProfile,
            Permissions.Account.ChangeOwnPassword,
            // R&D receives RND_REVIEW_REQUESTED and COURSE_UPDATE_AVAILABLE: the topbar bell reads them.
            Permissions.Notification.ReadOwn,
            Permissions.Notification.MarkRead,
            Permissions.Notification.SignalRConnect,
            // Bản tin năng lực số & AI: R&D đọc tin để cập nhật nội dung khóa học.
            Permissions.DigitalNews.Read,
            Permissions.DigitalNews.Refresh,
            // Đánh giá sau học: requests to write or grade a paper sent to the company's R&D (RD-02).
            Permissions.PostAssessment.SupportHandle,
            Permissions.PostAssessment.PaperManage,
            Permissions.PostAssessment.Grade,
        },
        [Roles.Owner] = new[]
        {
            Permissions.Research.ManageCourses,
            Permissions.Research.Configure,
            Permissions.Account.ViewOwn,
            Permissions.Account.UpdateOwnProfile,
            Permissions.Account.ChangeOwnPassword,

            // Members & roles (OW-02, OW-03, OW-13): OWNER administers the enterprise.
            Permissions.UserRole.UserRead,
            Permissions.UserRole.UserCreate,
            Permissions.UserRole.UserUpdate,
            Permissions.UserRole.UserLockUnlock,
            Permissions.UserRole.RoleRead,
            Permissions.UserRole.RoleAssignBusiness,

            Permissions.Department.Read,
            Permissions.Department.CreateUpdate,
            Permissions.JobFamily.Read,
            Permissions.JobFamily.CreateUpdate,
            Permissions.JobPosition.Read,
            Permissions.JobPosition.CreateUpdate,
            Permissions.JobGrade.Read,
            Permissions.JobGrade.Manage,
            Permissions.Employee.Read,
            Permissions.Employee.CreateUpdate,
            Permissions.Employee.Transfer,
            Permissions.Employee.ArchiveRestore,
            Permissions.Employee.ManageManagerAssignment,

            Permissions.Competency.CategoryRead,
            Permissions.Competency.CategoryManage,
            Permissions.Competency.Read,
            Permissions.Competency.CreateUpdate,
            Permissions.Competency.Manage,
            Permissions.Competency.PositionRequirementRead,
            Permissions.Competency.PositionRequirementCreateUpdate,
            Permissions.Competency.PositionRequirementManage,
            Permissions.Competency.ProfileRead,
            Permissions.Competency.ProfileOverride,
            Permissions.Competency.EvidenceRead,
            Permissions.Competency.EvidenceCreateManual,

            Permissions.Learning.ReadCatalog,
            Permissions.Learning.CreateAssignment,
            Permissions.Learning.ReadAssignment,
            Permissions.Learning.CancelAssignment,
            Permissions.Learning.ReadProgress,
            // Course versions published by DigiTalent reach the organization only when it applies them.
            Permissions.Learning.ReviewCourseUpdate,
            // Internal organization content, explicitly approved for OWNER.
            Permissions.Learning.Create,
            Permissions.Learning.Update,
            Permissions.Learning.PublishUnpublish,
            Permissions.Learning.Archive,
            Permissions.Learning.ManageCompetencies,
            Permissions.Learning.UploadMaterial,
            Permissions.Learning.DeleteArchiveMaterial,

            Permissions.Assessment.Read,
            Permissions.Assessment.QuestionBankRead,
            Permissions.Assessment.QuestionCreateUpdate,
            Permissions.Assessment.QuestionAiGenerateDraft,
            Permissions.Assessment.QuestionApprovePublish,
            Permissions.Assessment.CreateUpdate,
            Permissions.Assessment.PublishClose,
            Permissions.Assessment.AttemptReadResult,
            Permissions.Assessment.AttemptRegradeOverride,
            Permissions.Assessment.ResultExport,

            Permissions.Certificate.ManageTemplate,
            Permissions.Certificate.IssueAuto,
            Permissions.Certificate.IssueManual,
            Permissions.Certificate.Read,
            Permissions.Certificate.DownloadPdf,
            Permissions.Certificate.Revoke,
            Permissions.Certificate.Renew,
            Permissions.Certificate.ReadVerificationLog,

            Permissions.Intelligence.SkillGapCalculate,
            Permissions.Intelligence.SkillGapRead,
            Permissions.Intelligence.RecommendationGenerate,
            Permissions.Intelligence.RecommendationRead,
            Permissions.Intelligence.TrainingRiskCalculate,
            Permissions.Intelligence.TrainingRiskRead,
            Permissions.Intelligence.ReadinessCalculate,
            Permissions.Intelligence.ReadinessRead,
            Permissions.Intelligence.CareerReadinessRead,
            Permissions.Intelligence.AiExplanationRead,
            Permissions.Intelligence.ScoringConfigManage,

            // Owner của SME không có Manager: tự giao nhiệm vụ và chấm minh chứng (OW-35..39).
            Permissions.Task.Create,
            Permissions.Task.Assign,
            Permissions.Task.Evaluate,
            Permissions.Task.Read,
            Permissions.Task.AttachmentDownload,

            Permissions.Dashboard.HrCompanyRead,
            Permissions.Dashboard.CompetencyHeatmapRead,
            Permissions.Dashboard.ReportExport,

            Permissions.Notification.ReadOwn,
            Permissions.Notification.MarkRead,
            Permissions.Notification.Send,
            Permissions.Notification.SignalRConnect,

            Permissions.System.FileDownloadAuthorized,
            Permissions.System.FileUploadMaterial,
            Permissions.System.AuditLogReadDepartment,
            Permissions.System.BusinessConfigManage,

            Permissions.Assistant.Chat,
            Permissions.Trial.Manage,

            // Báo cáo hành vi khi làm bài cuối khóa (trong Khoảng trống năng lực OW-21).
            Permissions.BehaviorReport.Read,
            Permissions.BehaviorReport.Analyze,

            // Đánh giá sau học: đợt đánh giá + nhiệm vụ "Các trưởng phòng" / làm thay trưởng phòng.
            Permissions.PostAssessment.CampaignManage,
            Permissions.PostAssessment.CampaignRead,
            Permissions.PostAssessment.TaskManage,
            Permissions.PostAssessment.PaperManage,
            Permissions.PostAssessment.Grade,
            Permissions.PostAssessment.SupportRequest,
            Permissions.PostAssessment.ReportRead,

            Permissions.DigitalNews.Read,
            Permissions.DigitalNews.Refresh,

            Permissions.Feedback.Create,
            Permissions.Feedback.ReadOwn,
        },

        [Roles.Manager] = new[]
        {
            // Đánh giá sau học: nhiệm vụ của bộ phận mình đang làm trưởng phòng.
            Permissions.PostAssessment.CampaignRead,
            Permissions.PostAssessment.TaskManage,
            Permissions.PostAssessment.PaperManage,
            Permissions.PostAssessment.Grade,
            Permissions.PostAssessment.SupportRequest,
            Permissions.PostAssessment.ReportRead,

            Permissions.Account.ViewOwn,
            Permissions.Account.UpdateOwnProfile,
            Permissions.Account.ChangeOwnPassword,

            Permissions.Department.Read,
            Permissions.JobFamily.Read,
            Permissions.JobPosition.Read,
            Permissions.JobGrade.Read,
            Permissions.Employee.Read,

            Permissions.Competency.CategoryRead,
            Permissions.Competency.Read,
            Permissions.Competency.PositionRequirementRead,
            Permissions.Competency.ProfileRead,
            Permissions.Competency.EvidenceRead,
            Permissions.Competency.EvidenceApproveConfirm,

            Permissions.Learning.ReadCatalog,
            Permissions.Learning.ReadAssignment,
            Permissions.Learning.ReadProgress,
            // Menu "Cá nhân" của Manager dùng lại trang Employee (EM-*): tự học, làm bài, nộp nhiệm vụ của chính mình
            Permissions.Learning.CompleteLesson,
            Permissions.Learning.DownloadViewMaterial,

            Permissions.Assessment.Read,
            Permissions.Assessment.ResultExport,
            Permissions.Assessment.AttemptStart,
            Permissions.Assessment.AttemptSubmit,
            Permissions.Assessment.AttemptReadResult,

            Permissions.Certificate.Read,
            Permissions.Certificate.DownloadPdf,

            Permissions.Intelligence.SkillGapCalculate,
            Permissions.Intelligence.SkillGapRead,
            Permissions.Intelligence.RecommendationRead,
            Permissions.Intelligence.TrainingRiskRead,
            Permissions.Intelligence.ReadinessRead,

            Permissions.Task.SuggestionGenerate,
            Permissions.Task.Create,
            Permissions.Task.Assign,
            Permissions.Task.Read,
            Permissions.Task.UpdateProgress,
            Permissions.Task.Reopen,
            Permissions.Task.Cancel,
            Permissions.Task.AttachmentDownload,
            Permissions.Task.Submit,

            Permissions.Dashboard.DepartmentRead,
            Permissions.Dashboard.EmployeeRead,
            Permissions.Dashboard.CompetencyHeatmapRead,
            Permissions.Dashboard.ReportExport,

            Permissions.Notification.ReadOwn,
            Permissions.Notification.MarkRead,
            Permissions.Notification.Send,
            Permissions.Notification.SignalRConnect,

            Permissions.System.FileUploadTaskSubmission,
            Permissions.System.FileDownloadAuthorized,
            Permissions.System.AuditLogReadDepartment,

            Permissions.Assistant.Chat,

            Permissions.DigitalNews.Read,

            Permissions.Feedback.Create,
            Permissions.Feedback.ReadOwn,
        },

        [Roles.PlatformAdmin] = new[]
        {
            Permissions.Account.ViewOwn,
            Permissions.Notification.ReadOwn,
            Permissions.Notification.MarkRead,
            Permissions.Account.UpdateOwnProfile,
            Permissions.Account.ChangeOwnPassword,
            Permissions.System.AuditLogReadSystem,
            Permissions.System.SystemConfigManage,

            Permissions.Platform.OrganizationRead,
            Permissions.Platform.OrganizationManage,
            Permissions.Platform.UserRead,
            Permissions.Platform.UserManage,
            Permissions.Platform.CatalogRead,
            Permissions.Platform.CatalogManage,
            Permissions.Platform.CommerceRead,
            Permissions.Platform.TrialManage,
            Permissions.Platform.AssessmentSupportManage,

            Permissions.Feedback.ReadAll,
            Permissions.Feedback.Manage,
        },

        [Roles.Mentor] = new[]
        {
            Permissions.Account.ViewOwn,
            Permissions.Account.UpdateOwnProfile,
            Permissions.Account.ChangeOwnPassword,
            Permissions.Notification.ReadOwn,
            Permissions.Notification.MarkRead,
            Permissions.Notification.SignalRConnect,

            Permissions.Trial.Review,

            // Đánh giá sau học: the requests a Platform Admin assigned to this mentor (MT-08..MT-10).
            Permissions.PostAssessment.SupportHandle,
            Permissions.PostAssessment.PaperManage,
            Permissions.PostAssessment.Grade,
        },

        [Roles.Employee] = new[]
        {
            Permissions.Account.ViewOwn,
            Permissions.Account.UpdateOwnProfile,
            Permissions.Account.ChangeOwnPassword,

            Permissions.Department.Read,
            Permissions.JobFamily.Read,
            Permissions.JobPosition.Read,

            Permissions.Competency.CategoryRead,
            Permissions.Competency.Read,
            Permissions.Competency.PositionRequirementRead,
            Permissions.Competency.ProfileRead,
            Permissions.Competency.EvidenceRead,

            Permissions.Learning.ReadCatalog,
            Permissions.Learning.ReadAssignment,
            Permissions.Learning.ReadProgress,
            Permissions.Learning.CompleteLesson,
            Permissions.Learning.SelfEnroll,
            Permissions.Learning.DownloadViewMaterial,

            Permissions.Assessment.Read,
            Permissions.Assessment.AttemptStart,
            Permissions.Assessment.AttemptSubmit,
            Permissions.Assessment.AttemptReadResult,

            Permissions.Certificate.Read,
            Permissions.Certificate.DownloadPdf,
            Permissions.Certificate.VerifyPublic,

            Permissions.Intelligence.SkillGapRead,
            Permissions.Intelligence.RecommendationRead,
            Permissions.Intelligence.ReadinessRead,

            Permissions.Task.Read,
            Permissions.Task.UpdateProgress,
            Permissions.Task.Submit,
            Permissions.Task.AttachmentDownload,

            Permissions.Dashboard.EmployeeRead,

            Permissions.Notification.ReadOwn,
            Permissions.Notification.MarkRead,
            Permissions.Notification.SignalRConnect,

            Permissions.System.FileUploadTaskSubmission,
            Permissions.System.FileDownloadAuthorized,

            Permissions.Assistant.Chat,
            Permissions.DigitalNews.Read,

            Permissions.Feedback.Create,
            Permissions.Feedback.ReadOwn,
        },
    };
}
