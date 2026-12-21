using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class RemovePostAssessmentCampaignCourses : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "post_assessment_campaign_courses");

            migrationBuilder.DropColumn(
                name: "completed_from",
                table: "post_assessment_campaigns");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateOnly>(
                name: "completed_from",
                table: "post_assessment_campaigns",
                type: "date",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "post_assessment_campaign_courses",
                columns: table => new
                {
                    campaign_id = table.Column<Guid>(type: "uuid", nullable: false),
                    course_code = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    category_id = table.Column<Guid>(type: "uuid", nullable: false),
                    tier = table.Column<short>(type: "smallint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_post_assessment_campaign_courses", x => new { x.campaign_id, x.course_code });
                    table.CheckConstraint("ck_post_assessment_campaign_courses_tier", "tier BETWEEN 1 AND 3");
                    table.ForeignKey(
                        name: "fk_post_assessment_campaign_courses_competency_categories_cate",
                        column: x => x.category_id,
                        principalTable: "competency_categories",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_campaign_courses_post_assessment_campaigns_",
                        column: x => x.campaign_id,
                        principalTable: "post_assessment_campaigns",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_campaign_courses_category_id",
                table: "post_assessment_campaign_courses",
                column: "category_id");
        }
    }
}
