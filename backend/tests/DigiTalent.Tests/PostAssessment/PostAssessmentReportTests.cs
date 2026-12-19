using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants;
using DigiTalent.Infrastructure.Documents;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using FluentAssertions;
using Xunit;
using static DigiTalent.Tests.PostAssessment.PostAssessmentGradingTests;
using static DigiTalent.Tests.PostAssessment.PostAssessmentPaperTests;

namespace DigiTalent.Tests.PostAssessment;

/// <summary>
/// Đánh giá sau học, G6 as reworked by §22: the campaign report counts progress, results and who needs help, in the
/// reader's scope, and its Excel export opens and says how it was made.
/// </summary>
public class PostAssessmentReportTests
{
    /// <summary>An's paper graded Passed by Minh (not published yet); signed in as the owner.</summary>
    private static async Task<(World World, Guid CampaignId, Guid TaskId, Guid AssignmentId)> GradedAsync()
    {
        var (world, taskId, assignmentId, _) = await SubmittedAsync();
        await world.CompleteGrade().ExecuteAsync(Grade(assignmentId));
        world.SignInAsOwner();
        var campaignId = world.Db.PostAssessmentManagerTasks.Single(t => t.Id == taskId).CampaignId;
        return (world, campaignId, taskId, assignmentId);
    }

    [Fact]
    public async Task TheReport_CountsOnlyPublishedResults_UnlessAsked()
    {
        var (world, campaignId, taskId, assignmentId) = await GradedAsync();

        var report = await world.Report().ExecuteAsync(new GetPostAssessmentReportUseCaseInput { CampaignId = campaignId });

        report.Scope.Should().Be(PostAssessmentReportBuilder.WholeCompany);
        var sales = report.Progress.Single(p => p.TaskId == taskId);
        sales.Eligible.Should().Be(2, "An and Chi completed a course; Minh heads Sales, Bình is still learning");
        sales.Assigned.Should().Be(1);
        sales.Submitted.Should().Be(1);
        sales.Graded.Should().Be(1, "progress counts the grade before it is published");
        sales.Passed.Should().Be(0, "a result counts once published");
        report.Progress.Single(p => p.Kind == PostAssessments.TaskKind.Managers).Eligible.Should().Be(1, "Minh, for the owner");
        report.WithResult.Should().Be(0);
        report.People.Single().Stage.Should().Be(ReportStage.Graded);

        var all = await world.Report().ExecuteAsync(new GetPostAssessmentReportUseCaseInput { CampaignId = campaignId, IncludeUnpublished = true });
        all.WithResult.Should().Be(1);
        all.Passed.Should().Be(1);
        all.People.Single().Feedback.Should().Be(GradeComment);
        all.NeedsHelp.Should().BeEmpty();

        world.SignIn(world.Minh);
        await world.Publish().ExecuteAsync(new PublishPostAssessmentTaskUseCaseInput { TaskId = taskId });
        world.SignInAsOwner();
        var published = await world.Report().ExecuteAsync(new GetPostAssessmentReportUseCaseInput { CampaignId = campaignId });
        published.Progress.Single(p => p.TaskId == taskId).Passed.Should().Be(1);
        published.People.Single(p => p.AssignmentId == assignmentId).Stage.Should().Be(ReportStage.Passed);
    }

    [Fact]
    public async Task AFailedPaper_NeedsHelp_WithItsComment()
    {
        var (world, taskId, assignmentId, _) = await SubmittedAsync();
        await world.CompleteGrade().ExecuteAsync(Grade(assignmentId, PostAssessments.Verdict.Failed, "Bạn cần ghi rõ nguồn của từng số liệu."));
        world.SignInAsOwner();
        var campaignId = world.Db.PostAssessmentManagerTasks.Single(t => t.Id == taskId).CampaignId;

        var report = await world.Report().ExecuteAsync(new GetPostAssessmentReportUseCaseInput { CampaignId = campaignId, IncludeUnpublished = true });

        report.NeedsHelp.Should().Equal(assignmentId);
        var person = report.People.Single();
        person.NeedsHelp.Should().Equal(ReportReason.Failed);
        person.Feedback.Should().Be("Bạn cần ghi rõ nguồn của từng số liệu.");
        report.Failed.Should().Be(1);
    }

    [Fact]
    public async Task AHead_ReadsOnlyTheirTasks_AndNobodyElseReadsTheReport()
    {
        var (world, campaignId, taskId, _) = await GradedAsync();

        world.SignIn(world.Lan);
        var ops = await world.Report().ExecuteAsync(new GetPostAssessmentReportUseCaseInput { CampaignId = campaignId, IncludeUnpublished = true });
        ops.Progress.Should().ContainSingle().Which.Title.Should().Be("Vận hành");
        ops.People.Should().BeEmpty("An's paper belongs to Sales");
        ops.Scope.Should().Be("Bộ phận: Vận hành");

        world.SignIn(world.An);
        (await CodeOf(() => world.Report().ExecuteAsync(new GetPostAssessmentReportUseCaseInput { CampaignId = campaignId }))).Should().Be("404");

        world.SignInAsOwner();
        var filtered = await world.Report().ExecuteAsync(new GetPostAssessmentReportUseCaseInput
        {
            CampaignId = campaignId, DepartmentId = world.Ops.Id, IncludeUnpublished = true,
        });
        filtered.People.Should().BeEmpty();
        filtered.Progress.Single(p => p.TaskId == taskId).Eligible.Should().Be(0, "nobody of Ops is in the Sales pool");
    }

