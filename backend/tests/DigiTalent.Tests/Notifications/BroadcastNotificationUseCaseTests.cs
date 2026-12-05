using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Notifications;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Xunit;
using Org = DigiTalent.Domain.Entities.Organization;

namespace DigiTalent.Tests.Notifications;

/// <summary>FE-08.4: an Owner or a Manager sends a notice in the app and by e-mail to the people in their scope.</summary>
[Trait("Category", "Unit")]
[Trait("Case", "FE-08.4")]
public class BroadcastNotificationUseCaseTests
{
    [Theory]
    [InlineData("", "Nội dung")]
    [InlineData("Tiêu đề", "   ")]
    public async Task ExecuteAsync_BlankTitleOrMessage_ThrowsBadRequest(string title, string message)
    {
        // Arrange
        using var world = await World.CreateAsync();

        // Act
        var act = () => world.UseCase(world.Owner()).ExecuteAsync(new BroadcastNotificationInput { Title = title, Message = message });

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
    }

    [Fact]
    public async Task ExecuteAsync_OwnerWithoutTargets_NotifiesEveryActiveEmployeeOfTheOrganizationOnly()
    {
        // Arrange
        using var world = await World.CreateAsync();

        // Act
        var output = await world.UseCase(world.Owner()).ExecuteAsync(new BroadcastNotificationInput
        {
            Title = " Họp quý ", Message = " Xem lịch ", SendEmail = false,
        });

        // Assert
        output.TotalRecipients.Should().Be(3);
        output.InAppNotificationCount.Should().Be(2); // the employee without an account gets no in-app notice
        world.Context.Notifications.Select(n => n.RecipientUserId).Should()
            .BeEquivalentTo(new[] { world.SalesUser.Id, world.OpsUser.Id });
        world.Context.Notifications.Should().OnlyContain(n => n.Title == "Họp quý" && n.Type == "ANNOUNCEMENT");
        world.Realtime.Verify(r => r.SendNotificationToUserAsync(It.IsAny<Guid>(), "Họp quý", "Xem lịch", "ANNOUNCEMENT", null, default), Times.Exactly(2));
    }

    [Fact]
    public async Task ExecuteAsync_ManagerTargetsAnotherDepartment_ThrowsBadRequest()
    {
        // Arrange
        using var world = await World.CreateAsync();

        // Act
        var act = () => world.UseCase(world.SalesManager()).ExecuteAsync(new BroadcastNotificationInput
        {
            Title = "T", Message = "M", SendEmail = false, TargetDepartmentIds = new() { world.Ops.Id },
        });

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
        world.Context.Notifications.Should().BeEmpty();
    }

    [Fact]
    public async Task ExecuteAsync_TargetsEmployeeOfAnotherOrganization_ThrowsBadRequest()
    {
        // Arrange
        using var world = await World.CreateAsync();

        // Act
        var act = () => world.UseCase(world.Owner()).ExecuteAsync(new BroadcastNotificationInput
        {
            Title = "T", Message = "M", SendEmail = false, TargetEmployeeIds = new() { world.ForeignEmployee.Id },
        });

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
    }

    [Fact]
    public async Task ExecuteAsync_DepartmentAndEmployeeTargets_NotifiesTheUnionOfBoth()
    {
        // Arrange
        using var world = await World.CreateAsync();

        // Act
        var output = await world.UseCase(world.Owner()).ExecuteAsync(new BroadcastNotificationInput
        {
            Title = "T", Message = "M", SendEmail = false,
            TargetDepartmentIds = new() { world.Sales.Id }, TargetEmployeeIds = new() { world.OpsEmployee.Id },
        });

        // Assert
        output.RecipientNames.Should().BeEquivalentTo("Sales Lead", "No Account", "Ops Staff");
    }

