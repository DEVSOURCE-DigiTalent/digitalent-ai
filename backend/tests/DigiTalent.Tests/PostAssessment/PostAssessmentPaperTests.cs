using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.UseCases.PostAssessment;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.PostAssessment;

/// <summary>
/// Đánh giá sau học, G2 + G3: a paper made of blocks, handing it out, doing it (documents, recordings piece by piece) and
/// handing it in — and every contradiction the server refuses.
/// </summary>
public class PostAssessmentPaperTests
{
    internal static readonly byte[] Docx = { 0x50, 0x4B, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13 };
    internal static readonly byte[] Webm = { 0x1A, 0x45, 0xDF, 0xA3, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13 };
    private static readonly byte[] Mp3 = { 0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 };

    private const string Reason = "Nhân viên nghỉ phép tuần này";

    /// <summary>An open campaign over Sales and Ops with the Sales task, signed in as its head.</summary>
    internal static async Task<(World World, Guid TaskId)> OpenAsync()
    {
        var world = new World();
        var campaign = await world.OpenedAsync(world.Sales, world.Ops);
        world.SignIn(world.Minh);
        return (world, campaign.Tasks.Single(t => t.DepartmentId == world.Sales.Id).Id);
    }

    internal static async Task<string> CodeOf(Func<Task> act)
    {
        try
        {
            await act();
        }
        catch (BadRequestException ex)
        {
            return ex.Errors.FirstOrDefault()?.Code ?? ex.Message;
        }
        catch (ConflictException ex)
        {
            return ex.Code ?? ex.Message;
        }
        catch (NotFoundException)
        {
            return "404";
        }
        catch (ForbiddenException)
        {
            return "403";
        }
        return "OK";
    }

    internal static PaperQuestionInput Question(World world, decimal points = 2) => new()
    {
        Id = Guid.NewGuid(), CompetencyId = world.Search.Id, Text = "Nguồn nào đáng tin nhất?", Points = points,
        Options = new() { new() { Id = Guid.NewGuid(), Text = "Trang chính phủ", IsCorrect = true }, new() { Id = Guid.NewGuid(), Text = "Diễn đàn" } },
    };

    internal static PaperRubricItemInput Rubric(World world, decimal points = 10) => new()
    {
        Id = Guid.NewGuid(), CompetencyId = world.Search.Id, Title = "Tìm đúng nguồn", Description = "Nêu được nguồn và lý do chọn", MaxPoints = points,
    };

    internal static async Task<PaperSectionDto> BlockAsync(World world, Guid taskId, string kind, Action<UpdatePaperSectionUseCaseInput>? change = null)
    {
        var added = await world.AddSection().ExecuteAsync(new AddPaperSectionUseCaseInput { TaskId = taskId, Kind = kind });
        var section = added.Sections[^1];
        var input = new UpdatePaperSectionUseCaseInput
        {
            TaskId = taskId, SectionId = section.Id, Prompt = "Làm theo yêu cầu dưới đây", Settings = section.Settings,
            Rubric = new() { Rubric(world) }, Questions = new() { Question(world) },
        };
        change?.Invoke(input);
        var saved = await world.SaveSection().ExecuteAsync(input);
        return saved.Sections.Single(s => s.Id == section.Id);
    }

    private static UploadPaperMaterialUseCaseInput Material(Guid taskId, Guid sectionId, byte[] content, string name) =>
        new() { TaskId = taskId, SectionId = sectionId, Content = new MemoryStream(content), FileName = name, Length = content.Length };

