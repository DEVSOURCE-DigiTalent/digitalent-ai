using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.Realtime;
using DigiTalent.Application.UseCases.Reports.GetCourseProgress;
using DigiTalent.Application.UseCases.Reports.GetLearningActivity;
using DigiTalent.Application.UseCases.ReportStudio;
using DigiTalent.Application.UseCases.ReportStudio.SuggestInsight;
using DigiTalent.Infrastructure.Events;
using DigiTalent.Infrastructure.Auth;
using DigiTalent.Infrastructure.FileStorage;
using DigiTalent.Infrastructure.Invitations;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Infrastructure.Realtime;
using DigiTalent.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace DigiTalent.Infrastructure;

public static class DependencyInjection
{
    /// <summary>
    /// Đăng ký database và các service kỹ thuật. Được gọi 1 lần trong Program.cs.
    /// </summary>
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        // Database.
        // Schema do file SQL quản lý (xem docs/db), code KHÔNG tự tạo bảng.
        var connectionString = configuration.GetConnectionString("DefaultConnection");

        services.AddDbContext<AppDbContext>(options => options
            .UseNpgsql(connectionString)
            .UseSnakeCaseNamingConvention());

        // Use case chỉ biết IApplicationDbContext → trỏ nó về AppDbContext
        services.AddScoped<IApplicationDbContext>(provider => provider.GetRequiredService<AppDbContext>());

        // Domain event: handler chạy trong transaction của SaveChangesAsync, tác vụ ngoài chạy sau commit
        services.AddScoped<IDomainEventDispatcher, DomainEventDispatcher>();
        services.AddScoped<AfterCommitQueue>();
        services.AddScoped<IAfterCommitQueue>(provider => provider.GetRequiredService<AfterCommitQueue>());

        // Realtime: AppDbContext báo dòng vừa lưu, bộ phát gộp rồi gửi tín hiệu (IRealtimeSignalSender nằm ở Api)
        // Mặc định không gửi đi đâu; Api đăng ký bộ gửi qua hub đè lên.
        services.TryAddSingleton<IRealtimeSignalSender, NoRealtimeSignalSender>();
        services.AddSingleton<RealtimeBroadcaster>();
        services.AddScoped<IDataChangeSink, DataChangeSink>();

        // Đăng nhập: tạo token + mã hóa mật khẩu
        var jwtSettings = configuration.GetSection("Jwt").Get<JwtSettings>() ?? new JwtSettings();
        services.AddSingleton(jwtSettings);
        services.AddScoped<IJwtTokenService, JwtTokenService>();
        services.AddScoped<IPasswordHasher, PasswordHasher>();

        // Phân quyền: đọc quyền của role từ database, có cache
        services.AddMemoryCache();
        services.AddHttpContextAccessor();
        // Singleton: không giữ trạng thái (đọc request qua IHttpContextAccessor) và được dùng trong ITrialEmailSender (singleton).
        services.AddSingleton<IAppUrlResolver, AppUrlResolver>();
        services.AddScoped<IPermissionReader, PermissionReader>();

        // Lưu trữ file (File Storage): hỗ trợ "Local" (đĩa cục bộ) hoặc "Minio" (S3-compatible object storage)
        var fileStorageSettings = configuration.GetSection("FileStorage").Get<FileStorageSettings>() ?? new FileStorageSettings();
        ApplyLegacyMinioConfiguration(configuration, fileStorageSettings);
        services.AddSingleton(fileStorageSettings);

        if (string.Equals(fileStorageSettings.Provider, "Minio", StringComparison.OrdinalIgnoreCase))
        {
            services.AddSingleton<MinioFileStorageService>();
            services.AddSingleton<IFileStorageService>(sp => sp.GetRequiredService<MinioFileStorageService>());
            services.AddSingleton<IDirectFileStorageService>(sp => sp.GetRequiredService<MinioFileStorageService>());
            services.AddSingleton<IChunkedFileFinalizer>(sp => sp.GetRequiredService<MinioFileStorageService>());
        }
        else
        {
            services.AddSingleton<IFileStorageService, LocalFileStorageService>();
        }

