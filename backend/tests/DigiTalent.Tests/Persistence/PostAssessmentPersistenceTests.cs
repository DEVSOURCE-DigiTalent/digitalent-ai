using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;
using CompetencyEntity = DigiTalent.Domain.Entities.Competency;

namespace DigiTalent.Tests.Persistence;

/// <summary>
/// The post-assessment campaign tables (schema v3.17) against PostgreSQL: the CHECK constraints and partial unique indexes
/// InMemory ignores.
/// </summary>
[Collection("PostgresIntegration")]
public class PostAssessmentPersistenceTests
{
    private sealed record Fixture(Guid OrganizationId, Guid UserId, Guid DepartmentId, Guid CategoryId, Guid CompetencyId);

    private static async Task<Fixture> SeedAsync(AppDbContext context)
    {
        var organization = new DigiTalent.Domain.Entities.Organization { Code = $"PA{Guid.NewGuid():N}"[..20], Name = "Công ty kiểm thử" };
        var user = new User { OrganizationId = organization.Id, Email = $"{Guid.NewGuid():N}@pa.test", DisplayName = "Chủ", PasswordHash = "x" };
        var department = new Department { OrganizationId = organization.Id, Code = $"D{Guid.NewGuid():N}"[..20], Name = "Kinh doanh" };
        var category = new CompetencyCategory { OrganizationId = organization.Id, Code = $"C{Guid.NewGuid():N}"[..20], Name = "1. Dữ liệu", SortOrder = 1 };
        var competency = new CompetencyEntity { CategoryId = category.Id, Code = $"K{Guid.NewGuid():N}"[..20], Name = "Tìm kiếm" };
        context.AddRange(organization, user, department, category, competency);
        await context.SaveChangesAsync();
        return new Fixture(organization.Id, user.Id, department.Id, category.Id, competency.Id);
    }

    private static PostAssessmentCampaign Campaign(Fixture f, string status = Statuses.PostAssessmentCampaign.Draft)
    {
        var start = new DateTimeOffset(2026, 12, 9, 17, 0, 0, TimeSpan.Zero);
        return new PostAssessmentCampaign
        {
            OrganizationId = f.OrganizationId, Name = "Đợt 1", Objective = "Mục tiêu", Status = status, CreatedByUserId = f.UserId,
            StartsAt = start, AssignDueAt = start.AddDays(7), SubmitDueAt = start.AddDays(21), ReviewDueAt = start.AddDays(30),
            PassPercent = 70, OpenedAt = status == Statuses.PostAssessmentCampaign.Draft ? null : start,
        };
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task TheRulesOfTheCampaignTablesHold()
    {
        Fixture f;
        PostAssessmentCampaign campaign;
        await using (var context = PostgresTestDatabase.CreateContext())
        {
            await PostgresTestDatabase.MigrateAsync(context);
            f = await SeedAsync(context);
            campaign = Campaign(f, Statuses.PostAssessmentCampaign.Open);
            campaign.Courses.Add(new PostAssessmentCampaignCourse { CourseCode = "M1-F", CategoryId = f.CategoryId, Tier = 1 });
            campaign.Departments.Add(new PostAssessmentCampaignDepartment { DepartmentId = f.DepartmentId });
            campaign.Criteria.Add(new PostAssessmentCriterion
            {
                CompetencyId = f.CompetencyId, TargetLevel = 2, SortOrder = 1,
                Rubric = """{"levels":[{"level":2,"description":"Tự tìm đúng nguồn"}]}""",
            });
            campaign.Tasks.Add(new PostAssessmentManagerTask
            {
                OrganizationId = f.OrganizationId, Kind = PostAssessments.TaskKind.Department, DepartmentId = f.DepartmentId,
                Status = Statuses.PostAssessmentTask.Open, OpenedAt = campaign.OpenedAt,
            });
            campaign.Tasks.Add(new PostAssessmentManagerTask
            {
                OrganizationId = f.OrganizationId, Kind = PostAssessments.TaskKind.Managers, Status = Statuses.PostAssessmentTask.Open,
                OpenedAt = campaign.OpenedAt,
            });
            context.PostAssessmentCampaigns.Add(campaign);
            await context.SaveChangesAsync();
        }

        await using (var verify = PostgresTestDatabase.CreateContext())
        {
            var stored = await verify.PostAssessmentCampaigns.AsNoTracking()
                .Include(c => c.Criteria).Include(c => c.Tasks)
                .SingleAsync(c => c.Id == campaign.Id);
            stored.Tasks.Should().HaveCount(2);
            stored.Criteria.Single().Rubric.Should().Contain("Tự tìm đúng nguồn", "jsonb keeps the text");
        }

        var broken = new Action<PostAssessmentCampaign>[]
        {
            c => c.SubmitDueAt = c.AssignDueAt,                        // dates out of order
            c => c.PassPercent = 0,
            c => c.Status = "RUNNING",
            c => { c.Status = Statuses.PostAssessmentCampaign.Open; c.OpenedAt = null; },
            c => c.CancelReason = "Không có ngày hủy",                  // reason without cancelled_at
            c => { c.Status = Statuses.PostAssessmentCampaign.Cancelled; },
        };
        foreach (var breakIt in broken)
        {
            await using var context = PostgresTestDatabase.CreateContext();
            var other = Campaign(f);
            breakIt(other);
            context.PostAssessmentCampaigns.Add(other);
            var act = () => context.SaveChangesAsync();
            await act.Should().ThrowAsync<DbUpdateException>();
        }

        var brokenTasks = new Func<PostAssessmentManagerTask>[]
        {
            // a second task for the same department, a second MANAGERS task
            () => new() { CampaignId = campaign.Id, OrganizationId = f.OrganizationId, Kind = PostAssessments.TaskKind.Department, DepartmentId = f.DepartmentId, Status = Statuses.PostAssessmentTask.Waiting },
            () => new() { CampaignId = campaign.Id, OrganizationId = f.OrganizationId, Kind = PostAssessments.TaskKind.Managers, Status = Statuses.PostAssessmentTask.Waiting },
            // a department task without a department, a MANAGERS task the owner "takes over", open without opened_at
            () => new() { CampaignId = campaign.Id, OrganizationId = f.OrganizationId, Kind = PostAssessments.TaskKind.Department, Status = Statuses.PostAssessmentTask.Waiting },
            () => new() { CampaignId = campaign.Id, OrganizationId = f.OrganizationId, Kind = PostAssessments.TaskKind.Managers, HandledByOwner = true, Status = Statuses.PostAssessmentTask.Waiting },
            () => new() { CampaignId = campaign.Id, OrganizationId = f.OrganizationId, Kind = PostAssessments.TaskKind.Managers, Status = Statuses.PostAssessmentTask.Open },
        };
        foreach (var make in brokenTasks)
        {
            await using var context = PostgresTestDatabase.CreateContext();
            context.PostAssessmentManagerTasks.Add(make());
            var act = () => context.SaveChangesAsync();
            await act.Should().ThrowAsync<DbUpdateException>();
        }

        await using (var duplicate = PostgresTestDatabase.CreateContext())
        {
            duplicate.PostAssessmentCriteria.Add(new PostAssessmentCriterion
            {
                CampaignId = campaign.Id, CompetencyId = f.CompetencyId, TargetLevel = 1, SortOrder = 2, Rubric = "{}",
            });
            var act = () => duplicate.SaveChangesAsync();
            await act.Should().ThrowAsync<DbUpdateException>("one criterion per competency");
        }
    }
}
