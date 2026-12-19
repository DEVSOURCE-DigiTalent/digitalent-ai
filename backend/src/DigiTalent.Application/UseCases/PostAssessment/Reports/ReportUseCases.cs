using System.Globalization;
using System.Text;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Domain.Constants;

namespace DigiTalent.Application.UseCases.PostAssessment;

public class GetPostAssessmentReportUseCaseInput : PostAssessmentReportFilter
{
}

/// <summary>OW-51 / MG-17 "Báo cáo": progress per department, results and the people who need help, in the reader's scope.</summary>
public class GetPostAssessmentReportUseCase : IUseCase<GetPostAssessmentReportUseCaseInput, PostAssessmentReportDto>
{
    private readonly PostAssessmentReportBuilder _builder;

    public GetPostAssessmentReportUseCase(PostAssessmentReportBuilder builder)
    {
        _builder = builder;
    }

    public async Task<PostAssessmentReportDto> ExecuteAsync(GetPostAssessmentReportUseCaseInput input) =>
        (await _builder.BuildAsync(input)).Report;
}

public class ExportPostAssessmentReportUseCaseInput : PostAssessmentReportFilter
{
}

public sealed class ExportPostAssessmentReportUseCaseOutput
{
    public byte[] Content { get; init; } = Array.Empty<byte>();
    public string FileName { get; init; } = string.Empty;
}

/// <summary>
/// "Tải Excel" (spec §22): four sheets — the campaign and how the file was made, progress per task, one row per paper
/// with its result and comment, and the people who need help. No phone number and no email.
/// </summary>
public class ExportPostAssessmentReportUseCase : IUseCase<ExportPostAssessmentReportUseCaseInput, ExportPostAssessmentReportUseCaseOutput>
{
    public const string ContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    private readonly PostAssessmentReportBuilder _builder;
    private readonly PostAssessmentAccess _access;
    private readonly PostAssessmentAssignments _assignments;
    private readonly IAssessmentReportWorkbookWriter _writer;

    public ExportPostAssessmentReportUseCase(PostAssessmentReportBuilder builder, PostAssessmentAccess access,
        PostAssessmentAssignments assignments, IAssessmentReportWorkbookWriter writer)
    {
        _builder = builder;
        _access = access;
        _assignments = assignments;
        _writer = writer;
    }

    public async Task<ExportPostAssessmentReportUseCaseOutput> ExecuteAsync(ExportPostAssessmentReportUseCaseInput input)
    {
        var (report, campaign, completed) = await _builder.BuildAsync(input);
        var exporter = _access.CallerUserId is { } caller
            ? (await _assignments.UserNamesAsync(new[] { caller })).GetValueOrDefault(caller)
            : null;
        var sheets = ReportWorkbook.Sheets(report, campaign, completed, exporter);
        var stamp = report.GeneratedAt.ToOffset(PostAssessmentCalendar.VietnamOffset).ToString("yyyyMMdd-HHmm", CultureInfo.InvariantCulture);
        return new ExportPostAssessmentReportUseCaseOutput
        {
            Content = _writer.Write(sheets),
            FileName = $"danh-gia-sau-hoc_{ReportWorkbook.Slug(campaign.Name)}_{stamp}.xlsx",
        };
    }
}

/// <summary>The sheets of the export, as plain tables (spec §22).</summary>
public static class ReportWorkbook
{
    public const string InfoSheet = "Thông tin";
    public const string ProgressSheet = "Tiến độ bộ phận";
    public const string PeopleSheet = "Kết quả nhân viên";
    public const string NeedsHelpSheet = "Cần hỗ trợ";

    public static string StageLabel(ReportPersonDto person) => person.Stage switch
    {
        ReportStage.Assigned => person.Overdue ? "Quá hạn chưa nộp" : "Chưa nộp",
        ReportStage.Submitted => "Đã nộp, chưa chấm xong",
        ReportStage.Graded => "Đã chấm, chưa công bố",
        ReportStage.Passed => "Đạt",
        ReportStage.Failed => "Chưa đạt",
        ReportStage.NotSubmitted => "Không nộp",
        _ => person.Stage,
    };

    public static string ReasonLabel(string reason) => reason switch
    {
        ReportReason.Failed => "Chưa đạt",
        ReportReason.NotSubmitted => "Không nộp bài",
        ReportReason.Overdue => "Quá hạn chưa nộp",
        _ => reason,
    };

