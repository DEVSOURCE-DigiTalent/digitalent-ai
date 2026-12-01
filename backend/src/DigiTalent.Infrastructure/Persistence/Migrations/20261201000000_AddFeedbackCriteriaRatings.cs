using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace DigiTalent.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261201000000_AddFeedbackCriteriaRatings")]
public class AddFeedbackCriteriaRatings : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<int>("usability_rating", "user_feedbacks", type: "integer", nullable: true);
        migrationBuilder.AddColumn<int>("learning_content_rating", "user_feedbacks", type: "integer", nullable: true);
        migrationBuilder.AddColumn<int>("reporting_rating", "user_feedbacks", type: "integer", nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn("usability_rating", "user_feedbacks");
        migrationBuilder.DropColumn("learning_content_rating", "user_feedbacks");
        migrationBuilder.DropColumn("reporting_rating", "user_feedbacks");
    }
}
