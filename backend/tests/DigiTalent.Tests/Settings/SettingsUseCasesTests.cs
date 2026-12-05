using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Settings;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using Org = DigiTalent.Domain.Entities.Organization;

namespace DigiTalent.Tests.Settings;

/// <summary>Organization settings and the audit log search (FE-08.10), always inside the caller's organization.</summary>
[Trait("Category", "Unit")]
public class SettingsUseCasesTests : IDisposable
{
    private readonly AppDbContext _db = new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
    private readonly Org _org = new() { Id = Guid.NewGuid(), Code = "ACME", Name = "Acme", Domain = "acme.test" };
    private readonly Org _other = new() { Id = Guid.NewGuid(), Code = "OTHER", Name = "Other" };
    private readonly User _actor = new() { Id = Guid.NewGuid(), Email = "owner@acme.test", DisplayName = "Chủ Acme" };

    public SettingsUseCasesTests()
    {
        _db.Organizations.AddRange(_org, _other);
        _db.Users.Add(_actor);
        _db.SaveChanges();
    }

    public void Dispose() => _db.Dispose();

    [Fact]
    public async Task GetOrganization_WithSettings_ReturnsThemWithoutTheResearchKeys()
    {
        // Arrange
        _db.SystemSettings.AddRange(
            new SystemSetting { OrganizationId = _org.Id, Key = "locale", Value = "\"vi\"" },
            new SystemSetting { OrganizationId = _org.Id, Key = "rnd.enabled", Value = "true" },
            new SystemSetting { OrganizationId = _other.Id, Key = "locale", Value = "\"en\"" });
        await _db.SaveChangesAsync();

        // Act
        var dto = await new GetOrganizationUseCase(_db, Caller(_org.Id)).ExecuteAsync(new GetOrganizationInput());

        // Assert
        dto.Name.Should().Be("Acme");
        dto.Settings.Should().ContainSingle().Which.Should().Be(new KeyValuePair<string, object?>("locale", "\"vi\""));
    }

