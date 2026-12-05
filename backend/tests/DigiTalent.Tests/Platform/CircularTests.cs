using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Learning.ContentAi;
using DigiTalent.Application.UseCases.Platform.Circulars;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.AI.Frameworks;
using DigiTalent.Infrastructure.Content;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Infrastructure.Persistence.Seed;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Moq;
using Xunit;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Tests.Platform;

/// <summary>
/// Circulars of the course builder's AI (schema v3.14): Platform Admin adds, edits (a published one too), publishes and
/// archives them; a company picks the one its AI scans with, else the default; the AI only ever gets the requirements of
/// the chosen circular at the course level.
/// </summary>
public class CircularTests
{
    private static AppDbContext NewDb() =>
        new(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase($"circulars-{Guid.NewGuid():N}").Options);

    private static ICurrentUser Staff(Guid? userId = null)
    {
        var current = new Mock<ICurrentUser>();
        current.SetupGet(u => u.UserId).Returns(userId ?? Guid.NewGuid());
        current.SetupGet(u => u.OrganizationId).Returns((Guid?)null);
        return current.Object;
    }

    private static ICurrentUser Member(Guid organizationId, Guid userId)
    {
        var current = new Mock<ICurrentUser>();
        current.SetupGet(u => u.UserId).Returns(userId);
        current.SetupGet(u => u.OrganizationId).Returns(organizationId);
        return current.Object;
    }

    private static readonly IAuditService Audit = Mock.Of<IAuditService>();

    /// <summary>One domain, one competency, the three course levels on bậc 1–6, every bậc with a requirement.</summary>
    private static CircularContent Small(int domain = 1, string name = "Dữ liệu")
    {
        var content = CircularRules.Empty();
        content.Domains.Add(new CircularDomainContent
        {
            Number = domain,
            Name = name,
            Competencies =
            {
                new CircularCompetencyContent
                {
                    Code = $"{domain}.1",
                    Name = "Tìm kiếm",
                    Description = "Tìm và lọc thông tin.",
                    Levels = Enumerable.Range(1, 6).Select(b => new CircularLevelContent
                    {
                        Bac = b, Tier = "Bậc", Context = "Người học có thể:", Outcomes = { $"Yêu cầu bậc {b}" },
                    }).ToList(),
                },
            },
        });
        return content;
    }

    private static async Task<PlatformCircular> AddAsync(AppDbContext db, string number, string status, bool isDefault = false, CircularContent? content = null)
    {
        var circular = new PlatformCircular
        {
            DocumentNumber = number,
            Title = "Khung năng lực số",
            Status = status,
            IsDefault = isDefault,
            Content = CircularRules.Serialize(CircularRules.Normalize(content ?? Small())),
            PublishedAt = status == CircularStatus.Draft ? null : DateTimeOffset.UtcNow,
        };
        db.PlatformCirculars.Add(circular);
        await db.SaveChangesAsync();
        return circular;
    }

    // ── Rules ──────────────────────────────────────────────────────────────────────────────────────

    [Fact]
    public void The_seed_file_is_a_complete_circular()
    {
        var problems = CircularRules.Problems(Tt02Framework.Content());
        problems.Should().NotContain(p => p.Severity == CircularRules.Error || p.Severity == CircularRules.Gap);
        CircularRules.Counts(Tt02Framework.Content()).Should().Be((6, 24, 421));
        Tt02Framework.Framework().Name.Should().Be("Thông tư 02/2025/TT-BGDĐT");
        Tt02Framework.Framework().BacsOf(3).Should().Equal(5, 6);
    }

