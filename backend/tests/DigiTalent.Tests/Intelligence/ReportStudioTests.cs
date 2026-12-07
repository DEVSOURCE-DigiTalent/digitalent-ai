using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Organization.Workforce;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Application.UseCases.Reports.GetCourseProgress;
using DigiTalent.Application.UseCases.Reports.GetLearningActivity;
using DigiTalent.Application.UseCases.ReportStudio;
using DigiTalent.Application.UseCases.ReportStudio.ExportReport;
using DigiTalent.Application.UseCases.ReportStudio.SuggestInsight;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.AI;
using DigiTalent.Infrastructure.Documents;
using DigiTalent.Infrastructure.Persistence;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;
using DocumentFormat.OpenXml.Validation;
using C = DocumentFormat.OpenXml.Drawing.Charts;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Intelligence;

public class ReportStudioTests
{
    [Fact]
    public async Task QueriesOnlySelectedManagedDepartment_AndRejectsOthers()
    {
        using var db = CreateDatabase();
        var organizationId = Guid.NewGuid();
        var managerId = Guid.NewGuid();
        var selected = new Department { OrganizationId = organizationId, Code = "ONE", Name = "Một", ManagerEmployeeId = managerId };
        var second = new Department { OrganizationId = organizationId, Code = "TWO", Name = "Hai", ManagerEmployeeId = managerId };
        var other = new Department { OrganizationId = organizationId, Code = "OTHER", Name = "Khác", ManagerEmployeeId = Guid.NewGuid() };
        db.AddRange(selected, second, other);
        foreach (var department in new[] { selected, second, other })
            db.Employees.Add(new Employee { OrganizationId = organizationId, DepartmentId = department.Id,
                EmployeeCode = department.Code, FullName = department.Name, Status = Statuses.Employee.Active });
        await db.SaveChangesAsync();

        var user = Manager(organizationId, managerId);
        var scope = new EmployeeScope(db, user);
        var catalog = new PulseCatalogReader(db);
        var activity = new GetLearningActivityUseCase(db, user, scope, catalog, TimeProvider.System);
        var progress = new GetCourseProgressUseCase(db, user, scope, catalog);
        var workforce = new Mock<IUseCase<GetWorkforceDevelopmentInput, GetWorkforceDevelopmentOutput>>();
        workforce.Setup(w => w.ExecuteAsync(new(selected.Id, null))).ReturnsAsync(new GetWorkforceDevelopmentOutput(1, []));
        var reader = new ReportStudioDataReader(scope, user, activity, progress, workforce.Object);

        Assert.Equal(2, (await activity.ExecuteAsync(new())).Employees);
        Assert.Equal(2, (await progress.ExecuteAsync(new())).Employees);
        var scopedActivity = await reader.ReadLearningAsync(selected.Id, 8, CancellationToken.None);
        Assert.Equal(1, scopedActivity.Data.Employees);
        Assert.Equal(selected.Id, scopedActivity.DepartmentId);
        var scopedProgress = await reader.ReadCoursesAsync(selected.Id, CancellationToken.None);
        Assert.Equal(1, scopedProgress.Data.Employees);
        Assert.Equal(selected.Id, scopedProgress.DepartmentId);
        Assert.Empty(scopedProgress.Data.Learners);
        Assert.Equal(selected.Id, (await reader.ReadCompetencyAsync(selected.Id, CancellationToken.None)).DepartmentId);
        await Assert.ThrowsAsync<NotFoundException>(() => reader.ReadLearningAsync(other.Id, 8, CancellationToken.None));
        await Assert.ThrowsAsync<NotFoundException>(() => reader.ReadCoursesAsync(other.Id, CancellationToken.None));
        await Assert.ThrowsAsync<NotFoundException>(() => reader.ReadCompetencyAsync(other.Id, CancellationToken.None));
        workforce.Verify(w => w.ExecuteAsync(It.IsAny<GetWorkforceDevelopmentInput>()), Times.Once);
    }

