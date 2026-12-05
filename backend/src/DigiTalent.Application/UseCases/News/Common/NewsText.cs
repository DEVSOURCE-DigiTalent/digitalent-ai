using System.Globalization;
using System.Text;

namespace DigiTalent.Application.UseCases.News;

/// <summary>
/// Text helpers of the news analysis: one way to cut a title into words, the same for the articles and the word lists,
/// so "AI tạo sinh", "ai-tạo-sinh" and "AI  tạo sinh!" all read the same.
/// </summary>
public static class NewsText
{
    /// <summary>
    /// Lower case (Vietnamese letters kept), every character that is not a letter or a digit turned into a space, single
    /// spaces, one space at both ends — so a word is found with <c>Contains(" word ")</c>.
    /// </summary>
    public static string Fold(string? text) => Pad(text, lower: true);

    /// <summary>As <see cref="Fold"/> but the case kept, for acronyms that are also common words ("AI" and "ai" = who).</summary>
    public static string PadKeepCase(string? text) => Pad(text, lower: false);

    /// <summary>The words of a folded text.</summary>
    public static string[] Words(string folded) => folded.Split(' ', StringSplitOptions.RemoveEmptyEntries);

    /// <summary>Folded and without accents ("đ" → "d"): search that works whether the user types accents or not.</summary>
    public static string Plain(string? text)
    {
        var folded = Fold(text);
        var decomposed = folded.Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(decomposed.Length);
        foreach (var c in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            builder.Append(c switch { 'đ' => 'd', 'Đ' => 'd', _ => c });
        }
        return builder.ToString().Normalize(NormalizationForm.FormC);
    }

    private static string Pad(string? text, bool lower)
    {
        if (string.IsNullOrWhiteSpace(text)) return " ";
        var normalized = text.Normalize(NormalizationForm.FormC);
        var builder = new StringBuilder(normalized.Length + 2);
        builder.Append(' ');
        var lastWasSpace = true;
        foreach (var raw in normalized)
        {
            var c = lower ? char.ToLowerInvariant(raw) : raw;
            if (char.IsLetterOrDigit(c))
            {
                builder.Append(c);
                lastWasSpace = false;
            }
            else if (!lastWasSpace)
            {
                builder.Append(' ');
                lastWasSpace = true;
            }
        }
        if (!lastWasSpace) builder.Append(' ');
        return builder.ToString();
    }
}
