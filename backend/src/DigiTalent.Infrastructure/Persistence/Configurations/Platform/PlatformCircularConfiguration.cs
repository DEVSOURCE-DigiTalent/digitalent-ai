using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace DigiTalent.Infrastructure.Persistence.Configurations;

/// <summary>
/// Table "platform_circulars" — SQL v3.14: the circulars the course builder's AI suggests and checks content against.
/// </summary>
public class PlatformCircularConfiguration : IEntityTypeConfiguration<PlatformCircular>
{
    public void Configure(EntityTypeBuilder<PlatformCircular> builder)
    {
        builder.ToTable("platform_circulars", table =>
        {
            table.HasCheckConstraint("ck_platform_circulars_status", "status IN ('DRAFT','PUBLISHED','ARCHIVED')");
            table.HasCheckConstraint("ck_platform_circulars_content", "jsonb_typeof(content) = 'object'");
            table.HasCheckConstraint("ck_platform_circulars_revision", "revision >= 1");
            table.HasCheckConstraint("ck_platform_circulars_published", "status <> 'PUBLISHED' OR published_at IS NOT NULL");
            table.HasCheckConstraint("ck_platform_circulars_default", "NOT is_default OR status = 'PUBLISHED'");
            table.HasCheckConstraint("ck_platform_circulars_effective",
                "issued_on IS NULL OR effective_on IS NULL OR effective_on >= issued_on");
            table.HasCheckConstraint("ck_platform_circulars_based_on", "based_on_id IS NULL OR based_on_id <> id");
        });
        builder.HasKey(c => c.Id);
        builder.Property(c => c.DocumentNumber).IsRequired().HasMaxLength(60);
        builder.Property(c => c.Title).IsRequired().HasMaxLength(300);
        builder.Property(c => c.Issuer).HasMaxLength(200);
        builder.Property(c => c.Status).IsRequired().HasMaxLength(20);
        builder.Property(c => c.IsDefault).HasDefaultValue(false);
        builder.Property(c => c.Content).IsRequired().HasColumnType("jsonb");
        builder.Property(c => c.Revision).HasDefaultValue(1);

        builder.HasIndex(c => c.DocumentNumber).IsUnique().HasFilter("status <> 'ARCHIVED'")
            .HasDatabaseName("ux_platform_circulars_document_number");
        builder.HasIndex(c => c.IsDefault).IsUnique().HasFilter("is_default").HasDatabaseName("ux_platform_circulars_default");
        builder.HasIndex(c => c.Status).HasDatabaseName("ix_platform_circulars_status");

        builder.HasOne<PlatformCircular>().WithMany().HasForeignKey(c => c.BasedOnId);
        builder.HasOne<User>().WithMany().HasForeignKey(c => c.CreatedByUserId);
        builder.HasOne<User>().WithMany().HasForeignKey(c => c.UpdatedByUserId);
        builder.HasOne<User>().WithMany().HasForeignKey(c => c.PublishedByUserId);
    }
}