    [Fact]
    public async Task ExportRechecksScopeAndPreservesPreviewValuesAsTextAndNumbers()
    {
        using var db = CreateDatabase();
        var organizationId = Guid.NewGuid();
        var managerId = Guid.NewGuid();
        var department = new Department { OrganizationId = organizationId, Code = "ONE", Name = "Đào tạo", ManagerEmployeeId = managerId };
        db.Departments.Add(department);
        await db.SaveChangesAsync();

        var user = Manager(organizationId, managerId);
        var audit = Mock.Of<IAuditService>();
        var export = new ExportReportUseCase(new EmployeeScope(db, user), user, new ReportStudioWorkbookWriter(), audit);
        var sheet = new ReportExportSheet("Khóa học", ["Nhãn", "Số lượt"],
            [[JsonSerializer.SerializeToElement("=1+1"), JsonSerializer.SerializeToElement(12)]]);
        var input = new ExportReportUseCaseInput(department.Id, "xlsx", "Báo cáo", DateTimeOffset.UtcNow, [sheet]);
        Assert.True(new ExportReportUseCaseValidator().Validate(input).IsValid);
        var output = await export.ExecuteAsync(input);
        using var workbook = SpreadsheetDocument.Open(new MemoryStream(output.Workbook!), false);
        Assert.Empty(new OpenXmlValidator().Validate(workbook));
        var worksheets = workbook.WorkbookPart!.Workbook!.Sheets!.Elements<Sheet>().ToArray();
        var part = (WorksheetPart)workbook.WorkbookPart.GetPartById(worksheets[1].Id!);
        var row = part.Worksheet!.Descendants<Row>().Last().Elements<Cell>().ToArray();
        Assert.Equal(CellValues.InlineString, row[0].DataType!.Value);
        Assert.Equal("=1+1", row[0].InlineString!.InnerText);
        Assert.Equal(CellValues.Number, row[1].DataType!.Value);
        Assert.Equal("12", row[1].CellValue!.Text);

        department.ManagerEmployeeId = Guid.NewGuid();
        await db.SaveChangesAsync();
        await Assert.ThrowsAsync<NotFoundException>(() => export.ExecuteAsync(input));
    }

