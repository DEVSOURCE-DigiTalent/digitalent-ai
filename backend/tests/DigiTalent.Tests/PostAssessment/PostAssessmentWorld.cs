using DigiTalent.Infrastructure.Auth;
using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Content;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Tests.Pulse;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using CompetencyEntity = DigiTalent.Domain.Entities.Competency;

namespace DigiTalent.Tests.PostAssessment;

internal sealed class Clock : TimeProvider
{
    public DateTimeOffset At { get; set; } = World.Now;
    public override DateTimeOffset GetUtcNow() => At;
}

/// <summary>
/// Everyone holds the position "Chuyên viên", which requires M1-F only (Cơ bản of domain 1). Sales (head Minh): An completed
/// M1-F through its old "A1-F" revision, Bình is learning, Chi completed it two months ago, Oanh is the owner. Ops (head
/// Lan, no course): Dũng completed, then the course got new content and the enrollment was cancelled — it still counts.
/// Kho has no head. Hà left (inactive).
/// </summary>
internal sealed class World
{
    public readonly DbContextOptions<AppDbContext> Options =
        new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
    public readonly AppDbContext Db;
    public readonly Guid Org = Guid.NewGuid();
    public readonly Clock Clock = new();
    public readonly Mock<INotificationSender> Sender = new();
    public readonly Mock<IAfterCommitQueue> AfterCommit = new();
    public readonly Mock<IAuditService> Audit = new();
    public readonly MemoryFileStorage Storage = new();
    public readonly Mock<IGeminiService> Gemini = new();
    public Mock<ICurrentUser> User = new();

    public Department Sales = null!, Ops = null!, Kho = null!;
    public Employee Minh = null!, Lan = null!, An = null!, Binh = null!, Chi = null!, Dung = null!, Oanh = null!, Ha = null!;
    public CompetencyEntity Search = null!, Evaluate = null!;
    public JobPosition Staff = null!;

    // 10:00 in Vietnam on 10/12/2026.
    public static readonly DateTimeOffset Now = new(2026, 12, 10, 3, 0, 0, TimeSpan.Zero);
    public static readonly DateOnly Today = new(2026, 12, 10);

    public World()
    {
        Db = new AppDbContext(Options);
        var ownerRole = new Role { Code = Roles.Owner, Name = "Owner" };
        Db.Roles.Add(ownerRole);
        var data = new CompetencyCategory { OrganizationId = Org, Code = "TT02_D1", Name = "1. Khai thác dữ liệu và thông tin", SortOrder = 1 };
        Search = new CompetencyEntity { CategoryId = data.Id, Code = "TT02-1.1", Name = "Tìm kiếm", Status = Statuses.Competency.Active };
        Evaluate = new CompetencyEntity { CategoryId = data.Id, Code = "TT02-1.2", Name = "Đánh giá", Status = Statuses.Competency.Active };
        Db.AddRange(data, Search, Evaluate);
        Staff = Position("STAFF", "Chuyên viên", level: 1);
        Sales = Department("SALES", "Kinh doanh");
        Ops = Department("OPS", "Vận hành");
        Kho = Department("KHO", "Kho");
        Minh = Person("Minh", Sales);
        Lan = Person("Lan", Ops);
        An = Person("An", Sales);
        Binh = Person("Bình", Sales);
        Chi = Person("Chi", Sales);
        Dung = Person("Dũng", Ops);
        Oanh = Person("Oanh", Sales);
        Ha = Person("Hà", Sales, Statuses.Employee.Inactive);
        Sales.ManagerEmployeeId = Minh.Id;
        Ops.ManagerEmployeeId = Lan.Id;
        Db.UserRoles.Add(new UserRole { UserId = Oanh.UserId!.Value, RoleId = ownerRole.Id });

        var oldBasic = Course("A1-F", 1, Statuses.Course.Archived);
        var basic = Course("M1-F", 2, Statuses.Course.Published);
        Course("M1-I", 1, Statuses.Course.Published, tier: 2); // paid, not bought
        Completed(An, oldBasic, Now.AddDays(-5));
        Completed(Chi, basic, Now.AddDays(-60));
        Completed(Dung, basic, Now.AddDays(-3), Statuses.Enrollment.Cancelled);
        Completed(Oanh, basic, Now.AddDays(-2));
        Completed(Minh, basic, Now.AddDays(-4));
        Completed(Ha, basic, Now.AddDays(-4));
        Db.Enrollments.Add(new Enrollment { EmployeeId = Binh.Id, CourseId = basic.Id, Status = Statuses.Enrollment.InProgress });
        Db.SaveChanges();
        SignInAsOwner();
    }

