using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddDigitalNews : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "news_sources",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    code = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    publisher = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    kind = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    region = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    language = table.Column<string>(type: "character varying(5)", maxLength: 5, nullable: false),
                    home_url = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    feed_url = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    scope = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    last_checked_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    last_success_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    last_error = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    consecutive_failures = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_news_sources", x => x.id);
                    table.CheckConstraint("ck_news_sources_failures", "consecutive_failures >= 0");
                    table.CheckConstraint("ck_news_sources_kind", "kind IN ('GOVERNMENT','ORGANIZATION','PRESS','RESEARCH','INDUSTRY')");
                    table.CheckConstraint("ck_news_sources_language", "language IN ('vi','en')");
                    table.CheckConstraint("ck_news_sources_region", "region IN ('VN','INTL')");
                    table.CheckConstraint("ck_news_sources_scope", "scope IN ('FOCUSED','MIXED')");
                    table.CheckConstraint("ck_news_sources_status", "status IN ('ACTIVE','PAUSED','ARCHIVED')");
                    table.CheckConstraint("ck_news_sources_urls", "home_url ~ '^https?://' AND feed_url ~ '^https?://'");
                });

            migrationBuilder.CreateTable(
                name: "news_articles",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    source_id = table.Column<Guid>(type: "uuid", nullable: false),
                    url = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: false),
                    url_key = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    title = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    summary = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    image_url = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    published_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    fetched_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_news_articles", x => x.id);
                    table.CheckConstraint("ck_news_articles_image_url", "image_url IS NULL OR image_url ~ '^https?://'");
                    table.CheckConstraint("ck_news_articles_status", "status IN ('VISIBLE','HIDDEN')");
                    table.CheckConstraint("ck_news_articles_url", "url ~ '^https?://'");
                    table.CheckConstraint("ck_news_articles_url_key", "char_length(url_key) = 64");
                    table.ForeignKey(
                        name: "fk_news_articles_news_sources_source_id",
                        column: x => x.source_id,
                        principalTable: "news_sources",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_news_articles_published_at",
                table: "news_articles",
                column: "published_at",
                descending: new bool[0]);

            migrationBuilder.CreateIndex(
                name: "ix_news_articles_source_id_published_at",
                table: "news_articles",
                columns: new[] { "source_id", "published_at" },
                descending: new[] { false, true });

            migrationBuilder.CreateIndex(
                name: "ux_news_articles_url_key",
                table: "news_articles",
                column: "url_key",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_news_sources_status",
                table: "news_sources",
                column: "status");

            migrationBuilder.CreateIndex(
                name: "ux_news_sources_code",
                table: "news_sources",
                column: "code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_news_sources_feed_url",
                table: "news_sources",
                column: "feed_url",
                unique: true,
                filter: "status <> 'ARCHIVED'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "news_articles");

            migrationBuilder.DropTable(
                name: "news_sources");
        }
    }
}
