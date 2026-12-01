using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Learning.Courses;
using DigiTalent.Application.UseCases.Learning.Courses.PurchaseCourse;
using DigiTalent.Application.UseCases.Organization.Research;
using DigiTalent.Application.UseCases.Platform.Catalog;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Constants.Authorization;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Content;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Pulse;

/// <summary>
/// A course a company buys waits for a review before employees learn it — by R&amp;D when R&amp;D is in charge, else by the owner:
/// the reviewer approves the standard content or applies a company version, or the owner opens it at once; it never opens by
/// itself. employee@ passed M2-F (legacy), so M2-I is the next course of the domain once bought.
/// </summary>
public class ResearchReviewTests
{
    private static readonly IHtmlContentSanitizer Sanitizer = new HtmlContentSanitizer();

    [Fact]
    public async Task A_course_bought_with_RnD_in_charge_waits_until_RnD_approves_it()
    {
        using var company = await CompanyAsync(withResearch: true);
        var learner = await company.World.AsAsync(PulseTestWorld.EmployeeEmail);
        var course = await company.World.CourseAsync(learner, "M2-I");
        course.BlockReason.Should().Be(PulseBlockReason.PreAssessmentRequired, "not bought: the entry test is shown first, as before");

        var bought = await company.BuyAsync(course.CourseId);

        bought.ReviewPendingSince.Should().BeCloseTo(DateTimeOffset.UtcNow, TimeSpan.FromMinutes(1));
        (await company.NotificationsAsync(company.Researcher.Id, ResearchReview.RequestType)).Should().ContainSingle()
            .Which.Title.Should().Contain("cần R&D duyệt");
        (await company.NotificationsAsync(company.Owner.Id, ResearchReview.RequestType)).Should().BeEmpty("R&D decides, the owner only reads");

        var waiting = await company.World.CourseAsync(learner, "M2-I");
        waiting.BlockReason.Should().Be(PulseBlockReason.ResearchReview);
        waiting.SlotStatus.Should().Be(PulseSlotStatus.ResearchReview);
        (await learner.Overview.ExecuteAsync(new GetPulseOverviewUseCaseInput())).NextSteps.Should()
            .NotContain(c => c.Code == "M2-I", "the entry test is not offered while R&D reviews the course");
        waiting.ReviewPendingSince.Should().Be(bought.ReviewPendingSince);
        var start = () => learner.StartSkipTest.ExecuteAsync(new StartPulseSkipTestUseCaseInput { CourseId = course.CourseId });
        (await start.Should().ThrowAsync<BadRequestException>()).Which.Message.Should().Contain("đang duyệt nội dung");
        (await company.Research.ListAsync()).Single(c => c.Code == "M2-I").ReviewPendingSince.Should().Be(bought.ReviewPendingSince);
        (await company.OwnerCoursesAsync()).Single(c => c.Code == "M2-I").ReviewPendingSince.Should().Be(bought.ReviewPendingSince);
        var ceilings = await new DigiTalent.Application.UseCases.Competency.Ceilings.CapabilityCeilingReader(
            company.World.Context, new PulseCatalogReader(company.World.Context)).ReadAsync<DigiTalent.Application.UseCases.Competency.Ceilings.GetCapabilityCeilingsUseCaseOutput>(company.OrganizationId);
        ceilings.Domains.SelectMany(d => d.Courses).Single(c => c.Code == "M2-I").ReviewPendingSince.Should().Be(bought.ReviewPendingSince);

        // The owner only views while R&D is in charge.
        await Assert.ThrowsAsync<ForbiddenException>(() => company.OwnerResearch.ApproveReviewAsync(course.CourseId));

        await company.Research.ApproveReviewAsync(course.CourseId);
        company.World.Context.ChangeTracker.Clear();

        var open = await company.World.CourseAsync(learner, "M2-I");
        open.BlockReason.Should().Be(PulseBlockReason.PreAssessmentRequired, "approved: the employee starts with the entry test");
        open.ReviewPendingSince.Should().BeNull();
        (await company.Research.ListAsync()).Single(c => c.Code == "M2-I").ReviewPendingSince.Should().BeNull();
        var twice = () => company.Research.ApproveReviewAsync(course.CourseId);
        (await twice.Should().ThrowAsync<BadRequestException>()).Which.Message.Should().Contain("không chờ duyệt");
    }

