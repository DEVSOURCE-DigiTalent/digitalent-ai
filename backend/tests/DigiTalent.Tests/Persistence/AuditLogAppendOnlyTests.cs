using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace DigiTalent.Tests.Persistence;

/// <summary>
/// The audit trail only grows: the database refuses UPDATE, DELETE and TRUNCATE on audit_logs, so a bug in the API or a
/// stray script cannot rewrite history. The one way through is the transaction-local setting the demo reset sets
/// (<c>digitalent.audit_maintenance</c>). Runs on PostgreSQL; InMemory has no triggers.
/// </summary>
[Collection("PostgresIntegration")]
public class AuditLogAppendOnlyTests
{
    private const string Maintenance = "SELECT set_config('digitalent.audit_maintenance', 'on', true)";

    [Fact]
    [Trait("Category", "Integration")]
    public async Task Insert_StillWorks_AndTheRowCannotBeUpdated()
    {
        await using var connection = await OpenMigratedAsync();
        var id = await InsertAsync(connection);

        var update = async () => await ExecuteAsync(connection, "UPDATE audit_logs SET action = 'TAMPERED' WHERE id = @id", ("id", id));

        (await update.Should().ThrowAsync<PostgresException>()).Which.MessageText.Should().Contain("append-only");
        (await ScalarAsync(connection, "SELECT action FROM audit_logs WHERE id = @id", ("id", id))).Should().Be("TEST_APPEND_ONLY");
        await CleanUpAsync(connection, id);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task Delete_IsRefused_AndTheRowStays()
    {
        await using var connection = await OpenMigratedAsync();
        var id = await InsertAsync(connection);

        var delete = async () => await ExecuteAsync(connection, "DELETE FROM audit_logs WHERE id = @id", ("id", id));

        (await delete.Should().ThrowAsync<PostgresException>()).Which.MessageText.Should().Contain("append-only");
        (await ScalarAsync(connection, "SELECT count(*) FROM audit_logs WHERE id = @id", ("id", id))).Should().Be(1L);
        await CleanUpAsync(connection, id);
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task Truncate_IsRefused()
    {
        await using var connection = await OpenMigratedAsync();

        var truncate = async () => await ExecuteAsync(connection, "TRUNCATE audit_logs");

        (await truncate.Should().ThrowAsync<PostgresException>()).Which.MessageText.Should().Contain("append-only");
    }

    [Fact]
    [Trait("Category", "Integration")]
    public async Task MaintenanceSetting_AllowsDelete_OnlyInsideItsOwnTransaction()
    {
        await using var connection = await OpenMigratedAsync();
        var id = await InsertAsync(connection);

        await using (var transaction = await connection.BeginTransactionAsync())
        {
            await ExecuteAsync(connection, Maintenance, transaction: transaction);
            await ExecuteAsync(connection, "DELETE FROM audit_logs WHERE id = @id", transaction, ("id", id));
            await transaction.CommitAsync();
        }

        (await ScalarAsync(connection, "SELECT count(*) FROM audit_logs WHERE id = @id", ("id", id))).Should().Be(0L);

        var id2 = await InsertAsync(connection);
        var again = async () => await ExecuteAsync(connection, "DELETE FROM audit_logs WHERE id = @id", ("id", id2));
        await again.Should().ThrowAsync<PostgresException>("the setting ended with the first transaction");
        await CleanUpAsync(connection, id2);
    }

    private static async Task<NpgsqlConnection> OpenMigratedAsync()
    {
        using (var context = PostgresTestDatabase.CreateContext())
        {
            await PostgresTestDatabase.MigrateAsync(context);
        }

        var connection = new NpgsqlConnection(PostgresTestDatabase.ConnectionString());
        await connection.OpenAsync();
        return connection;
    }

    private static async Task<Guid> InsertAsync(NpgsqlConnection connection)
    {
        var id = Guid.NewGuid();
        await ExecuteAsync(connection,
            "INSERT INTO audit_logs (id, action, entity_type, created_at, updated_at) VALUES (@id, 'TEST_APPEND_ONLY', 'TEST', now(), now())",
            ("id", id));
        return id;
    }

    /// <summary>Test rows go through the same door the demo reset uses.</summary>
    private static async Task CleanUpAsync(NpgsqlConnection connection, Guid id)
    {
        await using var transaction = await connection.BeginTransactionAsync();
        await ExecuteAsync(connection, Maintenance, transaction: transaction);
        await ExecuteAsync(connection, "DELETE FROM audit_logs WHERE id = @id", transaction, ("id", id));
        await transaction.CommitAsync();
    }

    private static Task ExecuteAsync(NpgsqlConnection connection, string sql, params (string Name, object Value)[] parameters) =>
        ExecuteAsync(connection, sql, null, parameters);

    private static async Task ExecuteAsync(NpgsqlConnection connection, string sql, NpgsqlTransaction? transaction, params (string Name, object Value)[] parameters)
    {
        await using var command = new NpgsqlCommand(sql, connection, transaction);
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, value);
        }

        await command.ExecuteNonQueryAsync();
    }

    private static async Task<object?> ScalarAsync(NpgsqlConnection connection, string sql, params (string Name, object Value)[] parameters)
    {
        await using var command = new NpgsqlCommand(sql, connection);
        foreach (var (name, value) in parameters)
        {
            command.Parameters.AddWithValue(name, value);
        }

        return await command.ExecuteScalarAsync();
    }
}
