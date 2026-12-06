using DigiTalent.Application.Common.Authorization;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.Authorization;

/// <summary>
/// IT-03: <see cref="PermissionService"/> reads the role matrix from the database for <c>[HasPermission]</c>, and
/// decides whether a signed-in account may keep its session (inactive, locked or suspended organization → no).
/// </summary>
[Trait("Category", "Unit")]
[Trait("Case", "IT-03")]
public class PermissionServiceTests : IDisposable
{
    private readonly AppDbContext _db = new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    public void Dispose() => _db.Dispose();

    [Fact]
    public async Task GetPermissionsAsync_ActiveRole_ReturnsOnlyThePermissionsGrantedToThatRole()
    {
        // Arrange
        await GrantAsync("OWNER", "member.read", "member.invite");
        await GrantAsync("EMPLOYEE", "me.read");
        var service = new PermissionService(_db);

        // Act
        var permissions = await service.GetPermissionsAsync(new[] { "OWNER" });

        // Assert
        permissions.Should().BeEquivalentTo("member.read", "member.invite");
    }

    [Fact]
    public async Task GetPermissionsAsync_TwoRolesSharingAPermission_ReturnEachPermissionOnce()
    {
        // Arrange
        await GrantAsync("MANAGER", "team.read", "me.read");
        await GrantAsync("EMPLOYEE", "me.read");
        var service = new PermissionService(_db);

        // Act
        var permissions = await service.GetPermissionsAsync(new[] { "MANAGER", "EMPLOYEE" });

        // Assert
        permissions.Should().BeEquivalentTo("team.read", "me.read");
    }

    [Fact]
    public async Task GetPermissionsAsync_InactiveRole_GrantsNothing()
    {
        // Arrange
        await GrantAsync("MANAGER", "team.read");
        (await _db.Roles.SingleAsync(r => r.Code == "MANAGER")).Status = Statuses.Simple.Inactive;
        await _db.SaveChangesAsync();
        var service = new PermissionService(_db);

        // Act
        var permissions = await service.GetPermissionsAsync(new[] { "MANAGER" });

        // Assert
        permissions.Should().BeEmpty();
    }

    [Fact]
    public async Task GetPermissionsAsync_PersonalLearner_GetsTheirOwnAccountAndLearnerAccess()
    {
        // Arrange
        await GrantAsync("OWNER", "member.read");
        var service = new PermissionService(_db);

        // Act
        var permissions = await service.GetPermissionsAsync(new[] { "LEARNER" });

        // Assert
        permissions.Should().BeEquivalentTo(Permissions.Account.ViewOwn, "learner.access");
    }

    [Fact]
    public async Task GetPermissionsAsync_NoRoleAtAll_GetsTheSameDefaultsAsALearner()
    {
        // Arrange
        await GrantAsync("OWNER", "member.read");
        var service = new PermissionService(_db);

        // Act
        var permissions = await service.GetPermissionsAsync(Array.Empty<string>());

        // Assert
        permissions.Should().BeEquivalentTo(Permissions.Account.ViewOwn, "learner.access");
    }

    [Fact]
    public async Task GetPermissionsAsync_SameRolesAskedAgainInAnotherOrder_ServesTheFirstAnswerWithinTheRequest()
    {
        // Arrange
        await GrantAsync("MANAGER", "team.read");
        await GrantAsync("EMPLOYEE", "me.read");
        var service = new PermissionService(_db);
        await service.GetPermissionsAsync(new[] { "MANAGER", "EMPLOYEE" });
        await GrantAsync("EMPLOYEE", "granted.later");

        // Act
        var permissions = await service.GetPermissionsAsync(new[] { "EMPLOYEE", "MANAGER" });

        // Assert
        permissions.Should().BeEquivalentTo("team.read", "me.read");
    }

    [Fact]
    public async Task HasAnyAsync_OneOfTheAskedPermissionsGranted_ReturnsTrue()
    {
        // Arrange
        await GrantAsync("EMPLOYEE", "me.read");
        var service = new PermissionService(_db);

        // Act
        var allowed = await service.HasAnyAsync(new[] { "EMPLOYEE" }, new[] { "member.invite", "me.read" });

        // Assert
        allowed.Should().BeTrue();
    }

