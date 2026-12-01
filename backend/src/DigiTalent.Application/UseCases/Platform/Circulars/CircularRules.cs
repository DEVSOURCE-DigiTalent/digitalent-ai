using System.Text.Json;
using System.Text.RegularExpressions;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DigiTalent.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using CircularStatus = DigiTalent.Domain.Constants.Statuses.PlatformCircular;

namespace DigiTalent.Application.UseCases.Platform.Circulars;

/// <summary>What is wrong or missing in a circular's framework (the editor lists them where they are).</summary>
public sealed class CircularProblemDto
{
    /// <summary><see cref="CircularRules.Error"/> blocks every save; <see cref="CircularRules.Gap"/> blocks publishing (and
    /// saving a published circular); <see cref="CircularRules.Warning"/> only informs.</summary>
    public string Severity { get; set; } = CircularRules.Error;
    public int? Domain { get; set; }
    public string? Competency { get; set; }
    public int? Bac { get; set; }
    public string Message { get; set; } = string.Empty;
}

/// <summary>
/// Rules of <c>platform_circulars</c> (schema v3.14): the framework's shape, its completeness before companies may use
/// it, the circular's identity and the company choice (system_settings <see cref="CompanySettingKey"/>).
/// Mirrored by the editor in <c>frontend/src/lib/circulars.ts</c>.
/// </summary>
public static partial class CircularRules
{
    public const string Error = "ERROR";
    public const string Gap = "GAP";
    public const string Warning = "WARNING";

    /// <summary>system_settings key (per organization) of the circular the company's AI scans with; value = id as a JSON string.</summary>
    public const string CompanySettingKey = "content_ai.circular";

    /// <summary>DigiTalent's course levels (F, I, A): each covers some bậc of the circular.</summary>
    public static readonly IReadOnlyList<int> CourseLevels = new[] { 1, 2, 3 };

    /// <summary>The 18 standard courses are M1 … M6: a circular without one of these domains cannot check its courses.</summary>
    public const int StandardDomains = 6;

    public const int MaxDomains = 12;
    public const int MaxCompetencies = 30;
    public const int MaxBac = 12;
    public const int MaxOutcomes = 30;
    public const int MaxNameLength = 200;
    public const int MaxTextLength = 4000;
    public const int MaxContextLength = 500;
    public const int MaxTierLength = 50;
    public const int MaxOutcomeLength = 1000;
    public const int MaxNoteLength = 2000;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    [GeneratedRegex(@"^(\d{1,2})\.(\d{1,2})$")]
    private static partial Regex CompetencyCode();

    /// <summary>"Thông tư 02/2025/TT-BGDĐT" from "02/2025/TT-BGDĐT" (a number already written with "Thông tư" is kept).</summary>
    public static string DisplayName(string documentNumber)
    {
        var number = documentNumber.Trim();
        return number.StartsWith("thông tư", StringComparison.OrdinalIgnoreCase) ? number : $"Thông tư {number}";
    }

