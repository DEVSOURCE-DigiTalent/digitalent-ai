using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace DigiTalent.Infrastructure.Persistence.Configurations;

/// <summary>post_assessment_campaigns — docs/database/DigiTalent_AI_Canonical_v3_17.sql.</summary>
public class PostAssessmentCampaignConfiguration : IEntityTypeConfiguration<PostAssessmentCampaign>
{
    public void Configure(EntityTypeBuilder<PostAssessmentCampaign> builder)
    {
        var statuses = string.Join(",", Statuses.PostAssessmentCampaign.All.Select(s => $"'{s}'"));
        builder.ToTable("post_assessment_campaigns", table =>
        {
            table.HasCheckConstraint("ck_post_assessment_campaigns_status", $"status IN ({statuses})");
            table.HasCheckConstraint("ck_post_assessment_campaigns_dates",
                "starts_at < assign_due_at AND assign_due_at < submit_due_at AND submit_due_at < review_due_at");
            table.HasCheckConstraint("ck_post_assessment_campaigns_pass_percent", "pass_percent BETWEEN 1 AND 100");
            table.HasCheckConstraint("ck_post_assessment_campaigns_opened",
                "status NOT IN ('SCHEDULED','OPEN','CLOSED') OR opened_at IS NOT NULL");
            table.HasCheckConstraint("ck_post_assessment_campaigns_cancelled",
                "(cancelled_at IS NULL) = (cancel_reason IS NULL) AND (status <> 'CANCELLED' OR cancelled_at IS NOT NULL)");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Name).IsRequired().HasMaxLength(PostAssessments.NameMaxLength);
        builder.Property(x => x.Objective).IsRequired();
        builder.Property(x => x.Status).IsRequired().HasMaxLength(20);
        builder.Property(x => x.CancelReason).HasMaxLength(PostAssessments.ReasonMaxLength);

        builder.HasOne<Organization>().WithMany().HasForeignKey(x => x.OrganizationId);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedByUserId);

        builder.HasMany(x => x.Courses).WithOne().HasForeignKey(x => x.CampaignId);
        builder.HasMany(x => x.Departments).WithOne().HasForeignKey(x => x.CampaignId);
        builder.HasMany(x => x.Criteria).WithOne().HasForeignKey(x => x.CampaignId);
        builder.HasMany(x => x.Tasks).WithOne().HasForeignKey(x => x.CampaignId);

        builder.HasIndex(x => new { x.OrganizationId, x.Status })
            .HasDatabaseName("ix_post_assessment_campaigns_organization_status");
        builder.HasIndex(x => new { x.Status, x.StartsAt })
            .HasDatabaseName("ix_post_assessment_campaigns_status_starts_at");
    }
}

/// <summary>post_assessment_campaign_courses — canonical v3.17.</summary>
public class PostAssessmentCampaignCourseConfiguration : IEntityTypeConfiguration<PostAssessmentCampaignCourse>
{
    public void Configure(EntityTypeBuilder<PostAssessmentCampaignCourse> builder)
    {
        builder.ToTable("post_assessment_campaign_courses", table =>
        {
            table.HasCheckConstraint("ck_post_assessment_campaign_courses_tier", "tier BETWEEN 1 AND 3");
        });
        builder.HasKey(x => new { x.CampaignId, x.CourseCode });

        builder.Property(x => x.CourseCode).IsRequired().HasMaxLength(20);
        builder.HasOne<CompetencyCategory>().WithMany().HasForeignKey(x => x.CategoryId);
    }
}

/// <summary>post_assessment_campaign_departments — canonical v3.17.</summary>
public class PostAssessmentCampaignDepartmentConfiguration : IEntityTypeConfiguration<PostAssessmentCampaignDepartment>
{
    public void Configure(EntityTypeBuilder<PostAssessmentCampaignDepartment> builder)
    {
        builder.ToTable("post_assessment_campaign_departments");
        builder.HasKey(x => new { x.CampaignId, x.DepartmentId });
        builder.HasOne<Department>().WithMany().HasForeignKey(x => x.DepartmentId);
    }
}