    private Department Department(string code, string name)
    {
        var department = new Department { OrganizationId = Org, Code = code, Name = name };
        Db.Departments.Add(department);
        return department;
    }

    /// <summary>A position outside the 5 standard ones whose active standard asks domain 1 at <paramref name="level"/>.</summary>
    public JobPosition Position(string code, string name, int level)
    {
        var position = new JobPosition { OrganizationId = Org, Code = code, Name = name };
        var set = new PositionRequirementSet
        {
            JobPositionId = position.Id, VersionNo = 1, Status = Statuses.PositionRequirementSet.Active, CreatedByUserId = Guid.NewGuid(),
        };
        Db.AddRange(position, set, new PositionRequirementItem
        {
            RequirementSetId = set.Id, CompetencyId = Search.Id, RequiredLevel = level, WeightPercent = 100,
        });
        return position;
    }

    public Employee Person(string name, Department department, string status = Statuses.Employee.Active)
    {
        var user = new User { OrganizationId = Org, Email = $"{Guid.NewGuid():N}@x.vn", DisplayName = name };
        var employee = new Employee
        {
            OrganizationId = Org, UserId = user.Id, DepartmentId = department.Id, FullName = name,
            EmployeeCode = name.ToUpperInvariant(), Status = status, JobPositionId = Staff.Id,
        };
        Db.AddRange(user, employee);
        return employee;
    }

    private Course Course(string code, int version, string status, int tier = 1)
    {
        var course = new Course { OrganizationId = Org, Code = code, VersionNo = version, Title = $"Khóa {code}", Status = status };
        Db.Courses.Add(course);
        Db.CourseCompetencies.Add(new CourseCompetency
        {
            CourseId = course.Id, CompetencyId = Search.Id, TargetLevel = (short)tier, CoverageType = Statuses.CourseCoverageType.Primary,
        });
        return course;
    }

    private void Completed(Employee employee, Course course, DateTimeOffset at, string status = Statuses.Enrollment.Completed) =>
        Db.Enrollments.Add(new Enrollment { EmployeeId = employee.Id, CourseId = course.Id, Status = status, CompletedAt = at });

    public void SignInAsOwner() => SignIn(Oanh, owner: true);

    public void SignIn(Employee employee, bool owner = false)
    {
        User = new Mock<ICurrentUser>();
        User.Setup(u => u.GetRequiredOrganizationId()).Returns(Org);
        User.SetupGet(u => u.OrganizationId).Returns(Org);
        User.SetupGet(u => u.UserId).Returns(employee.UserId);
        User.SetupGet(u => u.EmployeeId).Returns(employee.Id);
        User.SetupGet(u => u.IsAdmin).Returns(owner);
        User.SetupGet(u => u.IsDepartmentManager).Returns(!owner);
    }