    [Fact]
    public async Task Applying_the_company_version_opens_the_course_with_RnD_content()
    {
        using var company = await CompanyAsync(withResearch: true);
        var learner = await company.World.AsAsync(PulseTestWorld.EmployeeEmail);
        var course = await company.World.CourseAsync(learner, "M2-I");
        await company.BuyAsync(course.CourseId);
        var reader = new PlatformCourseContentReader(company.World.Context, Mock.Of<IPlatformAssetUrlSigner>());

        var editor = await company.Research.GetAuthoringAsync(course.CourseId, reader, Sanitizer);
        var info = new ResearchCourseContent("Trung cấp theo quy trình công ty", "Áp dụng vào báo cáo nội bộ.", "Thực hành trên dữ liệu mẫu.");
        await company.Research.ApplyCompanyVersionAsync(course.CourseId, new ResearchApplyInput(editor.Revision, info), reader, Sanitizer);
        company.World.Context.ChangeTracker.Clear();

        var open = await company.World.CourseAsync(learner, "M2-I");
        open.BlockReason.Should().Be(PulseBlockReason.PreAssessmentRequired);
        open.ReviewPendingSince.Should().BeNull();
        open.Title.Should().Be("Trung cấp theo quy trình công ty");
        (await ResearchReview.PendingAsync(company.World.Context, company.OrganizationId)).Should().BeEmpty();
    }

