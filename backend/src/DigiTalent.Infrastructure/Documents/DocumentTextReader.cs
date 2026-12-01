using System.Text;
using DigiTalent.Application.Common.Exceptions;
using DigiTalent.Application.Common.Interfaces;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Wordprocessing;

namespace DigiTalent.Infrastructure.Documents;

/// <summary>
/// The text of a circular file for the AI: a .docx read with Open XML in reading order (paragraphs; list items as "- …",
/// since automatic numbering is not in the text; tables row by row, each cell on its own line), or a .txt / .md as UTF-8.
/// A .doc (Word 97–2003) or a scan has no readable text here: the admin saves it again as .docx.
/// </summary>
public sealed class DocumentTextReader : IDocumentTextReader
{
    public string Read(Stream content, string fileName)
    {
        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        return extension switch
        {
            ".docx" => ReadDocx(content),
            ".txt" or ".md" => ReadText(content),
            ".doc" => throw new BadRequestException(
                "File .doc (Word 97–2003) chưa đọc được. Mở file trong Word rồi lưu lại dạng .docx.", "file", "CIRCULAR_FILE_UNSUPPORTED"),
            _ => throw new BadRequestException("Chỉ nhận file Word (.docx) hoặc văn bản (.txt).", "file", "CIRCULAR_FILE_UNSUPPORTED"),
        };
    }

    private static string ReadText(Stream content)
    {
        using var reader = new StreamReader(content, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
        return Tidy(reader.ReadToEnd());
    }

    private static string ReadDocx(Stream content)
    {
        try
        {
            // Open XML needs a seekable stream (an upload stream is not).
            using var copy = new MemoryStream();
            content.CopyTo(copy);
            copy.Position = 0;
            using var word = WordprocessingDocument.Open(copy, false);
            var body = word.MainDocumentPart?.Document?.Body
                       ?? throw new BadRequestException("File Word không có nội dung.", "file", "CIRCULAR_FILE_UNREADABLE");
            var builder = new StringBuilder();
            WriteBlocks(builder, body.ChildElements);
            return Tidy(builder.ToString());
        }
        catch (Exception ex) when (ex is OpenXmlPackageException or InvalidDataException or FileFormatException)
        {
            throw new BadRequestException("Không mở được file Word. Kiểm tra file không bị hỏng và đúng dạng .docx.", "file", "CIRCULAR_FILE_UNREADABLE");
        }
    }

    private static void WriteBlocks(StringBuilder builder, IEnumerable<OpenXmlElement> elements)
    {
        foreach (var element in elements)
        {
            switch (element)
            {
                case Paragraph paragraph:
                    var text = ParagraphText(paragraph);
                    if (text.Length == 0) break;
                    var listed = paragraph.ParagraphProperties?.NumberingProperties != null;
                    builder.Append(listed ? "- " : "").AppendLine(text);
                    break;
                case Table table:
                    foreach (var row in table.Elements<TableRow>())
                    {
                        var cells = row.Elements<TableCell>().ToList();
                        builder.AppendLine("[hàng bảng]");
                        for (var i = 0; i < cells.Count; i++)
                        {
                            var cell = new StringBuilder();
                            WriteBlocks(cell, cells[i].ChildElements);
                            var value = cell.ToString().Trim();
                            if (value.Length > 0) builder.Append($"[cột {i + 1}] ").AppendLine(value);
                        }
                    }
                    builder.AppendLine("[hết bảng]");
                    break;
                case SdtBlock block:
                    WriteBlocks(builder, block.SdtContentBlock?.ChildElements ?? Enumerable.Empty<OpenXmlElement>());
                    break;
            }
        }
    }

    /// <summary>The runs' text with tabs and line breaks; deleted revision text is skipped.</summary>
    private static string ParagraphText(Paragraph paragraph)
    {
        var builder = new StringBuilder();
        foreach (var node in paragraph.Descendants())
        {
            switch (node)
            {
                case Text text when node.Ancestors<DeletedRun>().FirstOrDefault() == null:
                    builder.Append(text.Text);
                    break;
                case TabChar:
                    builder.Append(' ');
                    break;
                case Break or CarriageReturn:
                    builder.Append('\n');
                    break;
            }
        }
        return builder.ToString().Trim();
    }

    /// <summary>One line per paragraph, no runs of blank lines or spaces, no characters the AI cannot use.</summary>
    private static string Tidy(string text)
    {
        var lines = text.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n')
            .Select(line => string.Join(' ', line.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)))
            .Select(line => new string(line.Where(c => c == '\t' || !char.IsControl(c)).ToArray()));
        var builder = new StringBuilder();
        var blank = false;
        foreach (var line in lines)
        {
            if (line.Length == 0)
            {
                blank = builder.Length > 0;
                continue;
            }
            if (blank) builder.Append('\n');
            builder.Append(line).Append('\n');
            blank = false;
        }
        return builder.ToString().Normalize(NormalizationForm.FormC).Trim();
    }
}