    [Fact]
    public void Problems_tell_errors_from_gaps_and_warnings()
    {
        var content = Small();
        content.Domains[0].Competencies.Add(new CircularCompetencyContent { Code = "2.1", Name = "" });
        content.Domains[0].Competencies.Add(new CircularCompetencyContent { Code = "1.1", Name = "Trùng mã" });
        content.Domains[0].Competencies[0].Levels.RemoveAll(l => l.Bac == 4);

        var problems = CircularRules.Problems(CircularRules.Normalize(content));

        problems.Where(p => p.Severity == CircularRules.Error).Select(p => p.Message).Should()
            .Contain(m => m.Contains("2.1") && m.Contains("bắt đầu bằng 1"))
            .And.Contain(m => m.Contains("hai năng lực cùng mã 1.1"));
        problems.Should().Contain(p => p.Severity == CircularRules.Gap && p.Competency == "1.1" && p.Bac == 4);
        problems.Should().Contain(p => p.Severity == CircularRules.Gap && p.Competency == "2.1" && p.Message.Contains("chưa có tên"));
        problems.Should().Contain(p => p.Severity == CircularRules.Warning && p.Message.Contains("M2"));
    }

    [Fact]
    public void Normalize_trims_drops_empty_lines_and_orders_everything()
    {
        var content = Small();
        content.Domains.Insert(0, new CircularDomainContent { Number = 3, Name = "  Sáng tạo  " });
        content.Domains[1].Competencies[0].Levels.Reverse();
        content.Domains[1].Competencies[0].Levels[0].Outcomes.AddRange(new[] { "   ", "  Thêm  " });
        content.SystemLevels["2"].Bac = new List<int> { 4, 3, 4 };

        var normalized = CircularRules.Normalize(content);

        normalized.Domains.Select(d => d.Number).Should().Equal(1, 3);
        normalized.Domains[1].Name.Should().Be("Sáng tạo");
        normalized.Domains[0].Competencies[0].Levels.Select(l => l.Bac).Should().Equal(1, 2, 3, 4, 5, 6);
        normalized.Domains[0].Competencies[0].Levels[5].Outcomes.Should().Equal("Yêu cầu bậc 6", "Thêm");
        normalized.SystemLevels["2"].Bac.Should().Equal(3, 4);
        normalized.SystemLevels["2"].Name.Should().Be("Trung cấp");
    }

    // ── What the AI is given ───────────────────────────────────────────────────────────────────────

    [Fact]
    public void The_AI_gets_the_chosen_circulars_bac_and_name()
    {
        var content = Small(5, "Giải quyết vấn đề");
        content.SystemLevels["2"].Bac = new List<int> { 4 };
        var framework = new CircularFramework(Guid.NewGuid(), "05/2027/TT-BGDĐT", "Sửa đổi", CircularRules.Normalize(content));

        var (request, competencies) = ContentAiRequests.Build(
            new ModuleContentAiInput { CourseCode = "M5-I", ModuleIndex = 0, Lessons = { new() { Html = "<p>x</p>" } } },
            framework, new HtmlContentSanitizer());

        request.CircularName.Should().Be("Thông tư 05/2027/TT-BGDĐT");
        request.Bacs.Should().Equal(4);
        competencies.Single().Bac.Should().Be("4");
        competencies.Single().Outcomes.Select(o => o.Id).Should().Equal("5.1-b4-1");

        var missing = () => ContentAiRequests.Build(new ModuleContentAiInput { CourseCode = "M2-F" }, framework, new HtmlContentSanitizer());
        missing.Should().Throw<BadRequestException>().Which.Errors.Single().Code.Should().Be("CIRCULAR_DOMAIN_MISSING");
    }