    /// <summary>An account of a role with no employee profile: R&amp;D of the company, or platform staff (no organization).</summary>
    public User Account(string name, string role, bool inCompany = true)
    {
        var roleRow = Db.Roles.Local.FirstOrDefault(r => r.Code == role) ?? Db.Roles.FirstOrDefault(r => r.Code == role);
        if (roleRow == null)
        {
            roleRow = new Role { Code = role, Name = role };
            Db.Roles.Add(roleRow);
        }
        var user = new User
        {
            OrganizationId = inCompany ? Org : null, Email = $"{Guid.NewGuid():N}@x.vn", DisplayName = name, Status = Statuses.User.Active,
        };
        Db.Users.Add(user);
        Db.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = roleRow.Id });
        Db.SaveChanges();
        return user;
    }

    /// <summary>The company switches R&amp;D on (R&amp;D is in charge once an active R&amp;D account exists).</summary>
    public void EnableResearch()
    {
        Db.SystemSettings.Add(new SystemSetting { OrganizationId = Org, Key = "rnd.enabled", Value = "true" });
        Db.SaveChanges();
    }

    /// <summary>Signs in an account without an employee profile in the given role.</summary>
    public void SignInAccount(User account, string role)
    {
        User = new Mock<ICurrentUser>();
        if (account.OrganizationId is { } organizationId)
        {
            User.Setup(u => u.GetRequiredOrganizationId()).Returns(organizationId);
        }
        else
        {
            User.Setup(u => u.GetRequiredOrganizationId()).Throws(new DigiTalent.Application.Common.Exceptions.ForbiddenException("Không có tổ chức."));
        }
        User.SetupGet(u => u.OrganizationId).Returns(account.OrganizationId);
        User.SetupGet(u => u.UserId).Returns(account.Id);
        User.SetupGet(u => u.EmployeeId).Returns((Guid?)null);
        User.SetupGet(u => u.IsAdmin).Returns(false);
        User.SetupGet(u => u.IsDepartmentManager).Returns(false);
        User.Setup(u => u.IsInRole(It.IsAny<string>())).Returns<string>(code => code == role);
    }

    public PostAssessmentAccess Access() => new(Db, User.Object);
    public PostAssessmentCatalog Catalog() => new(Db, new PulseCatalogReader(Db));
    public PostAssessmentEligibility Eligibility() => new(Db, Catalog());
    public PostAssessmentTasks Tasks() => new(Db, Sender.Object, AfterCommit.Object);
    public PostAssessmentCampaignForm CampaignForm() => new(Db);
    public PostAssessmentCampaignReader Reader() => new(Db, Access(), Catalog(), Eligibility(), Tasks(), Assignments(), Clock);

    public CreatePostAssessmentCampaignUseCase Create() => new(Db, User.Object, Access(), CampaignForm(), Reader(), Audit.Object, Clock);
    public UpdatePostAssessmentCampaignUseCase Update() => new(Db, Access(), CampaignForm(), Tasks(), Reader(), Clock);
    public OpenPostAssessmentCampaignUseCase Open() => new(Db, Access(), CampaignForm(), Tasks(), Reader(), Audit.Object, Clock);
    public CancelPostAssessmentCampaignUseCase Cancel() => new(Db, Access(), Tasks(), Reader(), Assignments(), Audit.Object, Clock);
    public SetPostAssessmentTaskHandlerUseCase Handler() => new(Db, Access(), Tasks(), Reader(), Audit.Object);
    public GetPostAssessmentCampaignUseCase Get() => new(Access(), Reader());
    public GetPostAssessmentCampaignsUseCase List() => new(Db, Access(), Eligibility(), Tasks(), Clock);
    public PostAssessmentScheduler Scheduler() => new(Db, Tasks(), Clock, NullLogger<PostAssessmentScheduler>.Instance);
    public ArchivePostAssessmentCampaignUseCase Archive() => new(Db, Access(), Audit.Object);
    public GetMyPostAssessmentTasksUseCase Mine() =>
        new(Db, Access(), Eligibility(), Tasks(), Assignments(), Clock);
    public GetPostAssessmentTaskUseCase Task() =>
        new(Db, Access(), Eligibility(), Tasks(), Reader(), Assignments(), Papers(), SupportDesk(), Clock);

    // ----- Papers, assignments, answers (G2, G3) -----

    public AssessmentFileUrlSigner Signer() => new(new JwtSettings { SigningKey = "test-key-for-signed-links-0123456789" }, Clock);
    public PaperReader Papers() => new(Db, Signer());
    public PaperEditor Editor() => new(Db, Access(), Tasks(), Papers(), Support());
    public AssessmentFiles Files() => new(Storage, NullLogger<AssessmentFiles>.Instance);
    public PostAssessmentAssignments Assignments() => new(Db, Tasks(), Sender.Object, AfterCommit.Object, Clock);
    public AssignmentEditor AssignmentEditor() => new(Db, Editor());
    public AnswerWorkspace Workspace() => new(Db, Access(), Papers(), Clock);

    public CreatePaperUseCase CreatePaper() => new(Db, User.Object, Access(), Editor(), Papers());
    public GetPaperUseCase GetPaper() => new(Db, Access(), Tasks(), Reader(), Editor(), Papers());
    public GetPaperSourcesUseCase PaperSources() => new(Db, Access(), Editor());
    public UpdatePaperSectionUseCase SaveSection() => new(Db, Editor());
    public AddPaperSectionUseCase AddSection() => new(Editor());
    public MovePaperSectionUseCase MoveSection() => new(Editor());
    public RemovePaperSectionUseCase RemoveSection() => new(Editor());
    public UploadPaperMaterialUseCase UploadMaterial() => new(Db, User.Object, Editor(), Files());
    public AssignPaperUseCase Assign() => new(Db, User.Object, Access(), Editor(), Papers(), Eligibility(), Assignments(), Audit.Object, Clock);
    public ReopenAssignmentUseCase Reopen() => new(Db, Access(), AssignmentEditor(), Assignments(), Audit.Object, Clock);
    public CancelAssignmentUseCase TakeBack() => new(Db, Access(), AssignmentEditor(), Assignments(), Audit.Object);
    public GetSubmissionUseCase Submission() => new(Db, Access(), Editor(), Papers(), Assignments(), Workspace());
    public PostAssessmentReminders Reminders() => new(Db, Assignments(), Eligibility(), Tasks(), Clock);

    public GetMyPapersUseCase MyPapers() => new(Db, User.Object, Assignments(), Clock);
    public GetMyPaperUseCase MyPaper() => new(Db, Workspace(), Papers(), Assignments(), Clock);
    public StartMyPaperUseCase Start() => new(Db, Workspace(), MyPaper(), Clock);
    public UploadAnswerFileUseCase UploadAnswer() => new(Db, User.Object, Workspace(), Files());
    public RemoveAnswerFileUseCase RemoveAnswer() => new(Db, Workspace(), Files());
    public StartAnswerRecordingUseCase StartRecording() => new(Db, Workspace(), Files());
    public AppendAnswerRecordingUseCase AppendRecording() => new(Db, User.Object, Workspace(), Storage);
    public EndAnswerRecordingUseCase EndRecording() => new(Db, Workspace(), Files());
    public SubmitMyPaperUseCase Submit() => new(Db, Workspace(), Papers(), Assignments(), Files(), MyPaper(), Clock);

    // ----- Grading, publishing (G4) -----

    public PostAssessmentSupportScope Support() => new(Db);
    public GradingDesk Desk() => new(Db, Access(), Tasks(), Support());
    public GradingSheetReader SheetReader() => new(Db, Papers(), Workspace(), Gemini.Object);
    public GetGradingSheetUseCase Sheet() => new(Desk(), SheetReader(), Access());
    public EvaluationWriter EvaluationWriter() => new(Db, Access(), Assignments(), Clock);
    public SaveEvaluationUseCase SaveGrade() => new(Db, Desk(), EvaluationWriter(), Sheet());
    public CompleteEvaluationUseCase CompleteGrade() => new(Db, Desk(), EvaluationWriter(), Audit.Object, Sheet());
    public ApproveEvaluationUseCase ApproveGrade() => new(Db, Desk(), Access(), Audit.Object, Clock, Sheet());
    public ReturnEvaluationUseCase ReturnGrade() => new(Db, Desk(), Assignments(), Audit.Object, Sheet());
    public RequestAiReviewUseCase AiReview() => new(Db, Desk(), Papers(), Reader(), Gemini.Object, Clock);
    public GetGradingQueueUseCase Queue() => new(Db, Access(), Tasks(), Support(), Clock);
    public PublishPostAssessmentTaskUseCase Publish() => new(Db, Access(), Desk(), Assignments(), Tasks(), Audit.Object, Clock);
    public SkipPostAssessmentTaskUseCase Skip() => new(Db, Access(), Desk(), Tasks(), Audit.Object, Clock, Task());

    // ----- Support requests (G5) -----

    public PostAssessmentSupport SupportDesk() => new(Db, Access(), Assignments());
    public GetSupportRequestsUseCase SupportRequests() => new(SupportDesk());
    public CreateSupportRequestUseCase AskSupport() =>
        new(Db, Access(), Desk(), SupportDesk(), Sender.Object, AfterCommit.Object, Audit.Object);
    public CancelSupportRequestUseCase CancelSupport() => new(Db, Access(), SupportDesk(), Sender.Object, AfterCommit.Object, Audit.Object, Clock);
    public AcceptSupportRequestUseCase AcceptSupport() =>
        new(Db, Access(), SupportDesk(), Assignments(), Sender.Object, AfterCommit.Object, Audit.Object, Clock);
    public CompleteSupportRequestUseCase CompleteSupport() =>
        new(Db, Access(), SupportDesk(), Assignments(), Papers(), Sender.Object, AfterCommit.Object, Audit.Object, Clock);
    public ReturnSupportRequestUseCase ReturnSupport() =>
        new(Db, Access(), SupportDesk(), Assignments(), Sender.Object, AfterCommit.Object, Audit.Object);
    public DeclineSupportRequestUseCase DeclineSupport() =>
        new(Db, Access(), SupportDesk(), Assignments(), Sender.Object, AfterCommit.Object, Audit.Object, Clock);
    public GetPlatformSupportRequestsUseCase PlatformSupport() => new(Db, SupportDesk(), Clock);
    public AssignSupportMentorUseCase AssignMentor() =>
        new(Db, Access(), SupportDesk(), Sender.Object, AfterCommit.Object, Audit.Object, Clock);
    public DeclinePlatformSupportRequestUseCase PlatformDecline() =>
        new(Db, SupportDesk(), Assignments(), Sender.Object, AfterCommit.Object, Audit.Object, Clock);
    public SetAssignmentReviewerUseCase SetReviewer() => new(Db, Access(), Desk(), Support(), Assignments(), Audit.Object);

    // ----- Report (G6) -----

    public PostAssessmentReportBuilder ReportBuilder() =>
        new(Db, Access(), Reader(), Eligibility(), Assignments(), Clock);
    public GetPostAssessmentReportUseCase Report() => new(ReportBuilder());
    public ExportPostAssessmentReportUseCase ExportReport() =>
        new(ReportBuilder(), Access(), Assignments(), new DigiTalent.Infrastructure.Documents.AssessmentReportWorkbookWriter());

    private int _forms;

    /// <summary>A complete form; each one after the first gets a name of its own (two campaigns never share one).</summary>
    public CreatePostAssessmentCampaignUseCaseInput Form(params Department[] departments) => new()
    {
        Name = _forms++ == 0 ? "Áp dụng dữ liệu sau khóa Cơ bản" : $"Áp dụng dữ liệu sau khóa Cơ bản · {_forms}",
        Objective = "Xem nhân viên dùng được kỹ năng tìm kiếm trong việc thật.",
        DepartmentIds = departments.Select(d => d.Id).ToList(),
        StartDate = Today,
        AssignDueDate = Today.AddDays(7),
        SubmitDueDate = Today.AddDays(21),
        ReviewDueDate = Today.AddDays(31),
    };

    /// <summary>The form of <see cref="Form"/> sent again for a campaign, with one change.</summary>
    public UpdatePostAssessmentCampaignUseCaseInput Edit(Guid campaignId, Action<UpdatePostAssessmentCampaignUseCaseInput>? change,
        params Department[] departments)
    {
        var form = Form(departments);
        var input = new UpdatePostAssessmentCampaignUseCaseInput
        {
            CampaignId = campaignId, Name = Db.PostAssessmentCampaigns.AsNoTracking().Single(c => c.Id == campaignId).Name,
            Objective = form.Objective,
            DepartmentIds = form.DepartmentIds, StartDate = form.StartDate, AssignDueDate = form.AssignDueDate,
            SubmitDueDate = form.SubmitDueDate, ReviewDueDate = form.ReviewDueDate,
        };
        change?.Invoke(input);
        return input;
    }

    /// <summary>The Platform Admin locks the account: LOCKED with no end.</summary>
    public void Lock(Employee employee, DateTimeOffset? until = null)
    {
        var user = Db.Users.Single(u => u.Id == employee.UserId);
        user.Status = Statuses.User.Locked;
        user.LockedUntil = until;
        Db.SaveChanges();
    }

    public async Task<PostAssessmentCampaignDetailDto> OpenedAsync(params Department[] departments)
    {
        var draft = await Create().ExecuteAsync(Form(departments));
        return await Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = draft.Id });
    }
}
