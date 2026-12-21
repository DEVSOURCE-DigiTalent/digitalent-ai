using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.Persistence;

/// <summary>
/// Giữ chỉ mục của migration AddPerformanceIndexes (số đo: docs/performance/query-plans-2026-12.md).
/// Chạy trên PostgreSQL thật; InMemory không có chỉ mục để kiểm.
/// </summary>
[Collection("PostgresIntegration")]
public class PerformanceIndexesTests
{
    private const string OrganizationTimeIndex = "ix_audit_logs_organization_created_desc";

    [Fact]
    [Trait("Category", "Integration")]
    public async Task AuditLogs_HaveTheOrganizationTimeIndex_InPlaceOfTheOneColumnForeignKeyIndex()
    {
        using var context = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(context);

        var definitions = await context.Database.SqlQueryRaw<string>(
            "SELECT indexdef AS \"Value\" FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'audit_logs'").ToListAsync();

        definitions.Should().Contain(d => d.Contains($"INDEX {OrganizationTimeIndex} ") && d.Contains("(organization_id, created_at DESC)"));
        definitions.Should().NotContain(d => d.Contains("INDEX ix_audit_logs_organization_id "),
            "the composite index starts with the same column, so the single-column foreign key index is redundant and costs every insert");
        definitions.Should().Contain(d => d.Contains("INDEX ix_audit_logs_entity_created_desc "),
            "the user history lookup (entity type and id) still needs its own index");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task OrganizationAuditList_CanBeServedFromTheIndexWithoutASort()
    {
        using var context = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(context);

        var connection = context.Database.GetDbConnection();
        await connection.OpenAsync();
        try
        {
            await ExecuteAsync(connection, "SET enable_seqscan = off");
            var plan = await ExplainAsync(connection,
                "EXPLAIN SELECT id FROM audit_logs WHERE organization_id = '00000000-0000-0000-0000-000000000001' ORDER BY created_at DESC LIMIT 20");

            plan.Should().Contain(OrganizationTimeIndex);
            plan.Should().NotContain("Sort", "the index already returns the rows newest first");
        }
        finally
        {
            await ExecuteAsync(connection, "RESET enable_seqscan");
            await connection.CloseAsync();
        }
    }

    private static async Task ExecuteAsync(System.Data.Common.DbConnection connection, string sql)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        await command.ExecuteNonQueryAsync();
    }

    private static async Task<string> ExplainAsync(System.Data.Common.DbConnection connection, string sql)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        await using var reader = await command.ExecuteReaderAsync();
        var lines = new List<string>();
        while (await reader.ReadAsync())
        {
            lines.Add(reader.GetString(0));
        }

        return string.Join('\n', lines);
    }
}