    [Fact]
    public async Task GetOrganization_UnknownOrganization_ThrowsNotFound()
    {
        // Act
        var act = () => new GetOrganizationUseCase(_db, Caller(Guid.NewGuid())).ExecuteAsync(new GetOrganizationInput());

        // Assert
        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task UpdateOrgSettings_NewAndExistingKeys_InsertsAndOverwritesForTheCallerOnly()
    {
        // Arrange
        _db.SystemSettings.AddRange(
            new SystemSetting { OrganizationId = _org.Id, Key = "locale", Value = "\"vi\"" },
            new SystemSetting { OrganizationId = _other.Id, Key = "locale", Value = "\"en\"" });
        await _db.SaveChangesAsync();

        // Act
        await new UpdateOrgSettingsUseCase(_db, Caller(_org.Id)).ExecuteAsync(new UpdateOrgSettingsInput
        {
            Settings = new() { ["locale"] = "\"fr\"", ["theme"] = "\"dark\"" },
        });

        // Assert
        var rows = await _db.SystemSettings.AsNoTracking().ToListAsync();
        rows.Where(s => s.OrganizationId == _org.Id).Select(s => (s.Key, s.Value, s.UpdatedByUserId))
            .Should().BeEquivalentTo(new[] { ("locale", "\"fr\"", (Guid?)_actor.Id), ("theme", "\"dark\"", (Guid?)_actor.Id) });
        rows.Single(s => s.OrganizationId == _other.Id).Value.Should().Be("\"en\"");
    }

    [Fact]
    public async Task UpdateOrgSettings_ResearchKey_ThrowsBadRequest()
    {
        // Act
        var act = () => new UpdateOrgSettingsUseCase(_db, Caller(_org.Id)).ExecuteAsync(new UpdateOrgSettingsInput
        {
            Settings = new() { ["RND.enabled"] = "true" },
        });

        // Assert
        await act.Should().ThrowAsync<BadRequestException>();
        (await _db.SystemSettings.AnyAsync()).Should().BeFalse();
    }

    [Fact]
    [Trait("Case", "FE-08.10")]
    public async Task GetAuditLog_RecordsOfAnotherOrganization_AreNeverListed()
    {
        // Arrange
        AddLog(_org.Id, "MEMBER_DEACTIVATED", "EMPLOYEE");
        AddLog(_other.Id, "MEMBER_DEACTIVATED", "EMPLOYEE");
        await _db.SaveChangesAsync();

        // Act
        var page = await new GetAuditLogUseCase(_db, Caller(_org.Id)).ExecuteAsync(new GetAuditLogInput());

        // Assert
        page.TotalItems.Should().Be(1);
        page.Items.Should().ContainSingle().Which.ActorName.Should().Be("Chủ Acme");
    }

    [Fact]
    [Trait("Case", "FE-08.10")]
    public async Task GetAuditLog_FilterByEntityTypeAndAction_ReturnsOnlyTheMatchingRecords()
    {
        // Arrange
        AddLog(_org.Id, "MEMBER_DEACTIVATED", "EMPLOYEE");
        AddLog(_org.Id, "MEMBER_REACTIVATED", "EMPLOYEE");
        AddLog(_org.Id, "MEMBER_DEACTIVATED", "USER");
        await _db.SaveChangesAsync();

        // Act
        var page = await new GetAuditLogUseCase(_db, Caller(_org.Id)).ExecuteAsync(new GetAuditLogInput
        {
            EntityType = " EMPLOYEE ", Action = "MEMBER_DEACTIVATED",
        });

        // Assert
        page.Items.Should().ContainSingle().Which.Should().Match<AuditLogDto>(a => a.Action == "MEMBER_DEACTIVATED" && a.EntityType == "EMPLOYEE");
    }

    [Fact]
    [Trait("Case", "FE-08.10")]
    public async Task GetAuditLog_SearchText_MatchesActionOrEntityTypeIgnoringCase()
    {
        // Arrange
        AddLog(_org.Id, "COURSE_PURCHASED", "COURSE");
        AddLog(_org.Id, "MEMBER_INVITED", "INVITATION");
        await _db.SaveChangesAsync();

        // Act
        var page = await new GetAuditLogUseCase(_db, Caller(_org.Id)).ExecuteAsync(new GetAuditLogInput { Search = "purchased" });

        // Assert
        page.Items.Should().ContainSingle().Which.Action.Should().Be("COURSE_PURCHASED");
    }

    [Fact]
    [Trait("Case", "FE-08.10")]
    public async Task GetAuditLog_OutOfRangePaging_IsClampedAndNewestComesFirst()
    {
        // Arrange: the context stamps created_at at each save, so one save per record gives three distinct times
        for (var i = 1; i <= 3; i++)
        {
            AddLog(_org.Id, $"ACTION_{i}", "EMPLOYEE");
            await _db.SaveChangesAsync();
            await Task.Delay(5);
        }

        // Act
        var page = await new GetAuditLogUseCase(_db, Caller(_org.Id)).ExecuteAsync(new GetAuditLogInput { PageIndex = 0, PageSize = 500 });

        // Assert
        page.PageIndex.Should().Be(1);
        page.PageSize.Should().Be(100);
        page.Items.Select(a => a.Action).Should().Equal("ACTION_3", "ACTION_2", "ACTION_1");
    }

    private void AddLog(Guid organizationId, string action, string entityType) =>
        _db.AuditLogs.Add(new AuditLog
        {
            OrganizationId = organizationId, ActorUserId = _actor.Id, Action = action, EntityType = entityType, EntityId = Guid.NewGuid(),
        });

    private ICurrentUser Caller(Guid organizationId)
    {
        var caller = new Mock<ICurrentUser>();
        caller.Setup(c => c.GetRequiredOrganizationId()).Returns(organizationId);
        caller.Setup(c => c.UserId).Returns(_actor.Id);
        return caller.Object;
    }
}
