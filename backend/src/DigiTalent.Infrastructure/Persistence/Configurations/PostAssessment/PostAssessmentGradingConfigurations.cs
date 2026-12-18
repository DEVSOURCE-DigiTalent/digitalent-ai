using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace DigiTalent.Infrastructure.Persistence.Configurations;

/// <summary>task_rubric_scores — canonical v3.19.</summary>
public class TaskRubricScoreConfiguration : IEntityTypeConfiguration<TaskRubricScore>
{
    public void Configure(EntityTypeBuilder<TaskRubricScore> builder)
    {
        builder.ToTable("task_rubric_scores", table =>
        {
            table.HasCheckConstraint("ck_task_rubric_scores_points", "points >= 0 AND (ai_points IS NULL OR ai_points >= 0)");
        });
        builder.HasKey(x => new { x.EvaluationId, x.RubricItemId });

        builder.Property(x => x.Points).HasPrecision(5, 2);
        builder.Property(x => x.AiPoints).HasPrecision(5, 2);
        builder.Property(x => x.Comment).HasMaxLength(PostAssessments.CommentMaxLength);
        builder.HasOne<TaskEvaluation>().WithMany().HasForeignKey(x => x.EvaluationId);
        builder.HasOne<PaperRubricItem>().WithMany().HasForeignKey(x => x.RubricItemId);
    }
}

/// <summary>task_evaluation_domains — canonical v3.19.</summary>
public class TaskEvaluationDomainConfiguration : IEntityTypeConfiguration<TaskEvaluationDomain>
{
    public void Configure(EntityTypeBuilder<TaskEvaluationDomain> builder)
    {
        builder.ToTable("task_evaluation_domains", table =>
        {
            table.HasCheckConstraint("ck_task_evaluation_domains_level", "achieved_level BETWEEN 0 AND 3");
        });
        builder.HasKey(x => new { x.EvaluationId, x.CategoryId });
        builder.HasOne<TaskEvaluation>().WithMany().HasForeignKey(x => x.EvaluationId);
        builder.HasOne<CompetencyCategory>().WithMany().HasForeignKey(x => x.CategoryId);
    }
}

/// <summary>post_assessment_support_requests — canonical v3.19.</summary>
public class PostAssessmentSupportRequestConfiguration : IEntityTypeConfiguration<PostAssessmentSupportRequest>
{
    public void Configure(EntityTypeBuilder<PostAssessmentSupportRequest> builder)
    {
        var targets = string.Join(",", PostAssessments.SupportTarget.All.Select(s => $"'{s}'"));
        var statuses = string.Join(",", Statuses.SupportRequest.All.Select(s => $"'{s}'"));
        builder.ToTable("post_assessment_support_requests", table =>
        {
            table.HasCheckConstraint("ck_post_assessment_support_requests_target", $"target IN ({targets})");
            table.HasCheckConstraint("ck_post_assessment_support_requests_kind", "wants_compose OR wants_grading");
            table.HasCheckConstraint("ck_post_assessment_support_requests_status", $"status IN ({statuses})");
            table.HasCheckConstraint("ck_post_assessment_support_requests_assigned", "target = 'MENTOR' OR status <> 'ASSIGNED'");
            table.HasCheckConstraint("ck_post_assessment_support_requests_handler",
                "status NOT IN ('ASSIGNED','IN_PROGRESS','DONE') OR handler_user_id IS NOT NULL");
            table.HasCheckConstraint("ck_post_assessment_support_requests_mentor_assignment",
                "(assigned_at IS NULL) = (assigned_by_user_id IS NULL)");
            table.HasCheckConstraint("ck_post_assessment_support_requests_resolved",
                "(status IN ('DONE','DECLINED','CANCELLED')) = (resolved_at IS NOT NULL)");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Target).IsRequired().HasMaxLength(10);
        builder.Property(x => x.Status).IsRequired().HasMaxLength(20);
        builder.Property(x => x.Message).IsRequired().HasMaxLength(PostAssessments.SupportMessageMaxLength);
        builder.Property(x => x.ResolutionNote).HasMaxLength(PostAssessments.NoteMaxLength);

        builder.HasOne<Organization>().WithMany().HasForeignKey(x => x.OrganizationId);
        builder.HasOne<PostAssessmentCampaign>().WithMany().HasForeignKey(x => x.CampaignId);
        builder.HasOne<PostAssessmentManagerTask>().WithMany().HasForeignKey(x => x.ManagerTaskId);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.RequestedByUserId);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.HandlerUserId);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.AssignedByUserId);

        builder.HasIndex(x => new { x.ManagerTaskId, x.Target }).IsUnique()
            .HasFilter("status IN ('OPEN','ASSIGNED','IN_PROGRESS')")
            .HasDatabaseName("ux_post_assessment_support_requests_live");
        builder.HasIndex(x => new { x.Target, x.Status }).HasDatabaseName("ix_post_assessment_support_requests_target_status");
        builder.HasIndex(x => new { x.HandlerUserId, x.Status }).HasDatabaseName("ix_post_assessment_support_requests_handler_status");
        builder.HasIndex(x => new { x.OrganizationId, x.Status }).HasDatabaseName("ix_post_assessment_support_requests_organization");
    }
}
