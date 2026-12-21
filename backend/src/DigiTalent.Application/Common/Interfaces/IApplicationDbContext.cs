using DigiTalent.Domain.Common;
using DigiTalent.Domain.Entities;
using DigiTalent.Domain.Entities.Learner;
using Microsoft.EntityFrameworkCore;

namespace DigiTalent.Application.Common.Interfaces;

/// <summary>
/// Use case làm việc với database qua interface này (không dùng thẳng AppDbContext).
/// Mỗi DbSet là 1 bảng. Thêm entity mới → thêm DbSet ở đây VÀ trong AppDbContext.cs.
/// Schema chuẩn: docs/database/DigiTalent_AI_Canonical_v2_3.sql.
/// </summary>
public interface IApplicationDbContext
{
    // Auth
    DbSet<Permission> Permissions { get; }
    DbSet<RefreshToken> RefreshTokens { get; }
    DbSet<Role> Roles { get; }
    DbSet<RolePermission> RolePermissions { get; }
    DbSet<User> Users { get; }
    DbSet<UserRole> UserRoles { get; }
    DbSet<PasswordResetToken> PasswordResetTokens { get; }

    // Organization & Job Architecture
    DbSet<Department> Departments { get; }
    DbSet<Employee> Employees { get; }
    DbSet<JobFamily> JobFamilies { get; }
    DbSet<JobGrade> JobGrades { get; }
    DbSet<JobPosition> JobPositions { get; }
    DbSet<MemberInvitation> MemberInvitations { get; }
    DbSet<Organization> Organizations { get; }

    // Competency & Position Requirements
    DbSet<Competency> Competencies { get; }
    DbSet<CompetencyCategory> CompetencyCategories { get; }
    DbSet<CompetencyEvaluationResult> CompetencyEvaluationResults { get; }
    DbSet<CompetencyEvidence> CompetencyEvidences { get; }
    DbSet<CompetencyFramework> CompetencyFrameworks { get; }
    DbSet<CompetencyFrameworkMapping> CompetencyFrameworkMappings { get; }
    DbSet<CompetencyLevelCriterion> CompetencyLevelCriteria { get; }
    DbSet<EmployeeCompetencyProfile> EmployeeCompetencyProfiles { get; }
    DbSet<PositionRequirementItem> PositionRequirementItems { get; }
    DbSet<PositionRequirementSet> PositionRequirementSets { get; }
    DbSet<CapabilityBaseline> CapabilityBaselines { get; }
    DbSet<CapabilityBaselineAnswer> CapabilityBaselineAnswers { get; }
    DbSet<CapabilityCeiling> CapabilityCeilings { get; }

    // Learning (khóa học)
    DbSet<Course> Courses { get; }
    DbSet<CourseAssignment> CourseAssignments { get; }
    DbSet<CourseCompetency> CourseCompetencies { get; }
    DbSet<CourseLearningOutcome> CourseLearningOutcomes { get; }
    DbSet<CourseModule> CourseModules { get; }
    DbSet<CoursePrerequisite> CoursePrerequisites { get; }
    DbSet<CourseFinalSubmission> CourseFinalSubmissions { get; }
    DbSet<CoursePreAssessment> CoursePreAssessments { get; }
    DbSet<ExamChoiceAnswer> ExamChoiceAnswers { get; }
    DbSet<ProctoringSession> ProctoringSessions { get; }
    DbSet<ProctoringRecording> ProctoringRecordings { get; }
    DbSet<ProctoringEvent> ProctoringEvents { get; }
    DbSet<PulseAiReview> PulseAiReviews { get; }
    DbSet<ProctoringBehaviorReport> ProctoringBehaviorReports { get; }
    DbSet<Enrollment> Enrollments { get; }
    DbSet<LearningMaterial> LearningMaterials { get; }
    DbSet<Lesson> Lessons { get; }
    DbSet<LessonLearningOutcome> LessonLearningOutcomes { get; }
    DbSet<LessonProgress> LessonProgresses { get; }
    DbSet<TrainingBatch> TrainingBatches { get; }
    DbSet<TrainingBatchEmployee> TrainingBatchEmployees { get; }

    // Task (bài tập thực hành)
    DbSet<AssignedTaskTarget> AssignedTaskTargets { get; }
    DbSet<PracticalTaskTarget> PracticalTaskTargets { get; }
    DbSet<PracticalTaskTemplate> PracticalTaskTemplates { get; }
    DbSet<TaskAssignment> TaskAssignments { get; }
    DbSet<TaskEvaluation> TaskEvaluations { get; }
    DbSet<TaskSubmission> TaskSubmissions { get; }
    DbSet<TaskSubmissionFile> TaskSubmissionFiles { get; }

    // Assessment (kiểm tra)
    DbSet<Assessment> Assessments { get; }
    DbSet<AssessmentAnswer> AssessmentAnswers { get; }
    DbSet<AssessmentAttempt> AssessmentAttempts { get; }
    DbSet<AssessmentQuestion> AssessmentQuestions { get; }
    DbSet<Question> Questions { get; }
    DbSet<QuestionBank> QuestionBanks { get; }
    DbSet<QuestionOption> QuestionOptions { get; }

    // Certificate
    DbSet<Certificate> Certificates { get; }
    DbSet<CertificateTemplate> CertificateTemplates { get; }
    DbSet<CertificateVerificationLog> CertificateVerificationLogs { get; }

    // Intelligence (chấm điểm, phân tích)
    DbSet<ReadinessScore> ReadinessScores { get; }
    DbSet<ScoringConfig> ScoringConfigs { get; }
    DbSet<ScoringConfigItem> ScoringConfigItems { get; }
    DbSet<SkillGapItem> SkillGapItems { get; }
    DbSet<SkillGapRun> SkillGapRuns { get; }
    DbSet<TrainingRiskScore> TrainingRiskScores { get; }
    DbSet<RecommendationReview> RecommendationReviews { get; }

