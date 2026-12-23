using DigiTalent.Application.Common.Events;
using DigiTalent.Application.Common.Realtime;
using DigiTalent.Domain.Common;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Events;
using DigiTalent.Infrastructure.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;
using OrganizationEntity = DigiTalent.Domain.Entities.Organization;

namespace DigiTalent.Tests.Realtime;

/// <summary>AppDbContext báo những dòng đã lưu, chỉ sau khi lưu thành công.</summary>
public class DataChangePublishingTests
{
    private sealed class RecordingSink : IDataChangeSink
    {
        public List<IReadOnlyCollection<DataChange>> Batches { get; } = new();

        public void Publish(IReadOnlyCollection<DataChange> changes) => Batches.Add(changes);
    }

    private sealed record Boom : IDomainEvent
    {
        public DateTimeOffset OccurredAt { get; } = DateTimeOffset.UtcNow;
    }

    private sealed class FailingDispatcher : IDomainEventDispatcher
    {
        public Task DispatchAsync(IReadOnlyList<IDomainEvent> events, CancellationToken cancellationToken)
            => throw new InvalidOperationException("handler failed");
    }

    private static AppDbContext Build(RecordingSink sink)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options;

        return new AppDbContext(options, new FailingDispatcher(),
            new AfterCommitQueue(NullLogger<AfterCommitQueue>.Instance), sink);
    }

    [Fact]
    public async Task Added_and_changed_rows_are_published_with_their_organization()
    {
        var sink = new RecordingSink();
        await using var context = Build(sink);
        var organization = new OrganizationEntity { Code = "A", Name = "A" };
        context.Organizations.Add(organization);
        await context.SaveChangesAsync();
        var recipient = Guid.NewGuid();

        context.Departments.Add(new Department { OrganizationId = organization.Id, Code = "D", Name = "D" });
        context.Notifications.Add(new Notification { RecipientUserId = recipient, Type = "INFO", Title = "t", Message = "m" });
        await context.SaveChangesAsync();

        sink.Batches[0].Should().ContainSingle()
            .Which.Should().Be(new DataChange(typeof(OrganizationEntity), organization.Id, null));
        sink.Batches[1].Should().BeEquivalentTo(new[]
        {
            new DataChange(typeof(Department), organization.Id, null),
            new DataChange(typeof(Notification), null, recipient),
        });
    }

    [Fact]
    public async Task Saving_nothing_publishes_nothing()
    {
        var sink = new RecordingSink();
        await using var context = Build(sink);

        await context.SaveChangesAsync();

        sink.Batches.Should().BeEmpty();
    }

    [Fact]
    public async Task A_save_that_fails_publishes_nothing()
    {
        var sink = new RecordingSink();
        await using var context = Build(sink);
        context.Organizations.Add(new OrganizationEntity { Code = "B", Name = "B" });
        context.AddDomainEvent(new Boom());

        var save = () => context.SaveChangesAsync();

        await save.Should().ThrowAsync<InvalidOperationException>();
        sink.Batches.Should().BeEmpty();
    }
}