    [Fact]
    public async Task The_owner_may_open_a_waiting_course_at_once()
    {
        using var company = await CompanyAsync(withResearch: true);
        var learner = await company.World.AsAsync(PulseTestWorld.EmployeeEmail);
        var course = await company.World.CourseAsync(learner, "M2-I");
        await company.BuyAsync(course.CourseId);
        (await company.OwnerCourseAsync(course.CourseId)).ReviewPendingSince.Should().NotBeNull();

        await company.OwnerResearch.OpenReviewAsync(course.CourseId);
        company.World.Context.ChangeTracker.Clear();

        (await company.World.CourseAsync(learner, "M2-I")).BlockReason.Should().Be(PulseBlockReason.PreAssessmentRequired);
        (await company.OwnerCourseAsync(course.CourseId)).ReviewPendingSince.Should().BeNull();
        var twice = () => company.OwnerResearch.OpenReviewAsync(course.CourseId);
        await twice.Should().ThrowAsync<BadRequestException>();
        var other = () => company.OwnerResearch.OpenReviewAsync(Guid.NewGuid());
        await other.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task A_course_nobody_approves_keeps_waiting_however_long()
    {
        using var company = await CompanyAsync(withResearch: true);
        var learner = await company.World.AsAsync(PulseTestWorld.EmployeeEmail);
        var course = await company.World.CourseAsync(learner, "M2-I");
        await company.BuyAsync(course.CourseId);
        var context = company.World.Context;

        // A month later, after the hourly job ran: still closed, nobody was told it opened.
        company.World.Clock.Advance(TimeSpan.FromDays(30));
        await Application.UseCases.Learning.CourseUpdates.CourseRelearn.ProcessGraceAsync(context, company.World.Clock.GetUtcNow());
        context.ChangeTracker.Clear();
        (await company.World.CourseAsync(learner, "M2-I")).BlockReason.Should().Be(PulseBlockReason.ResearchReview);

        // A wait written before 2026-12-01 still carries an opening day in the past: it waits too.
        var setting = await context.SystemSettings.SingleAsync(s => s.OrganizationId == company.OrganizationId && s.Key == ResearchReview.Prefix + "M2-I");
        setting.Value = "{\"purchasedAt\":\"2026-11-30T14:00:00+00:00\",\"opensAt\":\"2026-12-07T14:00:00+00:00\",\"reminded\":true}";
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        (await ResearchReview.PendingAsync(context, company.OrganizationId)).Should().ContainKey("M2-I");
        (await company.World.CourseAsync(learner, "M2-I")).BlockReason.Should().Be(PulseBlockReason.ResearchReview);
    }

    [Theory]
    [InlineData(false)] // a small company: R&D is off
    [InlineData(true)]  // R&D switched on but nobody holds the R&D role yet
    public async Task Without_RnD_in_charge_the_owner_reviews_a_bought_course_the_same_way(bool researchOn)
    {
        using var company = await CompanyAsync(withResearch: false, researchOn: researchOn);
        var learner = await company.World.AsAsync(PulseTestWorld.EmployeeEmail);
        var course = await company.World.CourseAsync(learner, "M2-I");

        var bought = await company.BuyAsync(course.CourseId);

        bought.ReviewPendingSince.Should().BeCloseTo(DateTimeOffset.UtcNow, TimeSpan.FromMinutes(1));
        (await company.NotificationsAsync(company.Owner.Id, ResearchReview.RequestType)).Should().ContainSingle()
            .Which.Title.Should().Contain("cần bạn duyệt");
        (await company.World.CourseAsync(learner, "M2-I")).BlockReason.Should().Be(PulseBlockReason.ResearchReview);
        (await company.OwnerResearch.ListAsync()).Single(c => c.Code == "M2-I").ReviewPendingSince.Should().Be(bought.ReviewPendingSince);

        await company.OwnerResearch.ApproveReviewAsync(course.CourseId);
        company.World.Context.ChangeTracker.Clear();

        (await company.World.CourseAsync(learner, "M2-I")).BlockReason.Should().Be(PulseBlockReason.PreAssessmentRequired);
        (await ResearchReview.PendingAsync(company.World.Context, company.OrganizationId)).Should().BeEmpty();
    }

    private static async Task<Company> CompanyAsync(bool withResearch, bool researchOn = true)
    {
        var world = await PulseTestWorld.CreateAsync();
        var context = world.Context;
        var owner = await world.UserAsync(PulseTestWorld.OwnerEmail);
        var researcher = await world.UserAsync(PulseTestWorld.ManagerEmail);
        var organizationId = owner.OrganizationId!.Value;
        var catalog = new PulseCatalogReader(context);
        var ownerResearch = new EnterpriseResearch(context, Caller(owner, organizationId), catalog, world.Clock);
        if (researchOn) await ownerResearch.SetEnabledAsync(true);
        if (withResearch)
        {
            var rndRole = await context.Roles.SingleAsync(role => role.Code == Roles.Research);
            context.UserRoles.Add(new UserRole { UserId = researcher.Id, RoleId = rndRole.Id });
        }
        // Start from a company that has not bought M2-I yet (and owns another paid course, so R&D may customise).
        var m2i = await context.PlatformCourses.Where(c => c.Code == "M2-I").Select(c => c.Id).ToListAsync();
        context.CourseOrders.RemoveRange(await context.CourseOrders.Where(o => o.OrganizationId == organizationId && m2i.Contains(o.CourseId)).ToListAsync());
        var other = await context.PlatformCourses.FirstAsync(course => course.Code == "M1-I");
        if (!await context.CourseOrders.AnyAsync(o => o.OrganizationId == organizationId && o.CourseId == other.Id))
            context.CourseOrders.Add(new CourseOrder { OrganizationId = organizationId, CourseId = other.Id, Amount = 100 });
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        return new Company(world, owner, researcher, organizationId, ownerResearch,
            new EnterpriseResearch(context, Caller(researcher, organizationId), catalog, world.Clock));
    }

    private static ICurrentUser Caller(User user, Guid organizationId)
    {
        var current = new Mock<ICurrentUser>();
        current.SetupGet(actor => actor.UserId).Returns(user.Id);
        current.Setup(actor => actor.GetRequiredOrganizationId()).Returns(organizationId);
        return current.Object;
    }

    private sealed record Company(PulseTestWorld World, User Owner, User Researcher, Guid OrganizationId,
        EnterpriseResearch OwnerResearch, EnterpriseResearch Research) : IDisposable
    {
        public async Task<PurchaseCourseOutput> BuyAsync(Guid courseId)
        {
            var result = await new PurchaseCourseUseCase(World.Context, Caller(Owner, OrganizationId))
                .ExecuteAsync(new PurchaseCourseInput { CourseId = courseId });
            World.Context.ChangeTracker.Clear();
            return result;
        }

        public Task<List<Notification>> NotificationsAsync(Guid userId, string type) =>
            World.Context.Notifications.AsNoTracking().Where(n => n.RecipientUserId == userId && n.Type == type).ToListAsync();

        public async Task<List<CourseListItem>> OwnerCoursesAsync() =>
            (await new GetCoursesUseCase(World.Context, Caller(Owner, OrganizationId))
                .ExecuteAsync(new GetCoursesUseCaseInput { PageSize = 100 })).Items;

        public Task<CourseDetailDto> OwnerCourseAsync(Guid courseId) =>
            new GetCourseByIdUseCase(World.Context, Caller(Owner, OrganizationId)).ExecuteAsync(new GetCourseByIdUseCaseInput { Id = courseId });

        public void Dispose() => World.Dispose();
    }
}
