using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Catalog;
using DigiTalent.Domain.Constants;
using DigiTalent.Infrastructure.Auth;
using DigiTalent.Infrastructure.Content;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Infrastructure.Persistence.Seed;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Platform;

/// <summary>
/// Catalog drafts (schema v3.18): several drafts open at once, each one deletable; a draft published after another
/// one is merged course by course with what was published meanwhile; the course builder's undo / redo puts a course
/// back to a state it kept.
/// </summary>
public class PlatformCatalogDraftsTests
{
    private static readonly Guid AdminId = Guid.NewGuid();

    private sealed class World : IAsyncDisposable
    {
        public required AppDbContext Context { get; init; }
        public HtmlContentSanitizer Sanitizer { get; } = new();
        public PlatformAssetUrlSigner Signer { get; } = new(new JwtSettings { SigningKey = "test-signing-key-for-platform-assets-0123456789" }, TimeProvider.System);
        public IAuditService Audit { get; } = Mock.Of<IAuditService>();

        public PlatformCatalogEditor Editor => new(Context, Sanitizer, Admin(), TimeProvider.System);
        public PlatformCourseContentReader Reader => new(Context, Signer);
        public PlatformPublishChecker Checker => new(Context, Sanitizer);

        public async Task<int> CreateDraftAsync(string? note = null)
        {
            var detail = await new CreatePlatformCatalogDraftUseCase(Context, Editor, Audit).ExecuteAsync(new CreatePlatformCatalogDraftUseCaseInput { Note = note });
            Context.ChangeTracker.Clear();
            return detail.Version.VersionNo;
        }

        public Task<PlatformCatalogVersionsOutput> VersionsAsync() =>
            new GetPlatformCatalogVersionsUseCase(Context).ExecuteAsync(new GetPlatformCatalogVersionsUseCaseInput());

        public async Task<PlatformCatalogVersionsOutput> DiscardAsync(int versionNo)
        {
            var result = await new DiscardPlatformCatalogDraftUseCase(Context, Editor, Audit).ExecuteAsync(new DiscardPlatformCatalogDraftUseCaseInput { VersionNo = versionNo });
            Context.ChangeTracker.Clear();
            return result;
        }

        public Task<PlatformCatalogCourseDetail> CourseAsync(int versionNo, Guid courseId) => Reader.ReadAsync(versionNo, courseId);

        public Task<PlatformPublishCheck> CheckAsync(int versionNo) =>
            new GetPlatformCatalogPublishCheckUseCase(Editor, Checker).ExecuteAsync(new GetPlatformCatalogPublishCheckUseCaseInput { VersionNo = versionNo });

        public async Task<PlatformCatalogVersionDetail> PublishAsync(int versionNo)
        {
            var detail = await new PublishPlatformCatalogVersionUseCase(Context, Editor, Checker, Audit)
                .ExecuteAsync(new PublishPlatformCatalogVersionUseCaseInput { VersionNo = versionNo, ApplyToAllOrganizations = false });
            Context.ChangeTracker.Clear();
            return detail;
        }

        /// <summary>Renames the first module of a course in a draft (an edit that is easy to see in every version).</summary>
        public async Task<PlatformCatalogCourseDetail> RenameFirstModuleAsync(int versionNo, Guid courseId, string title)
        {
            var course = await CourseAsync(versionNo, courseId);
            var detail = await new UpdatePlatformCourseModuleUseCase(Context, Editor, Reader).ExecuteAsync(new UpdatePlatformCourseModuleUseCaseInput
            {
                VersionNo = versionNo, CourseId = courseId, ModuleId = course.Modules[0].ModuleId, Title = title, QuizTitle = course.Modules[0].QuizTitle,
            });
            Context.ChangeTracker.Clear();
            return detail;
        }

        public async Task<PlatformCatalogCourseDetail> RestoreAsync(int versionNo, PlatformCatalogCourseDetail target, string expectedStamp)
        {
            var detail = await new RestorePlatformCatalogCourseUseCase(Context, Editor, Reader, Audit).ExecuteAsync(new RestorePlatformCatalogCourseUseCaseInput
            {
                VersionNo = versionNo, CourseId = target.CourseId, ExpectedStamp = expectedStamp, Course = Snapshot(target),
            });
            Context.ChangeTracker.Clear();
            return detail;
        }

