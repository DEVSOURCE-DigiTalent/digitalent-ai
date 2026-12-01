using DigiTalent.Application.Common.Authorization;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Application.UseCases.Reports.GetCourseProgress;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Tests.TestSupport;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Intelligence;

/// <summary>How far the employees are in the courses the company has (OW-01 Tổng quan, OW-21 Khoảng trống năng lực).</summary>
public class CourseProgressTests
{
    [Fact]
    public async Task CountsWhoMustLearnEachCourse_AndWhereEachOfThemIs()
    {
        using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var org = Guid.NewGuid();
        var department = new Department { OrganizationId = org, Code = "KT", Name = "Kế toán" };
        var accountant = new JobPosition { OrganizationId = org, Code = "ACCOUNTANT", Name = "Kế toán viên" };
        var marketer = new JobPosition { OrganizationId = org, Code = "MARKETING", Name = "Chuyên viên Marketing" };
        var data = new CompetencyCategory { OrganizationId = org, Code = "TT02_D1", Name = "Khai thác dữ liệu và thông tin", SortOrder = 1 };
        var search = new DigiTalent.Domain.Entities.Competency { CategoryId = data.Id, Code = "TT02-1.1", Name = "Tìm kiếm" };
        var an = Person(org, department, accountant, "An", "NV1");
        var binh = Person(org, department, accountant, "Bình", "NV2");
        var chi = Person(org, department, marketer, "Chi", "NV3");
        var dung = Person(org, department, null, "Dũng", "NV4");
        var left = Person(org, department, accountant, "Em", "NV5", Statuses.Employee.Inactive);
        db.AddRange(department, accountant, marketer, data, search, an, binh, chi, dung, left);

        // Basic has two revisions (the content was updated); Intermediate is bought, Advanced is not.
        var basicOld = Course(db, org, search, "M1-F", 1, version: 1);
        var basic = Course(db, org, search, "M1-F", 1, version: 2);
        var intermediate = Course(db, org, search, "M1-I", 2);
        var advanced = Course(db, org, search, "M1-A", 3);
        var bought = new PlatformCourse { Code = "M1-I", Level = 2, Title = "M1-I", SalesStatus = Statuses.PlatformCourseSales.Open };
        db.PlatformCourses.Add(bought);
        db.CourseOrders.Add(new CourseOrder { OrganizationId = org, CourseId = bought.Id, Amount = 399000 });

        var opened = new DateTimeOffset(2026, 11, 20, 9, 0, 0, TimeSpan.Zero);
        var anLearning = Enroll(an, intermediate, Statuses.Enrollment.InProgress, 50);
        db.Enrollments.AddRange(
            Enroll(an, basicOld, Statuses.Enrollment.Completed, 100),          // an older revision still counts
            anLearning,
            Enroll(an, intermediate, Statuses.Enrollment.Cancelled, 100),      // reset by a relearn: ignored
            Enroll(binh, basic, Statuses.Enrollment.ReadyForAssessment, 100),
            Enroll(chi, basic, Statuses.Enrollment.Completed, 100),
            Enroll(chi, intermediate, Statuses.Enrollment.InProgress, 25),     // beyond what Marketing requires
            Enroll(left, basic, Statuses.Enrollment.InProgress, 40));          // not active: left out
        db.LessonProgresses.Add(new LessonProgress { EnrollmentId = anLearning.Id, LessonId = Guid.NewGuid(), Status = "IN_PROGRESS", LastAccessedAt = opened });
        await db.SaveChangesAsync();
        // Accountants must reach Advanced in data, marketers only Basic.
        await PositionLevels.SetAsync(db, org, "ACCOUNTANT", (data.Id, 3));
        await PositionLevels.SetAsync(db, org, "MARKETING", (data.Id, 1));

        var user = new Mock<ICurrentUser>();
        user.Setup(u => u.GetRequiredOrganizationId()).Returns(org);
        user.SetupGet(u => u.OrganizationId).Returns(org);
        user.SetupGet(u => u.IsAdmin).Returns(true);
        var useCase = new GetCourseProgressUseCase(db, user.Object, new EmployeeScope(db, user.Object), new PulseCatalogReader(db));

        var result = await useCase.ExecuteAsync(new GetCourseProgressInput());

        result.Employees.Should().Be(4);
        result.Courses.Select(c => (c.Code, c.Level, c.Owned)).Should().Equal(("M1-F", 1, true), ("M1-I", 2, true), ("M1-A", 3, false));
        result.Courses[0].CourseId.Should().Be(basic.Id, "the course page opens the current revision");
        result.Courses[0].Should().Match<CourseProgressCourse>(c => c.DomainNumber == 1
            && c.Required == 3 && c.Completed == 2 && c.Review == 1 && c.Learning == 0 && c.NotStarted == 0 && c.Beyond == 0);
        result.Courses[1].Should().Match<CourseProgressCourse>(c =>
            c.Required == 2 && c.Completed == 0 && c.Review == 0 && c.Learning == 1 && c.NotStarted == 1 && c.LearningProgress == 50 && c.Beyond == 1);
        // not bought: the accountants must still learn it, nobody can open it
        result.Courses[2].Should().Match<CourseProgressCourse>(c => c.Required == 2 && c.NotStarted == 2 && c.Learning == 0 && c.Completed == 0);

        result.Learners.Select(l => (l.Name, l.CourseCode, l.Stage, l.ProgressPercent, l.Required)).Should().BeEquivalentTo(new[]
        {
            ("An", "M1-F", CourseProgressStages.Completed, 100, true),
            ("An", "M1-I", CourseProgressStages.Learning, 50, true),
            ("Bình", "M1-F", CourseProgressStages.Review, 100, true),
            ("Bình", "M1-I", CourseProgressStages.NotStarted, 0, true),
            ("Chi", "M1-F", CourseProgressStages.Completed, 100, true),
            ("Chi", "M1-I", CourseProgressStages.Learning, 25, false),
        });
        result.Learners.Single(l => l.Name == "An" && l.CourseCode == "M1-I").LastActivityAt.Should().Be(opened);
        result.Learners.Single(l => l.Name == "Bình" && l.CourseCode == "M1-I").LastActivityAt.Should().BeNull();
        result.Learners.Single(l => l.Name == "An" && l.CourseCode == "M1-I").PositionName.Should().Be("Kế toán viên");
    }