        // Platform course builder: rich text sanitizer and signed links to uploaded media
        services.AddSingleton<IHtmlContentSanitizer, DigiTalent.Infrastructure.Content.HtmlContentSanitizer>();
        services.AddSingleton<IPlatformAssetUrlSigner, DigiTalent.Infrastructure.Content.PlatformAssetUrlSigner>();
        services.AddSingleton<IPlatformAssetUploadSigner, DigiTalent.Infrastructure.Content.PlatformAssetUploadSigner>();
        services.AddSingleton<IProctoringRecordingUrlSigner, DigiTalent.Infrastructure.Content.ProctoringRecordingUrlSigner>();
        services.AddSingleton<IAssessmentFileUrlSigner, DigiTalent.Infrastructure.Content.AssessmentFileUrlSigner>();

        // Audit Logging
        services.AddScoped<IAuditService, AuditService>();

        // Chatbot trợ lý AI (Assistant:Provider = Claude | Gemini). Khóa API lấy từ Assistant__ApiKey,
        // hoặc ANTHROPIC_API_KEY (Claude) / GEMINI_API_KEY (Gemini).
        var assistantSettings = configuration.GetSection("Assistant").Get<DigiTalent.Infrastructure.Assistant.AssistantSettings>()
            ?? new DigiTalent.Infrastructure.Assistant.AssistantSettings();
        services.AddSingleton(assistantSettings);
        if (assistantSettings.IsGemini)
        {
            services.AddHttpClient<IAssistantChatModel, DigiTalent.Infrastructure.Assistant.GeminiAssistantChatModel>(
                // Mỗi lượt gọi tối đa 45 s: mô hình quá tải thường treo thay vì trả 503 → sớm chuyển sang mô hình dự phòng.
                client => client.Timeout = TimeSpan.FromSeconds(45));
        }
        else
        {
            services.AddSingleton<IAssistantChatModel, DigiTalent.Infrastructure.Assistant.ClaudeAssistantChatModel>();
        }

        // Individual Commerce & Registration (v3.0)
        services.Configure<DigiTalent.Application.IndividualCommerce.IndividualCommerceOptions>(
            configuration.GetSection(DigiTalent.Application.IndividualCommerce.IndividualCommerceOptions.SectionName));
        services.AddScoped<DigiTalent.Application.IndividualCommerce.IOtpHashingService, DigiTalent.Infrastructure.IndividualCommerce.OtpHashingService>();
        services.AddSingleton<DigiTalent.Application.IndividualCommerce.IIndividualPlanCatalog, DigiTalent.Infrastructure.IndividualCommerce.IndividualPlanCatalog>();
        services.AddScoped<DigiTalent.Application.IndividualCommerce.IIndividualEmailSender, DigiTalent.Infrastructure.IndividualCommerce.SmtpIndividualEmailSender>();
        services.AddHttpClient<DigiTalent.Application.IndividualCommerce.IPayOSService, DigiTalent.Infrastructure.IndividualCommerce.PayOSService>(
            client => client.Timeout = TimeSpan.FromSeconds(20));
        services.AddScoped<DigiTalent.Application.IndividualCommerce.IndividualCommerceService>();

        // Personal Learning (Learner Workspace)
        services.AddScoped<DigiTalent.Application.PersonalLearning.Services.IPersonalLearningService, DigiTalent.Infrastructure.PersonalLearning.PersonalLearningService>();

        // Member invitations reuse the configured SMTP sender. Local debug links are explicit only.
        var invitationSettings = configuration.GetSection("Invitations").Get<InvitationSettings>() ?? new InvitationSettings();
        services.AddSingleton(invitationSettings);
        var smtp = configuration.GetSection("IndividualCommerce:Smtp");
        services.AddScoped<IInvitationSender>(provider =>
            !string.IsNullOrWhiteSpace(smtp["Host"]) &&
            !string.IsNullOrWhiteSpace(smtp["UserName"]) &&
            !string.IsNullOrWhiteSpace(smtp["Password"]) &&
            !string.IsNullOrWhiteSpace(smtp["FromEmail"])
                ? ActivatorUtilities.CreateInstance<SmtpInvitationSender>(provider)
                : ActivatorUtilities.CreateInstance<LoggingInvitationSender>(provider));

        // Email OTP verification for Business Owner registration
        services.AddScoped<IEmailVerificationSender, EmailVerificationSender>();

        // General App Email Sender for announcements, assignments and reminders
        services.AddScoped<IAppEmailSender, DigiTalent.Infrastructure.Email.SmtpAppEmailSender>();

