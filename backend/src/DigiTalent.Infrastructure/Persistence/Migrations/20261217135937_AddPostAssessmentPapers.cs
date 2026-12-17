using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddPostAssessmentPapers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_task_assignments_status",
                table: "task_assignments");

            migrationBuilder.AddColumn<Guid>(
                name: "campaign_id",
                table: "task_assignments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "cancel_reason",
                table: "task_assignments",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "manager_task_id",
                table: "task_assignments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "reopen_reason",
                table: "task_assignments",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "reopened_by_user_id",
                table: "task_assignments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "reopened_until",
                table: "task_assignments",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "started_at",
                table: "task_assignments",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "copied_from_template_id",
                table: "practical_task_templates",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "kind",
                table: "practical_task_templates",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "PRACTICAL");

            // The essays of course finals already there (canonical v3.18); everything else stays PRACTICAL.
            migrationBuilder.Sql(@"
                UPDATE practical_task_templates
                   SET kind = 'COURSE_FINAL'
                 WHERE related_course_id IS NOT NULL
                   AND general_marking_criteria ->> 'track' = 'general';");

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "locked_at",
                table: "practical_task_templates",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "manager_task_id",
                table: "practical_task_templates",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "practical_task_sections",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    template_id = table.Column<Guid>(type: "uuid", nullable: false),
                    kind = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    prompt = table.Column<string>(type: "text", nullable: false),
                    settings = table.Column<string>(type: "jsonb", nullable: false),
                    material_file_id = table.Column<Guid>(type: "uuid", nullable: true),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_practical_task_sections", x => x.id);
                    table.CheckConstraint("ck_practical_task_sections_kind", "kind IN ('MULTIPLE_CHOICE','ESSAY','FILE_UPLOAD','VIDEO_PRESENTATION','AUDIO_SCENARIO','VIDEO_SCENARIO')");
                    table.CheckConstraint("ck_practical_task_sections_status", "status IN ('ACTIVE','ARCHIVED')");
                    table.ForeignKey(
                        name: "fk_practical_task_sections_file_objects_material_file_id",
                        column: x => x.material_file_id,
                        principalTable: "file_objects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_practical_task_sections_practical_task_templates_template_id",
                        column: x => x.template_id,
                        principalTable: "practical_task_templates",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "practical_task_questions",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    section_id = table.Column<Guid>(type: "uuid", nullable: false),
                    competency_id = table.Column<Guid>(type: "uuid", nullable: true),
                    question_text = table.Column<string>(type: "text", nullable: false),
                    options = table.Column<string>(type: "jsonb", nullable: false),
                    points = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_practical_task_questions", x => x.id);
                    table.CheckConstraint("ck_practical_task_questions_points", "points > 0");
                    table.ForeignKey(
                        name: "fk_practical_task_questions_competencies_competency_id",
                        column: x => x.competency_id,
                        principalTable: "competencies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_practical_task_questions_practical_task_sections_section_id",
                        column: x => x.section_id,
                        principalTable: "practical_task_sections",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "practical_task_rubric_items",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    section_id = table.Column<Guid>(type: "uuid", nullable: false),
                    competency_id = table.Column<Guid>(type: "uuid", nullable: true),
                    title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    description = table.Column<string>(type: "text", nullable: false),
                    max_points = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_practical_task_rubric_items", x => x.id);
                    table.CheckConstraint("ck_practical_task_rubric_items_points", "max_points > 0");
                    table.ForeignKey(
                        name: "fk_practical_task_rubric_items_competencies_competency_id",
                        column: x => x.competency_id,
                        principalTable: "competencies",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_practical_task_rubric_items_practical_task_sections_section",
                        column: x => x.section_id,
                        principalTable: "practical_task_sections",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "task_answer_files",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    assignment_id = table.Column<Guid>(type: "uuid", nullable: false),
                    section_id = table.Column<Guid>(type: "uuid", nullable: false),
                    kind = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    take_no = table.Column<int>(type: "integer", nullable: false),
                    status = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    content_type = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    file_object_id = table.Column<Guid>(type: "uuid", nullable: true),
                    chunk_count = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    duration_ms = table.Column<long>(type: "bigint", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_task_answer_files", x => x.id);
                    table.CheckConstraint("ck_task_answer_files_kind", "kind IN ('FILE','CAMERA','SCREEN','AUDIO')");
                    table.CheckConstraint("ck_task_answer_files_numbers", "take_no >= 0 AND chunk_count >= 0 AND (duration_ms IS NULL OR duration_ms >= 0)");
                    table.CheckConstraint("ck_task_answer_files_ready", "status <> 'READY' OR file_object_id IS NOT NULL");
                    table.CheckConstraint("ck_task_answer_files_status", "status IN ('UPLOADING','READY','REMOVED')");
                    table.ForeignKey(
                        name: "fk_task_answer_files_file_objects_file_object_id",
                        column: x => x.file_object_id,
                        principalTable: "file_objects",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_task_answer_files_practical_task_sections_section_id",
                        column: x => x.section_id,
                        principalTable: "practical_task_sections",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_task_answer_files_task_assignments_assignment_id",
                        column: x => x.assignment_id,
                        principalTable: "task_assignments",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "task_section_responses",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    submission_id = table.Column<Guid>(type: "uuid", nullable: false),
                    section_id = table.Column<Guid>(type: "uuid", nullable: false),
                    answer_text = table.Column<string>(type: "text", nullable: true),
                    auto_points = table.Column<decimal>(type: "numeric(6,2)", precision: 6, scale: 2, nullable: true),
                    max_points = table.Column<decimal>(type: "numeric(6,2)", precision: 6, scale: 2, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_task_section_responses", x => x.id);
                    table.CheckConstraint("ck_task_section_responses_points", "max_points >= 0 AND (auto_points IS NULL OR auto_points BETWEEN 0 AND max_points)");
                    table.ForeignKey(
                        name: "fk_task_section_responses_practical_task_sections_section_id",
                        column: x => x.section_id,
                        principalTable: "practical_task_sections",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_task_section_responses_task_submissions_submission_id",
                        column: x => x.submission_id,
                        principalTable: "task_submissions",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "task_choice_answers",
                columns: table => new
                {
                    response_id = table.Column<Guid>(type: "uuid", nullable: false),
                    question_id = table.Column<Guid>(type: "uuid", nullable: false),
                    option_id = table.Column<Guid>(type: "uuid", nullable: true),
                    is_correct = table.Column<bool>(type: "boolean", nullable: false),
                    points = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_task_choice_answers", x => new { x.response_id, x.question_id });
                    table.CheckConstraint("ck_task_choice_answers_points", "points >= 0");
                    table.ForeignKey(
                        name: "fk_task_choice_answers_practical_task_questions_question_id",
                        column: x => x.question_id,
                        principalTable: "practical_task_questions",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_task_choice_answers_task_section_responses_response_id",
                        column: x => x.response_id,
                        principalTable: "task_section_responses",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_task_assignments_manager_task_status",
                table: "task_assignments",
                columns: new[] { "manager_task_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_task_assignments_reopened_by_user_id",
                table: "task_assignments",
                column: "reopened_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ux_task_assignments_campaign_employee",
                table: "task_assignments",
                columns: new[] { "campaign_id", "employee_id" },
                unique: true,
                filter: "campaign_id IS NOT NULL AND status <> 'CANCELLED'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_assignments_campaign",
                table: "task_assignments",
                sql: "(campaign_id IS NULL) = (manager_task_id IS NULL) AND (campaign_id IS NULL OR due_at IS NOT NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_assignments_reopened",
                table: "task_assignments",
                sql: "(reopened_until IS NULL) = (reopen_reason IS NULL) AND (reopened_until IS NULL OR reopened_until > due_at)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_assignments_status",
                table: "task_assignments",
                sql: "status IN ('ASSIGNED','IN_PROGRESS','SUBMITTED','NEEDS_REVISION','PASSED','FAILED','CANCELLED')");

            migrationBuilder.CreateIndex(
                name: "ix_practical_task_templates_copied_from_template_id",
                table: "practical_task_templates",
                column: "copied_from_template_id");

            migrationBuilder.CreateIndex(
                name: "ux_practical_task_templates_manager_task",
                table: "practical_task_templates",
                column: "manager_task_id",
                unique: true,
                filter: "manager_task_id IS NOT NULL AND status <> 'ARCHIVED'");

            migrationBuilder.AddCheckConstraint(
                name: "ck_practical_task_templates_kind",
                table: "practical_task_templates",
                sql: "kind IN ('COURSE_FINAL','PRACTICAL','POST_ASSESSMENT')");

            migrationBuilder.AddCheckConstraint(
                name: "ck_practical_task_templates_manager_task",
                table: "practical_task_templates",
                sql: "(kind = 'POST_ASSESSMENT') = (manager_task_id IS NOT NULL)");

            migrationBuilder.CreateIndex(
                name: "ix_practical_task_questions_competency_id",
                table: "practical_task_questions",
                column: "competency_id");

            migrationBuilder.CreateIndex(
                name: "ix_practical_task_questions_section_sort",
                table: "practical_task_questions",
                columns: new[] { "section_id", "sort_order" });

            migrationBuilder.CreateIndex(
                name: "ix_practical_task_rubric_items_competency_id",
                table: "practical_task_rubric_items",
                column: "competency_id");

            migrationBuilder.CreateIndex(
                name: "ix_practical_task_rubric_items_section_sort",
                table: "practical_task_rubric_items",
                columns: new[] { "section_id", "sort_order" });

            migrationBuilder.CreateIndex(
                name: "ix_practical_task_sections_material_file_id",
                table: "practical_task_sections",
                column: "material_file_id");

            migrationBuilder.CreateIndex(
                name: "ix_practical_task_sections_template_sort",
                table: "practical_task_sections",
                columns: new[] { "template_id", "sort_order" });

            migrationBuilder.CreateIndex(
                name: "ix_task_answer_files_assignment_section",
                table: "task_answer_files",
                columns: new[] { "assignment_id", "section_id" });

            migrationBuilder.CreateIndex(
                name: "ix_task_answer_files_file_object_id",
                table: "task_answer_files",
                column: "file_object_id");

            migrationBuilder.CreateIndex(
                name: "ix_task_answer_files_section_id",
                table: "task_answer_files",
                column: "section_id");

            migrationBuilder.CreateIndex(
                name: "ix_task_choice_answers_question_id",
                table: "task_choice_answers",
                column: "question_id");

            migrationBuilder.CreateIndex(
                name: "ix_task_section_responses_section_id",
                table: "task_section_responses",
                column: "section_id");

            migrationBuilder.CreateIndex(
                name: "ux_task_section_responses_submission_section",
                table: "task_section_responses",
                columns: new[] { "submission_id", "section_id" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "fk_practical_task_templates_post_assessment_manager_tasks_mana",
                table: "practical_task_templates",
                column: "manager_task_id",
                principalTable: "post_assessment_manager_tasks",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "fk_practical_task_templates_practical_task_templates_copied_fr",
                table: "practical_task_templates",
                column: "copied_from_template_id",
                principalTable: "practical_task_templates",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "fk_task_assignments_post_assessment_campaigns_campaign_id",
                table: "task_assignments",
                column: "campaign_id",
                principalTable: "post_assessment_campaigns",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "fk_task_assignments_post_assessment_manager_tasks_manager_task",
                table: "task_assignments",
                column: "manager_task_id",
                principalTable: "post_assessment_manager_tasks",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "fk_task_assignments_users_reopened_by_user_id",
                table: "task_assignments",
                column: "reopened_by_user_id",
                principalTable: "users",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_practical_task_templates_post_assessment_manager_tasks_mana",
                table: "practical_task_templates");

            migrationBuilder.DropForeignKey(
                name: "fk_practical_task_templates_practical_task_templates_copied_fr",
                table: "practical_task_templates");

            migrationBuilder.DropForeignKey(
                name: "fk_task_assignments_post_assessment_campaigns_campaign_id",
                table: "task_assignments");

            migrationBuilder.DropForeignKey(
                name: "fk_task_assignments_post_assessment_manager_tasks_manager_task",
                table: "task_assignments");

            migrationBuilder.DropForeignKey(
                name: "fk_task_assignments_users_reopened_by_user_id",
                table: "task_assignments");

            migrationBuilder.DropTable(
                name: "practical_task_rubric_items");

            migrationBuilder.DropTable(
                name: "task_answer_files");

            migrationBuilder.DropTable(
                name: "task_choice_answers");

            migrationBuilder.DropTable(
                name: "practical_task_questions");

            migrationBuilder.DropTable(
                name: "task_section_responses");

            migrationBuilder.DropTable(
                name: "practical_task_sections");

            migrationBuilder.DropIndex(
                name: "ix_task_assignments_manager_task_status",
                table: "task_assignments");

            migrationBuilder.DropIndex(
                name: "ix_task_assignments_reopened_by_user_id",
                table: "task_assignments");

            migrationBuilder.DropIndex(
                name: "ux_task_assignments_campaign_employee",
                table: "task_assignments");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_assignments_campaign",
                table: "task_assignments");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_assignments_reopened",
                table: "task_assignments");

            migrationBuilder.DropCheckConstraint(
                name: "ck_task_assignments_status",
                table: "task_assignments");

            migrationBuilder.DropIndex(
                name: "ix_practical_task_templates_copied_from_template_id",
                table: "practical_task_templates");

            migrationBuilder.DropIndex(
                name: "ux_practical_task_templates_manager_task",
                table: "practical_task_templates");

            migrationBuilder.DropCheckConstraint(
                name: "ck_practical_task_templates_kind",
                table: "practical_task_templates");

            migrationBuilder.DropCheckConstraint(
                name: "ck_practical_task_templates_manager_task",
                table: "practical_task_templates");

            migrationBuilder.DropColumn(
                name: "campaign_id",
                table: "task_assignments");

            migrationBuilder.DropColumn(
                name: "cancel_reason",
                table: "task_assignments");

            migrationBuilder.DropColumn(
                name: "manager_task_id",
                table: "task_assignments");

            migrationBuilder.DropColumn(
                name: "reopen_reason",
                table: "task_assignments");

            migrationBuilder.DropColumn(
                name: "reopened_by_user_id",
                table: "task_assignments");

            migrationBuilder.DropColumn(
                name: "reopened_until",
                table: "task_assignments");

            migrationBuilder.DropColumn(
                name: "started_at",
                table: "task_assignments");

            migrationBuilder.DropColumn(
                name: "copied_from_template_id",
                table: "practical_task_templates");

            migrationBuilder.DropColumn(
                name: "kind",
                table: "practical_task_templates");

            migrationBuilder.DropColumn(
                name: "locked_at",
                table: "practical_task_templates");

            migrationBuilder.DropColumn(
                name: "manager_task_id",
                table: "practical_task_templates");

            migrationBuilder.AddCheckConstraint(
                name: "ck_task_assignments_status",
                table: "task_assignments",
                sql: "status IN ('ASSIGNED','SUBMITTED','NEEDS_REVISION','PASSED','FAILED','CANCELLED')");
        }
    }
}
