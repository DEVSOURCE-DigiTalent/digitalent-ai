using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.Services.Intelligence.Recommendation;
using DigiTalent.Application.Services.Intelligence.SkillGap;
using DigiTalent.Application.UseCases.Competency.Ceilings;
using DigiTalent.Application.UseCases.Intelligence.Analytics;
using DigiTalent.Application.UseCases.Intelligence.SkillGap.Common;
using DigiTalent.Application.UseCases.Me;
using DigiTalent.Application.UseCases.Organization.Members;
using DigiTalent.Application.UseCases.Organization.Workforce;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Application.UseCases.Platform.References;
using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace DigiTalent.Application;

public static class DependencyInjection
{
    /// <summary>
    /// Đăng ký toàn bộ tầng Application. Được gọi 1 lần trong Program.cs.
    /// Viết use case / validator mới KHÔNG cần sửa file này.
    /// </summary>
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        var assembly = typeof(DependencyInjection).Assembly;

        // 1. Tự đăng ký TẤT CẢ use case (mọi class implement IUseCase<,>)
        services.Scan(scan => scan
            .FromAssemblies(assembly)
            .AddClasses(classes => classes
                .AssignableTo(typeof(IUseCase<,>))
                .Where(type => !type.IsGenericTypeDefinition)) // bỏ qua chính ValidationUseCaseDecorator<,>
            .AsImplementedInterfaces()
            .WithScopedLifetime());

        // 2. Bọc mọi use case bằng lớp validate Input
        services.Decorate(typeof(IUseCase<,>), typeof(ValidationUseCaseDecorator<,>));

        // 2b. Tự đăng ký domain event handler (mọi class implement IDomainEventHandler<>)
        services.Scan(scan => scan
            .FromAssemblies(assembly)
            .AddClasses(classes => classes.AssignableTo(typeof(IDomainEventHandler<>)))
            .AsImplementedInterfaces()
            .WithScopedLifetime());

        // 3. Tự đăng ký tất cả validator (class kế thừa AbstractValidator<>)
        services.AddValidatorsFromAssembly(assembly);

        // 4. Tra quyền từ database (dùng cho [HasPermission] và /auth/me)
        services.AddScoped<IPermissionService, PermissionService>();

        // 5. Dịch vụ dùng chung giữa các use case (Scrutor chỉ tự quét IUseCase<,>)
        services.AddScoped<EmployeeScope>();
        services.AddScoped<SkillGapSettingsProvider>();
        services.AddScoped<SkillGapRunService>();
        services.AddScoped<SkillGapRunReader>();
        services.AddScoped<RecommendationWeightsProvider>();
        services.AddScoped<MemberDirectory>();
        services.AddScoped<DigiTalent.Application.UseCases.Organization.Research.EnterpriseResearch>();
        services.AddScoped<DigiTalent.Application.UseCases.Learning.ContentAi.ContentAiAccess>();
        services.AddScoped<DigiTalent.Application.UseCases.Learning.ContentAi.IContentAiCircularSource,
            DigiTalent.Application.UseCases.Learning.ContentAi.ContentAiCirculars>();
        services.AddScoped<WorkforceReader>();
        services.AddScoped<LatestSkillGapRuns>();
        services.AddScoped<AnalyzedEmployees>();

        // 6. Trang cá nhân của nhân viên (/me/*, EM-01..EM-18)
        services.AddScoped<MyEmployeeContext>();
        services.AddScoped<MyCompetencySnapshotBuilder>();
        services.AddScoped<MyLearningProgressService>();
        services.AddScoped<MyCertificateIssuer>();
        services.AddScoped<MyAssessmentService>();
        services.AddScoped<MyTaskReader>();
        services.AddScoped<MyCourseReader>();
        services.AddScoped<MyEnrollmentRules>();
        services.AddScoped<MyAttemptPresenter>();

        // 7. Trang nhân viên Pulse (/me/pulse/*: lộ trình, bài đánh giá trước khi học, bài làm có giám sát)
        //    và hàng chờ chấm bài (/pulse/final-reviews)
        services.TryAddSingleton(TimeProvider.System);
        services.AddScoped<PulseModuleReader>();
        services.AddScoped<PulseCatalogReader>();
        services.AddScoped<PulseLearnerReader>();
        services.AddScoped<PulseRetryPolicyProvider>();
        services.AddScoped<PulseCourseWorkspace>();
        services.AddScoped<PulseQuizReader>();
        services.AddScoped<PulseExamPaper>();
        services.AddScoped<PulseSkipTest>();
        services.AddScoped<PulseFinalReader>();
        services.AddScoped<PulseOutcomeReader>();
        services.AddScoped<PulseReviewScope>();
        services.AddScoped<PulseProctoring>();
        services.AddScoped<PulseRecordingReader>();