        // Gemini AI evaluation
        services.AddHttpClient<IGeminiService, DigiTalent.Infrastructure.AI.GeminiService>();

        // Circulars of the course builder's AI downloaded as Word (PA-19, schema v3.14)
        services.AddSingleton<ICircularDocumentWriter, DigiTalent.Infrastructure.Documents.CircularWordWriter>();
        services.AddSingleton<IReportStudioWorkbookWriter, DigiTalent.Infrastructure.Documents.ReportStudioWorkbookWriter>();
        services.AddSingleton<IAssessmentReportWorkbookWriter, DigiTalent.Infrastructure.Documents.AssessmentReportWorkbookWriter>();
        services.AddHttpClient<IReportStudioInsightProvider, DigiTalent.Infrastructure.AI.ReportStudioGeminiProvider>();
        services.AddScoped<GetLearningActivityUseCase>();
        services.AddScoped<GetCourseProgressUseCase>();
        services.AddScoped<ReportStudioDataReader>();
        // ... and read from a Word file by the AI into the framework template (the same Gemini client)
        services.AddSingleton<IDocumentTextReader, DigiTalent.Infrastructure.Documents.DocumentTextReader>();
        services.AddTransient<ICircularAiReader>(provider => (DigiTalent.Infrastructure.AI.GeminiService)provider.GetRequiredService<IGeminiService>());

        // Phụ đề video bằng AI (Gemini Files API): video tới 500 MB nên không đặt timeout chung cho HttpClient —
        // mỗi bước tự giới hạn thời gian. Việc chạy nền, mỗi lần một video (docs/specs/2026-11-24-ai-video-captions.md).
        services.AddHttpClient<ICaptionTranscriber, DigiTalent.Infrastructure.AI.GeminiCaptionTranscriber>(
            client => client.Timeout = Timeout.InfiniteTimeSpan);
        services.AddSingleton<DigiTalent.Infrastructure.BackgroundServices.CaptionJobQueue>();
        services.AddSingleton<ICaptionJobQueue>(sp => sp.GetRequiredService<DigiTalent.Infrastructure.BackgroundServices.CaptionJobQueue>());
        services.AddHostedService<DigiTalent.Infrastructure.BackgroundServices.CaptionWorker>();

        // Video ngôn ngữ ký hiệu (docs/specs/2026-11-24-sign-language-video.md): nhân vật 3D do trình duyệt dựng rồi máy chủ
        // ghép bằng FFmpeg (mặc định), hoặc ghép video của một người ra dấu (đường dẫn, thư mục tạm, chất lượng: mục "SignVideo").
        var signVideoSettings = configuration.GetSection(DigiTalent.Infrastructure.SignVideoRendering.SignVideoSettings.SectionName)
            .Get<DigiTalent.Infrastructure.SignVideoRendering.SignVideoSettings>() ?? new DigiTalent.Infrastructure.SignVideoRendering.SignVideoSettings();
        services.AddSingleton(signVideoSettings);
        services.AddSingleton<DigiTalent.Infrastructure.SignVideoRendering.FfmpegToolCheck>();
        services.AddSingleton<ISignAvatarTrackStore, DigiTalent.Infrastructure.SignVideoRendering.SignAvatarTrackStore>();
        services.AddSingleton<ISignVideoRenderer, DigiTalent.Infrastructure.SignVideoRendering.ClipSequenceRenderer>();
        services.AddSingleton<ISignVideoRenderer, DigiTalent.Infrastructure.SignVideoRendering.AvatarMotionRenderer>();
        services.AddSingleton<DigiTalent.Infrastructure.BackgroundServices.SignVideoJobQueue>();
        services.AddSingleton<ISignVideoJobQueue>(sp => sp.GetRequiredService<DigiTalent.Infrastructure.BackgroundServices.SignVideoJobQueue>());
        services.AddHostedService<DigiTalent.Infrastructure.BackgroundServices.SignVideoWorker>();

        // Background Service: Auto-remind approaching deadlines
        services.AddHostedService<DigiTalent.Infrastructure.BackgroundServices.DeadlineReminderBackgroundService>();

        // New course content with a grace period: hourly reminders, then the move to the new content.
        services.AddHostedService<DigiTalent.Infrastructure.BackgroundServices.CourseGraceBackgroundService>();
        // Đánh giá sau học: mở các đợt đã đến ngày bắt đầu (mỗi giờ).
        services.AddHostedService<DigiTalent.Infrastructure.BackgroundServices.PostAssessmentBackgroundService>();