        public async Task<Guid> CourseIdAsync(string code) => (await Context.PlatformCourses.AsNoTracking().SingleAsync(c => c.Code == code)).Id;

        public ValueTask DisposeAsync() => Context.DisposeAsync();
    }

    /// <summary>Sets the price of a course in a draft through the price page's use case.</summary>
    private static async Task SetPriceAsync(World world, int versionNo, Guid courseId, long price)
    {
        await new UpdatePlatformCatalogPricesUseCase(world.Context, world.Editor, world.Audit).ExecuteAsync(new UpdatePlatformCatalogPricesUseCaseInput
        {
            VersionNo = versionNo,
            Items = { new PlatformCoursePriceInput { CourseId = courseId, Price = price, SalesStatus = Statuses.PlatformCourseSales.Open } },
        });
        world.Context.ChangeTracker.Clear();
    }

    [Fact]
    public async Task Merging_TakesContentAndPriceApart_SoAPriceOnlyDraftNeverUndoesContentPublishedMeanwhile()
    {
        await using var world = await CreateWorldAsync();
        var older = await world.CreateDraftAsync();
        var newer = await world.CreateDraftAsync();
        var priceThenContent = await world.CourseIdAsync("M1-I"); // older: price only · newer: content only
        var contentThenPrice = await world.CourseIdAsync("M2-I"); // older: content only · newer: price only
        var bothPriced = await world.CourseIdAsync("M3-I");       // both: another price
        var original = await world.CourseAsync(1, priceThenContent);

        await SetPriceAsync(world, older, priceThenContent, 455_000);
        await world.RenameFirstModuleAsync(older, contentThenPrice, "Bản cũ sửa M2-I");
        await SetPriceAsync(world, older, bothPriced, 333_000);
        await world.RenameFirstModuleAsync(newer, priceThenContent, "Bản mới sửa M1-I");
        await SetPriceAsync(world, newer, contentThenPrice, 777_000);
        await SetPriceAsync(world, newer, bothPriced, 444_000);
        (await world.CourseAsync(older, priceThenContent)).ChangeKind.Should().Be(PlatformCatalog.ChangeKind.Unchanged, "đổi giá không phải sửa nội dung");

        await world.PublishAsync(newer);
        var check = await world.CheckAsync((await world.VersionsAsync()).DraftVersionNos.Single());
        check.Conflicts.Should().BeEmpty("một bên chỉ đổi giá, bên kia chỉ sửa nội dung");
        check.PriceConflicts.Select(c => c.Code).Should().Equal("M3-I");
        check.PriceChanges.Select(c => c.Code).Should().BeEquivalentTo(new[] { "M1-I", "M3-I" });
        check.FromCurrent.Select(c => c.Code).Should().Contain("M1-I");

        var published = await world.PublishAsync(check.VersionNo);
        var no = published.Version.VersionNo;
        var m1i = await world.CourseAsync(no, priceThenContent);
        m1i.Modules[0].Title.Should().Be("Bản mới sửa M1-I", "nội dung công bố trước đó không bị mất");
        m1i.Price.Should().Be(455_000, "giá của bản nháp đổi giá");
        m1i.ChangeKind.Should().Be(PlatformCatalog.ChangeKind.Unchanged);
        var m2i = await world.CourseAsync(no, contentThenPrice);
        m2i.Modules[0].Title.Should().Be("Bản cũ sửa M2-I");
        m2i.Price.Should().Be(777_000, "giá công bố trước đó giữ nguyên");
        (await world.CourseAsync(no, bothPriced)).Price.Should().Be(333_000, "cùng đổi giá: lấy giá của bản công bố sau");
        (await new PlatformCatalogApplier(world.Context).PlanAsync(no - 1, no)).Select(c => c.Code).Should().Equal(new[] { "M2-I" },
            "chỉ khóa đổi nội dung mới đến tay doanh nghiệp");
        original.Modules[0].Title.Should().NotBe("Bản mới sửa M1-I");
    }