    [Fact]
    public async Task ExecuteAsync_WithDueDate_AppendsTheDeadlineToTheMessage()
    {
        // Arrange
        using var world = await World.CreateAsync();

        // Act
        var output = await world.UseCase(world.Owner()).ExecuteAsync(new BroadcastNotificationInput
        {
            Title = "T", Message = "Nộp báo cáo", Type = "deadline", DueDate = "2026-12-31", SendEmail = false,
            TargetEmployeeIds = new() { world.SalesEmployee.Id },
        });

        // Assert
        output.DueDate.Should().Be("31/12/2026");
        world.Context.Notifications.Should().ContainSingle()
            .Which.Should().Match<Notification>(n => n.Message == "Nộp báo cáo (Hạn hoàn thành: 31/12/2026)" && n.Type == "DEADLINE");
    }

    [Fact]
    public async Task ExecuteAsync_RealtimeSenderFails_StillSavesTheInAppNotifications()
    {
        // Arrange
        using var world = await World.CreateAsync();
        world.Realtime.Setup(r => r.SendNotificationToUserAsync(It.IsAny<Guid>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), null, default))
            .ThrowsAsync(new InvalidOperationException("hub down"));

        // Act
        var output = await world.UseCase(world.Owner()).ExecuteAsync(new BroadcastNotificationInput { Title = "T", Message = "M", SendEmail = false });