    [Fact]
    public async Task HasAnyAsync_NoneOfTheAskedPermissionsGranted_ReturnsFalse()
    {
        // Arrange
        await GrantAsync("EMPLOYEE", "me.read");
        await GrantAsync("OWNER", "member.invite");
        var service = new PermissionService(_db);

        // Act
        var allowed = await service.HasAnyAsync(new[] { "EMPLOYEE" }, new[] { "member.invite" });

        // Assert
        allowed.Should().BeFalse();
    }

    [Fact]
    public async Task IsAccountUsableAsync_ActiveAccountOfAnActiveOrganization_ReturnsTrue()
    {
        // Arrange
        var user = await AddUserAsync(Statuses.User.Active);

        // Act
        var usable = await new PermissionService(_db).IsAccountUsableAsync(user.Id);

        // Assert
        usable.Should().BeTrue();
    }

    [Fact]
    public async Task IsAccountUsableAsync_UnknownAccount_ReturnsFalse()
    {
        // Arrange
        await AddUserAsync(Statuses.User.Active);

        // Act
        var usable = await new PermissionService(_db).IsAccountUsableAsync(Guid.NewGuid());

        // Assert
        usable.Should().BeFalse();
    }

    [Fact]
    public async Task IsAccountUsableAsync_DeactivatedAccount_ReturnsFalse()
    {
        // Arrange
        var user = await AddUserAsync(Statuses.User.Inactive);

        // Act
        var usable = await new PermissionService(_db).IsAccountUsableAsync(user.Id);

        // Assert
        usable.Should().BeFalse();
    }

    [Fact]
    public async Task IsAccountUsableAsync_OrganizationSuspendedByThePlatformAdmin_ReturnsFalse()
    {
        // Arrange
        var user = await AddUserAsync(Statuses.User.Active, organizationStatus: Statuses.Organization.Suspended);

        // Act
        var usable = await new PermissionService(_db).IsAccountUsableAsync(user.Id);

        // Assert
        usable.Should().BeFalse();
    }

    [Theory]
    [InlineData(null, false)]
    [InlineData(15, false)]
    [InlineData(-1, true)]
    public async Task IsAccountUsableAsync_LockedAccount_IsUsableOnlyOnceATemporaryLockHasEnded(int? lockedForMinutes, bool expected)
    {
        // Arrange: no end = locked by the platform admin; an end = the 5 failed sign-ins lock
        var lockedUntil = lockedForMinutes is { } minutes ? DateTimeOffset.UtcNow.AddMinutes(minutes) : (DateTimeOffset?)null;
        var user = await AddUserAsync(Statuses.User.Locked, lockedUntil);

        // Act
        var usable = await new PermissionService(_db).IsAccountUsableAsync(user.Id);

        // Assert
        usable.Should().Be(expected);
    }

    /// <summary>Grants <paramref name="permissions"/> to the role <paramref name="roleCode"/>, creating either when missing.</summary>
    private async Task GrantAsync(string roleCode, params string[] permissions)
    {
        var role = await _db.Roles.FirstOrDefaultAsync(r => r.Code == roleCode);
        if (role == null)
        {
            role = new Role { Code = roleCode, Name = roleCode, Status = Statuses.Simple.Active };
            _db.Roles.Add(role);
        }

        foreach (var code in permissions)
        {
            var permission = await _db.Permissions.FirstOrDefaultAsync(p => p.Code == code);
            if (permission == null)
            {
                permission = new Permission { Code = code, Module = code.Split('.')[0], Action = code.Split('.')[^1] };
                _db.Permissions.Add(permission);
            }

            _db.RolePermissions.Add(new RolePermission { RoleId = role.Id, PermissionId = permission.Id });
        }

        await _db.SaveChangesAsync();
    }

    private async Task<User> AddUserAsync(string status, DateTimeOffset? lockedUntil = null, string organizationStatus = Statuses.Organization.Active)
    {
        var organization = new Domain.Entities.Organization { Code = $"ORG-{Guid.NewGuid():N}"[..12], Name = "Công ty kiểm thử", Status = organizationStatus };
        var user = new User
        {
            OrganizationId = organization.Id,
            Email = $"{Guid.NewGuid():N}@example.test",
            PasswordHash = "hashed",
            DisplayName = "Người dùng",
            Status = status,
            LockedUntil = lockedUntil,
        };
        _db.Organizations.Add(organization);
        _db.Users.Add(user);
        await _db.SaveChangesAsync();
        return user;
    }
}
