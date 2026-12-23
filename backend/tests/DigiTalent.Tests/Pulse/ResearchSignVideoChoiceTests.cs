using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Learning.Content;
using DigiTalent.Application.UseCases.Organization.Research;
using DigiTalent.Application.UseCases.Platform.Catalog;
using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Content;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Pulse;

/// <summary>
/// A lesson video of the platform with a published sign-language video: in the company version of the course R&amp;D (or the
/// owner) picks the original video or the video for deaf learners, and employees get that one first.
/// </summary>
public class ResearchSignVideoChoiceTests
{
    private static readonly IHtmlContentSanitizer Sanitizer = new HtmlContentSanitizer();

    [Fact]
    public async Task The_company_gives_employees_the_sign_language_video_of_a_lesson_first()
    {
        using var world = await PulseTestWorld.CreateAsync();
        var context = world.Context;
        var owner = await world.UserAsync(PulseTestWorld.OwnerEmail);
        var organizationId = owner.OrganizationId!.Value;
        var reader = new PlatformCourseContentReader(context, Signer());
        var research = new EnterpriseResearch(context, Caller(owner, organizationId), new PulseCatalogReader(context), world.Clock);
        var bought = await context.PlatformCourses.FirstAsync(course => course.Code == "M1-I");
        context.CourseOrders.Add(new CourseOrder { OrganizationId = organizationId, CourseId = bought.Id, Amount = 100 });
        var (video, signed) = await AddLessonVideoAsync(context, "M2-F", published: true);
        var (plain, _) = await AddLessonVideoAsync(context, "M2-F", published: false);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var course = (await research.ListAsync()).Single(c => c.Code == "M2-F");

        // The editor says which videos have a sign-language video; nothing is chosen yet.
        var editor = await research.GetAuthoringAsync(course.CourseId, reader, Sanitizer);
        var block = VideoBlock(editor, video);
        block.SignLanguage.Should().NotBeNull();
        block.SignLanguage!.Url.Should().Be($"signed/{signed}");
        block.SignLanguage.Mode.Should().Be(SignVideo.RenderMode.Overlay);
        block.SignLanguage.StartsOn.Should().BeFalse();
        block.VideoVersion.Should().BeNull();
        VideoBlock(editor, plain).SignLanguage.Should().BeNull("this video has no published sign-language video");

        // A wrong choice is refused: an unknown value, or a choice on a block that is not a video.
        var modules = editor.Course.Modules;
        VideoBlock(editor, video).VideoVersion = "SUBTITLES";
        await Assert.ThrowsAsync<BadRequestException>(() => research.SaveAuthoringAsync(course.CourseId,
            new ResearchAuthoringInput(editor.Revision, modules, editor.Course.Final), reader, Sanitizer));
        VideoBlock(editor, video).VideoVersion = null;
        modules.SelectMany(m => m.Blocks).First(b => b.Type == PlatformCatalog.BlockType.Text).VideoVersion = SignVideo.VideoVersion.SignLanguage;
        await Assert.ThrowsAsync<BadRequestException>(() => research.SaveAuthoringAsync(course.CourseId,
            new ResearchAuthoringInput(editor.Revision, modules, editor.Course.Final), reader, Sanitizer));
        context.ChangeTracker.Clear();

        // R&D gives employees the video for deaf learners: the choice is kept, the signed link is not stored.
        editor = await research.GetAuthoringAsync(course.CourseId, reader, Sanitizer);
        VideoBlock(editor, video).VideoVersion = SignVideo.VideoVersion.SignLanguage;
        var draft = await research.SaveAuthoringAsync(course.CourseId,
            new ResearchAuthoringInput(editor.Revision, editor.Course.Modules, editor.Course.Final), reader, Sanitizer);
        VideoBlock(draft, video).SignLanguage!.StartsOn.Should().BeTrue();
        context.ChangeTracker.Clear();
        var stored = await context.SystemSettings.AsNoTracking()
            .Where(s => s.OrganizationId == organizationId && s.Key == "rnd.editor.M2-F").Select(s => s.Value).SingleAsync();
        stored.Should().Contain(SignVideo.VideoVersion.SignLanguage).And.NotContain($"signed/{signed}");
        VideoBlock(await research.GetAuthoringAsync(course.CourseId, reader, Sanitizer), video).VideoVersion
            .Should().Be(SignVideo.VideoVersion.SignLanguage);

        // Applied: the lesson plays the sign-language video first; the other video stays as it is.
        var applied = await research.ApplyCompanyVersionAsync(course.CourseId, new ResearchApplyInput(draft.Revision, null, GraceDays: 0),
            reader, Sanitizer);
        VideoBlock(applied, video).SignLanguage!.StartsOn.Should().BeTrue("the answer still shows the choice");
        context.ChangeTracker.Clear();
        var media = await MediaAsync(context, applied.Course.CourseId);
        var lesson = media.Single(m => m.Url == $"signed/{video}");
        lesson.SignLanguage.Should().NotBeNull();
        lesson.SignLanguage!.Url.Should().Be($"signed/{signed}");
        lesson.SignLanguage.StartsOn.Should().BeTrue();
        media.Single(m => m.Url == $"signed/{plain}").SignLanguage.Should().BeNull();

        // Back to the original video: the switch stays for learners, off at first.
        editor = await research.GetAuthoringAsync(applied.Course.CourseId, reader, Sanitizer);
        VideoBlock(editor, video).VideoVersion = SignVideo.VideoVersion.Original;
        draft = await research.SaveAuthoringAsync(applied.Course.CourseId,
            new ResearchAuthoringInput(editor.Revision, editor.Course.Modules, editor.Course.Final), reader, Sanitizer);
        VideoBlock(draft, video).VideoVersion.Should().BeNull("the original video is the default");
        var again = await research.ApplyCompanyVersionAsync(applied.Course.CourseId, new ResearchApplyInput(draft.Revision, null, GraceDays: 0),
            reader, Sanitizer);
        context.ChangeTracker.Clear();
        var original = (await MediaAsync(context, again.Course.CourseId)).Single(m => m.Url == $"signed/{video}");
        original.SignLanguage!.StartsOn.Should().BeFalse();
    }

