using DigiTalent.Application.UseCases.Pulse;
using DigiTalent.Domain.Constants;
using DigiTalent.Domain.Entities;
using DigiTalent.Infrastructure.Persistence;
using DigiTalent.Tests.Persistence;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace DigiTalent.Tests.Pulse;

/// <summary>
/// Giữ kết quả của <see cref="PulseModuleReader"/> (số câu ôn tập, số câu cuối khóa của từng mô đun) khi cách đếm đổi từ hai
/// truy vấn con cho mỗi bài ôn tập sang một phép nhóm (số đo: docs/performance/pulse-module-reader-2026-12.md). Chạy trên
/// PostgreSQL thật trong một giao dịch được hoàn tác; so với bản cũ giữ nguyên làm chuẩn đối chiếu.
/// </summary>
[Collection("PostgresIntegration")]
[Trait("Category", "Integration")]
public class PulseModuleReaderPostgresTests
{
    private static readonly Guid User = Guid.NewGuid();

    private static async Task<(AppDbContext Db, Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction Tx)> OpenAsync()
    {
        var db = PostgresTestDatabase.CreateContext();
        await PostgresTestDatabase.MigrateAsync(db);
        var tx = await db.Database.BeginTransactionAsync();
        // Dòng được dựng không kèm bảng cha (tổ chức, người tạo, ngân hàng câu hỏi): tắt kiểm khóa ngoại chỉ trong giao dịch này.
        await db.Database.ExecuteSqlRawAsync("SET LOCAL session_replication_role = 'replica'");
        return (db, tx);
    }

    private sealed record Shape(Guid CourseId, Dictionary<string, Guid> Modules);

    /// <summary>
    /// Một khóa gồm các mô đun với mọi hình dạng bài ôn tập mà bản cũ phải xử lý, và một khóa thứ hai dùng chung câu hỏi.
    /// </summary>
    private static async Task<(Shape Main, Shape Other)> SeedAsync(AppDbContext db)
    {
        var bank = Guid.NewGuid();
        var main = Course(db, "PMR-MAIN");
        var other = Course(db, "PMR-OTHER");
        var shared = Questions(db, bank, review: 2, final: 1);

        var modules = new Dictionary<string, Guid>();
        Guid Module(Course course, string key, string status = Statuses.CourseContent.Active)
        {
            var module = new CourseModule
            {
                CourseId = course.Id, Title = key, Status = status, SortOrder = modules.Count + 1,
            };
            db.CourseModules.Add(module);
            modules[key] = module.Id;
            return module.Id;
        }

        // Chỉ câu ôn tập.
        var reviewOnly = Module(main, "review-only");
        Quiz(db, main, reviewOnly, 1, Statuses.Assessment.Published, Questions(db, bank, review: 5, final: 0));
        // Câu ôn tập lẫn câu cuối khóa: bài ôn tập chỉ tính câu ôn.
        var mixed = Module(main, "mixed");
        Quiz(db, main, mixed, 1, Statuses.Assessment.Published, Questions(db, bank, review: 4, final: 2));
        // Chỉ có câu cuối khóa: số câu bằng số câu cuối khóa nên bản cũ giữ nguyên cả bộ.
        var finalOnly = Module(main, "final-only");
        Quiz(db, main, finalOnly, 1, Statuses.Assessment.Published, Questions(db, bank, review: 0, final: 3));
        // Bài ôn tập đã xuất bản nhưng chưa có câu nào.
        var empty = Module(main, "empty");
        Quiz(db, main, empty, 1, Statuses.Assessment.Published, Array.Empty<Question>());
        // Hai bản đã xuất bản: lấy bản mới nhất (số câu khác nhau để phân biệt).
        var versions = Module(main, "two-versions");
        Quiz(db, main, versions, 1, Statuses.Assessment.Published, Questions(db, bank, review: 3, final: 0));
        Quiz(db, main, versions, 2, Statuses.Assessment.Published, Questions(db, bank, review: 6, final: 1));
        // Chỉ có bản nháp và bài không phải QUIZ: không có bài ôn tập.
        var draftOnly = Module(main, "draft-only");
        Quiz(db, main, draftOnly, 1, Statuses.Assessment.Draft, Questions(db, bank, review: 2, final: 0));
        var noQuiz = Module(main, "no-quiz");
        db.Assessments.Add(Assessment(main, null, 1, Statuses.Assessment.Published, Statuses.AssessmentType.Practice, "PMR-PRACTICE"));
        // Mô đun đã lưu trữ không được đọc, dù bài ôn tập còn đó.
        var archived = Module(main, "archived", Statuses.CourseContent.Archived);
        Quiz(db, main, archived, 1, Statuses.Assessment.Published, Questions(db, bank, review: 2, final: 0));
        // Mô đun có trang học (để chắc phần trang vẫn đúng khi đếm đổi).
        db.Lessons.Add(new Lesson { ModuleId = reviewOnly, Title = "Trang 1", LessonType = "TEXT", Status = Statuses.CourseContent.Active, CompletionRule = "VIEW", SortOrder = 1 });
        db.Lessons.Add(new Lesson { ModuleId = reviewOnly, Title = "Trang đã lưu trữ", LessonType = "TEXT", Status = Statuses.CourseContent.Archived, CompletionRule = "VIEW", SortOrder = 2 });

        // Khóa thứ hai: cùng câu hỏi dùng ở bài ôn tập của hai khóa, đếm không được lẫn sang nhau.
        var otherModules = new Dictionary<string, Guid>();
        var shareModule = new CourseModule { CourseId = other.Id, Title = "shared", Status = Statuses.CourseContent.Active, SortOrder = 1 };
        db.CourseModules.Add(shareModule);
        otherModules["shared"] = shareModule.Id;
        Quiz(db, other, shareModule.Id, 1, Statuses.Assessment.Published, shared);
        var mixedQuiz = db.Assessments.Local.Single(a => a.ModuleId == mixed);
        db.AssessmentQuestions.AddRange(shared.Select((q, i) => new AssessmentQuestion
        {
            AssessmentId = mixedQuiz.Id, QuestionId = q.Id, Points = 1, SortOrder = 100 + i,
        }));

        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        return (new Shape(main.Id, modules), new Shape(other.Id, otherModules));
    }