    /// <summary>A complete paper: multiple choice, essay, file, video; handed to An, who started it.</summary>
    internal static async Task<(World World, Guid TaskId, Guid AssignmentId, Dictionary<string, PaperSectionDto> Blocks)> StartedAsync()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        var blocks = new Dictionary<string, PaperSectionDto>();
        foreach (var kind in new[] { "MULTIPLE_CHOICE", "ESSAY", "FILE_UPLOAD", "VIDEO_PRESENTATION" })
        {
            blocks[kind] = await BlockAsync(world, taskId, kind);
        }
        await world.Assign().ExecuteAsync(new AssignPaperUseCaseInput { TaskId = taskId, EmployeeIds = new() { world.An.Id }, DueDate = World.Today.AddDays(5) });
        world.SignIn(world.An);
        var mine = (await world.MyPapers().ExecuteAsync(new GetMyPapersUseCaseInput())).Single();
        await world.Start().ExecuteAsync(new StartMyPaperUseCaseInput { AssignmentId = mine.Id });
        return (world, taskId, mine.Id, blocks);
    }

    internal static async Task<List<AnswerFileDto>> RecordAsync(World world, Guid assignmentId, Guid sectionId, params byte[][] chunks)
    {
        var track = (await world.StartRecording().ExecuteAsync(new StartAnswerRecordingUseCaseInput
        {
            AssignmentId = assignmentId, SectionId = sectionId, Tracks = new() { new() { Kind = "CAMERA", ContentType = "video/webm;codecs=vp9,opus" } },
        })).Single();
        for (var i = 0; i < chunks.Length; i++)
        {
            await world.AppendRecording().ExecuteAsync(new AppendAnswerRecordingUseCaseInput
            {
                AssignmentId = assignmentId, FileId = track.Id, Seq = i, Content = new MemoryStream(chunks[i]),
            });
        }
        return await world.EndRecording().ExecuteAsync(new EndAnswerRecordingUseCaseInput
        {
            AssignmentId = assignmentId, FileId = track.Id, ChunkCount = chunks.Length, DurationMs = 60_000,
        });
    }

    internal static SubmitMyPaperUseCaseInput Answers(Guid assignmentId, Dictionary<string, PaperSectionDto> blocks, bool right = true)
    {
        var question = blocks["MULTIPLE_CHOICE"].Questions.Single();
        return new SubmitMyPaperUseCaseInput
        {
            AssignmentId = assignmentId,
            Answers = new()
            {
                new() { SectionId = blocks["MULTIPLE_CHOICE"].Id, Choices = new() { [question.Id] = question.Options.Single(o => o.IsCorrect == right).Id } },
                new() { SectionId = blocks["ESSAY"].Id, Text = "Tôi đối chiếu số liệu với báo cáo của Tổng cục Thống kê." },
            },
        };
    }

    [Fact]
    public async Task EveryPreset_StartsAPaperWhoseBlocksFitTheirKind()
    {
        var (world, taskId) = await OpenAsync();
        var sources = await world.PaperSources().ExecuteAsync(new GetPaperSourcesUseCaseInput { TaskId = taskId });
        sources.Presets.Should().HaveCountGreaterThanOrEqualTo(5);

        foreach (var preset in sources.Presets)
        {
            var paper = await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput
            {
                TaskId = taskId, Source = PaperSource.Preset, PresetCode = preset.Code, Replace = true,
            });
            paper.Sections.Select(s => s.Kind).Should().Equal(preset.SectionKinds);
            paper.Sections.Where(s => s.Kind != "MULTIPLE_CHOICE").Should().OnlyContain(s => s.Rubric.Count > 0, "a score sheet to start from");
        }
        world.Db.PracticalTaskTemplates.Count(p => p.ManagerTaskId == taskId && p.Status != Statuses.TaskTemplate.Archived)
            .Should().Be(1, "the papers replaced are archived");
        (await CodeOf(() => world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank })))
            .Should().Be("PAPER_EXISTS", "a paper being written is never thrown away without asking");
        (await CodeOf(() => world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = "MAGIC", Replace = true })))
            .Should().Be("SOURCE_INVALID");
    }

    [Fact]
    public async Task ThePaper_SaysWhatIsMissing_AndIsNotHandedOutBefore()
    {
        var (world, taskId) = await OpenAsync();
        var empty = await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        empty.Problems.Should().ContainSingle(p => p.Code == PaperChecker.NoSection);

        var question = await BlockAsync(world, taskId, "MULTIPLE_CHOICE", s =>
        {
            s.Questions![0].Options![1].IsCorrect = true; // two right answers
        });
        var audio = await BlockAsync(world, taskId, "AUDIO_SCENARIO", s => { s.Prompt = " "; s.Rubric![0].CompetencyId = null; });
        var paper = (await world.GetPaper().ExecuteAsync(new GetPaperUseCaseInput { TaskId = taskId })).Paper!;
        paper.Problems.Select(p => (p.SectionId, p.Code)).Should().BeEquivalentTo(new (Guid?, string)[]
        {
            (question.Id, PaperChecker.QuestionInvalid), (audio.Id, PaperChecker.PromptMissing),
            (audio.Id, PaperChecker.MaterialMissing), (audio.Id, PaperChecker.RubricInvalid),
        });
        (await CodeOf(() => world.Assign().ExecuteAsync(new AssignPaperUseCaseInput
        {
            TaskId = taskId, EmployeeIds = new() { world.An.Id }, DueDate = World.Today.AddDays(5),
        }))).Should().Be("PAPER_INCOMPLETE");

        await world.UploadMaterial().ExecuteAsync(Material(taskId, audio.Id, Mp3, "cuoc-goi.mp3"));
        await world.SaveSection().ExecuteAsync(new UpdatePaperSectionUseCaseInput
        {
            TaskId = taskId, SectionId = audio.Id, Prompt = "Bạn trả lời khách thế nào?", Settings = new() { AnswerMode = "AUDIO", MaxMinutes = 2 }, Rubric = new() { Rubric(world) },
        });
        var done = await world.SaveSection().ExecuteAsync(new UpdatePaperSectionUseCaseInput
        {
            TaskId = taskId, SectionId = question.Id, Questions = new() { Question(world, 2.5m) },
        });
        done.Problems.Should().BeEmpty();
        done.TotalPoints.Should().Be(12.5m);
        done.Sections.Single(s => s.Id == audio.Id).Material!.Url.Should().Contain("sig=");
    }

    [Fact]
    public async Task ABlock_RefusesWhatItCannotBe()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        var essay = await BlockAsync(world, taskId, "ESSAY");
        var video = await BlockAsync(world, taskId, "VIDEO_SCENARIO", s => s.Settings = new() { AnswerMode = "VIDEO", Source = "BOTH", MaxMinutes = 3 });
        video.Settings.Source.Should().Be("CAMERA", "only a presentation may show the screen");

        Task Save(Guid id, Action<UpdatePaperSectionUseCaseInput> change)
        {
            var input = new UpdatePaperSectionUseCaseInput { TaskId = taskId, SectionId = id, Prompt = "Đề" };
            change(input);
            return world.SaveSection().ExecuteAsync(input);
        }
        (await CodeOf(() => Save(essay.Id, s => s.Settings = new() { AnswerMode = "VIDEO" }))).Should().Be("SECTION_SETTINGS_INVALID");
        (await CodeOf(() => Save(video.Id, s => s.Settings = new() { AnswerMode = "VIDEO", MaxMinutes = 31 }))).Should().Be("SECTION_SETTINGS_INVALID");
        (await CodeOf(() => Save(essay.Id, s => s.Rubric = new() { new() { Id = Guid.NewGuid(), CompetencyId = world.Evaluate.Id, Title = "Khác", MaxPoints = 5 } })))
            .Should().Be("CRITERION_NOT_IN_CAMPAIGN");
        (await CodeOf(() => world.AddSection().ExecuteAsync(new AddPaperSectionUseCaseInput { TaskId = taskId, Kind = "POEM" }))).Should().Be("SECTION_KIND_INVALID");
        (await CodeOf(() => world.UploadMaterial().ExecuteAsync(Material(taskId, video.Id, Mp3, "a.mp3")))).Should().Be(AssessmentFileRules.TypeCode);
        (await CodeOf(() => world.UploadMaterial().ExecuteAsync(Material(taskId, video.Id, Mp3, "a.mp4")))).Should().Be(AssessmentFileRules.ContentCode, "a renamed file");
        (await CodeOf(() => world.UploadMaterial().ExecuteAsync(Material(taskId, essay.Id, Docx, "virus.exe")))).Should().Be(AssessmentFileRules.TypeCode);
        world.Storage.Files.Should().BeEmpty("nothing refused is kept");

        new UpdatePaperSectionUseCaseValidator().Validate(new UpdatePaperSectionUseCaseInput
        {
            Rubric = new() { new() { Title = "A", MaxPoints = 0 }, new() { Title = "B", MaxPoints = 0.1m }, new() { Title = "C", MaxPoints = 101 } },
        }).Errors.Should().HaveCount(3);
    }

    [Fact]
    public async Task Blocks_MoveRemoveAndComeBack()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        var a = await BlockAsync(world, taskId, "ESSAY");
        var b = await BlockAsync(world, taskId, "FILE_UPLOAD");
        var c = await BlockAsync(world, taskId, "MULTIPLE_CHOICE");

        var moved = await world.MoveSection().ExecuteAsync(new MovePaperSectionUseCaseInput { TaskId = taskId, SectionId = c.Id, ToIndex = 0 });
        moved.Sections.Select(s => s.Id).Should().Equal(c.Id, a.Id, b.Id);
        var removed = await world.RemoveSection().ExecuteAsync(new RemovePaperSectionUseCaseInput { TaskId = taskId, SectionId = a.Id });
        removed.Sections.Select(s => s.Id).Should().Equal(c.Id, b.Id);
        var back = await world.RemoveSection().ExecuteAsync(new RemovePaperSectionUseCaseInput { TaskId = taskId, SectionId = a.Id, Restore = true });
        back.Sections.Select(s => s.Id).Should().Equal(c.Id, a.Id, b.Id);
        back.Sections[1].Rubric.Should().HaveCount(1, "with what was in it");
    }

    [Fact]
    public async Task OnlyWhoeverRunsTheTask_WritesThePaper()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });

        world.SignIn(world.Lan); // heads Ops
        (await CodeOf(() => world.GetPaper().ExecuteAsync(new GetPaperUseCaseInput { TaskId = taskId }))).Should().Be("404");
        world.SignInAsOwner();
        (await world.GetPaper().ExecuteAsync(new GetPaperUseCaseInput { TaskId = taskId })).CanEdit.Should().BeFalse();
        (await CodeOf(() => world.AddSection().ExecuteAsync(new AddPaperSectionUseCaseInput { TaskId = taskId, Kind = "ESSAY" }))).Should().Be("TASK_NOT_YOURS");

        var campaignId = world.Db.PostAssessmentManagerTasks.Single(t => t.Id == taskId).CampaignId;
        await world.Handler().ExecuteAsync(new SetPostAssessmentTaskHandlerUseCaseInput { CampaignId = campaignId, TaskId = taskId, ByOwner = true });
        (await CodeOf(() => world.AddSection().ExecuteAsync(new AddPaperSectionUseCaseInput { TaskId = taskId, Kind = "ESSAY" }))).Should().Be("OK");
        world.SignIn(world.Minh);
        (await CodeOf(() => world.AddSection().ExecuteAsync(new AddPaperSectionUseCaseInput { TaskId = taskId, Kind = "ESSAY" }))).Should().Be("404");
    }

    [Fact]
    public async Task ACopiedPaper_KeepsTheContent_ButNotCriteriaOfAnotherCampaign()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        await BlockAsync(world, taskId, "MULTIPLE_CHOICE");
        var essay = await BlockAsync(world, taskId, "ESSAY");
        await world.UploadMaterial().ExecuteAsync(Material(taskId, essay.Id, Docx, "mau.docx"));
        var source = world.Db.PracticalTaskTemplates.Single(p => p.ManagerTaskId == taskId);

        world.SignInAsOwner();
        var form = world.Form(world.Sales);
        form.Criteria[0].CompetencyId = world.Evaluate.Id;
        var draft = await world.Create().ExecuteAsync(form);
        var next = await world.Open().ExecuteAsync(new OpenPostAssessmentCampaignUseCaseInput { CampaignId = draft.Id });
        var nextTask = next.Tasks.Single(t => t.Kind == PostAssessments.TaskKind.Department).Id;
        world.SignIn(world.Minh);
        (await world.PaperSources().ExecuteAsync(new GetPaperSourcesUseCaseInput { TaskId = nextTask })).Copies.Should().ContainSingle(c => c.Id == source.Id);

        var copy = await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = nextTask, Source = PaperSource.Copy, CopyFromId = source.Id });

        copy.Sections.Should().HaveCount(2);
        copy.Sections[0].Questions.Single().Text.Should().Be("Nguồn nào đáng tin nhất?");
        copy.Sections[0].Questions.Single().CompetencyId.Should().BeNull("the next campaign does not assess it");
        copy.Sections[1].Material!.FileName.Should().Be("mau.docx");
        copy.Problems.Should().Contain(p => p.Code == PaperChecker.CriterionNotCovered);
        world.SignIn(world.Lan);
        (await CodeOf(() => world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = nextTask, Source = PaperSource.Copy, CopyFromId = source.Id })))
            .Should().Be("404");
    }

    [Fact]
    public async Task Assigning_ChecksPeopleAndDates_ThenLocksThePaper()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        var essay = await BlockAsync(world, taskId, "ESSAY");
        Task Give(DateOnly due, params Employee[] people) => world.Assign().ExecuteAsync(new AssignPaperUseCaseInput
        {
            TaskId = taskId, EmployeeIds = people.Select(p => p.Id).ToList(), DueDate = due,
        });

        var due = World.Today.AddDays(5);
        (await CodeOf(() => Give(due, world.Minh))).Should().Be("SELF_ASSESSMENT");
        (await CodeOf(() => Give(due, world.Dung))).Should().Be("EMPLOYEE_NOT_IN_DEPARTMENT");
        (await CodeOf(() => Give(due, world.Binh))).Should().Be("COURSE_NOT_COMPLETED");
        (await CodeOf(() => Give(World.Today.AddDays(22), world.An))).Should().Be("TASK_DUE_OUTSIDE_CAMPAIGN");
        (await CodeOf(() => Give(World.Today.AddDays(-1), world.An))).Should().Be("TASK_DUE_OUTSIDE_CAMPAIGN");
        world.Db.TaskAssignments.Should().BeEmpty("all or nothing");

        await Give(World.Today, world.An); // today counts until 23:59:59
        (await CodeOf(() => Give(due, world.An))).Should().Be("DUPLICATE_ASSIGNMENT");
        (await CodeOf(() => world.AddSection().ExecuteAsync(new AddPaperSectionUseCaseInput { TaskId = taskId, Kind = "ESSAY" }))).Should().Be("PAPER_LOCKED");
        (await CodeOf(() => world.RemoveSection().ExecuteAsync(new RemovePaperSectionUseCaseInput { TaskId = taskId, SectionId = essay.Id }))).Should().Be("PAPER_LOCKED");
        (await CodeOf(() => world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank, Replace = true }))).Should().Be("PAPER_LOCKED");

        var page = await world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = taskId });
        page.Task.Status.Should().Be(Statuses.PostAssessmentTask.Assigned);
        page.Task.AssignedCount.Should().Be(1);
        page.Paper!.Locked.Should().BeTrue();
        page.Assignments.Single().FullName.Should().Be("An");
        page.Eligible.Single(p => p.EmployeeId == world.An.Id).HasPaper.Should().BeTrue();
        world.Db.Notifications.Should().Contain(n => n.RecipientUserId == world.An.UserId && n.Type == PostAssessments.NotificationType.Assigned);

        world.Clock.At = World.Now.AddDays(8);
        (await CodeOf(() => Give(World.Today.AddDays(12), world.Chi))).Should().Be("ASSIGN_WINDOW_CLOSED");
    }

    [Fact]
    public async Task TakingBackTheLastPaper_UnlocksIt_AndAnExtensionStaysWithinTheReview()
    {
        var (world, taskId, assignmentId, _) = await StartedAsync();
        world.SignIn(world.Minh);
        Task Extend(DateOnly until) => world.Reopen().ExecuteAsync(new ReopenAssignmentUseCaseInput { TaskId = taskId, AssignmentId = assignmentId, Until = until, Reason = Reason });

        (await CodeOf(() => Extend(World.Today.AddDays(5)))).Should().Be("REOPEN_INVALID", "not later than now");
        (await CodeOf(() => Extend(World.Today.AddDays(32)))).Should().Be("REOPEN_INVALID", "after the review due date");
        world.Clock.At = World.Now.AddDays(9);
        world.SignIn(world.An);
        (await CodeOf(() => world.Start().ExecuteAsync(new StartMyPaperUseCaseInput { AssignmentId = assignmentId }))).Should().Be("SUBMISSION_CLOSED");
        world.SignIn(world.Minh);
        await Extend(World.Today.AddDays(25));
        world.SignIn(world.An);
        (await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId })).CanAnswer.Should().BeTrue();

        new CancelAssignmentUseCaseValidator().Validate(new CancelAssignmentUseCaseInput { Reason = "..........." }).IsValid.Should().BeFalse();
        world.SignIn(world.Minh);
        var list = await world.TakeBack().ExecuteAsync(new CancelAssignmentUseCaseInput { TaskId = taskId, AssignmentId = assignmentId, Reason = Reason });
        list.Single().Status.Should().Be(Statuses.TaskAssignment.Cancelled);
        (await CodeOf(() => world.TakeBack().ExecuteAsync(new CancelAssignmentUseCaseInput { TaskId = taskId, AssignmentId = assignmentId, Reason = Reason })))
            .Should().Be("ASSIGNMENT_CANCELLED");
        var page = await world.Task().ExecuteAsync(new GetPostAssessmentTaskUseCaseInput { TaskId = taskId });
        page.Task.Status.Should().Be(Statuses.PostAssessmentTask.Open);
        page.Paper!.Locked.Should().BeFalse("nobody has it any more");
        world.SignIn(world.An);
        (await world.MyPapers().ExecuteAsync(new GetMyPapersUseCaseInput())).Should().BeEmpty();
        (await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId })).CancelReason.Should().Be(Reason);
    }

    [Fact]
    public async Task TheEmployee_NeverSeesTheRightAnswers_AndOnlyTheirOwnPaper()
    {
        var (world, taskId, assignmentId, blocks) = await StartedAsync();

        var paper = await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId });
        paper.Sections.Should().HaveCount(4);
        paper.Sections.SelectMany(s => s.Questions).SelectMany(q => q.Options).Should().OnlyContain(o => o.IsCorrect == null);
        paper.Sections.SelectMany(s => s.Rubric).Should().OnlyContain(r => r.Description == string.Empty);

        world.SignIn(world.Binh);
        (await CodeOf(() => world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId }))).Should().Be("404");
        (await CodeOf(() => world.Submit().ExecuteAsync(Answers(assignmentId, blocks)))).Should().Be("404");

        // An becomes the head of Sales while holding the paper: the paper with its answers stays closed to An.
        world.Sales.ManagerEmployeeId = world.An.Id;
        world.Db.SaveChanges();
        world.SignIn(world.An);
        (await CodeOf(() => world.GetPaper().ExecuteAsync(new GetPaperUseCaseInput { TaskId = taskId }))).Should().Be("403");
    }

    [Fact]
    public async Task BeforeStarting_TheBlocksAreHidden()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        var file = await BlockAsync(world, taskId, "FILE_UPLOAD");
        await world.Assign().ExecuteAsync(new AssignPaperUseCaseInput { TaskId = taskId, EmployeeIds = new() { world.An.Id }, DueDate = World.Today.AddDays(5) });
        world.SignIn(world.An);
        var mine = (await world.MyPapers().ExecuteAsync(new GetMyPapersUseCaseInput())).Single();

        var paper = await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = mine.Id });

        paper.Sections.Should().BeEmpty();
        paper.SectionKinds.Should().Equal("FILE_UPLOAD");
        (await CodeOf(() => world.UploadAnswer().ExecuteAsync(Answer(mine.Id, file.Id, Docx, "bai.docx")))).Should().Be("NOT_STARTED");
    }

    internal static UploadAnswerFileUseCaseInput Answer(Guid assignmentId, Guid sectionId, byte[] content, string name) =>
        new() { AssignmentId = assignmentId, SectionId = sectionId, Content = new MemoryStream(content), FileName = name, Length = content.Length };

    [Fact]
    public async Task Files_FollowTheBlock_TypesAndCount()
    {
        var (world, _, assignmentId, blocks) = await StartedAsync();
        var block = blocks["FILE_UPLOAD"];
        (await CodeOf(() => world.UploadAnswer().ExecuteAsync(Answer(assignmentId, block.Id, Docx, "bang.xlsx")))).Should().Be(AssessmentFileRules.TypeCode, "the author takes Word and PDF");
        (await CodeOf(() => world.UploadAnswer().ExecuteAsync(Answer(assignmentId, block.Id, Docx, "bai.pdf")))).Should().Be(AssessmentFileRules.ContentCode);
        (await CodeOf(() => world.UploadAnswer().ExecuteAsync(Answer(assignmentId, blocks["ESSAY"].Id, Docx, "bai.docx")))).Should().Be("UPLOAD_NOT_ALLOWED");

        for (var i = 0; i < block.Settings.MaxFiles; i++)
        {
            await world.UploadAnswer().ExecuteAsync(Answer(assignmentId, block.Id, Docx, $"bai-{i}.docx"));
        }
        (await CodeOf(() => world.UploadAnswer().ExecuteAsync(Answer(assignmentId, block.Id, Docx, "thua.docx")))).Should().Be("TOO_MANY_FILES");
        var kept = world.Storage.Files.Count;
        var files = (await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId })).Answers.Single(a => a.SectionId == block.Id).Files;
        var left = await world.RemoveAnswer().ExecuteAsync(new RemoveAnswerFileUseCaseInput { AssignmentId = assignmentId, FileId = files[0].Id });
        left.Should().HaveCount(files.Count - 1);
        world.Storage.Files.Should().HaveCount(kept - 1, "a file taken out is deleted");
    }

    [Fact]
    public async Task ANewRecording_ReplacesTheOldOne_OnlyOnceItIsWhole()
    {
        var (world, _, assignmentId, blocks) = await StartedAsync();
        var block = blocks["VIDEO_PRESENTATION"].Id;
        Task<List<AnswerRecordingDto>> Begin(string kind = "CAMERA", string type = "video/webm") => world.StartRecording().ExecuteAsync(
            new StartAnswerRecordingUseCaseInput { AssignmentId = assignmentId, SectionId = block, Tracks = new() { new() { Kind = kind, ContentType = type } } });
        Task<AppendAnswerRecordingUseCaseOutput> Chunk(Guid id, int seq) => world.AppendRecording().ExecuteAsync(
            new AppendAnswerRecordingUseCaseInput { AssignmentId = assignmentId, FileId = id, Seq = seq, Content = new MemoryStream(Webm) });
        Task<List<AnswerFileDto>> End(Guid id, int chunks, long ms = 1000) => world.EndRecording().ExecuteAsync(
            new EndAnswerRecordingUseCaseInput { AssignmentId = assignmentId, FileId = id, ChunkCount = chunks, DurationMs = ms });

        (await CodeOf(() => Begin("SCREEN"))).Should().Be("RECORDING_TRACKS_INVALID");
        (await CodeOf(() => Begin(type: "text/html"))).Should().Be("RECORDING_TYPE_INVALID");
        var first = (await RecordAsync(world, assignmentId, block, Webm, Webm)).Single();
        first.File!.SizeBytes.Should().Be(Webm.Length * 2);

        var second = (await Begin()).Single();
        (await CodeOf(() => End(second.Id, 0))).Should().Be("RECORDING_EMPTY");
        (await Chunk(second.Id, 0)).Received.Should().Be(1);
        (await Chunk(second.Id, 0)).Received.Should().Be(1, "sent again after a network error");
        (await CodeOf(() => Chunk(second.Id, 2))).Should().Be("CHUNK_OUT_OF_ORDER");
        (await CodeOf(() => End(second.Id, 2))).Should().Be("RECORDING_NOT_FINISHED");
        (await CodeOf(() => End(second.Id, 1, 6 * 60_000))).Should().Be("RECORDING_TOO_LONG", "5 minutes by default");
        (await world.MyPaper().ExecuteAsync(new GetMyPaperUseCaseInput { AssignmentId = assignmentId })).Answers.Single(a => a.SectionId == block)
            .Files.Single().Id.Should().Be(first.Id, "the first recording still counts");

        (await End(second.Id, 1)).Single().Id.Should().Be(second.Id);
        world.Storage.Files.Should().HaveCount(1, "the replaced recording is deleted");
        (await CodeOf(() => Chunk(second.Id, 1))).Should().Be("RECORDING_CLOSED");

        var phone = await world.UploadAnswer().ExecuteAsync(Answer(assignmentId, block, Webm, "quay-bang-dien-thoai.webm"));
        phone.Single().File!.FileName.Should().Be("quay-bang-dien-thoai.webm");
        world.Storage.Files.Should().HaveCount(1);
    }

    [Fact]
    public async Task Submitting_NeedsEveryBlock_CountsTheChoices_Once()
    {
        var (world, taskId, assignmentId, blocks) = await StartedAsync();
        (await CodeOf(() => world.Submit().ExecuteAsync(new SubmitMyPaperUseCaseInput { AssignmentId = assignmentId }))).Should().Be("ANSWER_MISSING");
        (await CodeOf(() => world.Submit().ExecuteAsync(Answers(assignmentId, blocks)))).Should().Be("FILE_REQUIRED");
        await world.UploadAnswer().ExecuteAsync(Answer(assignmentId, blocks["FILE_UPLOAD"].Id, Docx, "bao-cao.docx"));
        (await CodeOf(() => world.Submit().ExecuteAsync(Answers(assignmentId, blocks)))).Should().Be("RECORDING_REQUIRED");
        await RecordAsync(world, assignmentId, blocks["VIDEO_PRESENTATION"].Id, Webm);
        world.SignIn(world.Minh);
        (await CodeOf(() => world.Submission().ExecuteAsync(new GetSubmissionUseCaseInput { TaskId = taskId, AssignmentId = assignmentId }))).Should().Be("NOT_SUBMITTED");
        world.SignIn(world.An);

        var done = await world.Submit().ExecuteAsync(Answers(assignmentId, blocks));

        done.Status.Should().Be(Statuses.TaskAssignment.Submitted);
        done.CanAnswer.Should().BeFalse();
        done.Answers.Single(a => a.SectionId == blocks["ESSAY"].Id).Text.Should().StartWith("Tôi đối chiếu");
        (await CodeOf(() => world.Submit().ExecuteAsync(Answers(assignmentId, blocks)))).Should().Be("ALREADY_SUBMITTED");
        (await CodeOf(() => world.UploadAnswer().ExecuteAsync(Answer(assignmentId, blocks["FILE_UPLOAD"].Id, Docx, "nop-them.docx")))).Should().Be("ALREADY_SUBMITTED");
        world.Db.Notifications.Should().Contain(n => n.RecipientUserId == world.Minh.UserId && n.Type == PostAssessments.NotificationType.Submitted);

        world.SignIn(world.Minh);
        var submission = await world.Submission().ExecuteAsync(new GetSubmissionUseCaseInput { TaskId = taskId, AssignmentId = assignmentId });
        var choice = submission.Answers.Single(a => a.SectionId == blocks["MULTIPLE_CHOICE"].Id);
        choice.AutoPoints.Should().Be(2);
        choice.Choices.Single().IsCorrect.Should().BeTrue();
        submission.Answers.Single(a => a.SectionId == blocks["FILE_UPLOAD"].Id).Files.Single().File!.FileName.Should().Be("bao-cao.docx");
        submission.Answers.Single(a => a.SectionId == blocks["VIDEO_PRESENTATION"].Id).Files.Single().DurationMs.Should().Be(60_000);
        (await CodeOf(() => world.TakeBack().ExecuteAsync(new CancelAssignmentUseCaseInput { TaskId = taskId, AssignmentId = assignmentId, Reason = Reason })))
            .Should().Be("ALREADY_SUBMITTED");
        world.SignIn(world.Lan);
        (await CodeOf(() => world.Submission().ExecuteAsync(new GetSubmissionUseCaseInput { TaskId = taskId, AssignmentId = assignmentId }))).Should().Be("404");
    }

    [Fact]
    public async Task AWrongChoice_ScoresNothing()
    {
        var (world, taskId) = await OpenAsync();
        await world.CreatePaper().ExecuteAsync(new CreatePaperUseCaseInput { TaskId = taskId, Source = PaperSource.Blank });
        var block = await BlockAsync(world, taskId, "MULTIPLE_CHOICE", s => s.Questions = new() { Question(world, 1), Question(world, 3) });
        await world.Assign().ExecuteAsync(new AssignPaperUseCaseInput { TaskId = taskId, EmployeeIds = new() { world.An.Id }, DueDate = World.Today.AddDays(5) });
        world.SignIn(world.An);
        var id = (await world.MyPapers().ExecuteAsync(new GetMyPapersUseCaseInput())).Single().Id;
        await world.Start().ExecuteAsync(new StartMyPaperUseCaseInput { AssignmentId = id });
        var (first, second) = (block.Questions[0], block.Questions[1]);

        // an option of another question is no answer
        (await CodeOf(() => world.Submit().ExecuteAsync(new SubmitMyPaperUseCaseInput
        {
            AssignmentId = id,
            Answers = new() { new() { SectionId = block.Id, Choices = new() { [first.Id] = second.Options[0].Id, [second.Id] = second.Options[0].Id } } },
        }))).Should().Be("ANSWER_MISSING");
        await world.Submit().ExecuteAsync(new SubmitMyPaperUseCaseInput
        {
            AssignmentId = id,
            Answers = new() { new() { SectionId = block.Id, Choices = new() { [first.Id] = first.Options[1].Id, [second.Id] = second.Options[0].Id } } },
        });

        var response = world.Db.TaskSectionResponses.Single();
        response.AutoPoints.Should().Be(3);
        response.MaxPoints.Should().Be(4);
    }

    [Fact]
    public async Task CancellingTheCampaign_TakesBackThePapersStillOut_AndTellsTheirOwners()
    {
        var (world, taskId, assignmentId, blocks) = await StartedAsync();
        var campaignId = world.Db.PostAssessmentManagerTasks.Single(t => t.Id == taskId).CampaignId;
        world.SignInAsOwner();

        await world.Cancel().ExecuteAsync(new CancelPostAssessmentCampaignUseCaseInput { CampaignId = campaignId, Reason = "Đổi kế hoạch đào tạo quý này" });

        world.Db.TaskAssignments.AsNoTracking().Single().Status.Should().Be(Statuses.TaskAssignment.Cancelled);
        world.Db.Notifications.Should().Contain(n => n.RecipientUserId == world.An.UserId && n.Type == PostAssessments.NotificationType.AssignmentCancelled);
        world.SignIn(world.An);
        (await CodeOf(() => world.Submit().ExecuteAsync(Answers(assignmentId, blocks)))).Should().Be("ASSIGNMENT_CANCELLED");
    }

    [Fact]
    public async Task Reminders_GoOutTwoDaysBefore_Once()
    {
        var (world, _, _, _) = await StartedAsync(); // due in 5 days; Ops still has Dũng to assign before day 7
        Task<int> Run(double day)
        {
            world.Clock.At = World.Now.AddDays(day);
            return world.Reminders().SendAsync();
        }

        (await Run(1)).Should().Be(0, "too early");
        (await Run(4)).Should().Be(1, "An has not submitted");
        world.Db.Notifications.Where(n => n.Type == PostAssessments.NotificationType.DueSoon).Select(n => n.RecipientUserId).Should().Equal(world.An.UserId!.Value);
        (await Run(4.1)).Should().Be(0, "once");
        (await Run(5.8)).Should().Be(2, "Lan has not handed out the Ops paper, nor the owner the one for the heads");
        world.Db.Notifications.Where(n => n.Type == PostAssessments.NotificationType.DueSoon).Select(n => n.RecipientUserId)
            .Should().BeEquivalentTo(new[] { world.An.UserId!.Value, world.Lan.UserId!.Value, world.Oanh.UserId!.Value });
    }

    [Fact]
    public void SignedLinks_AreForOneFile_AndExpire()
    {
        var world = new World();
        var signer = world.Signer();
        var id = Guid.NewGuid();
        var query = signer.ContentPath(id).Split('?')[1].Split('&').ToDictionary(p => p.Split('=')[0], p => p.Split('=')[1]);
        var expires = long.Parse(query["exp"]);

        signer.IsValid(id, expires, query["sig"]).Should().BeTrue();
        signer.IsValid(Guid.NewGuid(), expires, query["sig"]).Should().BeFalse();
        signer.IsValid(id, expires + 3600, query["sig"]).Should().BeFalse();
        world.Clock.At = World.Now.AddHours(7);
        signer.IsValid(id, expires, query["sig"]).Should().BeFalse();
    }
}