    [Fact]
    public async Task The_standard_course_keeps_the_original_video_with_the_switch_off()
    {
        using var world = await PulseTestWorld.CreateAsync();
        var context = world.Context;
        var owner = await world.UserAsync(PulseTestWorld.OwnerEmail);
        var organizationId = owner.OrganizationId!.Value;
        var (video, signed) = await AddLessonVideoAsync(context, "M2-F", published: true);
        await context.SaveChangesAsync();
        var version = await context.PlatformCatalogVersions.AsNoTracking().SingleAsync(v => v.Status == Statuses.PlatformCatalogVersion.Current);
        var platformCourse = await context.PlatformCourses.AsNoTracking().SingleAsync(c => c.Code == "M2-F");
        await new PlatformLearningPublisher(context).PublishAsync(version.Id, null, world.Clock.GetUtcNow(), organizationId,
            onlyCourseIds: [platformCourse.Id], reapply: true);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var latest = await context.Courses.AsNoTracking().Where(c => c.OrganizationId == organizationId && c.Code == "M2-F")
            .OrderByDescending(c => c.VersionNo).FirstAsync();
        var lesson = (await MediaAsync(context, latest.Id)).Single(m => m.Url == $"signed/{video}");
        lesson.SignLanguage!.Url.Should().Be($"signed/{signed}");
        lesson.SignLanguage.StartsOn.Should().BeFalse();
        (await context.LearningMaterials.AsNoTracking().AnyAsync(m => m.ExternalUrl == $"platform-asset:{video:D}")).Should().BeTrue();
    }

    [Theory]
    [InlineData("platform-asset:3f2504e0-4f89-11d3-9a0c-0305e82c3301", false)]
    [InlineData("platform-asset:3f2504e0-4f89-11d3-9a0c-0305e82c3301#sign-language", true)]
    public void An_asset_reference_reads_back_what_was_written(string reference, bool signFirst)
    {
        var parsed = SignVideo.AssetReference.Parse(reference);
        parsed.Should().NotBeNull();
        parsed!.Value.AssetId.Should().Be(Guid.Parse("3f2504e0-4f89-11d3-9a0c-0305e82c3301"));
        parsed.Value.SignLanguageFirst.Should().Be(signFirst);
        SignVideo.AssetReference.Format(parsed.Value.AssetId, signFirst).Should().Be(reference);
        SignVideo.AssetReference.Parse("https://example.com/video.mp4").Should().BeNull();
        SignVideo.AssetReference.Parse("platform-asset:not-a-guid#sign-language").Should().BeNull();
    }