        // Assert
        output.InAppNotificationCount.Should().Be(2);
        world.Context.Notifications.Should().HaveCount(2);
    }

    [Fact]
    public async Task ExecuteAsync_SendEmail_UsesWorkEmailThenAccountEmail_AndMakesARelativeLinkAbsolute()
    {
        // Arrange
        using var world = await World.CreateAsync();
        var bodies = new List<(string To, string Subject, string Html)>();
        world.Email.Setup(e => e.SendEmailAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), default))
            .Callback<string, string, string, string, CancellationToken>((to, _, subject, html, _) => bodies.Add((to, subject, html)))
            .ReturnsAsync(true);

        // Act
        var output = await world.UseCase(world.Owner()).ExecuteAsync(new BroadcastNotificationInput
        {
            Title = "Họp", Message = "M", ActionUrl = "/enterprise/members", SendEmail = true,
        });

        // Assert
        output.EmailsSentCount.Should().Be(2); // the employee without an account and without a work e-mail is skipped
        bodies.Select(b => b.To).Should().BeEquivalentTo("sales.work@acme.test", "ops@acme.test");
        bodies.Should().OnlyContain(b => b.Subject == "[Acme] Họp" && b.Html.Contains("https://app.acme.test/enterprise/members"));
    }

    [Fact]
    public async Task ExecuteAsync_EmailSenderReportsFailure_CountsOnlyTheSentEmails()
    {
        // Arrange
        using var world = await World.CreateAsync();
        world.Email.SetupSequence(e => e.SendEmailAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), default))
            .ReturnsAsync(true)
            .ReturnsAsync(false);

        // Act
        var output = await world.UseCase(world.Owner()).ExecuteAsync(new BroadcastNotificationInput { Title = "T", Message = "M", SendEmail = true });

        // Assert
        output.EmailsSentCount.Should().Be(1);
    }

    private sealed class World : IDisposable
    {
        public AppDbContext Context { get; }
        public Org Organization { get; } = new() { Id = Guid.NewGuid(), Code = "ACME", Name = "Acme" };
        public Department Sales { get; private set; } = null!;
        public Department Ops { get; private set; } = null!;
        public Employee SalesEmployee { get; private set; } = null!;
        public Employee OpsEmployee { get; private set; } = null!;
        public Employee ForeignEmployee { get; private set; } = null!;
        public User SalesUser { get; } = new() { Id = Guid.NewGuid(), Email = "sales@acme.test", DisplayName = "Sales Lead" };
        public User OpsUser { get; } = new() { Id = Guid.NewGuid(), Email = "ops@acme.test", DisplayName = "Ops Staff" };
        public Mock<INotificationSender> Realtime { get; } = new();
        public Mock<IAppEmailSender> Email { get; } = new();

        private World(AppDbContext context) => Context = context;

        public static async Task<World> CreateAsync()
        {
            var world = new World(new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options));
            var foreignOrg = new Org { Id = Guid.NewGuid(), Code = "OTHER", Name = "Other" };
            world.Sales = new Department { Id = Guid.NewGuid(), OrganizationId = world.Organization.Id, Code = "SALES", Name = "Sales", Status = Statuses.MasterData.Active };
            world.Ops = new Department { Id = Guid.NewGuid(), OrganizationId = world.Organization.Id, Code = "OPS", Name = "Ops", Status = Statuses.MasterData.Active };
            var foreignDept = new Department { Id = Guid.NewGuid(), OrganizationId = foreignOrg.Id, Code = "X", Name = "X", Status = Statuses.MasterData.Active };
            world.SalesUser.OrganizationId = world.Organization.Id;
            world.OpsUser.OrganizationId = world.Organization.Id;
            world.SalesEmployee = Person(world.Organization.Id, world.Sales.Id, "Sales Lead", world.SalesUser.Id, "sales.work@acme.test");
            world.OpsEmployee = Person(world.Organization.Id, world.Ops.Id, "Ops Staff", world.OpsUser.Id, workEmail: null);
            var noAccount = Person(world.Organization.Id, world.Sales.Id, "No Account", userId: null, workEmail: null);
            var inactive = Person(world.Organization.Id, world.Sales.Id, "Gone", Guid.NewGuid(), "gone@acme.test");
            inactive.Status = Statuses.Employee.Inactive;
            world.ForeignEmployee = Person(foreignOrg.Id, foreignDept.Id, "Foreign", Guid.NewGuid(), "f@other.test");
            world.Sales.ManagerEmployeeId = world.SalesEmployee.Id;

            world.Context.Organizations.AddRange(world.Organization, foreignOrg);
            world.Context.Departments.AddRange(world.Sales, world.Ops, foreignDept);
            world.Context.Users.AddRange(world.SalesUser, world.OpsUser);
            world.Context.Employees.AddRange(world.SalesEmployee, world.OpsEmployee, noAccount, inactive, world.ForeignEmployee);
            await world.Context.SaveChangesAsync();
            world.Email.Setup(e => e.SendEmailAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), It.IsAny<string>(), default)).ReturnsAsync(true);
            return world;
        }

        public ICurrentUser Owner() => Caller(isAdmin: true, isManager: false, employeeId: null);

        public ICurrentUser SalesManager() => Caller(isAdmin: false, isManager: true, employeeId: SalesEmployee.Id);

        public BroadcastNotificationUseCase UseCase(ICurrentUser caller)
        {
            var urls = new Mock<IAppUrlResolver>();
            urls.Setup(u => u.GetFrontendBaseUrl()).Returns("https://app.acme.test");
            return new BroadcastNotificationUseCase(Context, caller, Realtime.Object, Email.Object, urls.Object,
                NullLogger<BroadcastNotificationUseCase>.Instance);
        }

        public void Dispose() => Context.Dispose();

        private ICurrentUser Caller(bool isAdmin, bool isManager, Guid? employeeId)
        {
            var caller = new Mock<ICurrentUser>();
            caller.Setup(c => c.GetRequiredOrganizationId()).Returns(Organization.Id);
            caller.Setup(c => c.OrganizationId).Returns(Organization.Id);
            caller.Setup(c => c.IsAdmin).Returns(isAdmin);
            caller.Setup(c => c.IsDepartmentManager).Returns(isManager);
            caller.Setup(c => c.EmployeeId).Returns(employeeId);
            return caller.Object;
        }

        private static Employee Person(Guid organizationId, Guid departmentId, string name, Guid? userId, string? workEmail) => new()
        {
            Id = Guid.NewGuid(),
            OrganizationId = organizationId,
            DepartmentId = departmentId,
            UserId = userId,
            EmployeeCode = name.Replace(" ", string.Empty).ToUpperInvariant(),
            FullName = name,
            WorkEmail = workEmail,
            Status = Statuses.Employee.Active,
        };
    }
}
