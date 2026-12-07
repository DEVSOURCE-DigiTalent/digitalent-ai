using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DigiTalent.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCoursePayments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "payment_id",
                table: "course_orders",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "course_payments",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    organization_id = table.Column<Guid>(type: "uuid", nullable: false),
                    order_code = table.Column<long>(type: "bigint", nullable: false),
                    provider = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    amount = table.Column<long>(type: "bigint", nullable: false),
                    currency = table.Column<string>(type: "character varying(3)", maxLength: 3, nullable: false, defaultValue: "VND"),
                    description = table.Column<string>(type: "character varying(25)", maxLength: 25, nullable: false),
                    lines = table.Column<string>(type: "jsonb", nullable: false),
                    note = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    buyer_name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    buyer_email = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: true),
                    buyer_phone = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: true),
                    payment_link_id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    checkout_url = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    qr_code = table.Column<string>(type: "text", nullable: true),
                    account_bin = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: true),
                    account_number = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    account_name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    paid_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    paid_amount = table.Column<long>(type: "bigint", nullable: true),
                    provider_reference = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    cancelled_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    cancel_reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    failure_code = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    row_version = table.Column<int>(type: "integer", nullable: false, defaultValue: 0),
                    created_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_course_payments", x => x.id);
                    table.CheckConstraint("ck_course_payments_amount", "amount > 0");
                    table.CheckConstraint("ck_course_payments_order_code", "order_code > 0 AND order_code <= 9007199254740991");
                    table.CheckConstraint("ck_course_payments_paid", "status <> 'PAID' OR paid_at IS NOT NULL");
                    table.CheckConstraint("ck_course_payments_provider", "provider IN ('PAYOS','NONE')");
                    table.CheckConstraint("ck_course_payments_status", "status IN ('PENDING','PAID','CANCELLED','EXPIRED','FAILED')");
                    table.ForeignKey(
                        name: "fk_course_payments_organizations_organization_id",
                        column: x => x.organization_id,
                        principalTable: "organizations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_course_payments_users_created_by_user_id",
                        column: x => x.created_by_user_id,
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_course_orders_payment_id",
                table: "course_orders",
                column: "payment_id");

            migrationBuilder.CreateIndex(
                name: "ix_course_payments_created_by_user_id",
                table: "course_payments",
                column: "created_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_course_payments_org_created",
                table: "course_payments",
                columns: new[] { "organization_id", "created_at" },
                descending: new[] { false, true });

            migrationBuilder.CreateIndex(
                name: "ix_course_payments_status_created",
                table: "course_payments",
                columns: new[] { "status", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ux_course_payments_order_code",
                table: "course_payments",
                column: "order_code",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "fk_course_orders_course_payments_payment_id",
                table: "course_orders",
                column: "payment_id",
                principalTable: "course_payments",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_course_orders_course_payments_payment_id",
                table: "course_orders");

            migrationBuilder.DropTable(
                name: "course_payments");

            migrationBuilder.DropIndex(
                name: "ix_course_orders_payment_id",
                table: "course_orders");

            migrationBuilder.DropColumn(
                name: "payment_id",
                table: "course_orders");
        }
    }
}
