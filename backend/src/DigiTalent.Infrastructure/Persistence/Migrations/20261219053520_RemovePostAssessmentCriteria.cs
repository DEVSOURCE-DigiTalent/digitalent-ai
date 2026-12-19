using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class RemovePostAssessmentCriteria : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_practical_task_questions_competencies_competency_id",
                table: "practical_task_questions");

            migrationBuilder.DropTable(
                name: "post_assessment_criteria");

            migrationBuilder.DropTable(
                name: "task_evaluation_domains");

            migrationBuilder.DropTable(
                name: "task_rubric_scores");

            migrationBuilder.DropTable(
                name: "practical_task_rubric_items");

            migrationBuilder.DropIndex(
                name: "ix_practical_task_questions_competency_id",
                table: "practical_task_questions");

            migrationBuilder.DropCheckConstraint(
                name: "ck_practical_task_questions_points",
                table: "practical_task_questions");

            migrationBuilder.DropCheckConstraint(
                name: "ck_post_assessment_campaigns_pass_percent",
                table: "post_assessment_campaigns");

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
                name: "competency_id",
                table: "practical_task_questions");

            migrationBuilder.DropColumn(
                name: "points",
                table: "practical_task_questions");

            migrationBuilder.DropColumn(
                name: "pass_percent",
                table: "post_assessment_campaigns");

            migrationBuilder.DropColumn(
                name: "achieved_level",
                table: "competency_evaluation_results");

            migrationBuilder.AddColumn<string>(
                name: "ai_input_hash",
                table: "task_submissions",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ai_model",
                table: "task_submissions",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ai_review",
                table: "task_submissions",
                type: "jsonb",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ai_reviewed_at",
                table: "task_submissions",
                type: "timestamp with time zone",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ai_input_hash",
                table: "task_submissions");

            migrationBuilder.DropColumn(
                name: "ai_model",
                table: "task_submissions");

            migrationBuilder.DropColumn(
                name: "ai_review",
                table: "task_submissions");

            migrationBuilder.DropColumn(
                name: "ai_reviewed_at",
                table: "task_submissions");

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

            migrationBuilder.AddColumn<Guid>(
                name: "competency_id",
                table: "practical_task_questions",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "points",
                table: "practical_task_questions",
                type: "numeric(5,2)",
                precision: 5,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<short>(
                name: "pass_percent",
                table: "post_assessment_campaigns",
                type: "smallint",
                nullable: false,
                defaultValue: (short)0);

            migrationBuilder.AddColumn<short>(
                name: "achieved_level",
                table: "competency_evaluation_results",
                type: "smallint",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "post_assessment_criteria",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    campaign_id = table.Column<Guid>(type: "uuid", nullable: false),
                    competency_id = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    rubric = table.Column<string>(type: "jsonb", nullable: false),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    target_level = table.Column<short>(type: "smallint", nullable: false),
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
                name: "practical_task_rubric_items",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    competency_id = table.Column<Guid>(type: "uuid", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    description = table.Column<string>(type: "text", nullable: false),
                    max_points = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false),
                    section_id = table.Column<Guid>(type: "uuid", nullable: false),
                    sort_order = table.Column<int>(type: "integer", nullable: false),
                    title = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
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
                    ai_points = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: true),
                    comment = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    points = table.Column<decimal>(type: "numeric(5,2)", precision: 5, scale: 2, nullable: false)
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
                name: "ix_practical_task_questions_competency_id",
                table: "practical_task_questions",
                column: "competency_id");

            migrationBuilder.AddCheckConstraint(
                name: "ck_practical_task_questions_points",
                table: "practical_task_questions",
                sql: "points > 0");

            migrationBuilder.AddCheckConstraint(
                name: "ck_post_assessment_campaigns_pass_percent",
                table: "post_assessment_campaigns",
                sql: "pass_percent BETWEEN 1 AND 100");

            migrationBuilder.AddCheckConstraint(
                name: "ck_competency_evaluation_results_achieved_level",
                table: "competency_evaluation_results",
                sql: "achieved_level IS NULL OR achieved_level BETWEEN 0 AND 3");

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
                name: "ix_practical_task_rubric_items_competency_id",
                table: "practical_task_rubric_items",
                column: "competency_id");

            migrationBuilder.CreateIndex(
                name: "ix_practical_task_rubric_items_section_sort",
                table: "practical_task_rubric_items",
                columns: new[] { "section_id", "sort_order" });

            migrationBuilder.CreateIndex(
                name: "ix_task_evaluation_domains_category_id",
                table: "task_evaluation_domains",
                column: "category_id");

            migrationBuilder.CreateIndex(
                name: "ix_task_rubric_scores_rubric_item_id",
                table: "task_rubric_scores",
                column: "rubric_item_id");

            migrationBuilder.AddForeignKey(
                name: "fk_practical_task_questions_competencies_competency_id",
                table: "practical_task_questions",
                column: "competency_id",
                principalTable: "competencies",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }
    }
}