    /// <summary>A video block at the start of the course's first module in the catalog version in use, with or without a published sign-language video.</summary>
    private static async Task<(Guid Video, Guid Signed)> AddLessonVideoAsync(IApplicationDbContext context, string code, bool published)
    {
        var module = await (from catalogCourse in context.PlatformCatalogCourses
                            join version in context.PlatformCatalogVersions on catalogCourse.VersionId equals version.Id
                            join platformCourse in context.PlatformCourses on catalogCourse.CourseId equals platformCourse.Id
                            join courseModule in context.PlatformCourseModules on catalogCourse.Id equals courseModule.CatalogCourseId
                            where version.Status == Statuses.PlatformCatalogVersion.Current && platformCourse.Code == code
                            orderby courseModule.SortOrder
                            select courseModule).FirstAsync();
        var video = new PlatformAsset { Kind = PlatformCatalog.AssetKind.Video, FileName = "bai-giang.mp4", ContentType = "video/mp4", SizeBytes = 1000, StorageKey = $"platform-assets/{Guid.NewGuid():N}.mp4" };
        var signed = new PlatformAsset { Kind = PlatformCatalog.AssetKind.Video, FileName = "bai-giang-ky-hieu.mp4", ContentType = "video/mp4", SizeBytes = 2000, StorageKey = $"platform-assets/sign-language/{Guid.NewGuid():N}.mp4" };
        context.PlatformAssets.AddRange(video, signed);
        context.PlatformModuleBlocks.Add(new PlatformModuleBlock
        {
            ModuleId = module.Id, SortOrder = -1, BlockType = PlatformCatalog.BlockType.Video, AssetId = video.Id, Caption = "Video bài giảng",
        });
        context.PlatformSignLanguageTracks.Add(new PlatformSignLanguageTrack
        {
            SourceAssetId = video.Id, Language = "vi", SignLanguage = SignLanguage.Code.Vsl, Region = "VN", CaptionSource = SignVideo.CaptionSource.Draft,
            CaptionFingerprint = "fp", RenderMode = SignVideo.RenderMode.Overlay, Renderer = SignVideo.Renderer.Avatar,
            Status = Statuses.SignLanguageTrack.Ready, OutputAssetId = signed.Id,
            PublishedOutputAssetId = published ? signed.Id : null, PublishedRenderMode = published ? SignVideo.RenderMode.Overlay : null,
        });
        return (video.Id, signed.Id);
    }

    private static PlatformBlockDto VideoBlock(ResearchAuthoringVersion version, Guid assetId) =>
        version.Course.Modules.SelectMany(m => m.Blocks).Single(b => b.Type == PlatformCatalog.BlockType.Video && b.Asset?.AssetId == assetId);

    private static async Task<List<LessonMediaDto>> MediaAsync(IApplicationDbContext context, Guid courseId)
    {
        var lessonIds = await (from lesson in context.Lessons
                               join module in context.CourseModules on lesson.ModuleId equals module.Id
                               where module.CourseId == courseId
                               select lesson.Id).ToListAsync();
        return (await new LearningContentReader(context, Signer()).MediaAsync(lessonIds)).Values.SelectMany(m => m).ToList();
    }

    private static IPlatformAssetUrlSigner Signer()
    {
        var signer = new Mock<IPlatformAssetUrlSigner>();
        signer.Setup(s => s.ContentPath(It.IsAny<Guid>())).Returns((Guid id) => $"signed/{id}");
        return signer.Object;
    }

    private static ICurrentUser Caller(User user, Guid organizationId)
    {
        var current = new Mock<ICurrentUser>();
        current.SetupGet(actor => actor.UserId).Returns(user.Id);
        current.Setup(actor => actor.GetRequiredOrganizationId()).Returns(organizationId);
        return current.Object;
    }
}