    // Learner Surface (SEP-09)
    DbSet<LearnerProfile> LearnerProfiles { get; }

    DbSet<TrialRegistration> TrialRegistrations { get; }
    DbSet<TrialWorkspace> TrialWorkspaces { get; }
    DbSet<TrialInvitation> TrialInvitations { get; }
    DbSet<TrialAssessment> TrialAssessments { get; }
    DbSet<TrialAssessmentDomain> TrialAssessmentDomains { get; }
    DbSet<PositionDiagnosticAttempt> PositionDiagnosticAttempts { get; }

    // Individual Commerce & Registration (v3.0)
    DbSet<IndividualRegistration> IndividualRegistrations { get; }
    DbSet<IndividualEmailVerificationChallenge> IndividualEmailVerificationChallenges { get; }
    DbSet<IndividualTrialRedemption> IndividualTrialRedemptions { get; }
    DbSet<UserSubscription> UserSubscriptions { get; }
    DbSet<PurchaseDraft> PurchaseDrafts { get; }
    DbSet<Order> Orders { get; }
    DbSet<PaymentEvent> PaymentEvents { get; }
    DbSet<EmailOutboxItem> EmailOutboxItems { get; }

    // Billing
    DbSet<Subscription> Subscriptions { get; }
    DbSet<SubscriptionEntitlement> SubscriptionEntitlements { get; }
    DbSet<Invoice> Invoices { get; }

    // Platform catalog (frameworks, catalog versions, course builder, course orders) — SQL v3.2 sections 12A + 18
    DbSet<PlatformFramework> PlatformFrameworks { get; }
    DbSet<PlatformFrameworkDomain> PlatformFrameworkDomains { get; }
    DbSet<PlatformFrameworkRelease> PlatformFrameworkReleases { get; }
    DbSet<PlatformCourse> PlatformCourses { get; }
    DbSet<PlatformCatalogVersion> PlatformCatalogVersions { get; }
    DbSet<PlatformCatalogCourse> PlatformCatalogCourses { get; }
    DbSet<PlatformCourseModule> PlatformCourseModules { get; }
    DbSet<PlatformModuleBlock> PlatformModuleBlocks { get; }
    DbSet<PlatformSlideItem> PlatformSlideItems { get; }
    DbSet<PlatformModuleQuestion> PlatformModuleQuestions { get; }
    DbSet<PlatformQuestionOption> PlatformQuestionOptions { get; }
    DbSet<PlatformAsset> PlatformAssets { get; }
    DbSet<PlatformAssetCaption> PlatformAssetCaptions { get; }
    DbSet<SignGloss> SignGlosses { get; }
    DbSet<PlatformSignLanguageTrack> PlatformSignLanguageTracks { get; }
    DbSet<PlatformSignLanguageSegment> PlatformSignLanguageSegments { get; }

    /// <summary>Circulars the course builder's AI uses (schema v3.14).</summary>
    DbSet<PlatformCircular> PlatformCirculars { get; }
    DbSet<CourseOrder> CourseOrders { get; }
    /// <summary>Payments of an organization for paid courses through payOS (schema v3.16).</summary>
    DbSet<CoursePayment> CoursePayments { get; }

    /// <summary>Digital-competency &amp; AI news: official sources and the articles read from them (schema v3.15).</summary>
    DbSet<NewsSource> NewsSources { get; }
    DbSet<NewsArticle> NewsArticles { get; }

    // Đánh giá sau học (canonical v3.19)
    DbSet<PostAssessmentCampaign> PostAssessmentCampaigns { get; }
    DbSet<PostAssessmentCampaignDepartment> PostAssessmentCampaignDepartments { get; }
    DbSet<PostAssessmentManagerTask> PostAssessmentManagerTasks { get; }
    DbSet<PaperSection> PaperSections { get; }
    DbSet<PaperQuestion> PaperQuestions { get; }
    DbSet<TaskAnswerFile> TaskAnswerFiles { get; }
    DbSet<TaskSectionResponse> TaskSectionResponses { get; }
    DbSet<TaskChoiceAnswer> TaskChoiceAnswers { get; }
    DbSet<PostAssessmentSupportRequest> PostAssessmentSupportRequests { get; }

    // Shared
    DbSet<UserFeedback> UserFeedbacks { get; }
    DbSet<AuditLog> AuditLogs { get; }
    DbSet<FileObject> FileObjects { get; }
    DbSet<Notification> Notifications { get; }
    DbSet<SystemSetting> SystemSettings { get; }

    /// <summary>
    /// Phát domain event; handler chạy trong cùng transaction ở lần SaveChangesAsync kế tiếp
    /// (spec Sprint 3 §6.4 E1–E4).
    /// </summary>
    void AddDomainEvent(IDomainEvent domainEvent);

    /// <summary>
    /// Chạy nhiều lần SaveChangesAsync trong 1 transaction (VD: cần thứ tự câu lệnh để không vi phạm unique index).
    /// Domain event vẫn được xử lý; tác vụ sau commit chạy khi transaction này commit. Không lồng nhau.
    /// </summary>
    Task ExecuteInTransactionAsync(Func<Task> work, CancellationToken cancellationToken = default);

    /// <summary>
    /// Forgets every tracked change (after a lost optimistic-lock race, so the rows the loser added are not saved by
    /// a later SaveChanges). Entities read before are detached: read them again.
    /// </summary>
    void DiscardChanges();
    Task ExecuteInSerializableTransactionAsync(Func<Task> work, CancellationToken cancellationToken = default);

    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
