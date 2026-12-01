using System.Text;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.UseCases.Platform.Circulars;
using DigiTalent.Infrastructure.AI.Frameworks;
using DigiTalent.Infrastructure.Documents;
using FluentAssertions;
using Xunit;

namespace DigiTalent.Tests.Platform;

/// <summary>
/// PA-19 "Nhập từ file Word": the file's text goes to the AI in two passes (outline, then each domain), the answer is put
/// in order and checked word for word against the file; nothing is saved.
/// </summary>
public class CircularImportTests
{
    private static readonly CircularDocument Tt02 = new(
        "Thông tư 02/2025/TT-BGDĐT", Tt02Framework.Title, Tt02Framework.Issuer, Tt02Framework.IssuedOn, Tt02Framework.EffectiveOn,
        null, null, true, 1, DateTimeOffset.UtcNow, Tt02Framework.Content());

    /// <summary>An AI that answers from Circular 02 as the seed file has it (or as each test changes it).</summary>
    private sealed class FakeAi(CircularContent content) : ICircularAiReader
    {
        public bool IsConfigured { get; init; } = true;
        public HashSet<int> FailingDomains { get; } = new();
        public List<string> Calls { get; } = new();
        public string? SeenText { get; private set; }

        public Task<CircularOutline?> ReadOutlineAsync(string text, CancellationToken cancellationToken = default)
        {
            SeenText = text;
            Calls.Add("outline");
            return Task.FromResult<CircularOutline?>(new CircularOutline
            {
                DocumentNumber = " 02/2025/TT-BGDĐT ", Title = Tt02Framework.Title, Issuer = Tt02Framework.Issuer,
                IssuedOn = "2025-01-24", EffectiveOn = "ngày 11 tháng 3",
                Domains = content.Domains.Select(d => new CircularOutlineDomain
                {
                    Number = d.Number + 10, // the AI numbered them oddly: put back in order
                    Name = d.Name,
                    Competencies = d.Competencies.Select(c => new CircularOutlineCompetency { Code = c.Code, Name = c.Name }).ToList(),
                }).ToList(),
            });
        }

        public Task<List<CircularCompetencyContent>?> ReadDomainAsync(string text, CircularOutlineDomain domain, CancellationToken cancellationToken = default)
        {
            lock (Calls) Calls.Add($"domain {domain.Number}");
            return Task.FromResult(FailingDomains.Contains(domain.Number)
                ? null
                : content.Domains.Single(d => d.Number == domain.Number).Competencies.ToList());
        }

        public Task<CircularCompetencyContent?> ReadCompetencyAsync(string text, CircularOutlineDomain domain, CircularOutlineCompetency competency,
            CancellationToken cancellationToken = default)
        {
            lock (Calls) Calls.Add($"competency {competency.Code}");
            return Task.FromResult(competency.Code.EndsWith(".1")
                ? content.Domains.Single(d => d.Number == domain.Number).Competencies.Single(c => c.Code == competency.Code)
                : null);
        }
    }

    private static ImportCircularFileUseCaseInput Word(byte[] bytes) =>
        new() { Content = new MemoryStream(bytes), FileName = "thong-tu-02.docx", Length = bytes.Length };

    private static async Task<List<CircularImportEvent>> RunAsync(ImportCircularFileUseCase useCase, ImportCircularFileUseCaseInput input)
    {
        var stream = await useCase.ExecuteAsync(input);
        var events = new List<CircularImportEvent>();
        await foreach (var e in stream.Events) events.Add(e);
        return events;
    }

    [Fact]
    public void A_word_file_is_read_in_order_with_lists_and_tables()
    {
        var text = new DocumentTextReader().Read(new MemoryStream(new CircularWordWriter().Word(Tt02)), "tt02.docx");

        text.Should().StartWith("THÔNG TƯ 02/2025/TT-BGDĐT");
        text.Should().Contain("[hàng bảng]").And.Contain("[cột 2] Bậc 3, 4");
        text.Should().Contain("- Xác định được nhu cầu thông tin");
        text.IndexOf("Miền 1.", StringComparison.Ordinal).Should().BeLessThan(text.IndexOf("Miền 2.", StringComparison.Ordinal));
    }

    [Fact]
    public void Only_word_and_text_files_are_read()
    {
        var reader = new DocumentTextReader();
        var doc = () => reader.Read(new MemoryStream(new byte[10]), "cu.doc");
        doc.Should().Throw<BadRequestException>().Which.Errors.Single().Code.Should().Be("CIRCULAR_FILE_UNSUPPORTED");
        var broken = () => reader.Read(new MemoryStream(Encoding.UTF8.GetBytes("không phải docx")), "hong.docx");
        broken.Should().Throw<BadRequestException>().Which.Errors.Single().Code.Should().Be("CIRCULAR_FILE_UNREADABLE");
        reader.Read(new MemoryStream(Encoding.UTF8.GetBytes("Dòng 1\r\n\r\n\r\n  Dòng   2  ")), "a.txt").Should().Be("Dòng 1\n\nDòng 2");
    }

