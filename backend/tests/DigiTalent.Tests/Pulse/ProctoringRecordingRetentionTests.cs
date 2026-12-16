using DigiTalent.Application;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure;
using DigiTalent.Infrastructure.Proctoring;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Pulse;

/// <summary>
/// IT-20 / canonical v3.17: exam recordings (the files) are deleted once the session ended more than
/// <c>Proctoring:RetentionDays</c> ago and the exam was graded; rows stay as a trail, events and behaviour reports are kept.
/// </summary>
[Trait("Category", "Unit")]
[Trait("Case", "IT-20")]
public class ProctoringRecordingRetentionTests
{
    private const int Days = 90;

    [Fact]
    public void AddInfrastructure_HostedServices_IncludeTheRecordingRetentionJob()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ConnectionStrings:DefaultConnection"] = "Host=unused;Database=unused_test" })
            .Build();
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddApplication();

        services.AddInfrastructure(configuration);

        services.Where(d => d.ServiceType == typeof(IHostedService))
            .Select(d => d.ImplementationType?.Name ?? string.Empty)
            .Should().Contain(name => name.Contains("Recording") && name.Contains("Retention"));
        services.Should().Contain(d => d.ServiceType == typeof(IProctoringRetentionService));
    }

    [Fact]
    public async Task Purge_RemovesFilesOlderThanRetention_KeepsRecentOnesEventsAndReports()
    {
        using var world = await PulseTestWorld.CreateAsync();
        var now = world.Clock.Now;
        var old = await AddSessionAsync(world, now.AddDays(-Days - 1));
        var recent = await AddSessionAsync(world, now.AddDays(-Days + 1));
        world.Context.ProctoringBehaviorReports.Add(new ProctoringBehaviorReport
        {
            OrganizationId = Guid.NewGuid(), SessionId = old.SessionId, EmployeeId = Guid.NewGuid(), Status = "READY", RiskLevel = "LOW",
        });
        await world.Context.SaveChangesAsync();

        var purged = await Service(world).PurgeAsync(now, CancellationToken.None);

        purged.Should().Be(2, "one session has a screen and a camera recording");
        world.Context.ChangeTracker.Clear();
        var oldRows = await world.Context.ProctoringRecordings.AsNoTracking().Where(r => r.SessionId == old.SessionId).ToListAsync();
        oldRows.Should().OnlyContain(r => r.PurgedAt == now && r.StoragePath == null);
        old.Paths.Should().OnlyContain(p => !world.Storage.Files.ContainsKey(p));
        var recentRows = await world.Context.ProctoringRecordings.AsNoTracking().Where(r => r.SessionId == recent.SessionId).ToListAsync();
        recentRows.Should().OnlyContain(r => r.PurgedAt == null && r.StoragePath != null);
        recent.Paths.Should().OnlyContain(p => world.Storage.Files.ContainsKey(p));
        (await world.Context.ProctoringEvents.CountAsync(e => e.SessionId == old.SessionId)).Should().Be(1, "the event log is kept");
        (await world.Context.ProctoringBehaviorReports.CountAsync(r => r.SessionId == old.SessionId)).Should().Be(1, "the behaviour report is kept");
    }

    [Fact]
    public async Task Purge_SkipsOpenSessions_AndExamsStillWaitingForAGrade()
    {
        using var world = await PulseTestWorld.CreateAsync();
        var now = world.Clock.Now;
        var longAgo = now.AddDays(-Days - 30);
        var open = await AddSessionAsync(world, endedAt: null, status: Statuses.ProctoringSession.Recording);
        var waitingFinal = await AddSessionAsync(world, longAgo);
        world.Context.CourseFinalSubmissions.Add(new CourseFinalSubmission { EnrollmentId = Guid.NewGuid(), ProctoringSessionId = waitingFinal.SessionId, Decision = null });
        var waitingTrial = await AddSessionAsync(world, longAgo);
        world.Context.TrialAssessments.Add(new TrialAssessment { OrganizationId = Guid.NewGuid(), EmployeeId = Guid.NewGuid(), ProctoringSessionId = waitingTrial.SessionId, ReviewedAt = null });
        var gradedFinal = await AddSessionAsync(world, longAgo);
        world.Context.CourseFinalSubmissions.Add(new CourseFinalSubmission { EnrollmentId = Guid.NewGuid(), ProctoringSessionId = gradedFinal.SessionId, Decision = "PASSED" });
        await world.Context.SaveChangesAsync();

        var purged = await Service(world).PurgeAsync(now, CancellationToken.None);

        purged.Should().Be(2, "only the graded final loses its files");
        (await world.Context.ProctoringRecordings.Where(r => r.SessionId == gradedFinal.SessionId).AllAsync(r => r.PurgedAt != null)).Should().BeTrue();
        foreach (var kept in new[] { open, waitingFinal, waitingTrial })
        {
            kept.Paths.Should().OnlyContain(p => world.Storage.Files.ContainsKey(p));
        }
    }

    [Fact]
    public async Task Purge_RunTwice_SecondRunDoesNothing()
    {
        using var world = await PulseTestWorld.CreateAsync();
        await AddSessionAsync(world, world.Clock.Now.AddDays(-Days - 5));
        var service = Service(world);

        (await service.PurgeAsync(world.Clock.Now, CancellationToken.None)).Should().Be(2);
        (await service.PurgeAsync(world.Clock.Now, CancellationToken.None)).Should().Be(0);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-5)]
    public async Task Purge_WithNonPositiveRetention_DeletesNothing(int retentionDays)
    {
        using var world = await PulseTestWorld.CreateAsync();
        var session = await AddSessionAsync(world, world.Clock.Now.AddDays(-400));

        var purged = await Service(world, retentionDays).PurgeAsync(world.Clock.Now, CancellationToken.None);

        purged.Should().Be(0, "a wrong setting must never wipe every recording");
        session.Paths.Should().OnlyContain(p => world.Storage.Files.ContainsKey(p));
    }

    [Fact]
    public async Task Purge_WhenOneFileCannotBeDeleted_KeepsItsRowForTheNextRun()
    {
        using var world = await PulseTestWorld.CreateAsync();
        var session = await AddSessionAsync(world, world.Clock.Now.AddDays(-Days - 2));
        var failing = session.Paths[0];
        var storage = new Mock<IFileStorageService>();
        storage.Setup(s => s.DeleteAsync(failing, It.IsAny<CancellationToken>())).ThrowsAsync(new IOException("locked"));
        storage.Setup(s => s.DeleteAsync(It.Is<string>(p => p != failing), It.IsAny<CancellationToken>())).ReturnsAsync(true);

        var purged = await Service(world, storage: storage.Object).PurgeAsync(world.Clock.Now, CancellationToken.None);

        purged.Should().Be(1);
        world.Context.ChangeTracker.Clear();
        var rows = await world.Context.ProctoringRecordings.AsNoTracking().Where(r => r.SessionId == session.SessionId).ToListAsync();
        rows.Single(r => r.PurgedAt == null).Should().Match<ProctoringRecording>(r => r.StoragePath == failing);
    }

    [Fact]
    public async Task Purge_WritesOneAuditEntryPerRun_OnlyWhenSomethingWasDeleted()
    {
        using var world = await PulseTestWorld.CreateAsync();
        var audit = new Mock<IAuditService>();
        var service = Service(world, audit: audit.Object);

        await service.PurgeAsync(world.Clock.Now, CancellationToken.None);
        audit.Verify(a => a.LogAsync(It.IsAny<string>(), It.IsAny<string>(), It.IsAny<Guid?>(), It.IsAny<object?>(), It.IsAny<object?>(), It.IsAny<string?>(), It.IsAny<CancellationToken>()), Times.Never);

        await AddSessionAsync(world, world.Clock.Now.AddDays(-Days - 3));
        await service.PurgeAsync(world.Clock.Now, CancellationToken.None);

        audit.Verify(a => a.LogAsync(ProctoringRetentionService.AuditAction, "ProctoringRecording", null, null, It.IsAny<object?>(), null, It.IsAny<CancellationToken>()), Times.Once);
    }

    private static ProctoringRetentionService Service(PulseTestWorld world, int retentionDays = Days, IFileStorageService? storage = null, IAuditService? audit = null) =>
        new(world.Context, storage ?? world.Storage, audit ?? new Mock<IAuditService>().Object,
            Options.Create(new ProctoringOptions { RetentionDays = retentionDays }), NullLogger<ProctoringRetentionService>.Instance);

    private sealed record SeededSession(Guid SessionId, List<string> Paths);

    private static async Task<SeededSession> AddSessionAsync(PulseTestWorld world, DateTimeOffset? endedAt, string status = "SUBMITTED")
    {
        var session = new ProctoringSession
        {
            EmployeeId = Guid.NewGuid(), CourseId = Guid.NewGuid(), Kind = Statuses.ProctoringKind.Final, Status = status,
            StartedAt = (endedAt ?? world.Clock.Now).AddMinutes(-30), EndedAt = endedAt,
        };
        world.Context.ProctoringSessions.Add(session);
        world.Context.ProctoringEvents.Add(new ProctoringEvent { SessionId = session.Id, Kind = Statuses.ProctoringEvent.Started, OffsetMs = 0, OccurredAt = session.StartedAt });
        var paths = new List<string>();
        short segment = 1;
        foreach (var track in Statuses.ProctoringTrack.All)
        {
            var path = await world.Storage.UploadAsync(new MemoryStream(new byte[] { 1, 2, 3 }), "rec.webm", "video/webm", "proctoring");
            paths.Add(path);
            world.Context.ProctoringRecordings.Add(new ProctoringRecording
            {
                SessionId = session.Id, Track = track, SegmentNo = segment++, ContentType = "video/webm", StoragePath = path, SizeBytes = 3, ChunkCount = 1,
            });
        }

        await world.Context.SaveChangesAsync();
        world.Context.ChangeTracker.Clear();
        return new SeededSession(session.Id, paths);
    }
}