    [Fact]
    public async Task A_company_scans_with_its_choice_while_published_else_the_default()
    {
        await using var db = NewDb();
        var standard = await AddAsync(db, "02/2025/TT-BGDĐT", CircularStatus.Published, isDefault: true);
        var amended = await AddAsync(db, "05/2027/TT-BGDĐT", CircularStatus.Published);
        var draft = await AddAsync(db, "09/2028/TT-BGDĐT", CircularStatus.Draft);
        var orgId = Guid.NewGuid();
        var company = new ContentAiCirculars(db, Member(orgId, Guid.NewGuid()));

        (await company.ResolveAsync(null)).Id.Should().Be(standard.Id);
        db.SystemSettings.Add(new SystemSetting { OrganizationId = orgId, Key = CircularRules.CompanySettingKey, Value = CircularRules.WriteChoice(amended.Id) });
        await db.SaveChangesAsync();
        (await company.ResolveAsync(null)).Id.Should().Be(amended.Id);
        (await company.ResolveAsync(standard.Id)).Id.Should().Be(standard.Id);

        // A draft is only for DigiTalent staff to try.
        var draftForCompany = () => company.ResolveAsync(draft.Id);
        (await draftForCompany.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("CIRCULAR_NOT_AVAILABLE");
        (await new ContentAiCirculars(db, Staff()).ResolveAsync(draft.Id)).Id.Should().Be(draft.Id);

        // The chosen circular is archived: back to the default until the company chooses again.
        amended.Status = CircularStatus.Archived;
        await db.SaveChangesAsync();
        (await company.ResolveAsync(null)).Id.Should().Be(standard.Id);
    }

    [Fact]
    public async Task Without_a_published_circular_the_AI_says_so()
    {
        await using var db = NewDb();
        await AddAsync(db, "02/2025/TT-BGDĐT", CircularStatus.Draft);
        var act = () => new ContentAiCirculars(db, Staff()).ResolveAsync(null);
        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("CIRCULAR_NOT_CONFIGURED");
    }

    // ── Platform Admin ─────────────────────────────────────────────────────────────────────────────

    [Fact]
    public async Task An_amending_circular_starts_as_a_copy_and_publishing_needs_it_complete()
    {
        await using var db = NewDb();
        var standard = await AddAsync(db, "02/2025/TT-BGDĐT", CircularStatus.Published, isDefault: true, Tt02Framework.Content());
        var admin = Staff();

        var created = await new CreatePlatformCircularUseCase(db, admin, Audit).ExecuteAsync(new CreatePlatformCircularUseCaseInput
        {
            DocumentNumber = " 05/2027/TT-BGDĐT ",
            Title = "Sửa đổi, bổ sung Khung năng lực số",
            BasedOnId = standard.Id,
            IssuedOn = new DateOnly(2027, 2, 1),
        });
        created.Status.Should().Be(CircularStatus.Draft);
        created.DocumentNumber.Should().Be("05/2027/TT-BGDĐT");
        created.BasedOnName.Should().Be("Thông tư 02/2025/TT-BGDĐT");
        created.Competencies.Should().Be(24);
        created.Gaps.Should().Be(0);

        // The same number twice is refused while both are in use.
        var twice = () => new CreatePlatformCircularUseCase(db, admin, Audit).ExecuteAsync(new CreatePlatformCircularUseCaseInput
        {
            DocumentNumber = "05/2027/TT-BGDĐT", Title = "Lặp",
        });
        (await twice.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("CIRCULAR_NUMBER_TAKEN");

        // A gap saved in the draft blocks publishing.
        var content = created.Content;
        content.Domains[0].Competencies[0].Levels.Single(l => l.Bac == 3).Outcomes.Clear();
        var saved = await new UpdatePlatformCircularUseCase(db, admin, Audit).ExecuteAsync(new UpdatePlatformCircularUseCaseInput
        {
            Id = created.Id, Revision = created.Revision, DocumentNumber = created.DocumentNumber, Title = created.Title, Content = content,
        });
        saved.Revision.Should().Be(created.Revision + 1);
        saved.Problems.Should().Contain(p => p.Severity == CircularRules.Gap && p.Competency == "1.1" && p.Bac == 3);
        var publish = () => new PublishPlatformCircularUseCase(db, admin, Audit).ExecuteAsync(new PublishPlatformCircularUseCaseInput { Id = created.Id });
        (await publish.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("CIRCULAR_INCOMPLETE");

        content.Domains[0].Competencies[0].Levels.Single(l => l.Bac == 3).Outcomes.Add("Bổ sung yêu cầu mới");
        await new UpdatePlatformCircularUseCase(db, admin, Audit).ExecuteAsync(new UpdatePlatformCircularUseCaseInput
        {
            Id = created.Id, Revision = saved.Revision, DocumentNumber = created.DocumentNumber, Title = created.Title, Content = content,
        });
        var published = await new PublishPlatformCircularUseCase(db, admin, Audit).ExecuteAsync(new PublishPlatformCircularUseCaseInput { Id = created.Id });
        published.Status.Should().Be(CircularStatus.Published);
        published.IsDefault.Should().BeFalse("Circular 02 stays the default");
    }

    [Fact]
    public async Task A_published_circular_is_edited_in_place_but_stays_complete_and_never_overwrites_a_newer_save()
    {
        await using var db = NewDb();
        var circular = await AddAsync(db, "02/2025/TT-BGDĐT", CircularStatus.Published, isDefault: true);
        var admin = Staff();
        var detail = await new GetPlatformCircularUseCase(db).ExecuteAsync(new GetPlatformCircularUseCaseInput { Id = circular.Id });

        var content = detail.Content;
        content.Domains[0].Competencies[0].Levels[0].Outcomes[0] = "Sửa câu chữ";
        var input = new UpdatePlatformCircularUseCaseInput
        {
            Id = circular.Id, Revision = detail.Revision, DocumentNumber = detail.DocumentNumber, Title = detail.Title, Content = content,
        };
        var saved = await new UpdatePlatformCircularUseCase(db, admin, Audit).ExecuteAsync(input);
        saved.Status.Should().Be(CircularStatus.Published);
        saved.Content.Domains[0].Competencies[0].Levels[0].Outcomes[0].Should().Be("Sửa câu chữ");

        // Someone saved meanwhile: the old revision is refused.
        var stale = () => new UpdatePlatformCircularUseCase(db, admin, Audit).ExecuteAsync(input);
        (await stale.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("CIRCULAR_REVISION_CHANGED");

        // Companies use it right away: a gap is refused instead of being saved.
        content.Domains[0].Competencies[0].Levels[0].Outcomes.Clear();
        var gap = () => new UpdatePlatformCircularUseCase(db, admin, Audit).ExecuteAsync(new UpdatePlatformCircularUseCaseInput
        {
            Id = circular.Id, Revision = saved.Revision, DocumentNumber = saved.DocumentNumber, Title = saved.Title, Content = content,
        });
        (await gap.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("CIRCULAR_INCOMPLETE");
    }

    [Fact]
    public async Task There_is_always_one_default_and_it_cannot_be_archived()
    {
        await using var db = NewDb();
        var standard = await AddAsync(db, "02/2025/TT-BGDĐT", CircularStatus.Published, isDefault: true);
        var amended = await AddAsync(db, "05/2027/TT-BGDĐT", CircularStatus.Published);

        var archiveDefault = () => new ArchivePlatformCircularUseCase(db, Audit).ExecuteAsync(new ArchivePlatformCircularUseCaseInput { Id = standard.Id });
        (await archiveDefault.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("CIRCULAR_IS_DEFAULT");

        await new SetDefaultPlatformCircularUseCase(db, Audit).ExecuteAsync(new SetDefaultPlatformCircularUseCaseInput { Id = amended.Id });
        (await db.PlatformCirculars.AsNoTracking().Where(c => c.IsDefault).Select(c => c.Id).ToListAsync()).Should().Equal(amended.Id);

        var archived = await new ArchivePlatformCircularUseCase(db, Audit).ExecuteAsync(new ArchivePlatformCircularUseCaseInput { Id = standard.Id });
        archived.Status.Should().Be(CircularStatus.Archived);
        var edit = () => new UpdatePlatformCircularUseCase(db, Staff(), Audit).ExecuteAsync(new UpdatePlatformCircularUseCaseInput
        {
            Id = standard.Id, Revision = archived.Revision, DocumentNumber = archived.DocumentNumber, Title = archived.Title, Content = archived.Content,
        });
        (await edit.Should().ThrowAsync<ConflictException>()).Which.Code.Should().Be("CIRCULAR_ARCHIVED");

        var restored = await new RestorePlatformCircularUseCase(db, Audit).ExecuteAsync(new RestorePlatformCircularUseCaseInput { Id = standard.Id });
        restored.Status.Should().Be(CircularStatus.Published);
        restored.IsDefault.Should().BeFalse();
    }

    [Fact]
    public async Task The_first_published_circular_becomes_the_default()
    {
        await using var db = NewDb();
        var draft = await AddAsync(db, "02/2025/TT-BGDĐT", CircularStatus.Draft);
        var published = await new PublishPlatformCircularUseCase(db, Staff(), Audit).ExecuteAsync(new PublishPlatformCircularUseCaseInput { Id = draft.Id });
        published.IsDefault.Should().BeTrue();
        published.PublishedAt.Should().NotBeNull();
    }

    // ── The company's choice ───────────────────────────────────────────────────────────────────────

    [Fact]
    public async Task Who_edits_the_company_courses_chooses_for_the_whole_company()
    {
        await using var db = NewDb();
        var standard = await AddAsync(db, "02/2025/TT-BGDĐT", CircularStatus.Published, isDefault: true);
        var amended = await AddAsync(db, "05/2027/TT-BGDĐT", CircularStatus.Published);
        var draft = await AddAsync(db, "09/2028/TT-BGDĐT", CircularStatus.Draft);
        var orgId = Guid.NewGuid();
        var ownerRole = new Role { Code = "OWNER", Name = "Owner" };
        var owner = new User { OrganizationId = orgId, Email = "o@x.vn", Status = "ACTIVE" };
        db.AddRange(ownerRole, owner, new UserRole { UserId = owner.Id, RoleId = ownerRole.Id },
            new CourseOrder { OrganizationId = orgId, CourseId = Guid.NewGuid(), Amount = 100 });
        await db.SaveChangesAsync();
        var me = Member(orgId, owner.Id);

        var options = await new GetContentAiCircularsUseCase(db, me).ExecuteAsync(new GetContentAiCircularsUseCaseInput());
        options.Company.Should().BeTrue();
        options.CanChoose.Should().BeTrue("a company without R&D: the owner customises the courses");
        options.Items.Select(i => i.Id).Should().Equal(standard.Id, amended.Id);
        options.EffectiveId.Should().Be(standard.Id);

        var chosen = await new ChooseContentAiCircularUseCase(db, me, Audit).ExecuteAsync(new ChooseContentAiCircularUseCaseInput { CircularId = amended.Id });
        chosen.ChosenId.Should().Be(amended.Id);
        chosen.EffectiveId.Should().Be(amended.Id);

        var pickDraft = () => new ChooseContentAiCircularUseCase(db, me, Audit).ExecuteAsync(new ChooseContentAiCircularUseCaseInput { CircularId = draft.Id });
        (await pickDraft.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("CIRCULAR_NOT_AVAILABLE");

        // Archived since: the company is told, and scans with the default.
        amended.Status = CircularStatus.Archived;
        await db.SaveChangesAsync();
        var after = await new GetContentAiCircularsUseCase(db, me).ExecuteAsync(new GetContentAiCircularsUseCaseInput());
        after.ChosenUnavailable.Should().BeTrue();
        after.EffectiveId.Should().Be(standard.Id);
        (await CircularRules.CompaniesChoosingAsync(db)).Should().ContainKey(amended.Id).WhoseValue.Should().Be(1);

        var reset = await new ChooseContentAiCircularUseCase(db, me, Audit).ExecuteAsync(new ChooseContentAiCircularUseCaseInput { CircularId = null });
        reset.ChosenId.Should().BeNull();
        (await db.SystemSettings.AnyAsync(s => s.Key == CircularRules.CompanySettingKey)).Should().BeFalse();
    }

    [Fact]
    public async Task DigiTalent_staff_see_the_drafts_and_keep_their_pick_in_the_browser()
    {
        await using var db = NewDb();
        await AddAsync(db, "02/2025/TT-BGDĐT", CircularStatus.Published, isDefault: true);
        await AddAsync(db, "09/2028/TT-BGDĐT", CircularStatus.Draft);
        var options = await new GetContentAiCircularsUseCase(db, Staff()).ExecuteAsync(new GetContentAiCircularsUseCaseInput());
        options.Company.Should().BeFalse();
        options.Items.Select(i => i.Status).Should().Equal(CircularStatus.Published, CircularStatus.Draft);

        var choose = () => new ChooseContentAiCircularUseCase(db, Staff(), Audit).ExecuteAsync(new ChooseContentAiCircularUseCaseInput());
        (await choose.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("CIRCULAR_CHOICE_NO_COMPANY");
    }

    [Fact]
    public async Task The_whole_circular_can_be_read_beside_the_picker()
    {
        await using var db = NewDb();
        var standard = await AddAsync(db, "02/2025/TT-BGDĐT", CircularStatus.Published, isDefault: true);
        var draft = await AddAsync(db, "09/2028/TT-BGDĐT", CircularStatus.Draft);
        var archived = await AddAsync(db, "01/2024/TT-BGDĐT", CircularStatus.Archived);
        var orgId = Guid.NewGuid();
        var ownerRole = new Role { Code = "OWNER", Name = "Owner" };
        var owner = new User { OrganizationId = orgId, Email = "o@x.vn", Status = "ACTIVE" };
        db.AddRange(ownerRole, owner, new UserRole { UserId = owner.Id, RoleId = ownerRole.Id },
            new CourseOrder { OrganizationId = orgId, CourseId = Guid.NewGuid(), Amount = 100 });
        await db.SaveChangesAsync();
        var read = (ICurrentUser who, Guid id) => new GetContentAiCircularUseCase(db, who).ExecuteAsync(new GetContentAiCircularUseCaseInput { Id = id });

        var text = await read(Member(orgId, owner.Id), standard.Id);
        text.Name.Should().Be("Thông tư 02/2025/TT-BGDĐT");
        text.IsDefault.Should().BeTrue();
        text.Content.Domains.Single().Competencies.Single().Levels.Should().HaveCount(6);

        // A company reads only what it can scan with; staff also read the drafts; nobody reads an archived one.
        await FluentActions.Awaiting(() => read(Member(orgId, owner.Id), draft.Id)).Should().ThrowAsync<NotFoundException>();
        (await read(Staff(), draft.Id)).Status.Should().Be(CircularStatus.Draft);
        await FluentActions.Awaiting(() => read(Staff(), archived.Id)).Should().ThrowAsync<NotFoundException>();

        // Same people as the picker: a company that bought nothing has no course customisation yet.
        var other = Guid.NewGuid();
        var stranger = new User { OrganizationId = other, Email = "s@x.vn", Status = "ACTIVE" };
        db.AddRange(stranger, new UserRole { UserId = stranger.Id, RoleId = ownerRole.Id });
        await db.SaveChangesAsync();
        await FluentActions.Awaiting(() => read(Member(other, stranger.Id), standard.Id)).Should().ThrowAsync<ForbiddenException>();
    }

    // ── Seed ───────────────────────────────────────────────────────────────────────────────────────

    [Fact]
    public async Task The_seed_adds_circular_02_once_and_never_overwrites_edits()
    {
        await using var db = NewDb();
        await CircularSeeder.SeedAsync(db);
        var seeded = await db.PlatformCirculars.SingleAsync();
        seeded.Status.Should().Be(CircularStatus.Published);
        seeded.IsDefault.Should().BeTrue();
        seeded.EffectiveOn.Should().Be(new DateOnly(2025, 3, 11));
        CircularRules.Counts(CircularRules.Parse(seeded.Content)).Competencies.Should().Be(24);

        seeded.Title = "Đã sửa";
        await db.SaveChangesAsync();
        await CircularSeeder.SeedAsync(db);
        (await db.PlatformCirculars.SingleAsync()).Title.Should().Be("Đã sửa");
    }
}