    private static Course Course(AppDbContext db, string code)
    {
        var course = new Course
        {
            OrganizationId = Guid.NewGuid(), Code = code, VersionNo = 1, Title = code, Status = Statuses.Course.Published, CreatedByUserId = User,
        };
        db.Courses.Add(course);
        return course;
    }

    private static Question[] Questions(AppDbContext db, Guid bank, int review, int final)
    {
        var rows = Enumerable.Range(0, review + final).Select(i => new Question
        {
            BankId = bank, QuestionType = Statuses.QuestionType.MultipleChoice, Content = $"Câu {Guid.NewGuid():N}",
            Status = Statuses.Question.Approved, IsFinalQuiz = i >= review, CreatedByUserId = User,
        }).ToArray();
        db.Questions.AddRange(rows);
        return rows;
    }

    private static Assessment Assessment(Course course, Guid? moduleId, int version, string status, string type, string code) => new()
    {
        CourseId = course.Id, ModuleId = moduleId, Code = code, VersionNo = version, Title = code, AssessmentType = type,
        Status = status, PassingScore = 70, CreatedByUserId = User, RowVersion = 1,
    };

    private static void Quiz(AppDbContext db, Course course, Guid moduleId, int version, string status, IReadOnlyList<Question> questions)
    {
        var quiz = Assessment(course, moduleId, version, status, Statuses.AssessmentType.Quiz, $"PMR-{moduleId:N}-{version}");
        db.Assessments.Add(quiz);
        db.AssessmentQuestions.AddRange(questions.Select((q, i) => new AssessmentQuestion
        {
            AssessmentId = quiz.Id, QuestionId = q.Id, Points = 1, SortOrder = i + 1,
        }));
    }

    /// <summary>
    /// Bản cũ của phần đếm, giữ nguyên làm chuẩn: hai truy vấn con cho mỗi bài ôn tập, rồi lấy bản mới nhất của mỗi mô đun.
    /// </summary>
    private static async Task<Dictionary<Guid, (Guid? QuizId, int QuestionCount, int TotalCount)>> LegacyCountsAsync(
        AppDbContext db, IReadOnlyCollection<Guid> courseIds)
    {
        var moduleIds = await db.CourseModules.AsNoTracking()
            .Where(m => courseIds.Contains(m.CourseId) && m.Status == Statuses.CourseContent.Active)
            .Select(m => m.Id).ToListAsync();
        var quizzes = await db.Assessments.AsNoTracking()
            .Where(a => a.ModuleId != null && moduleIds.Contains(a.ModuleId.Value)
                        && a.AssessmentType == Statuses.AssessmentType.Quiz
                        && a.Status == Statuses.Assessment.Published)
            .Select(a => new
            {
                a.Id,
                ModuleId = a.ModuleId!.Value,
                a.VersionNo,
                QuestionCount = db.AssessmentQuestions.Count(q => q.AssessmentId == a.Id),
                FinalCount = (from link in db.AssessmentQuestions
                              join question in db.Questions on link.QuestionId equals question.Id
                              where link.AssessmentId == a.Id && question.IsFinalQuiz
                              select link).Count(),
            })
            .ToListAsync();
        var latest = quizzes.GroupBy(q => q.ModuleId).ToDictionary(g => g.Key, g => g.OrderByDescending(q => q.VersionNo).First());
        return moduleIds.ToDictionary(
            id => id,
            id => latest.TryGetValue(id, out var quiz)
                ? ((Guid?)quiz.Id, quiz.QuestionCount > quiz.FinalCount ? quiz.QuestionCount - quiz.FinalCount : quiz.QuestionCount, quiz.QuestionCount)
                : (null, 0, 0));
    }

