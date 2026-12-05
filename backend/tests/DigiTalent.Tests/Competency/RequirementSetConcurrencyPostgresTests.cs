using DigiTalent.Application;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;
using DigiTalent.Application.UseCases.Competency;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure;
using DigiTalent.Tests.Intelligence;
using DigiTalent.Tests.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Competency;

/// <summary>
/// IT-05: two requests activate two drafts of one position at the same time on PostgreSQL, with the DI of Program.cs.
/// Whatever order the database serializes them in, the position must end with exactly one ACTIVE set
/// (unique index ux_requirement_sets_one_active), and a loser may only fail with a conflict.
/// </summary>
[Collection("PostgresIntegration")]
[Trait("Category", "Integration")]
[Trait("Case", "IT-05")]
public class RequirementSetConcurrencyPostgresTests
{
    [Fact]
    public async Task Activate_TwoDraftsAtTheSameTime_LeavesExactlyOneActiveSet()
    {
        // Arrange
        await using var context = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(context);
        var world = await SkillGapTestWorld.CreateAsync(context);
        var competencies = await Tt02TestData.SeedMappedCompetenciesAsync(context, world.Organization.Id);
        var author = await context.Users.Where(u => u.OrganizationId == world.Organization.Id).Select(u => u.Id).FirstAsync();
        var drafts = new[] { Draft(world, competencies, 2, author), Draft(world, competencies, 3, author) };
        context.PositionRequirementSets.AddRange(drafts);
        await context.SaveChangesAsync();
        await using var services = Services(world, author);

        // Act
        var outcomes = await Task.WhenAll(drafts.Select(d => Task.Run(() => ActivateAsync(services, d.Id))));

        // Assert
        outcomes.Where(e => e is not null).Should().OnlyContain(e => e is ConflictException || e is DbUpdateException,
            "a request that loses the race may only fail as a conflict");
        await using var db = PostgresTestDatabase.CreateContext();
        var sets = await db.PositionRequirementSets.AsNoTracking().Where(s => s.JobPositionId == world.DataAnalyst.Id).ToListAsync();
        var active = sets.Should().ContainSingle(s => s.Status == Statuses.PositionRequirementSet.Active).Subject;
        drafts.Select(d => d.Id).Should().Contain(active.Id);
        sets.Single(s => s.Id == world.ActiveSet.Id).Status.Should().Be(Statuses.PositionRequirementSet.Archived);
    }

    private static PositionRequirementSet Draft(SkillGapTestWorld world, IReadOnlyList<Domain.Entities.Competency> competencies, int version, Guid author)
    {
        var set = new PositionRequirementSet
        {
            JobPositionId = world.DataAnalyst.Id,
            VersionNo = version,
            Status = Statuses.PositionRequirementSet.Draft,
            CreatedByUserId = author,
        };
        set.Items.AddRange(Tt02TestData.Items(set.Id, competencies));
        return set;
    }

    private static async Task<Exception?> ActivateAsync(ServiceProvider services, Guid setId)
    {
        using var scope = services.CreateScope();
        try
        {
            await scope.ServiceProvider
                .GetRequiredService<IUseCase<ActivatePositionRequirementSetUseCaseInput, ActivatePositionRequirementSetUseCaseOutput>>()
                .ExecuteAsync(new ActivatePositionRequirementSetUseCaseInput { Id = setId });
            return null;
        }
        catch (Exception ex)
        {
            return ex;
        }
    }

    private static ServiceProvider Services(SkillGapTestWorld world, Guid ownerUserId)
    {
        var owner = new Mock<ICurrentUser>();
        owner.Setup(c => c.GetRequiredOrganizationId()).Returns(world.Organization.Id);
        owner.Setup(c => c.OrganizationId).Returns(world.Organization.Id);
        owner.Setup(c => c.UserId).Returns(ownerUserId);
        owner.Setup(c => c.IsAuthenticated).Returns(true);
        owner.Setup(c => c.IsAdmin).Returns(true);
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:DefaultConnection"] = PostgresTestDatabase.ConnectionString() })
            .Build();
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddApplication();
        services.AddInfrastructure(configuration);
        services.AddSingleton(owner.Object);
        services.AddSingleton(Mock.Of<INotificationSender>());
        return services.BuildServiceProvider();
    }
}
