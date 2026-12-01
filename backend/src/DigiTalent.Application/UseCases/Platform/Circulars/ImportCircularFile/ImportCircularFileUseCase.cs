using System.Runtime.CompilerServices;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Application.Common.UseCases;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>
/// "Nhập từ file Word" (PA-19): the text of a .docx (or .txt) read by the AI into the framework template. The file is
/// checked and read before anything streams (400 errors as usual); then the AI reads the outline, then each domain (a few
/// at a time), and the result comes back to fill "Thêm thông tư" — nothing is saved: the admin checks it and creates the
/// circular as a draft. The answer says which requirements are not word for word in the file, and which domains the AI
/// could not read.
/// </summary>
public class ImportCircularFileUseCase(IDocumentTextReader reader, ICircularAiReader ai)
    : IUseCase<ImportCircularFileUseCaseInput, CircularImportStream>
{
    public Task<CircularImportStream> ExecuteAsync(ImportCircularFileUseCaseInput input)
    {
        if (!ai.IsConfigured) throw new BadRequestException("Chưa cấu hình khóa AI (Gemini).", "ai", "AI_NOT_CONFIGURED");
        if (input.Length <= 0) throw new BadRequestException("Chọn file thông tư.", "file", "CIRCULAR_FILE_EMPTY");
        if (input.Length > CircularImport.MaxFileBytes)
        {
            throw new BadRequestException("File quá lớn (tối đa 20 MB).", "file", "CIRCULAR_FILE_TOO_LARGE");
        }

        var text = reader.Read(input.Content, input.FileName);
        if (text.Length < CircularImport.MinCharacters)
        {
            throw new BadRequestException("File gần như không có chữ. Ảnh chụp, bản scan chưa đọc được: dùng file Word có chữ.",
                "file", "CIRCULAR_FILE_NO_TEXT");
        }
        if (text.Length > CircularImport.MaxCharacters)
        {
            throw new BadRequestException("Văn bản quá dài để AI đọc một lần (tối đa 400.000 ký tự). Bỏ bớt phần không thuộc khung năng lực.",
                "file", "CIRCULAR_FILE_TOO_LONG");
        }

        return Task.FromResult(new CircularImportStream { Characters = text.Length, Events = ReadAsync(text) });
    }

    private async IAsyncEnumerable<CircularImportEvent> ReadAsync(string text, [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        yield return new CircularImportEvent { Label = "AI đang đọc văn bản: số hiệu, các miền và năng lực", Step = 0, Steps = 1 };
        var outline = await ai.ReadOutlineAsync(text, cancellationToken)
                      ?? throw new BadRequestException("AI chưa đọc được văn bản, thử lại sau ít phút.", "ai", "AI_UNAVAILABLE");
        var domains = CircularImport.Tidy(outline.Domains);
        if (domains.Count == 0)
        {
            throw new BadRequestException("AI không thấy miền năng lực nào trong file. Kiểm tra lại file có phần khung năng lực.",
                "file", "CIRCULAR_FILE_NO_FRAMEWORK");
        }

        var steps = domains.Count + 1;
        var competencyCount = domains.Sum(d => d.Competencies.Count);
        yield return new CircularImportEvent
        {
            Label = $"Đã thấy {domains.Count} miền, {competencyCount} năng lực. Đang chép yêu cầu cần đạt từng miền",
            Step = 1,
            Steps = steps,
        };

        // A few domains at a time; each finished domain is reported as soon as it is read.
        var read = new Dictionary<int, List<CircularCompetencyContent>>();
        using var gate = new SemaphoreSlim(CircularImport.Parallel);
        var pending = domains.Select(domain => ReadDomainAsync(text, domain, gate, cancellationToken)).ToList();
        var done = 1;
        while (pending.Count > 0)
        {
            var finished = await Task.WhenAny(pending);
            pending.Remove(finished);
            var (domain, competencies) = await finished;
            if (competencies.Count > 0) read[domain.Number] = competencies;
            done++;
            yield return new CircularImportEvent
            {
                Label = competencies.Count > 0 ? $"Đã đọc miền {domain.Number}: {domain.Name}" : $"Chưa đọc được miền {domain.Number}: {domain.Name}",
                Step = done,
                Steps = steps,
            };
        }

        var content = CircularImport.Build(outline, domains, read);
        var mismatches = CircularImport.Mismatches(content, text);
        yield return new CircularImportEvent
        {
            Kind = CircularImportEvent.Done,
            Step = steps,
            Steps = steps,
            Info = new CircularImportInfo
            {
                DocumentNumber = outline.DocumentNumber?.Trim(),
                Title = outline.Title?.Trim(),
                Issuer = outline.Issuer?.Trim(),
                IssuedOn = CircularImport.Day(outline.IssuedOn),
                EffectiveOn = CircularImport.Day(outline.EffectiveOn),
            },
            Content = content,
            Problems = CircularRules.Problems(content),
            Mismatches = mismatches.Take(CircularImport.MaxMismatches).ToList(),
            MismatchCount = mismatches.Count,
            UnreadDomains = domains.Where(d => !read.ContainsKey(d.Number)).Select(d => d.Number).ToList(),
        };
    }

    /// <summary>A whole domain in one answer; when that fails (too long, cut off), one competency at a time.</summary>
    private async Task<(CircularOutlineDomain Domain, List<CircularCompetencyContent> Competencies)> ReadDomainAsync(
        string text, CircularOutlineDomain domain, SemaphoreSlim gate, CancellationToken cancellationToken)
    {
        await gate.WaitAsync(cancellationToken);
        try
        {
            var whole = await ai.ReadDomainAsync(text, domain, cancellationToken);
            if (whole is { Count: > 0 } && whole.Any(c => c.Levels.Count > 0)) return (domain, whole);

            var one = new List<CircularCompetencyContent>();
            foreach (var competency in domain.Competencies)
            {
                var answer = await ai.ReadCompetencyAsync(text, domain, competency, cancellationToken);
                if (answer != null) one.Add(answer);
            }
            return (domain, one);
        }
        finally
        {
            gate.Release();
        }
    }
}