    [Fact]
    public async Task TheExcelFile_Opens_AndSaysHowItWasMade()
    {
        var (world, campaignId, _, _) = await GradedAsync();

        var file = await world.ExportReport().ExecuteAsync(new ExportPostAssessmentReportUseCaseInput
        {
            CampaignId = campaignId, DepartmentId = world.Sales.Id, IncludeUnpublished = true,
        });

        file.FileName.Should().StartWith("danh-gia-sau-hoc_ap-dung-du-lieu-sau-khoa-co-ban_").And.EndWith(".xlsx");
        using var stream = new MemoryStream(file.Content);
        using var document = SpreadsheetDocument.Open(stream, false);
        var workbook = document.WorkbookPart!;
        workbook.Workbook.Sheets!.Elements<Sheet>().Select(s => s.Name!.Value).Should().Equal(
            ReportWorkbook.InfoSheet, ReportWorkbook.ProgressSheet, ReportWorkbook.PeopleSheet, ReportWorkbook.NeedsHelpSheet);

        var info = Rows(workbook, ReportWorkbook.InfoSheet);
        info.Should().Contain(r => r[0] == "Bộ lọc đang dùng" && r[1] == "Bộ phận: Kinh doanh");
        info.Should().Contain(r => r[0] == "Gồm kết quả chưa công bố" && r[1] == "Có");
        info.Should().Contain(r => r[0] == "Ngày xuất" && r[1].StartsWith("10/12/2026 10:00"));
        info.Should().Contain(r => r[0] == "Người xuất" && r[1] == "Oanh");

        var people = Rows(workbook, ReportWorkbook.PeopleSheet);
        people[0].Should().Contain(new[] { "Mã NV", "Kết quả", "Nhận xét" });
        people[0].Should().NotContain(c => c.Contains("Điểm") || c.Contains("Mức"), "§22: no score, no level");
        people.Should().HaveCount(2);
        people[1].Should().Contain(new[] { "AN", "An", "Đạt", GradeComment });
        Rows(workbook, ReportWorkbook.NeedsHelpSheet).Should().ContainSingle("only the header: An passed");
        people[1].Should().NotContain(c => c.Contains('@'), "no email in the file");

        var sheet = Worksheet(workbook, ReportWorkbook.PeopleSheet);
        sheet.Descendants<Pane>().Single().TopLeftCell!.Value.Should().Be("A2", "the header row stays in view");
        sheet.Descendants<AutoFilter>().Single().Reference!.Value.Should().StartWith("A1:");
    }

    [Fact]
    public void ATextThatLooksLikeAFormula_IsWrittenAsText()
    {
        AssessmentReportWorkbookWriter.Safe("=HYPERLINK(\"x\")").Should().Be("'=HYPERLINK(\"x\")");
        AssessmentReportWorkbookWriter.Safe("+84").Should().Be("'+84");
        AssessmentReportWorkbookWriter.Safe("-1").Should().Be("'-1");
        AssessmentReportWorkbookWriter.Safe("@SUM(A1)").Should().Be("'@SUM(A1)");
        AssessmentReportWorkbookWriter.Safe("Đạt").Should().Be("Đạt");
        ReportWorkbook.Slug("Đánh giá: Dữ liệu / Quý 4!").Should().Be("danh-gia-du-lieu-quy-4");

        var bytes = new AssessmentReportWorkbookWriter().Write(new[]
        {
            new WorkbookSheet("A:b/c", new[] { "Cột" }, new List<IReadOnlyList<object?>> { new object?[] { "=1+1" } }),
        });
        using var document = SpreadsheetDocument.Open(new MemoryStream(bytes), false);
        var name = document.WorkbookPart!.Workbook.Sheets!.Elements<Sheet>().Single().Name!.Value!;
        name.Should().Be("Abc");
        Rows(document.WorkbookPart, name)[1][0].Should().Be("'=1+1");
    }

    private static Worksheet Worksheet(WorkbookPart workbook, string name)
    {
        var sheet = workbook.Workbook.Sheets!.Elements<Sheet>().Single(s => s.Name == name);
        return ((WorksheetPart)workbook.GetPartById(sheet.Id!)).Worksheet;
    }

    /// <summary>Each row as text: inline strings and numbers.</summary>
    private static List<List<string>> Rows(WorkbookPart workbook, string name) =>
        Worksheet(workbook, name).Descendants<Row>()
            .Select(row => row.Elements<Cell>().Select(cell => cell.InlineString?.InnerText ?? cell.CellValue?.Text ?? string.Empty).ToList())
            .ToList();
}
