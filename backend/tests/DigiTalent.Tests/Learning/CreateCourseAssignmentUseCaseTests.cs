using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Learning.CourseAssignments;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Tests.Pulse;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Learning;

/// <summary>FE-05.4: the Owner assigns a published, owned course; people who cannot take it are skipped with a reason.</summary>
[Trait("Category", "Unit")]
[Trait("Case", "FE-05.4")]
public class CreateCourseAssignmentUseCaseTests
{
    [Fact]
    public async Task ExecuteAsync_FreePublishedCourse_CreatesAssignmentEnrollmentAndNotification()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var course = await PublishedAsync(world, "M1-F");
        var employee = await world.EmployeeAsync(PulseTestWorld.EmployeeEmail);
        ClearAssignments(world, course.Id, employee.Id);

        // Act
        var output = await (await UseCaseAsync(world)).ExecuteAsync(For(course.Id, employee.Id, due: "2026-12-31"));

        // Assert
        output.Created.Should().ContainSingle().Which.DueDate.Should().Be("2026-12-31");
        (await world.Context.Enrollments.CountAsync(e => e.CourseId == course.Id && e.EmployeeId == employee.Id && e.Status == Statuses.Enrollment.NotStarted)).Should().Be(1);
        (await world.Context.Notifications.SingleAsync(n => n.Type == "COURSE_ASSIGNMENT" && n.RecipientUserId == employee.UserId))
            .Message.Should().Contain("31/12/2026");
    }

    [Fact]
    public async Task ExecuteAsync_CourseOfAnotherOrganization_ThrowsNotFound()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var foreign = new Course { OrganizationId = Guid.NewGuid(), Code = "M1-F", Title = "Foreign", Status = Statuses.Course.Published, VersionNo = 1 };
        world.Context.Courses.Add(foreign);
        await world.Context.SaveChangesAsync();
        var employee = await world.EmployeeAsync(PulseTestWorld.EmployeeEmail);

        // Act
        var act = async () => await (await UseCaseAsync(world)).ExecuteAsync(For(foreign.Id, employee.Id));

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task ExecuteAsync_CourseNotPublished_ThrowsBadRequest()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var course = await PublishedAsync(world, "M1-F");
        var draft = new Course { OrganizationId = course.OrganizationId, Code = "DRAFT-1", Title = "Draft", Status = Statuses.Course.Draft, VersionNo = 1 };
        world.Context.Courses.Add(draft);
        await world.Context.SaveChangesAsync();
        var employee = await world.EmployeeAsync(PulseTestWorld.EmployeeEmail);

        // Act
        var act = async () => await (await UseCaseAsync(world)).ExecuteAsync(For(draft.Id, employee.Id));

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
    }

    [Fact]
    public async Task ExecuteAsync_PaidCourseNotBought_ThrowsCourseNotPurchased()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var course = await PublishedAsync(world, "M1-I");
        var platformIds = await world.Context.PlatformCourses.Where(c => c.Code.StartsWith("M1-")).Select(c => c.Id).ToListAsync();
        world.Context.CourseOrders.RemoveRange(world.Context.CourseOrders.Where(o => platformIds.Contains(o.CourseId)));
        await world.Context.SaveChangesAsync();
        var employee = await world.EmployeeAsync(PulseTestWorld.EmployeeEmail);

        // Act
        var act = async () => await (await UseCaseAsync(world)).ExecuteAsync(For(course.Id, employee.Id));

        // Assert
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "COURSE_NOT_PURCHASED");
    }

    [Fact]
    public async Task ExecuteAsync_EmployeeAlreadyAssigned_SkipsWithAlreadyAssigned()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var course = await PublishedAsync(world, "M1-F");
        var employee = await world.EmployeeAsync(PulseTestWorld.EmployeeEmail);
        ClearAssignments(world, course.Id, employee.Id);
        var useCase = await UseCaseAsync(world);
        await useCase.ExecuteAsync(For(course.Id, employee.Id));

        // Act
        var second = await useCase.ExecuteAsync(For(course.Id, employee.Id));

        // Assert
        second.Created.Should().BeEmpty();
        second.Skipped.Should().ContainSingle().Which.Reason.Should().Be("ALREADY_ASSIGNED");
    }

    [Fact]
    public async Task ExecuteAsync_EmployeeCompletedTheCourse_SkipsWithAlreadyCompleted()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var course = await PublishedAsync(world, "M1-F");
        var employee = await world.EmployeeAsync(PulseTestWorld.EmployeeEmail);
        ClearAssignments(world, course.Id, employee.Id);
        world.Context.Enrollments.Add(new Enrollment { CourseId = course.Id, EmployeeId = employee.Id, Status = Statuses.Enrollment.Completed, ProgressPercent = 100 });
        await world.Context.SaveChangesAsync();

        // Act
        var output = await (await UseCaseAsync(world)).ExecuteAsync(For(course.Id, employee.Id));

        // Assert
        output.Skipped.Should().ContainSingle().Which.Reason.Should().Be("ALREADY_COMPLETED");
    }

    [Fact]
    public async Task ExecuteAsync_InactiveEmployee_SkipsWithNotActive()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var course = await PublishedAsync(world, "M1-F");
        var employee = await world.EmployeeAsync(PulseTestWorld.EmployeeEmail);
        ClearAssignments(world, course.Id, employee.Id);
        var tracked = await world.Context.Employees.SingleAsync(e => e.Id == employee.Id);
        tracked.Status = Statuses.Employee.Inactive;
        await world.Context.SaveChangesAsync();

        // Act
        var output = await (await UseCaseAsync(world)).ExecuteAsync(For(course.Id, employee.Id));

        // Assert
        output.Skipped.Should().ContainSingle().Which.Reason.Should().Be("NOT_ACTIVE");
    }

    [Fact]
    public async Task ExecuteAsync_EmployeeOfAnotherOrganization_IsIgnored()
    {
        // Arrange
        using var world = await PulseTestWorld.CreateAsync();
        var course = await PublishedAsync(world, "M1-F");
        var foreigner = new Employee
        {
            OrganizationId = Guid.NewGuid(), DepartmentId = Guid.NewGuid(), EmployeeCode = "X-1", FullName = "Foreigner", Status = Statuses.Employee.Active,
        };
        world.Context.Employees.Add(foreigner);
        await world.Context.SaveChangesAsync();

        // Act
        var output = await (await UseCaseAsync(world)).ExecuteAsync(For(course.Id, foreigner.Id));

        // Assert
        output.Created.Should().BeEmpty();
        output.Skipped.Should().BeEmpty();
        (await world.Context.CourseAssignments.AnyAsync(a => a.EmployeeId == foreigner.Id)).Should().BeFalse();
    }

    private static CreateCourseAssignmentInput For(Guid courseId, Guid employeeId, string? due = null) => new()
    {
        CourseId = courseId,
        DueDate = due,
        Targets = new CreateAssignmentTargets { EmployeeIds = new() { employeeId } },
    };

    private static async Task<Course> PublishedAsync(PulseTestWorld world, string code)
    {
        var owner = await world.UserAsync(PulseTestWorld.OwnerEmail);
        return await world.Context.Courses.AsNoTracking()
            .Where(c => c.OrganizationId == owner.OrganizationId && c.Code == code && c.Status == Statuses.Course.Published)
            .OrderByDescending(c => c.VersionNo).FirstAsync();
    }

    private static void ClearAssignments(PulseTestWorld world, Guid courseId, Guid employeeId)
    {
        world.Context.Enrollments.RemoveRange(world.Context.Enrollments.Where(e => e.CourseId == courseId && e.EmployeeId == employeeId));
        world.Context.CourseAssignments.RemoveRange(world.Context.CourseAssignments.Where(a => a.CourseId == courseId && a.EmployeeId == employeeId));
        world.Context.SaveChanges();
    }

    private static async Task<CreateCourseAssignmentUseCase> UseCaseAsync(PulseTestWorld world)
    {
        var owner = await world.CurrentUserAsync(PulseTestWorld.OwnerEmail, Roles.Owner);
        var urls = new Mock<IAppUrlResolver>();
        urls.Setup(u => u.GetFrontendBaseUrl()).Returns("https://app.example.test");
        var email = new Mock<IAppEmailSender>();
        email.Setup(e => e.SendEmailAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), default)).ReturnsAsync(true);
        return new CreateCourseAssignmentUseCase(world.Context, owner.Object, Mock.Of<INotificationSender>(), email.Object, urls.Object,
            NullLogger<CreateCourseAssignmentUseCase>.Instance);
    }
}
