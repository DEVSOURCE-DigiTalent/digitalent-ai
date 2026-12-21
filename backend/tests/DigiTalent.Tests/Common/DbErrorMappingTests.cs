using System.Text.Json;
using DigiTalent.Api.Middlewares;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Npgsql;
using Xunit;

namespace DigiTalent.Tests.Common;

/// <summary>A constraint the validators missed must come back as a 4xx the client can act on, never a 500 and never the schema.</summary>
public class DbErrorMappingTests
{
    private const string Table = "users_secret_table";
    private const string Column = "full_name_secret_column";
    private const string Constraint = "ck_secret_constraint";

    private static PostgresException Pg(string sqlState) =>
        new("raw db text mentioning " + Table, "ERROR", "ERROR", sqlState,
            detail: $"Failing row contains ({Column}).", schemaName: "public", tableName: Table,
            columnName: Column, constraintName: Constraint);

    private sealed class CapturingLogger : ILogger<ExceptionHandlingMiddleware>
    {
        public readonly List<(LogLevel Level, Exception? Error)> Entries = new();
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            Entries.Add((logLevel, exception));
    }

    private static async Task<(int Status, string Body, CapturingLogger Log)> RunAsync(Exception thrown)
    {
        var logger = new CapturingLogger();
        var middleware = new ExceptionHandlingMiddleware(_ => throw thrown, logger);
        var context = new DefaultHttpContext();
        context.Response.Body = new MemoryStream();

        await middleware.InvokeAsync(context);

        context.Response.Body.Position = 0;
        return (context.Response.StatusCode, await new StreamReader(context.Response.Body).ReadToEndAsync(), logger);
    }

    [Theory]
    [InlineData("22001", 400, "VALUE_TOO_LONG")]
    [InlineData("23503", 409, "REFERENCE_CONFLICT")]
    [InlineData("23514", 400, "INVALID_VALUE")]
    [InlineData("23505", 409, "DUPLICATE_VALUE")]
    public async Task ConstraintError_BecomesA4xxWithACode_AndLeaksNothingOfTheSchema(string sqlState, int status, string code)
    {
        var (actualStatus, body, log) = await RunAsync(new DbUpdateException("save failed", Pg(sqlState)));

        actualStatus.Should().Be(status);
        using var json = JsonDocument.Parse(body);
        json.RootElement.GetProperty("success").GetBoolean().Should().BeFalse();
        json.RootElement.GetProperty("errors")[0].GetProperty("message").GetString().Should().Be(code);
        body.Should().NotContain(Table).And.NotContain(Column).And.NotContain(Constraint).And.NotContain("public");
        log.Entries.Should().ContainSingle(e => e.Level == LogLevel.Warning && e.Error is DbUpdateException,
            "the full exception stays in the server log");
    }

    [Fact]
    public async Task ConstraintError_ThrownByANonTrackedWrite_IsMappedToo()
    {
        // ExecuteUpdate / raw commands surface the PostgresException itself, not a DbUpdateException.
        var (status, body, _) = await RunAsync(Pg("22001"));

        status.Should().Be(400);
        body.Should().Contain("VALUE_TOO_LONG").And.NotContain(Column);
    }

    [Fact]
    public async Task OtherDatabaseErrors_StillAre500_AndAreLoggedAsErrors()
    {
        var (status, body, log) = await RunAsync(new DbUpdateException("save failed", Pg("XX000")));

        status.Should().Be(500);
        body.Should().NotContain(Table);
        log.Entries.Should().Contain(e => e.Level == LogLevel.Error);
    }
}

/// <summary>The hand-built exceptions above only prove the mapping; these prove real PostgreSQL raises what the mapping expects.</summary>
[Collection("PostgresIntegration")]
[Trait("Category", "Integration")]
public class DbErrorMappingPostgresTests
{
    private static async Task<(int Status, string Body)> RunAsync(Func<DigiTalent.Infrastructure.Persistence.AppDbContext, Task> write)
    {
        await using var db = DigiTalent.Tests.Persistence.PostgresTestDatabase.CreateContext();
        await DigiTalent.Tests.Persistence.PostgresTestDatabase.MigrateAsync(db);

        var middleware = new ExceptionHandlingMiddleware(async _ => await write(db),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<ExceptionHandlingMiddleware>.Instance);
        var context = new DefaultHttpContext();
        context.Response.Body = new MemoryStream();
        await middleware.InvokeAsync(context);

        context.Response.Body.Position = 0;
        return (context.Response.StatusCode, await new StreamReader(context.Response.Body).ReadToEndAsync());
    }

    private static DigiTalent.Domain.Entities.User NewUser(string name = "Người dùng", string status = "ACTIVE") => new()
    {
        Email = $"{Guid.NewGuid():N}@dberr.test",
        DisplayName = name,
        PasswordHash = "hash",
        Status = status,
    };

    [Fact]
    public async Task NameLongerThanTheColumn_Is400ValueTooLong_AndNoSchemaInTheBody()
    {
        var (status, body) = await RunAsync(db => { db.Users.Add(NewUser(new string('A', 300))); return db.SaveChangesAsync(); });

        status.Should().Be(400);
        body.Should().Contain("VALUE_TOO_LONG").And.NotContain("display_name").And.NotContain("users");
    }

    [Fact]
    public async Task StatusOutsideTheCheck_Is400InvalidValue()
    {
        var (status, body) = await RunAsync(db => { db.Users.Add(NewUser(status: "WEIRD")); return db.SaveChangesAsync(); });

        status.Should().Be(400);
        body.Should().Contain("INVALID_VALUE").And.NotContain("ck_users_status");
    }

    [Fact]
    public async Task RoleAssignedToAMissingUser_Is409ReferenceConflict()
    {
        var (status, body) = await RunAsync(db =>
        {
            db.UserRoles.Add(new DigiTalent.Domain.Entities.UserRole { UserId = Guid.NewGuid(), RoleId = Guid.NewGuid() });
            return db.SaveChangesAsync();
        });

        status.Should().Be(409);
        body.Should().Contain("REFERENCE_CONFLICT").And.NotContain("user_roles");
    }

    [Fact]
    public async Task SameEmailTwice_Is409DuplicateValue()
    {
        var user = NewUser();
        var (_, _) = await RunAsync(db => { db.Users.Add(user); return db.SaveChangesAsync(); });

        var (status, body) = await RunAsync(db =>
        {
            var copy = NewUser(); copy.Email = user.Email; db.Users.Add(copy); return db.SaveChangesAsync();
        });

        status.Should().Be(409);
        body.Should().Contain("DUPLICATE_VALUE").And.NotContain("ix_users");
    }
}
