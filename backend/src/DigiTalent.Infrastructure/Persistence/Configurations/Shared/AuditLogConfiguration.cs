using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace DigiTalent.Infrastructure.Persistence.Configurations;

public class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    public void Configure(EntityTypeBuilder<AuditLog> builder)
    {
        builder.ToTable("audit_logs");

        builder.HasKey(a => a.Id);

        builder.Property(a => a.Action).IsRequired().HasMaxLength(120);
        builder.Property(a => a.EntityType).IsRequired().HasMaxLength(100);
        builder.Property(a => a.EntityLabel).HasMaxLength(255);
        builder.Property(a => a.OldValues).HasColumnType("jsonb");
        builder.Property(a => a.NewValues).HasColumnType("jsonb");
        builder.Property(a => a.IpHash).HasMaxLength(128);

        builder.HasOne<Organization>().WithMany().HasForeignKey(a => a.OrganizationId);
        builder.HasOne<User>().WithMany().HasForeignKey(a => a.ActorUserId);

        builder.HasIndex(a => new { a.EntityType, a.EntityId, a.CreatedAt })
            .IsDescending(false, false, true)
            .HasDatabaseName("ix_audit_logs_entity_created_desc");

        // Danh sách nhật ký của một tổ chức và "hoạt động gần đây" của tổng quan Owner: lọc theo tổ chức, sắp theo thời gian giảm dần.
        // Thay chỉ mục khóa ngoại một cột (EF bỏ nó vì chỉ mục này bắt đầu bằng cùng cột). Số đo: docs/performance/query-plans-2026-12.md.
        builder.HasIndex(a => new { a.OrganizationId, a.CreatedAt })
            .IsDescending(false, true)
            .HasDatabaseName("ix_audit_logs_organization_created_desc");
    }
}