    [Fact]
    public async Task The_AI_reads_the_outline_then_every_domain_and_the_answer_matches_the_file_word_for_word()
    {
        var ai = new FakeAi(Tt02Framework.Content());
        var events = await RunAsync(new ImportCircularFileUseCase(new DocumentTextReader(), ai), Word(new CircularWordWriter().Word(Tt02)));

        ai.Calls.Should().StartWith("outline").And.Contain(Enumerable.Range(1, 6).Select(n => $"domain {n}"));
        events.Take(events.Count - 1).Should().OnlyContain(e => e.Kind == CircularImportEvent.Progress);
        events.Select(e => e.Step).Should().BeInAscendingOrder();
        var done = events.Last();
        done.Kind.Should().Be(CircularImportEvent.Done);
        done.Info!.DocumentNumber.Should().Be("02/2025/TT-BGDĐT");
        done.Info.IssuedOn.Should().Be(new DateOnly(2025, 1, 24));
        done.Info.EffectiveOn.Should().BeNull("not a yyyy-mm-dd date: left for the admin to type");
        done.Content!.Domains.Select(d => d.Number).Should().Equal(1, 2, 3, 4, 5, 6);
        CircularRules.Counts(done.Content).Should().Be((6, 24, 421));
        done.MismatchCount.Should().Be(0);
        done.Problems.Should().NotContain(p => p.Severity == CircularRules.Error || p.Severity == CircularRules.Gap);
        done.UnreadDomains.Should().BeEmpty();
    }

    [Fact]
    public async Task A_domain_too_long_for_one_answer_is_read_competency_by_competency_and_rephrased_text_is_flagged()
    {
        var content = Tt02Framework.Content();
        content.Domains[0].Competencies[0].Levels[0].Outcomes[0] = "Biết tìm thông tin trên mạng một cách hiệu quả.";
        var ai = new FakeAi(content);
        ai.FailingDomains.Add(2);
        var events = await RunAsync(new ImportCircularFileUseCase(new DocumentTextReader(), ai), Word(new CircularWordWriter().Word(Tt02)));

        ai.Calls.Should().Contain("competency 2.1").And.Contain("competency 2.6");
        var done = events.Last();
        var domain2 = done.Content!.Domains.Single(d => d.Number == 2);
        domain2.Competencies.Should().HaveCount(6, "the competencies the AI could not read keep their name");
        domain2.Competencies.Single(c => c.Code == "2.1").Levels.Should().NotBeEmpty();
        domain2.Competencies.Single(c => c.Code == "2.2").Levels.Should().BeEmpty();
        done.Problems.Should().Contain(p => p.Severity == CircularRules.Gap && p.Competency == "2.2");
        done.UnreadDomains.Should().BeEmpty("2.1 was read");
        done.Mismatches.Should().ContainSingle(m => m.Competency == "1.1" && m.Bac == 1 && m.Text.StartsWith("Biết tìm"));
        events.Should().Contain(e => e.Label == "Đã đọc miền 2: Giao tiếp và hợp tác trong môi trường số");
    }

    [Fact]
    public async Task The_file_and_the_key_are_checked_before_anything_is_sent()
    {
        var bytes = new CircularWordWriter().Word(Tt02);
        var noKey = () => new ImportCircularFileUseCase(new DocumentTextReader(), new FakeAi(Tt02Framework.Content()) { IsConfigured = false })
            .ExecuteAsync(Word(bytes));
        (await noKey.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("AI_NOT_CONFIGURED");

        var tiny = Encoding.UTF8.GetBytes("Thông tư ngắn");
        var empty = () => new ImportCircularFileUseCase(new DocumentTextReader(), new FakeAi(Tt02Framework.Content()))
            .ExecuteAsync(new ImportCircularFileUseCaseInput { Content = new MemoryStream(tiny), FileName = "a.txt", Length = tiny.Length });
        (await empty.Should().ThrowAsync<BadRequestException>()).Which.Errors.Single().Code.Should().Be("CIRCULAR_FILE_NO_TEXT");
    }

    [Fact]
    public void The_outline_is_put_in_order_with_codes_under_their_domain()
    {
        var tidy = CircularImport.Tidy(new[]
        {
            new CircularOutlineDomain { Number = 7, Name = "Dữ liệu", Competencies = { new() { Code = "7.1", Name = "A" }, new() { Code = "x", Name = "B" }, new() { Code = "7.1", Name = "C" } } },
            new CircularOutlineDomain { Number = 0, Name = " ", Competencies = { new() { Code = "1.1", Name = "Bỏ" } } },
            new CircularOutlineDomain { Number = 3, Name = "An toàn", Competencies = { new() { Code = "4.2", Name = "D" } } },
        });

        tidy.Select(d => d.Number).Should().Equal(1, 2);
        tidy[0].Competencies.Select(c => c.Code).Should().Equal("1.1", "1.2", "1.3");
        tidy[1].Competencies.Single().Code.Should().Be("2.2");
        CircularImport.Plain("  Xác định ĐƯỢC, nhu cầu!  ").Should().Be("xác định được nhu cầu");
    }
}