        // Báo cáo hành vi khi làm bài cuối khóa (trong OW-21): đọc trong phạm vi người gọi; phân tích AI chạy ở nền.
        services.AddScoped<DigiTalent.Application.UseCases.BehaviorReports.BehaviorReportReader>();
        services.AddScoped<DigiTalent.Application.UseCases.BehaviorReports.ProctoringBehaviorAnalyzer>();

        // Bản tin năng lực số & AI: bản phân tích dựng lại chỉ khi kho tin đổi (một bản cho cả máy chủ).
        services.AddSingleton<DigiTalent.Application.UseCases.News.DigitalNewsCorpusCache>();
        // ... và phân tích xu hướng bằng AI: một bản cho mọi doanh nghiệp, giữ trong bộ nhớ.
        services.AddSingleton<DigiTalent.Application.UseCases.News.DigitalNewsInsightCache>();
        services.TryAddSingleton(new DigiTalent.Application.UseCases.News.DigitalNewsOptions());

        // Đánh giá sau học (đợt + nhiệm vụ của trưởng phòng): phạm vi, người đủ điều kiện, nhiệm vụ, mở đợt theo lịch.
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentAccess>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentCatalog>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentEligibility>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentTasks>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentCampaignForm>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentCampaignReader>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentScheduler>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentReminders>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PaperReader>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PaperEditor>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentAssignments>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.AssignmentEditor>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.AnswerWorkspace>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.AssessmentFiles>();
        // ... chấm, duyệt, công bố (G4) và hỗ trợ của R&D / mentor (G5), báo cáo (G6).
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentSupportScope>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.GradingDesk>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.GradingSheetReader>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.EvaluationWriter>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentSupport>();
        services.AddScoped<DigiTalent.Application.UseCases.PostAssessment.PostAssessmentReportBuilder>();

        // 8. Trần nhà năng lực của doanh nghiệp / phòng ban (OW-05)
        services.AddScoped<CapabilityCeilingReader>();
        services.AddScoped<ReferencePositionMatrixService>();

        // 9. Quản trị nền tảng: phiên bản chương trình và trình soạn khóa học (/platform/catalog/*)
        services.AddScoped<DigiTalent.Application.UseCases.Platform.Catalog.PlatformCatalogEditor>();
        services.AddScoped<DigiTalent.Application.UseCases.Platform.Catalog.PlatformCourseContentReader>();
        services.AddScoped<DigiTalent.Application.UseCases.Platform.Catalog.PlatformPublishChecker>();
        // Phụ đề video bằng AI: một việc chạy nền cho mỗi video (Infrastructure: CaptionWorker)
        services.AddScoped<DigiTalent.Application.UseCases.Platform.Catalog.PlatformCaptionProcessor>();
        // Video ngôn ngữ ký hiệu: khớp phụ đề với từ điển, đọc bản đồ ký hiệu, dựng video chạy nền (Infrastructure: SignVideoWorker)
        services.AddSingleton<DigiTalent.Application.UseCases.Platform.SignLanguageVideo.ISignGlossMatcher, DigiTalent.Application.UseCases.Platform.SignLanguageVideo.SignGlossMatcher>();
        services.AddScoped<DigiTalent.Application.UseCases.Platform.SignLanguageVideo.SignLanguageVideoReader>();
        services.AddScoped<DigiTalent.Application.UseCases.Platform.SignLanguageVideo.SignVideoProcessor>();
        services.AddScoped<DigiTalent.Application.UseCases.Platform.SignLanguageVideo.SignVideoRenderStarter>();

        // 10. Chatbot trợ lý AI: các tool chỉ đọc theo phạm vi quyền của người hỏi
        services.AddScoped<DigiTalent.Application.UseCases.Assistant.AssistantDataReader>();
        services.AddScoped<DigiTalent.Application.UseCases.Assistant.AssistantToolbox>();

        // 11. Dùng thử doanh nghiệp: đề đánh giá tổng hợp ba cấp, nhân viên tham gia và bảng năng lực (/trial, /mentor/trials)
        services.AddScoped<DigiTalent.Application.UseCases.TrialProgram.TrialAssessmentPaper>();
        services.AddScoped<DigiTalent.Application.UseCases.TrialProgram.TrialProgramReader>();

        return services;
    }
}
