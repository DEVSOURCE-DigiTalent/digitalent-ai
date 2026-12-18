using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddPerformanceIndexes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_audit_logs_organization_id",
                table: "audit_logs");

            migrationBuilder.CreateIndex(
                name: "ix_audit_logs_organization_created_desc",
                table: "audit_logs",
                columns: new[] { "organization_id", "created_at" },
                descending: new[] { false, true });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_audit_logs_organization_created_desc",
                table: "audit_logs");

            migrationBuilder.CreateIndex(
                name: "ix_audit_logs_organization_id",
                table: "audit_logs",
                column: "organization_id");
        }
    }
}