/// <summary>post_assessment_criteria — canonical v3.17.</summary>
public class PostAssessmentCriterionConfiguration : IEntityTypeConfiguration<PostAssessmentCriterion>
{
    public void Configure(EntityTypeBuilder<PostAssessmentCriterion> builder)
    {
        builder.ToTable("post_assessment_criteria", table =>
        {
            table.HasCheckConstraint("ck_post_assessment_criteria_target_level", "target_level BETWEEN 1 AND 3");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Rubric).IsRequired().HasColumnType("jsonb");
        builder.HasOne<Competency>().WithMany().HasForeignKey(x => x.CompetencyId);

        builder.HasIndex(x => new { x.CampaignId, x.CompetencyId }).IsUnique()
            .HasDatabaseName("ux_post_assessment_criteria_campaign_competency");
    }
}

/// <summary>post_assessment_manager_tasks — canonical v3.17.</summary>
public class PostAssessmentManagerTaskConfiguration : IEntityTypeConfiguration<PostAssessmentManagerTask>
{
    public void Configure(EntityTypeBuilder<PostAssessmentManagerTask> builder)
    {
        var kinds = string.Join(",", PostAssessments.TaskKind.All.Select(s => $"'{s}'"));
        var statuses = string.Join(",", Statuses.PostAssessmentTask.All.Select(s => $"'{s}'"));
        builder.ToTable("post_assessment_manager_tasks", table =>
        {
            table.HasCheckConstraint("ck_post_assessment_manager_tasks_kind", $"kind IN ({kinds})");
            table.HasCheckConstraint("ck_post_assessment_manager_tasks_department",
                "(kind = 'DEPARTMENT') = (department_id IS NOT NULL)");
            table.HasCheckConstraint("ck_post_assessment_manager_tasks_owner", "kind = 'DEPARTMENT' OR NOT handled_by_owner");
            table.HasCheckConstraint("ck_post_assessment_manager_tasks_status", $"status IN ({statuses})");
            table.HasCheckConstraint("ck_post_assessment_manager_tasks_opened",
                "status = 'WAITING' OR status = 'CANCELLED' OR opened_at IS NOT NULL");
            table.HasCheckConstraint("ck_post_assessment_manager_tasks_published",
                "(status = 'PUBLISHED') = (published_at IS NOT NULL) AND (published_at IS NULL) = (published_by_user_id IS NULL)");
            table.HasCheckConstraint("ck_post_assessment_manager_tasks_skipped", "status <> 'SKIPPED' OR skip_reason IS NOT NULL");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Kind).IsRequired().HasMaxLength(20);
        builder.Property(x => x.Status).IsRequired().HasMaxLength(20);
        builder.Property(x => x.HandledByOwner).HasDefaultValue(false);
        builder.Property(x => x.SkipReason).HasMaxLength(PostAssessments.ReasonMaxLength);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.PublishedByUserId);

        builder.HasOne<Organization>().WithMany().HasForeignKey(x => x.OrganizationId);
        builder.HasOne<Department>().WithMany().HasForeignKey(x => x.DepartmentId);

        builder.HasIndex(x => new { x.CampaignId, x.DepartmentId }).IsUnique()
            .HasFilter("department_id IS NOT NULL")
            .HasDatabaseName("ux_post_assessment_manager_tasks_department");
        builder.HasIndex(x => x.CampaignId).IsUnique()
            .HasFilter("kind = 'MANAGERS'")
            .HasDatabaseName("ux_post_assessment_manager_tasks_managers");
        builder.HasIndex(x => new { x.OrganizationId, x.Status })
            .HasDatabaseName("ix_post_assessment_manager_tasks_organization_status");
    }
}
