namespace DigiTalent.Application.Common.Interfaces;

/// <summary>
/// One sheet of a report workbook: a header row and the rows under it. A cell is text (<see cref="string"/>), a number
/// (<see cref="int"/>, <see cref="decimal"/>, <see cref="double"/>) or empty (null) — dates come already written as text.
/// </summary>
public sealed record WorkbookSheet(string Name, IReadOnlyList<string> Headers, IReadOnlyList<IReadOnlyList<object?>> Rows);

/// <summary>
/// Writes the post-learning assessment report as an .xlsx (spec §15): the header row frozen and filtered, a text cell
/// starting with = + - @ (or a tab / line break) prefixed with ' so a spreadsheet never runs it as a formula.
/// </summary>
public interface IAssessmentReportWorkbookWriter
{
    byte[] Write(IReadOnlyList<WorkbookSheet> sheets);
}
