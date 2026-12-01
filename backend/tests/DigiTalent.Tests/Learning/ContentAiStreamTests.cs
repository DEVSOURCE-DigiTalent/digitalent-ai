using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Learning.ContentAi;
using DigiTalent.Application.UseCases.Platform.Circulars;
using DigiTalent.Infrastructure.AI;
using DigiTalent.Infrastructure.AI.Frameworks;
using DigiTalent.Infrastructure.Content;
using FluentAssertions;
using Moq;
using Xunit;

namespace DigiTalent.Tests.Learning;

/// <summary>
/// "Gợi ý bằng AI" streamed: each page or question reaches the builder as soon as the AI has written it, cleaned like
/// the whole suggestion, and a half-written JSON answer is read item by item.
/// </summary>
public class ContentAiStreamTests
{
    private static readonly FixedCircular Circulars = new();
    private readonly CircularFramework _framework = Circulars.Framework;
    private readonly HtmlContentSanitizer _sanitizer = new();
    private readonly ContentAiAccess _staff = new(Mock.Of<ICurrentUser>(), Mock.Of<IApplicationDbContext>());

    private const string Answer =
        "```json\n{\"lessons\":[{\"title\":\"Trang 1: Mục tiêu\",\"html\":\"<p>Dấu } và { trong \\\"chữ\\\"</p>\"},"
        + "{\"title\":\"Kỹ thuật\",\"html\":\"<p>Từ khóa [x]</p>\"}],"
        + "\"questions\":[{\"text\":\"Câu {1}?\",\"options\":[{\"text\":\"A\",\"isCorrect\":true},{\"text\":\"B\",\"isCorrect\":false}]}],"
        + "\"note\":\"Bám mức cơ bản.\"}\n```";

    [Fact]
    public void Each_item_comes_out_as_soon_as_its_object_is_closed_even_one_character_at_a_time()
    {
        var items = new StreamingJsonItems("lessons", "questions");
        var seen = new List<(string Array, string Json, int At)>();
        for (var i = 0; i < Answer.Length; i++)
            seen.AddRange(items.Append(Answer[i].ToString()).Select(x => (x.Array, x.Json, i)));

        seen.Select(x => x.Array).Should().Equal("lessons", "lessons", "questions");
        seen[0].Json.Should().StartWith("{\"title\":\"Trang 1: Mục tiêu\"").And.EndWith("</p>\"}");
        // The first page is out long before the answer ends
        seen[0].At.Should().BeLessThan(Answer.IndexOf("Kỹ thuật", StringComparison.Ordinal));
        seen[2].Json.Should().Contain("Câu {1}?");
        items.Text.Should().Be(Answer);
    }

    [Fact]
    public void Keys_may_come_in_any_order_and_other_arrays_are_ignored()
    {
        var items = new StreamingJsonItems("lessons", "questions");
        var json = "{\"note\":\"x\",\"tags\":[{\"a\":1}],\"questions\":[{\"text\":\"Q\"}],\"lessons\":[{\"html\":\"<p>L</p>\"}]}";

        var seen = items.Append(json[..30]).Concat(items.Append(json[30..])).ToList();

        seen.Select(x => x.Array).Should().Equal("questions", "lessons");
    }

    [Fact]
    public async Task The_stream_sends_the_requirements_first_then_each_cleaned_piece_in_order()
    {
        var gemini = new Mock<IGeminiService>();
        gemini.Setup(g => g.IsConfigured).Returns(true);
        gemini.Setup(g => g.StreamModuleContentAsync(It.IsAny<ModuleContentAiRequest>(), It.IsAny<CancellationToken>()))
            .Returns(Pieces(
                new ModuleSuggestionPiece { Kind = "lesson", Index = 0, Lesson = new() { Title = "Trang 1: Mục tiêu [5.2-b3-1]", Html = "<p>Nội dung</p><script>x()</script>" } },
                new ModuleSuggestionPiece { Kind = "lesson", Index = 1, Lesson = new() { Title = "Trống", Html = "<script>only()</script>" } },
                new ModuleSuggestionPiece { Kind = "lesson", Index = 2, Lesson = new() { Title = "Ví dụ", Html = "<p>Ví dụ văn phòng</p>" } },
                new ModuleSuggestionPiece { Kind = "question", Index = 0, Question = new() { Text = "Câu 1 [5.2-b3-1]?", OutcomeId = "9.9-b1-1", Options = { new() { Text = "A", IsCorrect = true }, new() { Text = "B" } } } },
                new ModuleSuggestionPiece { Kind = "note", Note = "Bám mức trung cấp.", Model = "gemini-test" }));

        var stream = await new StreamModuleSuggestionUseCase(gemini.Object, Circulars, _sanitizer, _staff)
            .ExecuteAsync(new StreamModuleSuggestionUseCaseInput { CourseCode = "M5-I", ModuleIndex = 1, ModuleTitle = "Xác định nhu cầu" });
        var pieces = new List<ModuleSuggestionPiece>();
        await foreach (var piece in stream.Pieces) pieces.Add(piece);

        stream.Competencies.Select(c => c.Code).Should().Equal("5.2");
        pieces.Select(p => $"{p.Kind}{p.Index}").Should().Equal("lesson0", "lesson1", "question0", "note0");
        pieces[0].Lesson!.Title.Should().Be("Mục tiêu");
        pieces[0].Lesson!.Html.Should().Contain("Nội dung").And.NotContain("script");
        // The empty page is dropped and the next one takes its number
        pieces[1].Lesson!.Title.Should().Be("Ví dụ");
        pieces[2].Question!.Text.Should().Be("Câu 1?");
        pieces[2].Question!.OutcomeId.Should().BeNull("9.9-b1-1 is not a requirement of this module");
        pieces[3].Note.Should().Be("Bám mức trung cấp.");
    }

    [Fact]
    public async Task Nothing_is_streamed_without_an_AI_key()
    {
        var gemini = new Mock<IGeminiService>();
        gemini.Setup(g => g.IsConfigured).Returns(false);

        var act = () => new StreamModuleSuggestionUseCase(gemini.Object, Circulars, _sanitizer, _staff)
            .ExecuteAsync(new StreamModuleSuggestionUseCaseInput { CourseCode = "M5-I", ModuleIndex = 1 });

        (await act.Should().ThrowAsync<BadRequestException>()).Which.Errors.Should().ContainSingle(e => e.Code == "AI_NOT_CONFIGURED");
    }

    [Fact]
    public async Task A_model_service_that_cannot_stream_still_gives_its_pieces()
    {
        var whole = new ModuleContentSuggestionOutput
        {
            Lessons = { new SuggestedLessonDto { Title = "A", Html = "<p>a</p>" } },
            Questions = { new SuggestedQuestionDto { Text = "Q?", Options = { new() { Text = "x", IsCorrect = true }, new() { Text = "y" } } } },
            Note = "n",
        };
        var pieces = new List<ModuleSuggestionPiece>();
        await foreach (var piece in ModuleSuggestionPieces.FromWholeAsync(Task.FromResult<ModuleContentSuggestionOutput?>(whole))) pieces.Add(piece);

        pieces.Select(p => p.Kind).Should().Equal("lesson", "question", "note");
    }

    private static async IAsyncEnumerable<ModuleSuggestionPiece> Pieces(params ModuleSuggestionPiece[] pieces)
    {
        foreach (var piece in pieces)
        {
            await Task.Yield();
            yield return piece;
        }
    }
}
