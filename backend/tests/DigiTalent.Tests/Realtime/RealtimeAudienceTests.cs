using DigiTalent.Application.Common.Realtime;
using DigiTalent.Domain.Entities;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Realtime;

/// <summary>Ai nhận tín hiệu "dữ liệu đã đổi" (spec docs/specs/2026-12-22-realtime-data-sync.md).</summary>
public class RealtimeAudienceTests
{
    private static readonly Guid Org = Guid.NewGuid();
    private static readonly Guid OtherOrg = Guid.NewGuid();
    private static readonly Guid Actor = Guid.NewGuid();

    private static readonly RealtimeActor Staff = new(Actor, Org, IsPlatformStaff: false);
    private static readonly RealtimeActor PlatformAdmin = new(Actor, null, IsPlatformStaff: true);
    private static readonly RealtimeActor Personal = new(Actor, null, IsPlatformStaff: false);
    private static readonly RealtimeActor Background = new(null, null, IsPlatformStaff: false);

    private static IReadOnlyDictionary<string, bool> For(RealtimeActor actor, params DataChange[] changes)
        => RealtimeAudience.For(changes, actor);

    [Fact]
    public void Row_of_an_organization_reaches_that_organization_platform_staff_and_the_actor()
    {
        var audience = For(Staff, new DataChange(typeof(Enrollment), OtherOrg, null));

        audience.Keys.Should().BeEquivalentTo(
            RealtimeGroups.Organization(OtherOrg), RealtimeGroups.Platform, RealtimeGroups.User(Actor));
    }

    [Fact]
    public void Notification_reaches_only_its_recipient_and_the_actor()
    {
        var recipient = Guid.NewGuid();

        var audience = For(Staff, new DataChange(typeof(Notification), null, recipient));

        audience.Keys.Should().BeEquivalentTo(RealtimeGroups.User(recipient), RealtimeGroups.User(Actor));
    }

    [Fact]
    public void Catalog_draft_stays_with_platform_staff()
    {
        var audience = For(PlatformAdmin, new DataChange(typeof(PlatformCourseModule), null, null));

        audience.Keys.Should().BeEquivalentTo(RealtimeGroups.Platform, RealtimeGroups.User(Actor));
    }

    [Fact]
    public void News_and_course_prices_reach_everyone()
    {
        For(Background, new DataChange(typeof(NewsArticle), null, null)).Keys.Should().Contain(RealtimeGroups.Everyone);
        For(PlatformAdmin, new DataChange(typeof(PlatformCourse), null, null)).Keys.Should().Contain(RealtimeGroups.Everyone);
    }

    [Fact]
    public void Child_row_without_organization_uses_the_actors_organization()
    {
        var audience = For(Staff, new DataChange(typeof(LessonProgress), null, null));

        audience.Keys.Should().Contain(RealtimeGroups.Organization(Org)).And.NotContain(RealtimeGroups.Everyone);
    }

    [Fact]
    public void Child_row_written_by_platform_staff_or_a_job_reaches_everyone()
    {
        For(PlatformAdmin, new DataChange(typeof(LessonProgress), null, null)).Keys.Should().Contain(RealtimeGroups.Everyone);
        For(Background, new DataChange(typeof(LessonProgress), null, null)).Keys.Should().Contain(RealtimeGroups.Everyone);
    }

    [Fact]
    public void Personal_user_without_organization_only_tells_themselves()
    {
        var audience = For(Personal, new DataChange(typeof(LessonProgress), null, null));

        audience.Keys.Should().BeEquivalentTo(RealtimeGroups.User(Actor), RealtimeGroups.Platform);
    }

    [Fact]
    public void Private_bookkeeping_rows_signal_nobody()
    {
        var audience = For(Staff,
            new DataChange(typeof(RefreshToken), null, null),
            new DataChange(typeof(AuditLog), Org, null),
            new DataChange(typeof(ProctoringEvent), null, null),
            new DataChange(typeof(ProctoringRecording), null, null));

        audience.Should().BeEmpty();
    }

    [Fact]
    public void Identity_changes_ask_clients_to_reread_their_session()
    {
        For(Staff, new DataChange(typeof(CourseOrder), Org, null))[RealtimeGroups.Organization(Org)].Should().BeTrue();
        For(Staff, new DataChange(typeof(Enrollment), Org, null))[RealtimeGroups.Organization(Org)].Should().BeFalse();
    }
}