    private static Employee Person(Guid org, Department department, JobPosition? position, string name, string code, string status = Statuses.Employee.Active) => new()
    {
        OrganizationId = org, DepartmentId = department.Id, JobPositionId = position?.Id, FullName = name, EmployeeCode = code, Status = status,
    };

    private static Course Course(AppDbContext db, Guid org, DigiTalent.Domain.Entities.Competency competency, string code, short level, int version = 1)
    {
        var course = new Course { OrganizationId = org, Code = code, VersionNo = version, Title = $"{code} v{version}", Status = Statuses.Course.Published, CreatedByUserId = Guid.NewGuid() };
        db.Courses.Add(course);
        db.CourseCompetencies.Add(new CourseCompetency { CourseId = course.Id, CompetencyId = competency.Id, TargetLevel = level, CoverageType = "PRIMARY" });
        return course;
    }

    private static Enrollment Enroll(Employee employee, Course course, string status, decimal progress) => new()
    {
        EmployeeId = employee.Id, CourseId = course.Id, Status = status, ProgressPercent = progress,
        StartedAt = new DateTimeOffset(2026, 11, 2, 8, 0, 0, TimeSpan.Zero),
        CompletedAt = status == Statuses.Enrollment.Completed ? new DateTimeOffset(2026, 11, 10, 8, 0, 0, TimeSpan.Zero) : null,
    };
}
