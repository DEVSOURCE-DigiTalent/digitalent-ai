using DigiTalent.Application;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Pulse;

/// <summary>
/// IT-20: exam recordings are deleted 90 days after the decision (the survey report for a trial assessment, the end of
/// the exam when nothing will be decided). The file goes, the segment row stays without a path, results and logs stay.
/// </summary>
[Trait("Category", "Unit")]
[Trait("Case", "IT-20")]
public class ProctoringRecordingRetentionTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 9, 2, 0, 0, TimeSpan.Zero);

    [Fact]
    public void AddInfrastructure_HostedServices_IncludeTheRecordingRetentionJob()
    {
        // Arrange
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:DefaultConnection"] = "Host=unused;Database=unused_test" })
            .Build();
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddApplication();

        // Act
        services.AddInfrastructure(configuration);

        // Assert
        services.Where(d => d.ServiceType == typeof(IHostedService))
            .Select(d => d.ImplementationType?.Name ?? string.Empty)
            .Should().Contain(name => name.Contains("Recording") && name.Contains("Retention"));
    }

    [Theory]
    [InlineData(91, true)]
    [InlineData(89, false)]
    public async Task DecidedFinal_FileDeletedOnlyAfter90Days(int daysSinceDecision, bool deleted)
    {
        // Arrange
        await using var db = Database();
        var session = Session(db, endedDaysAgo: daysSinceDecision + 2);
        var enrollment = Enrollment(db, Statuses.Enrollment.Completed);
        db.CourseFinalSubmissions.Add(new CourseFinalSubmission
        {
            EnrollmentId = enrollment.Id, ProctoringSessionId = session.Id, AttemptNo = 1, SubmittedAt = Now.AddDays(-daysSinceDecision - 2),
            Decision = "PASSED", ReviewedAt = Now.AddDays(-daysSinceDecision),
        });
        var recording = Recording(db, session.Id);
        await db.SaveChangesAsync();
        var storage = new Mock<IFileStorageService>();
        storage.Setup(s => s.DeleteAsync(It.IsAny<string>(), It.IsAny<CancellationToken>())).ReturnsAsync(true);

        // Act
        var removed = await ProctoringRetention.PurgeExpiredAsync(db, storage.Object, Now);

        // Assert
        removed.Should().Be(deleted ? 1 : 0);
        (await db.ProctoringRecordings.SingleAsync(r => r.Id == recording.Id)).StoragePath.Should().Be(deleted ? null : "recordings/a.webm");
        storage.Verify(s => s.DeleteAsync("recordings/a.webm", It.IsAny<CancellationToken>()), deleted ? Times.Once() : Times.Never());
        db.ProctoringSessions.Should().ContainSingle("the session, its log and the result stay");
    }

    [Fact]
    public async Task FinalWaitingForItsReviewer_KeptHowEverOld()
    {
        // Arrange
        await using var db = Database();
        var session = Session(db, endedDaysAgo: 200);
        var enrollment = Enrollment(db, Statuses.Enrollment.ReadyForAssessment);
        db.CourseFinalSubmissions.Add(new CourseFinalSubmission
        {
            EnrollmentId = enrollment.Id, ProctoringSessionId = session.Id, AttemptNo = 1, SubmittedAt = Now.AddDays(-200),
        });
        Recording(db, session.Id);
        await db.SaveChangesAsync();

        // Act
        var removed = await ProctoringRetention.PurgeExpiredAsync(db, Mock.Of<IFileStorageService>(), Now);

        // Assert
        removed.Should().Be(0);
    }

    [Fact]
    public async Task TrialAssessment_DeletedOnly90DaysAfterTheReport()
    {
        // Arrange
        await using var db = Database();
        var published = Session(db, endedDaysAgo: 120);
        var waiting = Session(db, endedDaysAgo: 120);
        var publishedOrg = Guid.NewGuid();
        var waitingOrg = Guid.NewGuid();
        db.TrialWorkspaces.Add(new TrialWorkspace { OrganizationId = publishedOrg, ReportPublishedAt = Now.AddDays(-95) });
        db.TrialWorkspaces.Add(new TrialWorkspace { OrganizationId = waitingOrg, ReportPublishedAt = null });
        db.TrialAssessments.Add(new TrialAssessment { OrganizationId = publishedOrg, EmployeeId = Guid.NewGuid(), ProctoringSessionId = published.Id });
        db.TrialAssessments.Add(new TrialAssessment { OrganizationId = waitingOrg, EmployeeId = Guid.NewGuid(), ProctoringSessionId = waiting.Id });
        Recording(db, published.Id, "recordings/published.webm");
        Recording(db, waiting.Id, "recordings/waiting.webm");
        await db.SaveChangesAsync();

        // Act
        var removed = await ProctoringRetention.PurgeExpiredAsync(db, Mock.Of<IFileStorageService>(), Now);

        // Assert
        removed.Should().Be(1);
        (await db.ProctoringRecordings.SingleAsync(r => r.SessionId == published.Id)).StoragePath.Should().BeNull();
        (await db.ProctoringRecordings.SingleAsync(r => r.SessionId == waiting.Id)).StoragePath.Should().Be("recordings/waiting.webm");
    }

    [Fact]
    public async Task AbandonedSession_Deleted90DaysAfterItEnded()
    {
        // Arrange
        await using var db = Database();
        var session = Session(db, endedDaysAgo: 91, status: Statuses.ProctoringSession.Abandoned);
        Recording(db, session.Id);
        await db.SaveChangesAsync();

        // Act
        var removed = await ProctoringRetention.PurgeExpiredAsync(db, Mock.Of<IFileStorageService>(), Now);

        // Assert
        removed.Should().Be(1);
    }

    [Fact]
    public async Task FileThatCannotBeDeleted_KeepsItsPathForTheNextRun()
    {
        // Arrange
        await using var db = Database();
        var session = Session(db, endedDaysAgo: 100, status: Statuses.ProctoringSession.Abandoned);
        var recording = Recording(db, session.Id);
        await db.SaveChangesAsync();
        var storage = new Mock<IFileStorageService>();
        storage.Setup(s => s.DeleteAsync(It.IsAny<string>(), It.IsAny<CancellationToken>())).ThrowsAsync(new IOException("locked"));

        // Act
        var removed = await ProctoringRetention.PurgeExpiredAsync(db, storage.Object, Now);

        // Assert
        removed.Should().Be(0);
        (await db.ProctoringRecordings.SingleAsync(r => r.Id == recording.Id)).StoragePath.Should().Be("recordings/a.webm");
    }

    [Fact]
    public void DeleteFrom_RunningExam_IsNeverDeleted()
    {
        ProctoringRetention.DeleteFrom(new ProctoringRetention.SessionFacts(
            Statuses.ProctoringSession.Recording, null, LinkedToExam: false, DecidedAt: null, NeverDecided: false))
            .Should().BeNull();
    }

    private static ProctoringSession Session(AppDbContext db, int endedDaysAgo, string? status = null)
    {
        var session = new ProctoringSession
        {
            EmployeeId = Guid.NewGuid(),
            CourseId = Guid.NewGuid(),
            Kind = "FINAL",
            Status = status ?? Statuses.ProctoringSession.Submitted,
            StartedAt = Now.AddDays(-endedDaysAgo).AddHours(-1),
            EndedAt = Now.AddDays(-endedDaysAgo),
        };
        db.ProctoringSessions.Add(session);
        return session;
    }

    private static Enrollment Enrollment(AppDbContext db, string status)
    {
        var enrollment = new Enrollment { EmployeeId = Guid.NewGuid(), CourseId = Guid.NewGuid(), Status = status };
        db.Enrollments.Add(enrollment);
        return enrollment;
    }

    private static ProctoringRecording Recording(AppDbContext db, Guid sessionId, string path = "recordings/a.webm")
    {
        var recording = new ProctoringRecording
        {
            SessionId = sessionId, Track = Statuses.ProctoringTrack.Screen, SegmentNo = 1, ContentType = "video/webm",
            StoragePath = path, ChunkCount = 3, SizeBytes = 1024,
        };
        db.ProctoringRecordings.Add(recording);
        return recording;
    }

    private static AppDbContext Database() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
}
