using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddPlatformCirculars : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "platform_circulars",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    document_number = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    title = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    issuer = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    issued_on = table.Column<DateOnly>(type: "date", nullable: true),
                    effective_on = table.Column<DateOnly>(type: "date", nullable: true),
                    based_on_id = table.Column<Guid>(type: "uuid", nullable: true),
                    change_note = table.Column<string>(type: "text", nullable: true),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    is_default = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                    content = table.Column<string>(type: "jsonb", nullable: false),
                    revision = table.Column<int>(type: "integer", nullable: false, defaultValue: 1),
                    created_by_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    updated_by_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    published_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    published_by_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_platform_circulars", x => x.id);
                    table.CheckConstraint("ck_platform_circulars_based_on", "based_on_id IS NULL OR based_on_id <> id");
                    table.CheckConstraint("ck_platform_circulars_content", "jsonb_typeof(content) = 'object'");
                    table.CheckConstraint("ck_platform_circulars_default", "NOT is_default OR status = 'PUBLISHED'");
                    table.CheckConstraint("ck_platform_circulars_effective", "issued_on IS NULL OR effective_on IS NULL OR effective_on >= issued_on");
                    table.CheckConstraint("ck_platform_circulars_published", "status <> 'PUBLISHED' OR published_at IS NOT NULL");
                    table.CheckConstraint("ck_platform_circulars_revision", "revision >= 1");
                    table.CheckConstraint("ck_platform_circulars_status", "status IN ('DRAFT','PUBLISHED','ARCHIVED')");
                    table.ForeignKey(
                        name: "fk_platform_circulars_platform_circulars_based_on_id",
                        column: x => x.based_on_id,
                        principalTable: "platform_circulars",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_platform_circulars_users_created_by_user_id",
                        column: x => x.created_by_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_platform_circulars_users_published_by_user_id",
                        column: x => x.published_by_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_platform_circulars_users_updated_by_user_id",
                        column: x => x.updated_by_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_platform_circulars_based_on_id",
                table: "platform_circulars",
                column: "based_on_id");

            migrationBuilder.CreateIndex(
                name: "ix_platform_circulars_created_by_user_id",
                table: "platform_circulars",
                column: "created_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_platform_circulars_published_by_user_id",
                table: "platform_circulars",
                column: "published_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_platform_circulars_status",
                table: "platform_circulars",
                column: "status");

            migrationBuilder.CreateIndex(
                name: "ix_platform_circulars_updated_by_user_id",
                table: "platform_circulars",
                column: "updated_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ux_platform_circulars_default",
                table: "platform_circulars",
                column: "is_default",
                unique: true,
                filter: "is_default");

            migrationBuilder.CreateIndex(
                name: "ux_platform_circulars_document_number",
                table: "platform_circulars",
                column: "document_number",
                unique: true,
                filter: "status <> 'ARCHIVED'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "platform_circulars");
        }
    }
}
