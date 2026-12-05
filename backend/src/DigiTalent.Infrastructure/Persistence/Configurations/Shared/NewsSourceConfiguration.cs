using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace DigiTalent.Infrastructure.Persistence.Configurations;

/// <summary>Table "news_sources" — SQL v3.15: the official sources the digital-competency news page reads.</summary>
public class NewsSourceConfiguration : IEntityTypeConfiguration<NewsSource>
{
    public void Configure(EntityTypeBuilder<NewsSource> builder)
    {
        builder.ToTable("news_sources", table =>
        {
            table.HasCheckConstraint("ck_news_sources_kind", "kind IN ('GOVERNMENT','ORGANIZATION','PRESS','RESEARCH','INDUSTRY')");
            table.HasCheckConstraint("ck_news_sources_region", "region IN ('VN','INTL')");
            table.HasCheckConstraint("ck_news_sources_language", "language IN ('vi','en')");
            table.HasCheckConstraint("ck_news_sources_scope", "scope IN ('FOCUSED','MIXED')");
            table.HasCheckConstraint("ck_news_sources_status", "status IN ('ACTIVE','PAUSED','ARCHIVED')");
            table.HasCheckConstraint("ck_news_sources_urls", "home_url ~ '^https?://' AND feed_url ~ '^https?://'");
            table.HasCheckConstraint("ck_news_sources_failures", "consecutive_failures >= 0");
        });
        builder.HasKey(s => s.Id);
        builder.Property(s => s.Code).IsRequired().HasMaxLength(40);
        builder.Property(s => s.Name).IsRequired().HasMaxLength(200);
        builder.Property(s => s.Publisher).IsRequired().HasMaxLength(200);
        builder.Property(s => s.Kind).IsRequired().HasMaxLength(20);
        builder.Property(s => s.Region).IsRequired().HasMaxLength(10);
        builder.Property(s => s.Language).IsRequired().HasMaxLength(5);
        builder.Property(s => s.HomeUrl).IsRequired().HasMaxLength(500);
        builder.Property(s => s.FeedUrl).IsRequired().HasMaxLength(500);
        builder.Property(s => s.Scope).IsRequired().HasMaxLength(20);
        builder.Property(s => s.Status).IsRequired().HasMaxLength(20);
        builder.Property(s => s.LastError).HasMaxLength(300);
        builder.Property(s => s.ConsecutiveFailures).HasDefaultValue(0);

        builder.HasIndex(s => s.Code).IsUnique().HasDatabaseName("ux_news_sources_code");
        builder.HasIndex(s => s.FeedUrl).IsUnique().HasFilter("status <> 'ARCHIVED'").HasDatabaseName("ux_news_sources_feed_url");
        builder.HasIndex(s => s.Status).HasDatabaseName("ix_news_sources_status");
    }
}