    [Fact]
    public async Task InsightProviderReceivesOnlyAllowlistedAggregatesForTheManager()
    {
        using var db = CreateDatabase();
        var organizationId = Guid.NewGuid();
        var managerId = Guid.NewGuid();
        var department = new Department { OrganizationId = organizationId, Code = "ONE", Name = "Nội bộ", ManagerEmployeeId = managerId };
        db.Departments.Add(department);
        await db.SaveChangesAsync();

        var user = Manager(organizationId, managerId);
        var provider = new Mock<IReportStudioInsightProvider>();
        provider.SetupGet(model => model.IsConfigured).Returns(true);
        provider.Setup(model => model.SuggestAsync("Số nhân viên đang học: 12", CancellationToken.None))
            .ReturnsAsync("Xem lại nhu cầu hỗ trợ học tập trong phòng ban.");
        var insight = new SuggestInsightUseCase(new EmployeeScope(db, user), user, provider.Object);
        var input = new SuggestInsightUseCaseInput(department.Id, new Dictionary<string, decimal> { ["learners"] = 12 });
        var validator = new SuggestInsightUseCaseValidator();
        Assert.True(validator.Validate(input).IsValid);
        Assert.False(validator.Validate(input with { Facts = new Dictionary<string, decimal> { ["unexpected note"] = 12 } }).IsValid);
        Assert.Equal("Xem lại nhu cầu hỗ trợ học tập trong phòng ban.", await insight.ExecuteAsync(input));
        await Assert.ThrowsAsync<NotFoundException>(() => insight.ExecuteAsync(input with { DepartmentId = Guid.NewGuid() }));
        provider.Verify(model => model.SuggestAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public void WorkbookIncludesNativeChartsLinkedToSourceCellsAndKeepsReportContext()
    {
        var sheets = new[]
        {
            ExportSheet("kpi", "Chỉ số đội ngũ", ["Chỉ số", "Giá trị"],
                [["Nhân viên đang học", 2]]),
            ExportSheet("trend", "Nhịp độ học theo tuần", ["Tuần bắt đầu (UTC)", "Bắt đầu", "Hoàn thành"],
                [["2026-11-16", 4, 2], ["2026-11-23", 0, 3]]),
            ExportSheet("status", "Cơ cấu đào tạo", ["Trạng thái", "Lượt học theo yêu cầu"],
                [["Hoàn thành", 5], ["Chưa bắt đầu", 3]]),
            ExportSheet("radar", "Hồ sơ năng lực", ["Mã", "Lĩnh vực", "Đầu vào", "Hiện tại", "Trần phòng ban", "Đã ghi nhận"],
                [["D1", "Dữ liệu", 1, 2, 3, 5], ["D2", "Giao tiếp", 2, 2, 3, 5], ["D3", "Nội dung", 0, 1, 2, 5]]),
            ExportSheet("courses", "Tiến độ khóa học", ["Khóa học", "Cần học", "Hoàn thành"],
                [["Khai thác dữ liệu", 5, 3], ["Giao tiếp số", 3, 2]]),
        };
        var bytes = new ReportStudioWorkbookWriter().Write("Báo cáo đào tạo", "Vận hành", DateTimeOffset.UtcNow, sheets);
        using var workbook = SpreadsheetDocument.Open(new MemoryStream(bytes), false);
        Assert.Empty(new OpenXmlValidator().Validate(workbook));

        var parts = workbook.WorkbookPart!;
        var overview = SheetNamed(parts, "Tổng quan");
        var charts = overview.DrawingsPart!.ChartParts.Select(part => part.ChartSpace!).ToArray();
        Assert.Equal(4, charts.Length);
        var line = Assert.Single(charts.SelectMany(chart => chart.Descendants<C.LineChart>()));
        var donut = Assert.Single(charts.SelectMany(chart => chart.Descendants<C.DoughnutChart>()));
        var radar = Assert.Single(charts.SelectMany(chart => chart.Descendants<C.RadarChart>()));
        var bar = Assert.Single(charts.SelectMany(chart => chart.Descendants<C.BarChart>()));
        Assert.Equal(C.BarDirectionValues.Bar, bar.BarDirection!.Val!.Value);
        var weeklyAxis = Assert.Single(line.Parent!.Elements<C.CategoryAxis>());
        Assert.False(Assert.Single(weeklyAxis.Elements<C.AutoLabeled>()).Val!.Value);
        Assert.Empty(donut.Descendants<C.DataLabelPosition>());
        Assert.Contains(line.Descendants<C.Formula>(), formula => formula.Text == "'Đào tạo theo tuần'!$B$9:$B$10");
        Assert.Contains(donut.Descendants<C.Formula>(), formula => formula.Text == "'Trạng thái đào tạo'!$B$9:$B$10");
        Assert.Contains(radar.Descendants<C.Formula>(), formula => formula.Text == "'Năng lực TT02'!$D$9:$D$11");
        Assert.Contains(bar.Descendants<C.Formula>(), formula => formula.Text == "'Tiến độ khóa học'!$B$9:$B$10");
        Assert.Contains(overview.Worksheet!.Descendants<CellFormula>(), f => f.Text.Contains("'Chỉ số đội ngũ'!$B$9"));
        var week = SheetNamed(parts, "Đào tạo theo tuần").Worksheet!.Descendants<Cell>().Single(cell => cell.CellReference == "A9");
        Assert.Equal(CellValues.Number, week.DataType!.Value);
        Assert.Equal(new DateTime(2026, 11, 16).ToOADate().ToString(System.Globalization.CultureInfo.InvariantCulture), week.CellValue!.Text);
    }

    [Fact]
    public void WorkbookLeavesMissingCompetencyPointsBlankAndSkipsAnEmptyDonut()
    {
        var sheets = new[]
        {
            ExportSheet("radar", "Năng lực", ["Mã", "Lĩnh vực", "Đầu vào", "Hiện tại", "Trần phòng ban"],
                [["D1", "Dữ liệu", null, 0, 2], ["D2", "Giao tiếp", 2, 3, 3], ["D3", "Nội dung", 1, null, 2]]),
            ExportSheet("status", "Cơ cấu đào tạo", ["Trạng thái", "Lượt học theo yêu cầu"],
                [["Hoàn thành", 0], ["Chưa bắt đầu", 0]]),
        };
        var bytes = new ReportStudioWorkbookWriter().Write("Báo cáo đào tạo", "Vận hành", DateTimeOffset.UtcNow, sheets);
        using var workbook = SpreadsheetDocument.Open(new MemoryStream(bytes), false);
        Assert.Empty(new OpenXmlValidator().Validate(workbook));
        var charts = SheetNamed(workbook.WorkbookPart!, "Tổng quan").DrawingsPart!.ChartParts;
        var chart = Assert.Single(charts).ChartSpace!;
        Assert.Empty(chart.Descendants<C.DoughnutChart>());
        var columns = Assert.Single(chart.Descendants<C.BarChart>());
        Assert.Equal(C.BarDirectionValues.Column, columns.BarDirection!.Val!.Value);
        var values = columns.Elements<C.BarChartSeries>().ElementAt(1).Descendants<C.NumberingCache>().Single();
        Assert.Equal(new uint[] { 0, 1 }, values.Elements<C.NumericPoint>().Select(point => point.Index!.Value));
        Assert.Equal("0", values.Elements<C.NumericPoint>().First().NumericValue!.Text);
    }

    private static ReportExportSheet ExportSheet(string kind, string title, string[] columns, object?[][] rows) =>
        new(title, columns, rows.Select(row => row.Select(value => JsonSerializer.SerializeToElement(value)).ToArray()).ToArray(),
            kind, "Số liệu trong bản báo cáo đã xem trước.");

    private static WorksheetPart SheetNamed(WorkbookPart workbook, string name)
    {
        var sheet = workbook.Workbook!.Sheets!.Elements<Sheet>().Single(sheet => sheet.Name == name);
        return (WorksheetPart)workbook.GetPartById(sheet.Id!);
    }

    [Fact]
    public async Task ReportInsightUsesItsOwnProviderKeyAndModelWhenConfigured()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Gemini:ApiKey"] = "shared-test-key",
            ["ReportStudio:GeminiApiKey"] = "report-test-key",
            ["Gemini:Model"] = "shared-test-model",
            ["ReportStudio:GeminiModel"] = "report-test-model",
        }).Build();
        using var transport = new InsightTransport();
        using var http = new HttpClient(transport);
        var gemini = new ReportStudioGeminiProvider(http, config, NullLogger<ReportStudioGeminiProvider>.Instance);

        Assert.True(gemini.IsConfigured);
        Assert.Equal("Xem lại tiến độ học tập.", await gemini.SuggestAsync("Số nhân viên đang học: 12"));
    }

    private sealed class InsightTransport : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Assert.Equal("report-test-key", request.Headers.GetValues("x-goog-api-key").Single());
            Assert.Equal("/v1beta/models/report-test-model:generateContent", request.RequestUri?.AbsolutePath);
            var text = JsonSerializer.Serialize(new { insight = "Xem lại tiến độ học tập." });
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { candidates = new[] { new { content = new { parts = new[] { new { text } } } } } }),
            });
        }
    }

    private static AppDbContext CreateDatabase() =>
        new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    private static ICurrentUser Manager(Guid organizationId, Guid managerId)
    {
        var user = new Mock<ICurrentUser>();
        user.SetupGet(u => u.OrganizationId).Returns(organizationId);
        user.SetupGet(u => u.EmployeeId).Returns(managerId);
        user.SetupGet(u => u.IsDepartmentManager).Returns(true);
        user.Setup(u => u.GetRequiredOrganizationId()).Returns(organizationId);
        return user.Object;
    }
}
