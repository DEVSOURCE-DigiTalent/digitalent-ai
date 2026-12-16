using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddProctoringConsent : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "consent_at",
                table: "proctoring_sessions",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "consent_version",
                table: "proctoring_sessions",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "purged_at",
                table: "proctoring_recordings",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_proctoring_sessions_consent",
                table: "proctoring_sessions",
                sql: "(consent_at IS NULL) = (consent_version IS NULL)");

            migrationBuilder.CreateIndex(
                name: "ix_proctoring_recordings_purge",
                table: "proctoring_recordings",
                column: "created_at",
                filter: "purged_at IS NULL AND storage_path IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_proctoring_sessions_consent",
                table: "proctoring_sessions");

            migrationBuilder.DropIndex(
                name: "ix_proctoring_recordings_purge",
                table: "proctoring_recordings");

            migrationBuilder.DropColumn(
                name: "consent_at",
                table: "proctoring_sessions");

            migrationBuilder.DropColumn(
                name: "consent_version",
                table: "proctoring_sessions");

            migrationBuilder.DropColumn(
                name: "purged_at",
                table: "proctoring_recordings");
        }
    }
}
