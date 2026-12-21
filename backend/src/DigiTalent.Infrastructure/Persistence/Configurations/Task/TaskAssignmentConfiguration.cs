using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace DigiTalent.Infrastructure.Persistence.Configurations;

/// <summary>
/// Map entity TaskAssignment với bảng "task_assignments" (giao bài thực hành, lưu snapshot nội dung).
/// </summary>
public class TaskAssignmentConfiguration : IEntityTypeConfiguration<TaskAssignment>
{
    public void Configure(EntityTypeBuilder<TaskAssignment> builder)
    {
        builder.ToTable("task_assignments", table =>
        {
            table.HasCheckConstraint(
                "ck_task_assignments_status",
                "status IN ('ASSIGNED','IN_PROGRESS','SUBMITTED','NEEDS_REVISION','PASSED','FAILED','CANCELLED','GRADED','EXPIRED')");
            table.HasCheckConstraint("ck_task_assignments_campaign",
                "(campaign_id IS NULL) = (manager_task_id IS NULL) AND (campaign_id IS NULL OR due_at IS NOT NULL)");
            table.HasCheckConstraint("ck_task_assignments_reopened",
                "(reopened_until IS NULL) = (reopen_reason IS NULL) AND (reopened_until IS NULL OR reopened_until > due_at)");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Status).IsRequired().HasMaxLength(30);
        builder.Property(x => x.TitleSnapshot).IsRequired().HasMaxLength(250);
        builder.Property(x => x.DescriptionSnapshot).IsRequired();
        builder.Property(x => x.ExpectedOutputSnapshot).IsRequired();

        builder.HasOne<PracticalTaskTemplate>().WithMany().HasForeignKey(x => x.TaskTemplateId);
        builder.HasOne<Employee>().WithMany().HasForeignKey(x => x.EmployeeId);
        builder.HasOne<Course>().WithMany().HasForeignKey(x => x.PromptingCourseId);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.AssignedByUserId);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.ReviewerUserId);

        builder.HasIndex(x => new { x.EmployeeId, x.Status })
            .HasDatabaseName("ix_task_assignments_employee_status");
        builder.HasIndex(x => new { x.ReviewerUserId, x.Status, x.DueAt })
            .HasDatabaseName("ix_task_assignments_reviewer_status_due");

        // Đánh giá sau học (v3.20): mỗi người nhiều nhất một bài chưa hủy trong một đợt.
        builder.Property(x => x.ReopenReason).HasMaxLength(PostAssessments.ReasonMaxLength);
        builder.Property(x => x.CancelReason).HasMaxLength(PostAssessments.ReasonMaxLength);
        builder.HasOne<PostAssessmentCampaign>().WithMany().HasForeignKey(x => x.CampaignId);
        builder.HasOne<PostAssessmentManagerTask>().WithMany().HasForeignKey(x => x.ManagerTaskId);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.ReopenedByUserId);
        builder.HasIndex(x => new { x.CampaignId, x.EmployeeId }).IsUnique()
            .HasFilter("campaign_id IS NOT NULL AND status <> 'CANCELLED'")
            .HasDatabaseName("ux_task_assignments_campaign_employee");
        builder.HasIndex(x => new { x.ManagerTaskId, x.Status })
            .HasDatabaseName("ix_task_assignments_manager_task_status");
    }
}