    [Fact]
    public async Task TheCourseInfoForm_MarksACourseEditedOnlyForContent_NotForAPrice()
    {
        await using var world = await CreateWorldAsync();
        var draft = await world.CreateDraftAsync();
        var courseId = await world.CourseIdAsync("M4-I");
        var course = await world.CourseAsync(draft, courseId);
        UpdatePlatformCatalogCourseUseCaseInput Info(string title, long price) => new()
        {
            VersionNo = draft, CourseId = courseId, Title = title, Outcome = course.Outcome, DomainId = course.DomainId,
            Level = course.Level, Price = price, SalesStatus = course.SalesStatus,
        };

        var priced = await new UpdatePlatformCatalogCourseUseCase(world.Context, world.Editor, world.Reader, world.Audit).ExecuteAsync(Info(course.Title, course.Price + 50_000));
        world.Context.ChangeTracker.Clear();
        priced.ChangeKind.Should().Be(PlatformCatalog.ChangeKind.Unchanged);
        (await world.CheckAsync(draft)).Should().Match<PlatformPublishCheck>(c => c.CanPublish && c.ChangedCount == 0 && c.PriceChanges.Count == 1);

        var renamed = await new UpdatePlatformCatalogCourseUseCase(world.Context, world.Editor, world.Reader, world.Audit).ExecuteAsync(Info(course.Title + " (mới)", course.Price + 50_000));
        world.Context.ChangeTracker.Clear();
        renamed.ChangeKind.Should().Be(PlatformCatalog.ChangeKind.Edited);

        // The new price is in the audit log like a save of the price page; renaming kept the price, so nothing more.
        Mock.Get(world.Audit).Verify(a => a.LogAsync(
            "PLATFORM_CATALOG_PRICES_UPDATED", "platform_catalog_versions", It.IsAny<Guid?>(), It.IsAny<object?>(), It.IsAny<object?>(),
            It.IsAny<string?>(), It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task APaidCourse_CannotBePricedUnderTheMinimum_OnThePricePageNorInTheCourseInfo()
    {
        await using var world = await CreateWorldAsync();
        var draft = await world.CreateDraftAsync();
        var paid = await world.CourseIdAsync("M1-I");
        var basic = await world.CourseIdAsync("M1-F");

        var free = () => SetPriceAsync(world, draft, paid, 0);
        (await free.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be(PlatformCatalog.PaidPriceTooLowCode);

        var course = await world.CourseAsync(draft, paid);
        var info = () => new UpdatePlatformCatalogCourseUseCase(world.Context, world.Editor, world.Reader, world.Audit).ExecuteAsync(new UpdatePlatformCatalogCourseUseCaseInput
        {
            VersionNo = draft, CourseId = paid, Title = course.Title, Outcome = course.Outcome, DomainId = course.DomainId,
            Level = course.Level, Price = PlatformCatalog.MinPaidPrice - 1, SalesStatus = course.SalesStatus,
        });
        (await info.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be(PlatformCatalog.PaidPriceTooLowCode);
        world.Context.ChangeTracker.Clear();

        await SetPriceAsync(world, draft, paid, PlatformCatalog.MinPaidPrice);
        await SetPriceAsync(world, draft, basic, 0); // Basic is free whatever is typed
        (await world.CourseAsync(draft, paid)).Price.Should().Be(PlatformCatalog.MinPaidPrice);
    }

    [Fact]
    public async Task ApplyingAVersion_LeavesOutACourseMarkedEditedWhoseContentIsTheSame()
    {
        await using var world = await CreateWorldAsync();
        var draft = await world.CreateDraftAsync();
        var priced = await world.CourseIdAsync("M1-I");
        var edited = await world.CourseIdAsync("M2-I");
        await SetPriceAsync(world, draft, priced, 450_000);
        await world.RenameFirstModuleAsync(draft, edited, "Bản mới sửa M2-I");

        // A version published before 2026-12-20 marked a course EDITED for a new price alone.
        var version = await world.Context.PlatformCatalogVersions.SingleAsync(v => v.VersionNo == draft);
        var row = await world.Context.PlatformCatalogCourses.SingleAsync(c => c.VersionId == version.Id && c.CourseId == priced);
        row.ChangeKind = PlatformCatalog.ChangeKind.Edited;
        await world.Context.SaveChangesAsync();
        world.Context.ChangeTracker.Clear();

        var published = (await world.PublishAsync(draft)).Version.VersionNo;

        (await new PlatformCatalogApplier(world.Context).PlanAsync(published - 1, published)).Select(c => c.Code)
            .Should().Equal(new[] { "M2-I" }, "một khóa chỉ đổi giá không bắt doanh nghiệp cập nhật, nhân viên không phải học lại");
    }

    /// <summary>How the console names version <paramref name="versionNo"/> ("1.2").</summary>
    private static async Task<string> NameAsync(World world, int versionNo)
    {
        world.Context.ChangeTracker.Clear();
        var version = await world.Context.PlatformCatalogVersions.AsNoTracking().SingleAsync(v => v.VersionNo == versionNo);
        return await PlatformCatalogVersionName.OfAsync(world.Context, version);
    }

    private static async Task<World> CreateWorldAsync()
    {
        var context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        await PlatformCatalogSeeder.SeedAsync(context);
        context.ChangeTracker.Clear();
        return new World { Context = context };
    }

    private static ICurrentUser Admin()
    {
        var currentUser = new Mock<ICurrentUser>();
        currentUser.Setup(c => c.UserId).Returns(AdminId);
        return currentUser.Object;
    }

    /// <summary>What the builder sends back for an undo: the course as an earlier edit returned it.</summary>
    private static PlatformCourseSnapshot Snapshot(PlatformCatalogCourseDetail course) => new()
    {
        Code = course.CodeEditable ? course.Code : null,
        Title = course.Title,
        Outcome = course.Outcome,
        DomainId = course.DomainId,
        Level = course.Level,
        Price = course.Price,
        SalesStatus = course.SalesStatus,
        Final = new PlatformFinalSnapshot { Title = course.Final.Title, PromptHtml = course.Final.PromptHtml, Criteria = course.Final.Criteria.ToList() },
        Modules = course.Modules.Select(m => new PlatformModuleSnapshot
        {
            ModuleId = m.ModuleId,
            Title = m.Title,
            QuizTitle = m.QuizTitle,
            Blocks = m.Blocks.Select(b => new PlatformBlockSnapshot
            {
                BlockId = b.BlockId, Type = b.Type, BodyHtml = b.BodyHtml, AssetId = b.Asset?.AssetId, Caption = b.Caption, AltText = b.AltText,
                Items = b.Items.Select(i => new PlatformSlideItemInput { AssetId = i.Asset.AssetId, Caption = i.Caption }).ToList(),
            }).ToList(),
            Questions = m.Questions.Select(q => new PlatformQuestionSnapshot
            {
                QuestionId = q.QuestionId, Text = q.Text, Explanation = q.Explanation, BlockId = q.BlockId, IsFinalQuiz = q.IsFinalQuiz,
                Options = q.Options.Select(o => new PlatformOptionInput { Text = o.Text, IsCorrect = o.IsCorrect }).ToList(),
            }).ToList(),
        }).ToList(),
    };

    [Fact]
    public async Task SeveralDrafts_CanBeOpenAtOnce_AndEachOneCanBeDeleted()
    {
        await using var world = await CreateWorldAsync();
        var first = await world.CreateDraftAsync("Sửa lỗi chính tả M1-F");
        var second = await world.CreateDraftAsync();
        var m1f = await world.CourseIdAsync("M1-F");
        await world.RenameFirstModuleAsync(second, m1f, "Mô đun đã đổi tên trong bản thứ hai");
        var domainId = (await world.Context.PlatformFrameworkDomains.FirstAsync()).Id;
        var added = await new CreatePlatformCatalogCourseUseCase(world.Context, world.Editor, world.Reader, world.Audit).ExecuteAsync(
            new CreatePlatformCatalogCourseUseCaseInput { VersionNo = first, Code = "X1-F", Title = "Khóa thử trong bản đầu", DomainId = domainId, Level = 1 });
        world.Context.ChangeTracker.Clear();

        var list = await world.VersionsAsync();
        list.DraftVersionNos.Should().Equal(3, 2);
        list.DraftVersionNo.Should().Be(3, "bản nháp mới nhất");
        list.Items.Single(v => v.VersionNo == 2).ReleaseNote.Should().Be("Sửa lỗi chính tả M1-F");
        list.Items.Where(v => v.Status == Statuses.PlatformCatalogVersion.Draft).Should().OnlyContain(v => v.BasedOnVersionNo == 1);

        var afterDelete = await world.DiscardAsync(first);
        afterDelete.DraftVersionNos.Should().Equal(3);
        afterDelete.CurrentVersionNo.Should().Be(1);
        (await world.Context.PlatformCourses.AnyAsync(c => c.Id == added.CourseId)).Should().BeFalse("khóa mới của bản nháp bị xóa đi cùng bản nháp");
        (await world.CourseAsync(second, m1f)).Modules[0].Title.Should().Be("Mô đun đã đổi tên trong bản thứ hai", "bản nháp khác giữ nguyên");

        var deletePublished = () => world.DiscardAsync(1);
        await deletePublished.Should().ThrowAsync<ConflictException>("bản đã công bố không xóa được");
    }

    [Fact]
    public async Task PublishingAnOlderDraft_KeepsWhatWasPublishedMeanwhile_AndTakesTheNextNumber()
    {
        await using var world = await CreateWorldAsync();
        var older = await world.CreateDraftAsync();
        var newer = await world.CreateDraftAsync();
        var both = await world.CourseIdAsync("M1-F");     // edited in both drafts
        var onlyOlder = await world.CourseIdAsync("M2-F"); // edited only in the older draft
        var onlyNewer = await world.CourseIdAsync("M3-F"); // edited only in the newer draft
        var untouched = await world.CourseIdAsync("M4-F");

        await world.RenameFirstModuleAsync(older, both, "Bản cũ sửa M1-F");
        await world.RenameFirstModuleAsync(older, onlyOlder, "Bản cũ sửa M2-F");
        await world.RenameFirstModuleAsync(newer, both, "Bản mới sửa M1-F");
        await world.RenameFirstModuleAsync(newer, onlyNewer, "Bản mới sửa M3-F");

        (await NameAsync(world, older)).Should().Be("1.1");
        (await NameAsync(world, newer)).Should().Be("1.2");
        (await world.PublishAsync(newer)).Version.VersionNo.Should().Be(2, "số công bố luôn là số kế tiếp, không nhảy số");
        var moved = (await world.VersionsAsync()).DraftVersionNos.Should().ContainSingle().Subject;
        moved.Should().NotBe(older, "bản nháp đang giữ số 2 được dời sang số trống");
        (await NameAsync(world, moved)).Should().Be("1.1", "dời số nhưng tên bản nháp giữ nguyên");
        var applier = new PlatformCatalogApplier(world.Context);
        (await applier.PlanAsync(1, 2)).Select(c => c.Code).Should().BeEquivalentTo(new[] { "M1-F", "M3-F" },
            "bản nháp khác không được tính vào lịch sử đã công bố");
        older = moved;

        var check = await world.CheckAsync(older);
        check.CanPublish.Should().BeTrue(string.Join(" | ", check.Items.Select(i => i.Message)));
        check.PublishAsVersionNo.Should().Be(3, "phiên bản 2 đã công bố sau khi tạo bản nháp này");
        check.BasedOnVersionNo.Should().Be(1);
        check.CurrentVersionNo.Should().Be(2);
        check.FromCurrent.Select(c => c.Code).Should().Equal("M3-F");
        check.Conflicts.Select(c => c.Code).Should().Equal("M1-F");
        check.ChangedCount.Should().Be(2, "M1-F và M2-F khác bản đang dùng");

        var published = await world.PublishAsync(older);
        published.Version.VersionNo.Should().Be(3);
        published.Version.Status.Should().Be(Statuses.PlatformCatalogVersion.Current);
        published.Version.BasedOnVersionNo.Should().Be(1, "giữ phiên bản đã chép để tên các bản khác không đổi");
        (await world.Context.PlatformCatalogVersions.SingleAsync(v => v.VersionNo == 2)).Status.Should().Be(Statuses.PlatformCatalogVersion.Retired);
        (await world.Context.PlatformCatalogVersions.AnyAsync(v => v.VersionNo == moved && v.Status == Statuses.PlatformCatalogVersion.Draft)).Should().BeFalse("bản nháp đã được công bố thành phiên bản 3");

        (await world.CourseAsync(3, onlyNewer)).Modules[0].Title.Should().Be("Bản mới sửa M3-F", "khóa bản nháp không sửa lấy theo phiên bản 2");
        (await world.CourseAsync(3, onlyOlder)).Modules[0].Title.Should().Be("Bản cũ sửa M2-F");
        (await world.CourseAsync(3, both)).Modules[0].Title.Should().Be("Bản cũ sửa M1-F", "cả hai cùng sửa: dùng nội dung bản nháp");
        var kinds = published.Courses.ToDictionary(c => c.Code, c => c.ChangeKind);
        kinds["M1-F"].Should().Be(PlatformCatalog.ChangeKind.Edited);
        kinds["M2-F"].Should().Be(PlatformCatalog.ChangeKind.Edited);
        kinds["M3-F"].Should().Be(PlatformCatalog.ChangeKind.Unchanged);
        kinds["M4-F"].Should().Be(PlatformCatalog.ChangeKind.Unchanged);
        (await new PlatformCatalogApplier(world.Context).PlanAsync(2, 3)).Select(c => c.Code).Should().BeEquivalentTo(new[] { "M1-F", "M2-F" });
        (await world.CourseAsync(3, untouched)).Modules[0].Title.Should().Be((await world.CourseAsync(1, untouched)).Modules[0].Title);
    }

    [Fact]
    public async Task EditingACourseBackToItsCopy_LeavesNothingToPublish()
    {
        await using var world = await CreateWorldAsync();
        var draft = await world.CreateDraftAsync();
        var courseId = await world.CourseIdAsync("M5-F");
        var original = (await world.CourseAsync(draft, courseId)).Modules[0].Title;

        await world.RenameFirstModuleAsync(draft, courseId, "Tên tạm");
        var back = await world.RenameFirstModuleAsync(draft, courseId, original);
        back.ChangeKind.Should().Be(PlatformCatalog.ChangeKind.Edited, "lần sửa thường chỉ đánh dấu đã sửa");

        var check = await world.CheckAsync(draft);
        check.ChangedCount.Should().Be(0, "nội dung giống bản đang dùng");
        check.CanPublish.Should().BeFalse();
    }

    [Fact]
    public async Task Restore_UndoesAndRedoesEdits_KeepingIds_AndRefusesAStaleStamp()
    {
        await using var world = await CreateWorldAsync();
        var draft = await world.CreateDraftAsync();
        var courseId = await world.CourseIdAsync("M6-I");
        var context = world.Context;
        var before = await world.CourseAsync(draft, courseId);
        before.ChangeKind.Should().Be(PlatformCatalog.ChangeKind.Unchanged);
        before.ContentStamp.Should().NotBeNullOrEmpty();

        // A few edits: rename a module, delete a block (its questions move to another block), delete a module,
        // add a question, change the final.
        await world.RenameFirstModuleAsync(draft, courseId, "Tên mới");
        var firstModule = before.Modules[0];
        await new RemovePlatformModuleBlockUseCase(context, world.Editor, world.Reader).ExecuteAsync(
            new RemovePlatformModuleBlockUseCaseInput { VersionNo = draft, CourseId = courseId, BlockId = firstModule.Blocks[0].BlockId });
        context.ChangeTracker.Clear();
        await new RemovePlatformCourseModuleUseCase(context, world.Editor, world.Reader).ExecuteAsync(
            new RemovePlatformCourseModuleUseCaseInput { VersionNo = draft, CourseId = courseId, ModuleId = before.Modules[^1].ModuleId });
        context.ChangeTracker.Clear();
        await new AddPlatformModuleQuestionUseCase(context, world.Editor, world.Reader).ExecuteAsync(new AddPlatformModuleQuestionUseCaseInput
        {
            VersionNo = draft, CourseId = courseId, ModuleId = firstModule.ModuleId, Text = "Câu hỏi thêm",
            Options = new() { new() { Text = "Đúng", IsCorrect = true }, new() { Text = "Sai" } },
        });
        context.ChangeTracker.Clear();
        var after = await new UpdatePlatformCourseFinalUseCase(context, world.Editor, world.Reader).ExecuteAsync(new UpdatePlatformCourseFinalUseCaseInput
        {
            VersionNo = draft, CourseId = courseId, Title = "Bài cuối đã đổi", PromptHtml = "<p>Đề mới</p>", Criteria = new() { "Một tiêu chí" },
        });
        context.ChangeTracker.Clear();
        after.ChangeKind.Should().Be(PlatformCatalog.ChangeKind.Edited);
        after.Modules.Should().HaveCount(before.Modules.Count - 1);

        // Undo everything at once: the course is as it was copied, with the same ids.
        var undone = await world.RestoreAsync(draft, before, after.ContentStamp);
        undone.ContentStamp.Should().Be(before.ContentStamp);
        undone.ChangeKind.Should().Be(PlatformCatalog.ChangeKind.Unchanged, "giống hệt bản đang dùng");
        undone.Modules.Select(m => m.ModuleId).Should().Equal(before.Modules.Select(m => m.ModuleId));
        undone.Modules.Select(m => m.Title).Should().Equal(before.Modules.Select(m => m.Title));
        undone.Modules[0].Blocks.Select(b => b.BlockId).Should().Equal(firstModule.Blocks.Select(b => b.BlockId));
        undone.Modules[0].Questions.Select(q => (q.QuestionId, q.BlockId)).Should().Equal(firstModule.Questions.Select(q => (q.QuestionId, q.BlockId)));
        undone.Modules[0].Questions.SelectMany(q => q.Options).Count(o => o.IsCorrect).Should().Be(firstModule.Questions.Count);
        undone.Final.Title.Should().Be(before.Final.Title);
        undone.Final.Criteria.Should().Equal(before.Final.Criteria);
        (await world.CheckAsync(draft)).ChangedCount.Should().Be(0);

        // Redo: back to the edited state.
        var redone = await world.RestoreAsync(draft, after, undone.ContentStamp);
        redone.ContentStamp.Should().Be(after.ContentStamp);
        redone.ChangeKind.Should().Be(PlatformCatalog.ChangeKind.Edited);
        redone.Final.Title.Should().Be("Bài cuối đã đổi");
        redone.Modules[0].Questions.Select(q => q.Text).Should().Contain("Câu hỏi thêm");

        // Someone else changed the course meanwhile: the old stamp no longer matches, nothing is overwritten.
        var stale = () => world.RestoreAsync(draft, before, undone.ContentStamp);
        (await stale.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be(RestorePlatformCatalogCourseUseCase.CourseChangedCode);
        (await world.CourseAsync(draft, courseId)).ContentStamp.Should().Be(redone.ContentStamp);

        // Only drafts are restored.
        var inUseStamp = (await world.CourseAsync(1, courseId)).ContentStamp;
        var published = () => world.RestoreAsync(1, before, inUseStamp);
        await published.Should().ThrowAsync<ConflictException>();
    }

    [Fact]
    public async Task Restore_RefusesIdsOfAnotherCourse()
    {
        await using var world = await CreateWorldAsync();
        var draft = await world.CreateDraftAsync();
        var course = await world.CourseAsync(draft, await world.CourseIdAsync("M1-F"));
        var other = await world.CourseAsync(draft, await world.CourseIdAsync("M2-F"));
        var forged = await world.CourseAsync(draft, course.CourseId);
        forged.Modules[0].ModuleId = other.Modules[0].ModuleId;

        var restore = () => world.RestoreAsync(draft, forged, course.ContentStamp);
        (await restore.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be(RestorePlatformCatalogCourseUseCase.InvalidSnapshotCode);
    }

    [Theory]
    [InlineData(3, "CURRENT", 2, 1, "3")]
    [InlineData(2, "RETIRED", 1, 1, "2")]
    [InlineData(2, "DRAFT", 1, 1, "1.1")]
    [InlineData(4, "DRAFT", 1, 3, "1.3")]
    [InlineData(6, "DRAFT", 2, 1, "2.1")]
    [InlineData(4, "DRAFT", null, 1, "4")]
    public void A_version_is_named_by_its_number_and_a_draft_after_the_version_it_copies(int versionNo, string status, int? basedOn, int place, string expected) =>
        PlatformCatalogVersionName.Of(versionNo, status, basedOn, place).Should().Be(expected);
}
