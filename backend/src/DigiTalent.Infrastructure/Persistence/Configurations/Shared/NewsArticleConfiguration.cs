using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace DigiTalent.Infrastructure.Persistence.Configurations;

/// <summary>Table "news_articles" — SQL v3.15: the articles read from the news sources (title, summary, links).</summary>
public class NewsArticleConfiguration : IEntityTypeConfiguration<NewsArticle>
{
    public void Configure(EntityTypeBuilder<NewsArticle> builder)
    {
        builder.ToTable("news_articles", table =>
        {
            table.HasCheckConstraint("ck_news_articles_status", "status IN ('VISIBLE','HIDDEN')");
            table.HasCheckConstraint("ck_news_articles_url", "url ~ '^https?://'");
            table.HasCheckConstraint("ck_news_articles_image_url", "image_url IS NULL OR image_url ~ '^https?://'");
            table.HasCheckConstraint("ck_news_articles_url_key", "char_length(url_key) = 64");
        });
        builder.HasKey(a => a.Id);
        builder.Property(a => a.Url).IsRequired().HasMaxLength(1000);
        builder.Property(a => a.UrlKey).IsRequired().HasMaxLength(64);
        builder.Property(a => a.Title).IsRequired().HasMaxLength(500);
        builder.Property(a => a.Summary).HasMaxLength(1000);
        builder.Property(a => a.ImageUrl).HasMaxLength(1000);
        builder.Property(a => a.Status).IsRequired().HasMaxLength(20);

        builder.HasIndex(a => a.UrlKey).IsUnique().HasDatabaseName("ux_news_articles_url_key");
        builder.HasIndex(a => a.PublishedAt).IsDescending().HasDatabaseName("ix_news_articles_published_at");
        builder.HasIndex(a => new { a.SourceId, a.PublishedAt }).IsDescending(false, true)
            .HasDatabaseName("ix_news_articles_source_id_published_at");

        builder.HasOne<NewsSource>().WithMany().HasForeignKey(a => a.SourceId);
    }
}
