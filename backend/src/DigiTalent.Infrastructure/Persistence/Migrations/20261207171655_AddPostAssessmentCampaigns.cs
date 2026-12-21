using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddPostAssessmentCampaigns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "post_assessment_campaigns",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    organization_id = table.Column<Guid>(type: "uuid", nullable: false),
                    name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    objective = table.Column<string>(type: "text", nullable: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    completed_from = table.Column<DateOnly>(type: "date", nullable: true),
                    starts_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    assign_due_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    submit_due_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    review_due_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    pass_percent = table.Column<short>(type: "smallint", nullable: false),
                    created_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    opened_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    closed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    cancelled_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    cancel_reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_post_assessment_campaigns", x => x.id);
                    table.CheckConstraint("ck_post_assessment_campaigns_cancelled", "(cancelled_at IS NULL) = (cancel_reason IS NULL) AND (status <> 'CANCELLED' OR cancelled_at IS NOT NULL)");
                    table.CheckConstraint("ck_post_assessment_campaigns_dates", "starts_at < assign_due_at AND assign_due_at < submit_due_at AND submit_due_at < review_due_at");
                    table.CheckConstraint("ck_post_assessment_campaigns_opened", "status NOT IN ('SCHEDULED','OPEN','CLOSED') OR opened_at IS NOT NULL");
                    table.CheckConstraint("ck_post_assessment_campaigns_pass_percent", "pass_percent BETWEEN 1 AND 100");
                    table.CheckConstraint("ck_post_assessment_campaigns_status", "status IN ('DRAFT','SCHEDULED','OPEN','CLOSED','CANCELLED','ARCHIVED')");
                    table.ForeignKey(
                        name: "fk_post_assessment_campaigns_organizations_organization_id",
                        column: x => x.organization_id,
                        principalTable: "organizations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_campaigns_users_created_by_user_id",
                        column: x => x.created_by_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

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

            migrationBuilder.CreateTable(
                name: "post_assessment_campaign_departments",
                columns: table => new
                {
                    campaign_id = table.Column<Guid>(type: "uuid", nullable: false),
                    department_id = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_post_assessment_campaign_departments", x => new { x.campaign_id, x.department_id });
                    table.ForeignKey(
                        name: "fk_post_assessment_campaign_departments_departments_department",
                        column: x => x.department_id,
                        principalTable: "departments",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_campaign_departments_post_assessment_campai",
                        column: x => x.campaign_id,
                        principalTable: "post_assessment_campaigns",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "post_assessment_criteria",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    campaign_id = table.Column<Guid>(type: "uuid", nullable: false),
                    competency_id = table.Column<Guid>(type: "uuid", nullable: false),
                    target_level = table.Column<short>(type: "smallint", nullable: false),
                    rubric = table.Column<string>(type: "jsonb", nullable: false),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_post_assessment_criteria", x => x.id);
                    table.CheckConstraint("ck_post_assessment_criteria_target_level", "target_level BETWEEN 1 AND 3");
                    table.ForeignKey(
                        name: "fk_post_assessment_criteria_competencies_competency_id",
                        column: x => x.competency_id,
                        principalTable: "competencies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_criteria_post_assessment_campaigns_campaign",
                        column: x => x.campaign_id,
                        principalTable: "post_assessment_campaigns",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "post_assessment_manager_tasks",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    campaign_id = table.Column<Guid>(type: "uuid", nullable: false),
                    organization_id = table.Column<Guid>(type: "uuid", nullable: false),
                    kind = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    department_id = table.Column<Guid>(type: "uuid", nullable: true),
                    handled_by_owner = table.Column<bool>(type: "boolean", nullable: false, defaultValue: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    opened_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    skip_reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_post_assessment_manager_tasks", x => x.id);
                    table.CheckConstraint("ck_post_assessment_manager_tasks_department", "(kind = 'DEPARTMENT') = (department_id IS NOT NULL)");
                    table.CheckConstraint("ck_post_assessment_manager_tasks_kind", "kind IN ('DEPARTMENT','MANAGERS')");
                    table.CheckConstraint("ck_post_assessment_manager_tasks_opened", "status = 'WAITING' OR status = 'CANCELLED' OR opened_at IS NOT NULL");
                    table.CheckConstraint("ck_post_assessment_manager_tasks_owner", "kind = 'DEPARTMENT' OR NOT handled_by_owner");
                    table.CheckConstraint("ck_post_assessment_manager_tasks_status", "status IN ('WAITING','OPEN','ASSIGNED','SKIPPED','PUBLISHED','CANCELLED')");
                    table.ForeignKey(
                        name: "fk_post_assessment_manager_tasks_departments_department_id",
                        column: x => x.department_id,
                        principalTable: "departments",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_manager_tasks_organizations_organization_id",
                        column: x => x.organization_id,
                        principalTable: "organizations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_manager_tasks_post_assessment_campaigns_cam",
                        column: x => x.campaign_id,
                        principalTable: "post_assessment_campaigns",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_campaign_courses_category_id",
                table: "post_assessment_campaign_courses",
                column: "category_id");

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_campaign_departments_department_id",
                table: "post_assessment_campaign_departments",
                column: "department_id");

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_campaigns_created_by_user_id",
                table: "post_assessment_campaigns",
                column: "created_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_campaigns_organization_status",
                table: "post_assessment_campaigns",
                columns: new[] { "organization_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_campaigns_status_starts_at",
                table: "post_assessment_campaigns",
                columns: new[] { "status", "starts_at" });

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_criteria_competency_id",
                table: "post_assessment_criteria",
                column: "competency_id");

            migrationBuilder.CreateIndex(
                name: "ux_post_assessment_criteria_campaign_competency",
                table: "post_assessment_criteria",
                columns: new[] { "campaign_id", "competency_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_manager_tasks_department_id",
                table: "post_assessment_manager_tasks",
                column: "department_id");

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_manager_tasks_organization_status",
                table: "post_assessment_manager_tasks",
                columns: new[] { "organization_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ux_post_assessment_manager_tasks_department",
                table: "post_assessment_manager_tasks",
                columns: new[] { "campaign_id", "department_id" },
                unique: true,
                filter: "department_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ux_post_assessment_manager_tasks_managers",
                table: "post_assessment_manager_tasks",
                column: "campaign_id",
                unique: true,
                filter: "kind = 'MANAGERS'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "post_assessment_campaign_courses");

            migrationBuilder.DropTable(
                name: "post_assessment_campaign_departments");

            migrationBuilder.DropTable(
                name: "post_assessment_criteria");

            migrationBuilder.DropTable(
                name: "post_assessment_manager_tasks");

            migrationBuilder.DropTable(
                name: "post_assessment_campaigns");
        }
    }
}
