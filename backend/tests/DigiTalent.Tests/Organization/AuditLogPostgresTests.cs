using System.Text.Json;
using DigiTalent.Application;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Organization.Members;
using DigiTalent.Application.UseCases.Settings;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Tests.Intelligence;
using DigiTalent.Tests.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Organization;

/// <summary>
/// IT-22: a sensitive action leaves an audit record in PostgreSQL through the real AuditService (DI of Program.cs):
/// who did it, on what, and the reason given; the record is read back only inside its organization.
/// </summary>
[Collection("PostgresIntegration")]
[Trait("Category", "Integration")]
[Trait("Case", "IT-22")]
public class AuditLogPostgresTests
{
    [Fact]
    public async Task DeactivateMember_WithReason_StoresAnAuditRecordWithTheActorAndTheReason()
    {
        // Arrange
        var world = await WorldAsync();
        await using var services = Services(world.Owner(world.OwnerUser.Id));

        // Act
        await RunAsync(services, new DeactivateMemberUseCaseInput { Id = world.Member.Id, Reason = "Nghỉ việc từ 01/12" });

        // Assert
        await using var db = PostgresTestDatabase.CreateContext();
        var log = await db.AuditLogs.AsNoTracking().SingleAsync(a => a.OrganizationId == world.Organization.Id && a.Action == "MEMBER_DEACTIVATED");
        log.ActorUserId.Should().Be(world.OwnerUser.Id);
        log.EntityType.Should().Be("users");
        log.EntityId.Should().Be(world.MemberUser.Id);
        JsonDocument.Parse(log.NewValues!).RootElement.GetProperty("reason").GetString().Should().Be("Nghỉ việc từ 01/12");
    }

    [Fact]
    public async Task GetAuditLog_OwnerOfAnotherOrganization_DoesNotSeeTheRecord()
    {
        // Arrange
        var world = await WorldAsync();
        await using (var services = Services(world.Owner(world.OwnerUser.Id)))
        {
            await RunAsync(services, new DeactivateMemberUseCaseInput { Id = world.Member.Id, Reason = "Hết hợp đồng" });
        }

        var other = await WorldAsync();
        await using var otherServices = Services(other.Owner(other.OwnerUser.Id));

        // Act
        using var scope = otherServices.CreateScope();
        var page = await scope.ServiceProvider.GetRequiredService<IUseCase<GetAuditLogInput, GetAuditLogOutput>>()
            .ExecuteAsync(new GetAuditLogInput { Action = "MEMBER_DEACTIVATED" });

        // Assert
        page.Items.Should().NotContain(a => a.EntityId == world.MemberUser.Id);
    }

    private static async Task RunAsync(ServiceProvider services, DeactivateMemberUseCaseInput input)
    {
        using var scope = services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<IUseCase<DeactivateMemberUseCaseInput, DeactivateMemberUseCaseOutput>>().ExecuteAsync(input);
    }

    private static ServiceProvider Services(ICurrentUser caller)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:DefaultConnection"] = PostgresTestDatabase.ConnectionString() })
            .Build();
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddApplication();
        services.AddInfrastructure(configuration);
        services.AddSingleton(caller);
        services.AddSingleton(Mock.Of<INotificationSender>());
        return services.BuildServiceProvider();
    }

    private static async Task<World> WorldAsync()
    {
        await using var context = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(context);
        await EnsureRolesAsync(context);
        var skillGap = await SkillGapTestWorld.CreateAsync(context);
        var owner = await AccountAsync(context, skillGap.Organization.Id, "owner", Roles.Owner);
        var memberUser = await AccountAsync(context, skillGap.Organization.Id, "member", Roles.Employee);
        (await context.Employees.SingleAsync(e => e.Id == skillGap.Unassigned.Id)).UserId = memberUser.Id;
        await context.SaveChangesAsync();
        return new World(skillGap.Organization, owner, memberUser, skillGap.Unassigned);
    }

    private static async Task<User> AccountAsync(AppDbContext context, Guid organizationId, string prefix, string role)
    {
        var user = new User
        {
            OrganizationId = organizationId,
            Email = $"it22_{prefix}_{Guid.NewGuid():N}@test.local",
            PasswordHash = "x",
            DisplayName = prefix,
            Status = Statuses.User.Active,
        };
        context.Users.Add(user);
        context.UserRoles.Add(new UserRole
        {
            UserId = user.Id,
            RoleId = await context.Roles.Where(r => r.Code == role).Select(r => r.Id).SingleAsync(),
            AssignedAt = DateTimeOffset.UtcNow,
        });
        await context.SaveChangesAsync();
        return user;
    }

    /// <summary>The roles table is seeded by DbSeeder at startup, not by the migrations.</summary>
    private static async Task EnsureRolesAsync(AppDbContext context)
    {
        var existing = await context.Roles.Select(r => r.Code).ToListAsync();
        foreach (var (code, name, scope) in Roles.Definitions.Where(d => !existing.Contains(d.Code)))
        {
            context.Roles.Add(new Role { Code = code, Name = name, ScopeType = scope });
        }

        await context.SaveChangesAsync();
    }

    private sealed record World(Domain.Entities.Organization Organization, User OwnerUser, User MemberUser, Employee Member)
    {
        public ICurrentUser Owner(Guid userId)
        {
            var caller = new Mock<ICurrentUser>();
            caller.Setup(c => c.GetRequiredOrganizationId()).Returns(Organization.Id);
            caller.Setup(c => c.OrganizationId).Returns(Organization.Id);
            caller.Setup(c => c.UserId).Returns(userId);
            caller.Setup(c => c.IsAuthenticated).Returns(true);
            caller.Setup(c => c.IsAdmin).Returns(true);
            caller.Setup(c => c.Roles).Returns(new List<string> { Roles.Owner });
            return caller.Object;
        }
    }
}