        // Exam recordings: files deleted 90 days after the decision (or the survey report), once a day.
        services.AddHostedService<DigiTalent.Infrastructure.BackgroundServices.ProctoringRecordingRetentionService>();

        // Mua khóa học qua payOS (canonical v3.16): khóa chỉ mở khi đã nhận tiền; job đối soát hỏi payOS các giao dịch còn chờ.
        services.Configure<DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CoursePaymentOptions>(
            configuration.GetSection(DigiTalent.Application.UseCases.Learning.Courses.CoursePayments.CoursePaymentOptions.SectionName));
        services.AddHostedService<DigiTalent.Infrastructure.BackgroundServices.CoursePaymentReconciliationService>();

        // Báo cáo hành vi khi làm bài cuối khóa: AI phân tích nhật ký giám sát ở nền sau khi nộp bài (canonical v3.10).
        services.AddSingleton<DigiTalent.Infrastructure.BackgroundServices.BehaviorAnalysisQueue>();
        services.AddSingleton<IBehaviorAnalysisQueue>(provider =>
            provider.GetRequiredService<DigiTalent.Infrastructure.BackgroundServices.BehaviorAnalysisQueue>());
        services.AddHostedService<DigiTalent.Infrastructure.BackgroundServices.BehaviorAnalysisBackgroundService>();

        // Bản tin năng lực số & AI (canonical v3.15): đọc RSS / Atom của các nguồn chính thống ở nền (mục "DigitalNews").
        var digitalNewsOptions = configuration.GetSection(DigiTalent.Application.UseCases.News.DigitalNewsOptions.SectionName)
            .Get<DigiTalent.Application.UseCases.News.DigitalNewsOptions>() ?? new DigiTalent.Application.UseCases.News.DigitalNewsOptions();
        services.AddSingleton(digitalNewsOptions);
        services.AddHttpClient<INewsFeedReader, DigiTalent.Infrastructure.NewsFeeds.RssNewsFeedReader>(
                // Each read sets its own limit (FeedTimeoutSeconds); this is only the outer bound.
                client => client.Timeout = TimeSpan.FromMinutes(2))
            .ConfigurePrimaryHttpMessageHandler(DigiTalent.Infrastructure.NewsFeeds.RssNewsFeedReader.CreateHandler);
        services.AddHostedService<DigiTalent.Infrastructure.BackgroundServices.DigitalNewsBackgroundService>();

        return services;
    }

    private static void ApplyLegacyMinioConfiguration(IConfiguration configuration, FileStorageSettings settings)
    {
        var legacyEndpoint = configuration["MinIO:Endpoint"];
        var legacyAccessKey = configuration["MinIO:AccessKey"];
        var legacySecretKey = configuration["MinIO:SecretKey"];
        var legacyBucket = configuration["MinIO:Bucket"];
        var legacyUseSsl = configuration["MinIO:UseSSL"];

        if (string.IsNullOrWhiteSpace(settings.MinioEndpoint) && !string.IsNullOrWhiteSpace(legacyEndpoint))
            settings.MinioEndpoint = legacyEndpoint;
        if (string.IsNullOrWhiteSpace(settings.MinioAccessKey) && !string.IsNullOrWhiteSpace(legacyAccessKey))
            settings.MinioAccessKey = legacyAccessKey;
        if (string.IsNullOrWhiteSpace(settings.MinioSecretKey) && !string.IsNullOrWhiteSpace(legacySecretKey))
            settings.MinioSecretKey = legacySecretKey;
        if (!string.IsNullOrWhiteSpace(legacyBucket) && string.IsNullOrWhiteSpace(configuration["FileStorage:MinioBucketName"]))
            settings.MinioBucketName = legacyBucket;
        if (bool.TryParse(legacyUseSsl, out var useSsl) && string.IsNullOrWhiteSpace(configuration["FileStorage:MinioUseSsl"]))
            settings.MinioUseSsl = useSsl;

        if (string.IsNullOrWhiteSpace(configuration["FileStorage:Provider"]) && !string.IsNullOrWhiteSpace(settings.MinioEndpoint))
            settings.Provider = "Minio";
    }
}
