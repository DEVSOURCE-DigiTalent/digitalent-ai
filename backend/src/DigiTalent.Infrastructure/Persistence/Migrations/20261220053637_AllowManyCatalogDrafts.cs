using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// Schema v3.17: several catalog drafts may be open at once — drops the partial unique index that allowed one DRAFT
    /// (created as ux_platform_catalog_versions_draft, named ix_platform_catalog_versions_status1 by the naming
    /// convention). Down fails while more than one draft exists: delete the extra drafts first.
    /// </summary>
    public partial class AllowManyCatalogDrafts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_platform_catalog_versions_status1",
                table: "platform_catalog_versions");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "ix_platform_catalog_versions_status1",
                table: "platform_catalog_versions",
                column: "status",
                unique: true,
                filter: "status = 'DRAFT'");
        }
    }
}
