using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace DigiTalent.Infrastructure.Persistence.Configurations;

/// <summary>practical_task_sections — docs/database/DigiTalent_AI_Canonical_v3_18.sql.</summary>
public class PaperSectionConfiguration : IEntityTypeConfiguration<PaperSection>
{
    public void Configure(EntityTypeBuilder<PaperSection> builder)
    {
        var kinds = string.Join(",", PostAssessments.SectionKind.All.Select(s => $"'{s}'"));
        builder.ToTable("practical_task_sections", table =>
        {
            table.HasCheckConstraint("ck_practical_task_sections_kind", $"kind IN ({kinds})");
            table.HasCheckConstraint("ck_practical_task_sections_status", "status IN ('ACTIVE','ARCHIVED')");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Kind).IsRequired().HasMaxLength(30);
        builder.Property(x => x.Title).IsRequired().HasMaxLength(PostAssessments.NameMaxLength);
        builder.Property(x => x.Prompt).IsRequired();
        builder.Property(x => x.Settings).IsRequired().HasColumnType("jsonb");
        builder.Property(x => x.Status).IsRequired().HasMaxLength(20);

        builder.HasOne<PracticalTaskTemplate>().WithMany().HasForeignKey(x => x.TemplateId);
        builder.HasOne<FileObject>().WithMany().HasForeignKey(x => x.MaterialFileId);
        builder.HasMany(x => x.Questions).WithOne().HasForeignKey(x => x.SectionId);
        builder.HasMany(x => x.RubricItems).WithOne().HasForeignKey(x => x.SectionId);

        builder.HasIndex(x => new { x.TemplateId, x.SortOrder })
            .HasDatabaseName("ix_practical_task_sections_template_sort");
    }
}

/// <summary>practical_task_questions — canonical v3.18.</summary>
public class PaperQuestionConfiguration : IEntityTypeConfiguration<PaperQuestion>
{
    public void Configure(EntityTypeBuilder<PaperQuestion> builder)
    {
        builder.ToTable("practical_task_questions", table =>
        {
            table.HasCheckConstraint("ck_practical_task_questions_points", "points > 0");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.QuestionText).IsRequired();
        builder.Property(x => x.Options).IsRequired().HasColumnType("jsonb");
        builder.Property(x => x.Points).HasPrecision(5, 2);
        builder.HasOne<Competency>().WithMany().HasForeignKey(x => x.CompetencyId);

        builder.HasIndex(x => new { x.SectionId, x.SortOrder })
            .HasDatabaseName("ix_practical_task_questions_section_sort");
    }
}

/// <summary>practical_task_rubric_items — canonical v3.18.</summary>
public class PaperRubricItemConfiguration : IEntityTypeConfiguration<PaperRubricItem>
{
    public void Configure(EntityTypeBuilder<PaperRubricItem> builder)
    {
        builder.ToTable("practical_task_rubric_items", table =>
        {
            table.HasCheckConstraint("ck_practical_task_rubric_items_points", "max_points > 0");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Title).IsRequired().HasMaxLength(PostAssessments.NameMaxLength);
        builder.Property(x => x.Description).IsRequired();
        builder.Property(x => x.MaxPoints).HasPrecision(5, 2);
        builder.HasOne<Competency>().WithMany().HasForeignKey(x => x.CompetencyId);

        builder.HasIndex(x => new { x.SectionId, x.SortOrder })
            .HasDatabaseName("ix_practical_task_rubric_items_section_sort");
    }
}

/// <summary>task_answer_files — canonical v3.18.</summary>
public class TaskAnswerFileConfiguration : IEntityTypeConfiguration<TaskAnswerFile>
{
    public void Configure(EntityTypeBuilder<TaskAnswerFile> builder)
    {
        builder.ToTable("task_answer_files", table =>
        {
            table.HasCheckConstraint("ck_task_answer_files_kind", "kind IN ('FILE','CAMERA','SCREEN','AUDIO')");
            table.HasCheckConstraint("ck_task_answer_files_status", "status IN ('UPLOADING','READY','REMOVED')");
            table.HasCheckConstraint("ck_task_answer_files_ready", "status <> 'READY' OR file_object_id IS NOT NULL");
            table.HasCheckConstraint("ck_task_answer_files_numbers",
                "take_no >= 0 AND chunk_count >= 0 AND (duration_ms IS NULL OR duration_ms >= 0)");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.Kind).IsRequired().HasMaxLength(10);
        builder.Property(x => x.Status).IsRequired().HasMaxLength(10);
        builder.Property(x => x.ContentType).IsRequired().HasMaxLength(100);
        builder.Property(x => x.ChunkCount).HasDefaultValue(0).IsConcurrencyToken();

        builder.HasOne<TaskAssignment>().WithMany().HasForeignKey(x => x.AssignmentId);
        builder.HasOne<PaperSection>().WithMany().HasForeignKey(x => x.SectionId);
        builder.HasOne<FileObject>().WithMany().HasForeignKey(x => x.FileObjectId);

        builder.HasIndex(x => new { x.AssignmentId, x.SectionId })
            .HasDatabaseName("ix_task_answer_files_assignment_section");
    }
}

/// <summary>task_section_responses — canonical v3.18.</summary>
public class TaskSectionResponseConfiguration : IEntityTypeConfiguration<TaskSectionResponse>
{
    public void Configure(EntityTypeBuilder<TaskSectionResponse> builder)
    {
        builder.ToTable("task_section_responses", table =>
        {
            table.HasCheckConstraint("ck_task_section_responses_points",
                "max_points >= 0 AND (auto_points IS NULL OR auto_points BETWEEN 0 AND max_points)");
        });
        builder.HasKey(x => x.Id);

        builder.Property(x => x.AutoPoints).HasPrecision(6, 2);
        builder.Property(x => x.MaxPoints).HasPrecision(6, 2);
        builder.Property(x => x.AiReview).HasColumnType("jsonb");
        builder.Property(x => x.AiModel).HasMaxLength(100);
        builder.Property(x => x.AiInputHash).HasMaxLength(64);
        builder.HasOne<TaskSubmission>().WithMany().HasForeignKey(x => x.SubmissionId);
        builder.HasOne<PaperSection>().WithMany().HasForeignKey(x => x.SectionId);

        builder.HasIndex(x => new { x.SubmissionId, x.SectionId }).IsUnique()
            .HasDatabaseName("ux_task_section_responses_submission_section");
    }
}

/// <summary>task_choice_answers — canonical v3.18.</summary>
public class TaskChoiceAnswerConfiguration : IEntityTypeConfiguration<TaskChoiceAnswer>
{
    public void Configure(EntityTypeBuilder<TaskChoiceAnswer> builder)
    {
        builder.ToTable("task_choice_answers", table =>
        {
            table.HasCheckConstraint("ck_task_choice_answers_points", "points >= 0");
        });
        builder.HasKey(x => new { x.ResponseId, x.QuestionId });

        builder.Property(x => x.Points).HasPrecision(5, 2);
        builder.HasOne<TaskSectionResponse>().WithMany().HasForeignKey(x => x.ResponseId);
        builder.HasOne<PaperQuestion>().WithMany().HasForeignKey(x => x.QuestionId);
    }
}
