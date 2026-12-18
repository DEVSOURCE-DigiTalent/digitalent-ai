using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddPostAssessmentGrading : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_task_evaluations_verdict",
                table: "task_evaluations");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_assignments_status",
                table: "task_assignments");

            migrationBuilder.AddColumn<string>(
                name: "ai_input_hash",
                table: "task_section_responses",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ai_model",
                table: "task_section_responses",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ai_review",
                table: "task_section_responses",
                type: "jsonb",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ai_reviewed_at",
                table: "task_section_responses",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AlterColumn<string>(
                name: "verdict",
                table: "task_evaluations",
                type: "character varying(30)",
                maxLength: 30,
                nullable: true,
                oldClrType: typeof(string),
                oldType: "character varying(30)",
                oldMaxLength: 30);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "approved_at",
                table: "task_evaluations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "approved_by_user_id",
                table: "task_evaluations",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "published_at",
                table: "task_evaluations",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "return_note",
                table: "task_evaluations",
                type: "character varying(1000)",
                maxLength: 1000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "status",
                table: "task_evaluations",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "FINAL");

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "published_at",
                table: "task_assignments",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "published_at",
                table: "post_assessment_manager_tasks",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "published_by_user_id",
                table: "post_assessment_manager_tasks",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<short>(
                name: "achieved_level",
                table: "competency_evaluation_results",
                type: "smallint",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "post_assessment_support_requests",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    organization_id = table.Column<Guid>(type: "uuid", nullable: false),
                    campaign_id = table.Column<Guid>(type: "uuid", nullable: false),
                    manager_task_id = table.Column<Guid>(type: "uuid", nullable: false),
                    target = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    wants_compose = table.Column<bool>(type: "boolean", nullable: false),
                    wants_grading = table.Column<bool>(type: "boolean", nullable: false),
                    message = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    requested_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    handler_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    assigned_by_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    assigned_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    accepted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    resolved_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    resolution_note = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_post_assessment_support_requests", x => x.id);
                    table.CheckConstraint("ck_post_assessment_support_requests_assigned", "target = 'MENTOR' OR status <> 'ASSIGNED'");
                    table.CheckConstraint("ck_post_assessment_support_requests_handler", "status NOT IN ('ASSIGNED','IN_PROGRESS','DONE') OR handler_user_id IS NOT NULL");
                    table.CheckConstraint("ck_post_assessment_support_requests_kind", "wants_compose OR wants_grading");
                    table.CheckConstraint("ck_post_assessment_support_requests_mentor_assignment", "(assigned_at IS NULL) = (assigned_by_user_id IS NULL)");
                    table.CheckConstraint("ck_post_assessment_support_requests_resolved", "(status IN ('DONE','DECLINED','CANCELLED')) = (resolved_at IS NOT NULL)");
                    table.CheckConstraint("ck_post_assessment_support_requests_status", "status IN ('OPEN','ASSIGNED','IN_PROGRESS','DONE','DECLINED','CANCELLED')");
                    table.CheckConstraint("ck_post_assessment_support_requests_target", "target IN ('RND','MENTOR')");
                    table.ForeignKey(
                        name: "fk_post_assessment_support_requests_organizations_organization",
                        column: x => x.organization_id,
                        principalTable: "organizations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_support_requests_post_assessment_campaigns_",
                        column: x => x.campaign_id,
                        principalTable: "post_assessment_campaigns",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_support_requests_post_assessment_manager_ta",
                        column: x => x.manager_task_id,
                        principalTable: "post_assessment_manager_tasks",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_support_requests_users_assigned_by_user_id",
                        column: x => x.assigned_by_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_support_requests_users_handler_user_id",
                        column: x => x.handler_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_post_assessment_support_requests_users_requested_by_user_id",
                        column: x => x.requested_by_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "task_evaluation_domains",
                columns: table => new
                {
                    evaluation_id = table.Column<Guid>(type: "uuid", nullable: false),
                    category_id = table.Column<Guid>(type: "uuid", nullable: false),
                    achieved_level = table.Column<short>(type: "smallint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_task_evaluation_domains", x => new { x.evaluation_id, x.category_id });
                    table.CheckConstraint("ck_task_evaluation_domains_level", "achieved_level BETWEEN 0 AND 3");
                    table.ForeignKey(
                        name: "fk_task_evaluation_domains_competency_categories_category_id",
                        column: x => x.category_id,
                        principalTable: "competency_categories",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_task_evaluation_domains_task_evaluations_evaluation_id",
                        column: x => x.evaluation_id,
                        principalTable: "task_evaluations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "task_rubric_scores",
                columns: table => new
                {
                    evaluation_id = table.Column<Guid>(type: "uuid", nullable: false),
                    rubric_item_id = table.Column<Guid>(type: "uuid", nullable: false),
                    points = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false),
                    ai_points = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: true),
                    comment = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_task_rubric_scores", x => new { x.evaluation_id, x.rubric_item_id });
                    table.CheckConstraint("ck_task_rubric_scores_points", "points >= 0 AND (ai_points IS NULL OR ai_points >= 0)");
                    table.ForeignKey(
                        name: "fk_task_rubric_scores_practical_task_rubric_items_rubric_item_",
                        column: x => x.rubric_item_id,
                        principalTable: "practical_task_rubric_items",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_task_rubric_scores_task_evaluations_evaluation_id",
                        column: x => x.evaluation_id,
                        principalTable: "task_evaluations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_task_evaluations_approved_by_user_id",
                table: "task_evaluations",
                column: "approved_by_user_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_evaluations_approved",
                table: "task_evaluations",
                sql: "(approved_at IS NULL) = (approved_by_user_id IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_evaluations_published",
                table: "task_evaluations",
                sql: "published_at IS NULL OR status = 'FINAL'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_evaluations_status",
                table: "task_evaluations",
                sql: "status IN ('DRAFT','AWAITING_APPROVAL','FINAL')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_evaluations_verdict",
                table: "task_evaluations",
                sql: "verdict IS NULL OR verdict IN ('PASSED','NEEDS_REVISION','FAILED')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_evaluations_verdict_when_done",
                table: "task_evaluations",
                sql: "status = 'DRAFT' OR verdict IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_assignments_status",
                table: "task_assignments",
                sql: "status IN ('ASSIGNED','IN_PROGRESS','SUBMITTED','NEEDS_REVISION','PASSED','FAILED','CANCELLED','GRADED','EXPIRED')");

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_manager_tasks_published_by_user_id",
                table: "post_assessment_manager_tasks",
                column: "published_by_user_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_post_assessment_manager_tasks_published",
                table: "post_assessment_manager_tasks",
                sql: "(status = 'PUBLISHED') = (published_at IS NOT NULL) AND (published_at IS NULL) = (published_by_user_id IS NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_post_assessment_manager_tasks_skipped",
                table: "post_assessment_manager_tasks",
                sql: "status <> 'SKIPPED' OR skip_reason IS NOT NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_competency_evaluation_results_achieved_level",
                table: "competency_evaluation_results",
                sql: "achieved_level IS NULL OR achieved_level BETWEEN 0 AND 3");

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_support_requests_assigned_by_user_id",
                table: "post_assessment_support_requests",
                column: "assigned_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_support_requests_campaign_id",
                table: "post_assessment_support_requests",
                column: "campaign_id");

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_support_requests_handler_status",
                table: "post_assessment_support_requests",
                columns: new[] { "handler_user_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_support_requests_organization",
                table: "post_assessment_support_requests",
                columns: new[] { "organization_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_support_requests_requested_by_user_id",
                table: "post_assessment_support_requests",
                column: "requested_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_post_assessment_support_requests_target_status",
                table: "post_assessment_support_requests",
                columns: new[] { "target", "status" });

            migrationBuilder.CreateIndex(
                name: "ux_post_assessment_support_requests_live",
                table: "post_assessment_support_requests",
                columns: new[] { "manager_task_id", "target" },
                unique: true,
                filter: "status IN ('OPEN','ASSIGNED','IN_PROGRESS')");

            migrationBuilder.CreateIndex(
                name: "ix_task_evaluation_domains_category_id",
                table: "task_evaluation_domains",
                column: "category_id");

            migrationBuilder.CreateIndex(
                name: "ix_task_rubric_scores_rubric_item_id",
                table: "task_rubric_scores",
                column: "rubric_item_id");

            migrationBuilder.AddForeignKey(
                name: "fk_post_assessment_manager_tasks_users_published_by_user_id",
                table: "post_assessment_manager_tasks",
                column: "published_by_user_id",
                principalTable: "users",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "fk_task_evaluations_users_approved_by_user_id",
                table: "task_evaluations",
                column: "approved_by_user_id",
                principalTable: "users",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_post_assessment_manager_tasks_users_published_by_user_id",
                table: "post_assessment_manager_tasks");

            migrationBuilder.DropForeignKey(
                name: "fk_task_evaluations_users_approved_by_user_id",
                table: "task_evaluations");

            migrationBuilder.DropTable(
                name: "post_assessment_support_requests");

            migrationBuilder.DropTable(
                name: "task_evaluation_domains");

            migrationBuilder.DropTable(
                name: "task_rubric_scores");

            // verdict becomes NOT NULL again: the grades still being written (no verdict yet) go first.
            migrationBuilder.Sql(
                "DELETE FROM competency_evaluation_results WHERE task_evaluation_id IN (SELECT id FROM task_evaluations WHERE verdict IS NULL);");
            migrationBuilder.Sql("DELETE FROM task_evaluations WHERE verdict IS NULL;");
            migrationBuilder.Sql("UPDATE task_assignments SET status = 'SUBMITTED' WHERE status = 'GRADED';");
            migrationBuilder.Sql("UPDATE task_assignments SET status = 'CANCELLED' WHERE status = 'EXPIRED';");

            migrationBuilder.DropIndex(
                name: "ix_task_evaluations_approved_by_user_id",
                table: "task_evaluations");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_evaluations_approved",
                table: "task_evaluations");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_evaluations_published",
                table: "task_evaluations");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_evaluations_status",
                table: "task_evaluations");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_evaluations_verdict",
                table: "task_evaluations");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_evaluations_verdict_when_done",
                table: "task_evaluations");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_assignments_status",
                table: "task_assignments");

            migrationBuilder.DropIndex(
                name: "ix_post_assessment_manager_tasks_published_by_user_id",
                table: "post_assessment_manager_tasks");

            migrationBuilder.DropCheckConstraint(
                name: "ck_post_assessment_manager_tasks_published",
                table: "post_assessment_manager_tasks");

            migrationBuilder.DropCheckConstraint(
                name: "ck_post_assessment_manager_tasks_skipped",
                table: "post_assessment_manager_tasks");

            migrationBuilder.DropCheckConstraint(
                name: "ck_competency_evaluation_results_achieved_level",
                table: "competency_evaluation_results");

            migrationBuilder.DropColumn(
                name: "ai_input_hash",
                table: "task_section_responses");

            migrationBuilder.DropColumn(
                name: "ai_model",
                table: "task_section_responses");

            migrationBuilder.DropColumn(
                name: "ai_review",
                table: "task_section_responses");

            migrationBuilder.DropColumn(
                name: "ai_reviewed_at",
                table: "task_section_responses");

            migrationBuilder.DropColumn(
                name: "approved_at",
                table: "task_evaluations");

            migrationBuilder.DropColumn(
                name: "approved_by_user_id",
                table: "task_evaluations");

            migrationBuilder.DropColumn(
                name: "published_at",
                table: "task_evaluations");

            migrationBuilder.DropColumn(
                name: "return_note",
                table: "task_evaluations");

            migrationBuilder.DropColumn(
                name: "status",
                table: "task_evaluations");

            migrationBuilder.DropColumn(
                name: "published_at",
                table: "task_assignments");

            migrationBuilder.DropColumn(
                name: "published_at",
                table: "post_assessment_manager_tasks");

            migrationBuilder.DropColumn(
                name: "published_by_user_id",
                table: "post_assessment_manager_tasks");

            migrationBuilder.DropColumn(
                name: "achieved_level",
                table: "competency_evaluation_results");

            migrationBuilder.AlterColumn<string>(
                name: "verdict",
                table: "task_evaluations",
                type: "character varying(30)",
                maxLength: 30,
                nullable: false,
                defaultValue: "",
                oldClrType: typeof(string),
                oldType: "character varying(30)",
                oldMaxLength: 30,
                oldNullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_evaluations_verdict",
                table: "task_evaluations",
                sql: "verdict IN ('PASSED','NEEDS_REVISION','FAILED')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_assignments_status",
                table: "task_assignments",
                sql: "status IN ('ASSIGNED','IN_PROGRESS','SUBMITTED','NEEDS_REVISION','PASSED','FAILED','CANCELLED')");
        }
    }
}
