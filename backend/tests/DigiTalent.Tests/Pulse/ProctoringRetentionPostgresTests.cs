using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Tests.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Npgsql;
using Xunit;

namespace DigiTalent.Tests.Pulse;

/// <summary>InMemory cannot prove the SQL: these run the retention rules (<see cref="ProctoringRetention"/>) and the v3.17 constraint on real PostgreSQL (rolled back).</summary>
[Collection("PostgresIntegration")]
[Trait("Category", "Integration")]
public class ProctoringRetentionPostgresTests
{
    private static async Task<(AppDbContext Db, Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction Tx)> OpenAsync()
    {
        var db = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(db);
        var tx = await db.Database.BeginTransactionAsync();
        // Rows are made up here without their parents: switch the foreign-key triggers off for this transaction only.
        await db.Database.ExecuteSqlRawAsync("SET LOCAL session_replication_role = 'replica'");
        return (db, tx);
    }

    private static ProctoringSession Session(DateTimeOffset? endedAt, string status = "SUBMITTED") => new()
    {
        EmployeeId = Guid.NewGuid(), CourseId = Guid.NewGuid(), Kind = Statuses.ProctoringKind.Final, Status = status,
        StartedAt = (endedAt ?? DateTimeOffset.UtcNow).AddMinutes(-30), EndedAt = endedAt,
    };

    private static ProctoringRecording Recording(Guid sessionId, string path) => new()
    {
        SessionId = sessionId, Track = Statuses.ProctoringTrack.Screen, SegmentNo = 1, ContentType = "video/webm", StoragePath = path, SizeBytes = 3, ChunkCount = 1,
    };

    [Fact]
    public async Task Purge_OnPostgres_DeletesOnlyDecidedOrAbandonedExpiredSessions()
    {
        var (db, tx) = await OpenAsync();
        await using var _ = db;
        await using var __ = tx;
        var now = DateTimeOffset.UtcNow;
        var expired = Session(now.AddDays(-120));
        var recent = Session(now.AddDays(-10));
        var waiting = Session(now.AddDays(-120));
        var graded = Session(now.AddDays(-120));
        var open = Session(null, Statuses.ProctoringSession.Recording);
        db.ProctoringSessions.AddRange(expired, recent, waiting, graded, open);
        db.ProctoringRecordings.AddRange(
            Recording(expired.Id, "p/expired"), Recording(recent.Id, "p/recent"), Recording(waiting.Id, "p/waiting"),
            Recording(graded.Id, "p/graded"), Recording(open.Id, "p/open"));
        var evidence = new string('x', 40);
        var waitingEnrollment = new Enrollment { EmployeeId = Guid.NewGuid(), CourseId = Guid.NewGuid(), Status = Statuses.Enrollment.ReadyForAssessment };
        var gradedEnrollment = new Enrollment { EmployeeId = Guid.NewGuid(), CourseId = Guid.NewGuid(), Status = Statuses.Enrollment.Completed };
        db.Enrollments.AddRange(waitingEnrollment, gradedEnrollment);
        db.CourseFinalSubmissions.Add(new CourseFinalSubmission
        {
            EnrollmentId = waitingEnrollment.Id, ProctoringSessionId = waiting.Id, AttemptNo = 1, EvidenceText = evidence, SubmittedAt = now.AddDays(-120),
        });
        db.CourseFinalSubmissions.Add(new CourseFinalSubmission
        {
            EnrollmentId = gradedEnrollment.Id, ProctoringSessionId = graded.Id, AttemptNo = 1, EvidenceText = evidence, SubmittedAt = now.AddDays(-120),
            Decision = "PASSED", DecisionReason = "Đủ điều kiện đạt.", ReviewedByUserId = Guid.NewGuid(), ReviewedAt = now.AddDays(-119),
        });
        await db.SaveChangesAsync();
        var storage = new Mock<IFileStorageService>();
        storage.Setup(s => s.DeleteAsync(It.IsAny<string>(), It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var removed = await ProctoringRetention.PurgeExpiredAsync(db, storage.Object, now, null, CancellationToken.None);

        removed.Should().Be(2);

        db.ChangeTracker.Clear();
        var purgedPaths = new[] { "p/expired", "p/graded" };
        foreach (var path in purgedPaths) storage.Verify(s => s.DeleteAsync(path, It.IsAny<CancellationToken>()), Times.Once);
        foreach (var path in new[] { "p/recent", "p/waiting", "p/open" }) storage.Verify(s => s.DeleteAsync(path, It.IsAny<CancellationToken>()), Times.Never);
        var ids = new[] { expired.Id, recent.Id, waiting.Id, graded.Id, open.Id };
        var rows = await db.ProctoringRecordings.AsNoTracking().Where(r => ids.Contains(r.SessionId)).ToListAsync();
        rows.Where(r => r.PurgedAt != null).Select(r => r.SessionId).Should().BeEquivalentTo(new[] { expired.Id, graded.Id });
        rows.Where(r => r.PurgedAt != null).Should().OnlyContain(r => r.StoragePath == null);
        await tx.RollbackAsync();
    }

    [Fact]
    public async Task ConsentTime_WithoutVersion_ViolatesTheCheckConstraint()
    {
        var (db, tx) = await OpenAsync();
        await using var _ = db;
        await using var __ = tx;
        var session = Session(DateTimeOffset.UtcNow);
        session.ConsentAt = DateTimeOffset.UtcNow;

        db.ProctoringSessions.Add(session);
        var save = () => db.SaveChangesAsync();

        var thrown = (await save.Should().ThrowAsync<DbUpdateException>()).Which;
        thrown.InnerException.Should().BeOfType<PostgresException>().Which.SqlState.Should().Be("23514");
        await tx.RollbackAsync();
    }
}
