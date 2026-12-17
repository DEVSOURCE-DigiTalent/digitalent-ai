using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace DigiTalent.Infrastructure.Persistence.Configurations;

/// <summary>
/// Map entity PracticalTaskTemplate với bảng "practical_task_templates" (mẫu bài tập thực hành).
/// </summary>
public class PracticalTaskTemplateConfiguration : IEntityTypeConfiguration<PracticalTaskTemplate>
{
    public void Configure(EntityTypeBuilder<PracticalTaskTemplate> builder)
    {
        builder.ToTable("practical_task_templates", table =>
        {
            table.HasCheckConstraint("ck_practical_task_templates_source_type", "source_type IN ('MANUAL','AI_DRAFT')");
            table.HasCheckConstraint("ck_practical_task_templates_status", "status IN ('DRAFT','ACTIVE','ARCHIVED')");
            table.HasCheckConstraint("ck_practical_task_templates_kind", "kind IN ('COURSE_FINAL','PRACTICAL','POST_ASSESSMENT')");
            table.HasCheckConstraint("ck_practical_task_templates_manager_task",
                "(kind = 'POST_ASSESSMENT') = (manager_task_id IS NOT NULL)");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Title).IsRequired().HasMaxLength(250);
        builder.Property(x => x.Description).IsRequired();
        builder.Property(x => x.ExpectedOutput).IsRequired();
        builder.Property(x => x.GeneralMarkingCriteria).HasColumnType("jsonb");
        builder.Property(x => x.SourceType).IsRequired().HasMaxLength(30);
        builder.Property(x => x.Status).IsRequired().HasMaxLength(30);

        builder.HasOne<Organization>().WithMany().HasForeignKey(x => x.OrganizationId);
        builder.HasOne<Course>().WithMany().HasForeignKey(x => x.RelatedCourseId);
        builder.HasOne<User>().WithMany().HasForeignKey(x => x.CreatedByUserId);

        // Đánh giá sau học (v3.18): mỗi nhiệm vụ nhiều nhất một bài đang dùng.
        builder.Property(x => x.Kind).IsRequired().HasMaxLength(20).HasDefaultValue(PostAssessments.PaperKind.Practical);
        builder.HasOne<PostAssessmentManagerTask>().WithMany().HasForeignKey(x => x.ManagerTaskId);
        builder.HasOne<PracticalTaskTemplate>().WithMany().HasForeignKey(x => x.CopiedFromTemplateId);
        builder.HasIndex(x => x.ManagerTaskId).IsUnique()
            .HasFilter("manager_task_id IS NOT NULL AND status <> 'ARCHIVED'")
            .HasDatabaseName("ux_practical_task_templates_manager_task");
    }
}