    [Fact]
    public async Task LoadModules_CountsQuizQuestionsPerModule_OnPostgres()
    {
        var (db, tx) = await OpenAsync();
        await using var _ = db;
        await using var __ = tx;
        var (main, _) = await SeedAsync(db);

        var loaded = await new PulseModuleReader(db).LoadModulesAsync(new[] { main.CourseId }, includeContent: false);

        var modules = loaded[main.CourseId].ToDictionary(m => m.Title);
        modules.Keys.Should().BeEquivalentTo(new[]
        {
            "review-only", "mixed", "final-only", "empty", "two-versions", "draft-only", "no-quiz",
        }, "the archived module is not read");
        // (QuizQuestionCount, QuizTotalQuestionCount)
        Counts(modules["review-only"]).Should().Be((5, 5));
        Counts(modules["mixed"]).Should().Be((6, 9), "9 linked questions of which 3 are final questions: 4 + 2 own, 2 + 1 shared with the other course");
        Counts(modules["final-only"]).Should().Be((3, 3), "a quiz made only of final questions keeps the whole set");
        Counts(modules["empty"]).Should().Be((0, 0));
        Counts(modules["two-versions"]).Should().Be((6, 7), "the newest published version wins, 6 review and 1 final");
        Counts(modules["draft-only"]).Should().Be((0, 0));
        Counts(modules["no-quiz"]).Should().Be((0, 0));
        modules["draft-only"].QuizAssessmentId.Should().BeNull();
        modules["no-quiz"].QuizAssessmentId.Should().BeNull();
        modules["empty"].QuizAssessmentId.Should().NotBeNull();
        modules["review-only"].Slides.Select(s => s.Title).Should().Equal("Trang 1");
        loaded[main.CourseId].Select(m => m.Index).Should().Equal(Enumerable.Range(0, 7));
    }

    [Fact]
    public async Task LoadModules_GivesTheSameCountsAsTheTwoSubqueriesItReplaced()
    {
        var (db, tx) = await OpenAsync();
        await using var _ = db;
        await using var __ = tx;
        var (main, other) = await SeedAsync(db);
        var courseIds = new[] { main.CourseId, other.CourseId };

        var loaded = await new PulseModuleReader(db).LoadModulesAsync(courseIds, includeContent: false);
        var legacy = await LegacyCountsAsync(db, courseIds);

        var modules = loaded.Values.SelectMany(m => m).ToList();
        modules.Select(m => m.ModuleId).Should().BeEquivalentTo(legacy.Keys);
        foreach (var module in modules)
        {
            var (quizId, questionCount, totalCount) = legacy[module.ModuleId];
            module.QuizAssessmentId.Should().Be(quizId, module.Title);
            module.QuizQuestionCount.Should().Be(questionCount, module.Title);
            module.QuizTotalQuestionCount.Should().Be(totalCount, module.Title);
        }
    }

    [Fact]
    public async Task LoadModules_ForOneCourse_DoesNotCountAnotherCoursesQuestions()
    {
        var (db, tx) = await OpenAsync();
        await using var _ = db;
        await using var __ = tx;
        var (main, other) = await SeedAsync(db);

        var both = await new PulseModuleReader(db).LoadModulesAsync(new[] { main.CourseId, other.CourseId }, includeContent: false);
        var onlyOther = await new PulseModuleReader(db).LoadModulesAsync(new[] { other.CourseId }, includeContent: false);

        onlyOther.Keys.Should().Equal(other.CourseId);
        Counts(onlyOther[other.CourseId].Single()).Should().Be((2, 3));
        Counts(both[other.CourseId].Single()).Should().Be(Counts(onlyOther[other.CourseId].Single()));
    }

    [Fact]
    public async Task LoadModules_WithNoCourses_ReadsNothing()
    {
        var (db, tx) = await OpenAsync();
        await using var _ = db;
        await using var __ = tx;

        (await new PulseModuleReader(db).LoadModulesAsync(Array.Empty<Guid>(), includeContent: false)).Should().BeEmpty();
    }

    private static (int Question, int Total) Counts(PulseModuleInfo module) => (module.QuizQuestionCount, module.QuizTotalQuestionCount);
}