    /// <summary>"thong-tu-02-2025-tt-bgddt.docx": no accents, like the editor's JSON file (FE circularFileName).</summary>
    public static string FileName(string documentNumber, string extension)
    {
        var builder = new System.Text.StringBuilder();
        foreach (var c in DisplayName(documentNumber).Normalize(System.Text.NormalizationForm.FormD))
        {
            if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) == System.Globalization.UnicodeCategory.NonSpacingMark) continue;
            var lower = c is 'đ' or 'Đ' ? 'd' : char.ToLowerInvariant(c);
            builder.Append(lower is >= 'a' and <= 'z' or >= '0' and <= '9' ? lower : '-');
        }
        var slug = Regex.Replace(builder.ToString(), "-+", "-").Trim('-');
        return (slug.Length == 0 ? "thong-tu" : slug) + extension;
    }

    public static CircularContent Parse(string json) =>
        JsonSerializer.Deserialize<CircularContent>(json, JsonOptions) ?? new CircularContent();

    public static string Serialize(CircularContent content) => JsonSerializer.Serialize(content, JsonOptions);

    public static CircularFramework Framework(PlatformCircular circular) =>
        new(circular.Id, circular.DocumentNumber, circular.Title, Parse(circular.Content));

    /// <summary>A new circular without content: the three course levels on the bậc of Circular 02 (1–2, 3–4, 5–6), no domain.</summary>
    public static CircularContent Empty() => new()
    {
        SystemLevels = CourseLevels.ToDictionary(level => level.ToString(),
            level => new CircularSystemLevel { Name = CircularFramework.LevelName(level), Bac = new List<int> { level * 2 - 1, level * 2 } }),
    };

    /// <summary>
    /// Trims every text, drops empty requirement lines and puts domains, competencies and levels in order. The course
    /// levels keep DigiTalent's names; unknown level keys stay so <see cref="Problems"/> can report them.
    /// </summary>
    public static CircularContent Normalize(CircularContent? content)
    {
        content ??= new CircularContent();
        var levels = (content.SystemLevels ?? new()).ToDictionary(
            pair => pair.Key.Trim(),
            pair => new CircularSystemLevel
            {
                Name = int.TryParse(pair.Key, out var level) && CourseLevels.Contains(level) ? CircularFramework.LevelName(level) : (pair.Value?.Name ?? "").Trim(),
                Bac = (pair.Value?.Bac ?? new()).Distinct().Order().ToList(),
            });
        foreach (var level in CourseLevels)
        {
            levels.TryAdd(level.ToString(), new CircularSystemLevel { Name = CircularFramework.LevelName(level) });
        }

        return new CircularContent
        {
            SystemLevels = levels.OrderBy(pair => pair.Key, StringComparer.Ordinal).ToDictionary(pair => pair.Key, pair => pair.Value),
            Note = Optional(content.Note),
            Domains = (content.Domains ?? new())
                .Where(d => d != null)
                .Select(d => new CircularDomainContent
                {
                    Number = d.Number,
                    Name = (d.Name ?? "").Trim(),
                    Overview = Optional(d.Overview),
                    Description = Optional(d.Description),
                    Competencies = (d.Competencies ?? new())
                        .Where(c => c != null)
                        .Select(c => new CircularCompetencyContent
                        {
                            Code = (c.Code ?? "").Trim(),
                            Name = (c.Name ?? "").Trim(),
                            Description = (c.Description ?? "").Trim(),
                            Levels = (c.Levels ?? new())
                                .Where(l => l != null)
                                .Select(l => new CircularLevelContent
                                {
                                    Bac = l.Bac,
                                    Tier = (l.Tier ?? "").Trim(),
                                    Context = (l.Context ?? "").Trim(),
                                    Outcomes = (l.Outcomes ?? new()).Select(o => (o ?? "").Trim()).Where(o => o.Length > 0).ToList(),
                                })
                                .OrderBy(l => l.Bac)
                                .ToList(),
                        })
                        .OrderBy(c => CodeOrder(c.Code).Major).ThenBy(c => CodeOrder(c.Code).Minor).ThenBy(c => c.Code, StringComparer.Ordinal)
                        .ToList(),
                })
                .OrderBy(d => d.Number)
                .ToList(),
        };
    }

    /// <summary>Everything wrong (errors), missing before publishing (gaps) or worth knowing (warnings), in reading order.</summary>
    public static List<CircularProblemDto> Problems(CircularContent content)
    {
        var problems = new List<CircularProblemDto>();
        void Add(string severity, string message, int? domain = null, string? competency = null, int? bac = null) =>
            problems.Add(new CircularProblemDto { Severity = severity, Message = message, Domain = domain, Competency = competency, Bac = bac });

        var levelKeys = content.SystemLevels.Keys.ToList();
        foreach (var key in levelKeys.Where(k => !int.TryParse(k, out var n) || !CourseLevels.Contains(n)))
        {
            Add(Error, $"Mức khóa học \"{key}\" không có: chỉ có 1 Cơ bản, 2 Trung cấp, 3 Nâng cao.");
        }
        var mapped = new HashSet<int>();
        foreach (var level in CourseLevels)
        {
            var bacs = content.SystemLevels.GetValueOrDefault(level.ToString())?.Bac ?? new List<int>();
            foreach (var bac in bacs.Where(b => b < 1 || b > MaxBac))
            {
                Add(Error, $"Mức {CircularFramework.LevelName(level)}: bậc {bac} nằm ngoài 1–{MaxBac}.");
            }
            if (bacs.Count == 0) Add(Gap, $"Mức {CircularFramework.LevelName(level)} chưa gắn bậc nào của thông tư.");
            mapped.UnionWith(bacs.Where(b => b >= 1 && b <= MaxBac));
        }
        if (content.Note?.Length > MaxNoteLength) Add(Error, $"Ghi chú dài quá {MaxNoteLength} ký tự.");

        if (content.Domains.Count == 0) Add(Gap, "Thông tư chưa có miền năng lực nào.");
        if (content.Domains.Count > MaxDomains) Add(Error, $"Tối đa {MaxDomains} miền năng lực.");
        foreach (var number in content.Domains.GroupBy(d => d.Number).Where(g => g.Count() > 1).Select(g => g.Key))
        {
            Add(Error, $"Có hai miền cùng số {number}.", number);
        }

        var codes = content.Domains.SelectMany(d => d.Competencies).Select(c => c.Code).Where(c => c.Length > 0)
            .GroupBy(c => c).Where(g => g.Count() > 1).Select(g => g.Key).ToHashSet();
        foreach (var code in codes) Add(Error, $"Có hai năng lực cùng mã {code}.", competency: code);

        foreach (var domain in content.Domains)
        {
            var n = domain.Number;
            if (n < 1 || n > MaxDomains) Add(Error, $"Số miền phải từ 1 đến {MaxDomains}.", n);
            if (domain.Name.Length == 0) Add(Gap, $"Miền {n} chưa có tên.", n);
            if (domain.Name.Length > MaxNameLength) Add(Error, $"Tên miền {n} dài quá {MaxNameLength} ký tự.", n);
            if (domain.Overview?.Length > MaxTextLength || domain.Description?.Length > MaxTextLength)
            {
                Add(Error, $"Mô tả miền {n} dài quá {MaxTextLength} ký tự.", n);
            }
            if (domain.Competencies.Count == 0) Add(Gap, $"Miền {n} chưa có năng lực thành phần nào.", n);
            if (domain.Competencies.Count > MaxCompetencies) Add(Error, $"Miền {n} có quá {MaxCompetencies} năng lực.", n);

            foreach (var competency in domain.Competencies)
            {
                var code = competency.Code;
                var match = CompetencyCode().Match(code);
                if (!match.Success)
                {
                    Add(Error, $"Mã năng lực \"{code}\" phải có dạng {n}.1, {n}.2…", n, code);
                }
                else if (int.Parse(match.Groups[1].Value) != n)
                {
                    Add(Error, $"Năng lực {code} nằm trong miền {n} nên mã phải bắt đầu bằng {n}.", n, code);
                }
                if (competency.Name.Length == 0) Add(Gap, $"Năng lực {code} chưa có tên.", n, code);
                if (competency.Name.Length > MaxNameLength) Add(Error, $"Tên năng lực {code} dài quá {MaxNameLength} ký tự.", n, code);
                if (competency.Description.Length > MaxTextLength) Add(Error, $"Mô tả năng lực {code} dài quá {MaxTextLength} ký tự.", n, code);
                if (competency.Levels.Count > MaxBac) Add(Error, $"Năng lực {code} có quá {MaxBac} bậc.", n, code);
                foreach (var bac in competency.Levels.GroupBy(l => l.Bac).Where(g => g.Count() > 1).Select(g => g.Key))
                {
                    Add(Error, $"Năng lực {code} có hai mô tả cho bậc {bac}.", n, code, bac);
                }

                foreach (var level in competency.Levels)
                {
                    if (level.Bac < 1 || level.Bac > MaxBac) Add(Error, $"Năng lực {code}: bậc {level.Bac} nằm ngoài 1–{MaxBac}.", n, code, level.Bac);
                    if (level.Tier.Length > MaxTierLength) Add(Error, $"Năng lực {code}, bậc {level.Bac}: tên trình độ dài quá {MaxTierLength} ký tự.", n, code, level.Bac);
                    if (level.Context.Length > MaxContextLength) Add(Error, $"Năng lực {code}, bậc {level.Bac}: câu dẫn dài quá {MaxContextLength} ký tự.", n, code, level.Bac);
                    if (level.Outcomes.Count > MaxOutcomes) Add(Error, $"Năng lực {code}, bậc {level.Bac}: tối đa {MaxOutcomes} yêu cầu.", n, code, level.Bac);
                    if (level.Outcomes.Any(o => o.Length > MaxOutcomeLength))
                    {
                        Add(Error, $"Năng lực {code}, bậc {level.Bac}: một yêu cầu dài quá {MaxOutcomeLength} ký tự.", n, code, level.Bac);
                    }
                }

                // Every bậc a course level covers needs its requirements: they are what the AI checks a module against.
                foreach (var bac in mapped.Order())
                {
                    var level = competency.Levels.FirstOrDefault(l => l.Bac == bac);
                    if (level == null || level.Outcomes.Count == 0)
                    {
                        Add(Gap, $"Năng lực {code} chưa có yêu cầu cần đạt ở bậc {bac}.", n, code, bac);
                    }
                }
            }
        }

        var missing = Enumerable.Range(1, StandardDomains).Where(d => content.Domains.All(x => x.Number != d)).ToList();
        if (content.Domains.Count > 0 && missing.Count > 0)
        {
            Add(Warning, $"Chưa có miền {string.Join(", ", missing)}: các khóa {string.Join(", ", missing.Select(d => $"M{d}"))} sẽ không gợi ý, kiểm tra được theo thông tư này.");
        }

        return problems;
    }

    /// <summary>Stops a save with errors, and — <paramref name="complete"/> — a framework with gaps (publish, or a published circular).</summary>
    public static void EnsureValid(IReadOnlyList<CircularProblemDto> problems, bool complete)
    {
        var errors = problems.Where(p => p.Severity == Error).ToList();
        if (errors.Count > 0)
        {
            throw new BadRequestException(Summarize(errors), "content", "INVALID_CIRCULAR");
        }
        var gaps = problems.Where(p => p.Severity == Gap).ToList();
        if (complete && gaps.Count > 0)
        {
            throw new BadRequestException(
                $"Còn {gaps.Count} chỗ thiếu trước khi công ty dùng được thông tư này. {Summarize(gaps)}", "content", "CIRCULAR_INCOMPLETE");
        }
    }

    private static string Summarize(IReadOnlyList<CircularProblemDto> problems) =>
        string.Join(" ", problems.Take(3).Select(p => p.Message)) + (problems.Count > 3 ? $" (và {problems.Count - 3} chỗ khác)" : "");

    public sealed record Info(string DocumentNumber, string Title, string? Issuer, DateOnly? IssuedOn, DateOnly? EffectiveOn, string? ChangeNote);

    /// <summary>The circular's identity, trimmed and checked (the validators also check lengths).</summary>
    public static Info CheckInfo(string? documentNumber, string? title, string? issuer, DateOnly? issuedOn, DateOnly? effectiveOn, string? changeNote)
    {
        var number = (documentNumber ?? "").Trim();
        var name = (title ?? "").Trim();
        if (number.Length == 0) throw new BadRequestException("Nhập số hiệu thông tư, ví dụ 02/2025/TT-BGDĐT.", "documentNumber", "CIRCULAR_NUMBER_REQUIRED");
        if (name.Length == 0) throw new BadRequestException("Nhập tên (trích yếu) của thông tư.", "title", "CIRCULAR_TITLE_REQUIRED");
        if (issuedOn != null && effectiveOn != null && effectiveOn < issuedOn)
        {
            throw new BadRequestException("Ngày hiệu lực không thể trước ngày ban hành.", "effectiveOn", "CIRCULAR_DATES_INVALID");
        }

        return new Info(number, name, Optional(issuer), issuedOn, effectiveOn, Optional(changeNote));
    }

    public static async Task EnsureNumberFreeAsync(IApplicationDbContext context, string documentNumber, Guid? exceptId = null)
    {
        var taken = await context.PlatformCirculars.AsNoTracking()
            .AnyAsync(c => c.DocumentNumber == documentNumber && c.Status != CircularStatus.Archived && c.Id != exceptId);
        if (taken)
        {
            throw new ConflictException($"Đã có thông tư số {documentNumber}. Mở thông tư đó để sửa, hoặc ngừng dùng nó trước.",
                "documentNumber", "CIRCULAR_NUMBER_TAKEN");
        }
    }

    public static async Task<PlatformCircular> FindAsync(IApplicationDbContext context, Guid id) =>
        await context.PlatformCirculars.FirstOrDefaultAsync(c => c.Id == id)
        ?? throw new NotFoundException("Không tìm thấy thông tư.");

    public static void EnsureRevision(PlatformCircular circular, int revision)
    {
        if (revision != circular.Revision)
        {
            throw new ConflictException(
                "Thông tư vừa được người khác lưu. Tải lại để xem bản mới rồi sửa tiếp.", "revision", "CIRCULAR_REVISION_CHANGED");
        }
    }

    /// <summary>
    /// Companies that chose each circular for their AI (companies that chose none use the default). A company that chose an
    /// archived circular is still counted under it: it scans with the default until it chooses again.
    /// </summary>
    public static async Task<Dictionary<Guid, int>> CompaniesChoosingAsync(IApplicationDbContext context)
    {
        var values = await context.SystemSettings.AsNoTracking()
            .Where(s => s.Key == CompanySettingKey && s.OrganizationId != null)
            .Select(s => s.Value).ToListAsync();
        return values.Select(ReadChoice).OfType<Guid>().GroupBy(id => id).ToDictionary(g => g.Key, g => g.Count());
    }

    public static Guid? ReadChoice(string? value)
    {
        try
        {
            return value == null ? null : JsonSerializer.Deserialize<Guid?>(value, JsonOptions);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    public static string WriteChoice(Guid id) => JsonSerializer.Serialize(id, JsonOptions);

    public static (int Domains, int Competencies, int Outcomes) Counts(CircularContent content) =>
        (content.Domains.Count,
         content.Domains.Sum(d => d.Competencies.Count),
         content.Domains.Sum(d => d.Competencies.Sum(c => c.Levels.Sum(l => l.Outcomes.Count))));

    private static (int Major, int Minor) CodeOrder(string code)
    {
        var match = CompetencyCode().Match(code);
        return match.Success ? (int.Parse(match.Groups[1].Value), int.Parse(match.Groups[2].Value)) : (int.MaxValue, int.MaxValue);
    }

    private static string? Optional(string? text)
    {
        var trimmed = text?.Trim();
        return string.IsNullOrEmpty(trimmed) ? null : trimmed;
    }
}