    private static string Day(DateTimeOffset? instant) =>
        instant is { } at ? PostAssessmentCalendar.DayOf(at).ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) : string.Empty;

    private static string Moment(DateTimeOffset instant) =>
        instant.ToOffset(PostAssessmentCalendar.VietnamOffset).ToString("dd/MM/yyyy HH:mm", CultureInfo.InvariantCulture) + " (giờ Việt Nam)";

    private static string VerdictLabel(string? verdict) =>
        verdict == null ? string.Empty : verdict == PostAssessments.Verdict.Passed ? "Đạt" : "Chưa đạt";

    public static List<WorkbookSheet> Sheets(PostAssessmentReportDto report, PostAssessmentCampaignDetailDto campaign,
        IReadOnlyDictionary<Guid, List<PostAssessmentCompletion>> completed, string? exporter)
    {
        var courseTitles = campaign.Courses.ToDictionary(c => c.Code, c => c.Title, StringComparer.OrdinalIgnoreCase);
        var people = report.People;

        var filters = new List<string>();
        if (report.DepartmentId is { } departmentId)
        {
            filters.Add("Bộ phận: " + (report.Departments.FirstOrDefault(d => d.Id == departmentId)?.Name ?? "—"));
        }
        if (report.PositionId is { } positionId)
        {
            filters.Add("Vị trí: " + (report.Positions.FirstOrDefault(p => p.Id == positionId)?.Name ?? "—"));
        }
        var departments = campaign.Departments.Count > 0
            ? campaign.Departments.Select(d => d.Name)
            : campaign.Tasks.Where(t => t.Kind == PostAssessments.TaskKind.Department).Select(t => t.Title);
        var info = new WorkbookSheet(InfoSheet, new[] { "Mục", "Nội dung" }, new List<IReadOnlyList<object?>>
        {
            Row("Tên đợt", campaign.Name),
            Row("Mục tiêu", campaign.Objective),
            Row("Khóa học áp dụng", string.Join("\n", campaign.Courses.Select(c => c.Title))),
            Row("Hoàn thành từ", campaign.CompletedFrom?.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) ?? "Không giới hạn"),
            Row("Bộ phận tham gia", string.Join("\n", departments)),
            Row("Bắt đầu", campaign.StartDate.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture)),
            Row("Hạn giao bài", campaign.AssignDueDate.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture)),
            Row("Hạn nộp bài", campaign.SubmitDueDate.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture)),
            Row("Hạn chấm", campaign.ReviewDueDate.ToString("dd/MM/yyyy", CultureInfo.InvariantCulture)),
            Row("Phạm vi xuất", report.Scope),
            Row("Bộ lọc đang dùng", filters.Count == 0 ? "Không" : string.Join("; ", filters)),
            Row("Gồm kết quả chưa công bố", report.IncludeUnpublished ? "Có" : "Không"),
            Row("Ngày xuất", Moment(report.GeneratedAt)),
            Row("Người xuất", exporter ?? string.Empty),
        });

        var progress = new WorkbookSheet(ProgressSheet,
            new[] { "Bộ phận", "Người phụ trách", "Đủ điều kiện", "Đã giao", "Đã nộp", "Quá hạn chưa nộp", "Đã chấm", "Đạt", "Chưa đạt", "Không nộp", "Ngày công bố" },
            report.Progress.Select(p => (IReadOnlyList<object?>)new object?[]
            {
                p.Title, p.HandlerName, p.Eligible, p.Assigned, p.Submitted, p.Overdue, p.Graded, p.Passed, p.Failed, p.NotSubmitted, Day(p.PublishedAt),
            }).ToList());

        var results = new WorkbookSheet(PeopleSheet,
            new[]
            {
                "Mã NV", "Họ tên", "Bộ phận", "Vị trí", "Khóa đã hoàn thành (tên – ngày)", "Bài đánh giá", "Người giao", "Người chấm", "Người duyệt",
                "Hạn nộp", "Mở lại đến", "Ngày nộp", "Trạng thái", "Kết quả", "Nhận xét", "Ngày công bố",
            },
            people.Select(person =>
            {
                var courses = completed.GetValueOrDefault(person.EmployeeId) ?? new List<PostAssessmentCompletion>();
                return (IReadOnlyList<object?>)new object?[]
                {
                    person.EmployeeCode, person.FullName, person.DepartmentName, person.PositionName,
                    string.Join("\n", courses.Select(c => $"{courseTitles.GetValueOrDefault(c.Code) ?? c.Code} – {Day(c.CompletedAt)}")),
                    person.PaperTitle, person.AssignedByName, person.GradedByName, person.ApprovedByName,
                    Day(person.DueAt), Day(person.ReopenedUntil), Day(person.SubmittedAt), StageLabel(person),
                    VerdictLabel(person.Verdict), person.Feedback, Day(person.PublishedAt),
                };
            }).ToList());

        var byId = people.ToDictionary(p => p.AssignmentId);
        var needsHelp = new WorkbookSheet(NeedsHelpSheet,
            new[] { "Mã NV", "Họ tên", "Bộ phận", "Vị trí", "Lý do", "Hạn nộp", "Nhận xét" },
            report.NeedsHelp.Where(byId.ContainsKey).Select(id =>
            {
                var person = byId[id];
                return (IReadOnlyList<object?>)new object?[]
                {
                    person.EmployeeCode, person.FullName, person.DepartmentName, person.PositionName,
                    string.Join(", ", person.NeedsHelp.Select(ReasonLabel)), Day(person.DueAt), person.Feedback,
                };
            }).ToList());

        return new List<WorkbookSheet> { info, progress, results, needsHelp };
    }

    private static IReadOnlyList<object?> Row(string label, string? value) => new object?[] { label, value };

    /// <summary>The campaign name for a file name: no accents, lower case, words joined by "-".</summary>
    public static string Slug(string name)
    {
        var text = name.Replace('đ', 'd').Replace('Đ', 'D').Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder();
        var dash = false;
        foreach (var ch in text)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
            {
                continue;
            }
            if (char.IsAsciiLetterOrDigit(ch))
            {
                builder.Append(char.ToLowerInvariant(ch));
                dash = false;
            }
            else if (!dash && builder.Length > 0)
            {
                builder.Append('-');
                dash = true;
            }
        }
        var slug = builder.ToString().Trim('-');
        slug = slug.Length > 60 ? slug[..60].Trim('-') : slug;
        return slug.Length == 0 ? "dot" : slug;
    }
}
