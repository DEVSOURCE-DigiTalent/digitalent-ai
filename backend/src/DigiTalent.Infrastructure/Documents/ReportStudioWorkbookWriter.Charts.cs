using System.Globalization;
using System.Text.Json;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using A = DocumentFormat.OpenXml.Drawing;
using C = DocumentFormat.OpenXml.Drawing.Charts;
using Xdr = DocumentFormat.OpenXml.Drawing.Spreadsheet;

namespace DigiTalent.Infrastructure.Documents;

public sealed partial class ReportStudioWorkbookWriter
{
    private const string ChartGraphicUri = "http://schemas.openxmlformats.org/drawingml/2006/chart";
    private const uint CategoryId = 17;
    private const uint ValueId = 29;
    private static readonly string[] Palette = ["20795F", "3666A0", "A56B38", "9DAEA9"];

    private enum ChartKind { Line, Donut, Radar, Column, Bar }
    private sealed record WorkbookChart(ChartSource Source, ChartKind Kind, int Category, int[] Series, string Units)
    {
        public bool Wide => Kind == ChartKind.Bar || (Kind == ChartKind.Line && Source.Data.Rows.Length > 16);
    }

    private static WorkbookChart? CreateChart(ChartSource source)
    {
        if (source.Data.Rows.Length == 0) return null;

        var data = source.Data;
        WorkbookChart? chart = source.Kind switch
        {
            "trend" when data.Columns.Length == 3 => new(source, ChartKind.Line, 0, [1, 2], "Lượt học"),
            "status" when data.Columns.Length == 2 => new(source, ChartKind.Donut, 0, [1], "Lượt theo yêu cầu"),
            "radar" or "competency" when data.Columns.Length >= 5 =>
                new(source, data.Rows.Length >= 3 && data.Rows.All(row => row.Skip(2).Take(3).All(IsNumber))
                    ? ChartKind.Radar : ChartKind.Column, 0, [2, 3, 4], "Mức năng lực (0–3)"),
            "courses" => CourseChart(source),
            _ => null,
        };
        if (chart is null || data.Rows.Any(row => string.IsNullOrWhiteSpace(CellLabel(row[chart.Category]))))
            return null;

        var columns = chart.Series.Where(column => data.Rows.Any(row => IsNumber(row[column]))
            && data.Rows.All(row => row[column].ValueKind is JsonValueKind.Number or JsonValueKind.Null)).ToArray();
        if (columns.Length == 0) return null;
        if (chart.Kind == ChartKind.Donut && (data.Rows.Any(row => !IsNumber(row[1]) || row[1].GetDouble() < 0)
            || data.Rows.All(row => row[1].GetDouble() == 0))) return null;
        return chart with { Series = columns };
    }

    private static WorkbookChart? CourseChart(ChartSource source)
    {
        var columns = source.Data.Columns;
        var category = Array.IndexOf(columns, "Khóa học");
        if (category < 0) category = Array.IndexOf(columns, "Mã khóa");
        if (category < 0) return null;
        var series = new[] { "Cần học", "Hoàn thành", "Đang học", "Chờ duyệt", "Chưa bắt đầu" }
            .Select(label => Array.IndexOf(columns, label)).Where(index => index >= 0).Take(2).ToArray();
        return new(source, ChartKind.Bar, category, series, "Lượt học theo yêu cầu");
    }

    private static void AddChart(DrawingsPart drawings, WorkbookChart definition, uint id, uint row, int column, int width, int height)
    {
        var part = drawings.AddNewPart<ChartPart>();
        var plot = new C.PlotArea(new C.Layout());
        plot.Append(definition.Kind switch
        {
            ChartKind.Line => LinePlot(definition),
            ChartKind.Donut => DonutPlot(definition),
            ChartKind.Radar => RadarPlot(definition),
            _ => BarPlot(definition),
        });
        if (definition.Kind != ChartKind.Donut)
        {
            var horizontal = definition.Kind == ChartKind.Bar;
            plot.Append(CategoryAxis(definition, horizontal), NumberAxis(definition, horizontal));
        }

        var chart = new C.Chart(ChartTitle(definition.Source.Data.Name), new C.AutoTitleDeleted { Val = false }, plot);
        if (definition.Kind == ChartKind.Donut || definition.Series.Length > 1)
            chart.Append(new C.Legend(new C.LegendPosition { Val = C.LegendPositionValues.Bottom }, new C.Overlay { Val = false }));
        chart.Append(new C.PlotVisibleOnly { Val = true }, new C.DisplayBlanksAs { Val = C.DisplayBlanksAsValues.Gap });
        part.ChartSpace = new C.ChartSpace(new C.EditingLanguage { Val = "vi-VN" }, chart,
            new C.ShapeProperties(new A.SolidFill(new A.RgbColorModelHex { Val = "FFFFFF" }),
                new A.Outline(new A.SolidFill(new A.RgbColorModelHex { Val = "D7E7DF" }))));
        part.ChartSpace.Save();

        var frame = new Xdr.GraphicFrame(
            new Xdr.NonVisualGraphicFrameProperties(
                new Xdr.NonVisualDrawingProperties { Id = id, Name = XmlText(definition.Source.Data.Name) },
                new Xdr.NonVisualGraphicFrameDrawingProperties()),
            new Xdr.Transform(new A.Offset { X = 0, Y = 0 }, new A.Extents { Cx = 0, Cy = 0 }),
            new A.Graphic(new A.GraphicData(new C.ChartReference { Id = drawings.GetIdOfPart(part) }) { Uri = ChartGraphicUri }));
        var anchor = new Xdr.TwoCellAnchor(
            new Xdr.FromMarker(new Xdr.ColumnId((column - 1).ToString(CultureInfo.InvariantCulture)),
                new Xdr.ColumnOffset("0"), new Xdr.RowId((row - 1).ToString(CultureInfo.InvariantCulture)), new Xdr.RowOffset("0")),
            new Xdr.ToMarker(new Xdr.ColumnId((column + width - 2).ToString(CultureInfo.InvariantCulture)),
                new Xdr.ColumnOffset("760000"), new Xdr.RowId((row + height - 2).ToString(CultureInfo.InvariantCulture)), new Xdr.RowOffset("153000")),
            frame, new Xdr.ClientData());
        drawings.WorksheetDrawing!.Append(anchor);
    }

    private static C.LineChart LinePlot(WorkbookChart chart)
    {
        var plot = new C.LineChart(new C.Grouping { Val = C.GroupingValues.Standard }, new C.VaryColors { Val = false });
        for (var index = 0; index < chart.Series.Length; index++)
        {
            var column = chart.Series[index];
            var color = SeriesColor(chart.Source.Data.Columns[column], index);
            plot.Append(new C.LineChartSeries(
                new C.Index { Val = (uint)index }, new C.Order { Val = (uint)index }, SeriesName(chart.Source, column),
                SeriesLine(color), SeriesMarker(color), SeriesCategories(chart), SeriesValues(chart.Source, column),
                new C.Smooth { Val = false }));
        }
        plot.Append(new C.ShowMarker { Val = true }, new C.Smooth { Val = false }, new C.AxisId { Val = CategoryId }, new C.AxisId { Val = ValueId });
        return plot;
    }

    private static C.DoughnutChart DonutPlot(WorkbookChart chart)
    {
        var series = new C.PieChartSeries(new C.Index { Val = 0 }, new C.Order { Val = 0 }, SeriesName(chart.Source, chart.Series[0]));
        for (var index = 0; index < chart.Source.Data.Rows.Length; index++)
            series.Append(new C.DataPoint(new C.Index { Val = (uint)index },
                SeriesFill(SeriesColor(CellLabel(chart.Source.Data.Rows[index][chart.Category]), index))));
        series.Append(SeriesCategories(chart), SeriesValues(chart.Source, chart.Series[0]));

        var labels = new C.DataLabels();
        for (var index = 0; index < chart.Source.Data.Rows.Length; index++)
            if (chart.Source.Data.Rows[index][chart.Series[0]].GetDouble() == 0)
                labels.Append(new C.DataLabel(new C.Index { Val = (uint)index }, new C.Delete { Val = true }));
        labels.Append(new C.ShowLegendKey { Val = false }, new C.ShowValue { Val = false }, new C.ShowCategoryName { Val = false },
            new C.ShowSeriesName { Val = false }, new C.ShowPercent { Val = true }, new C.ShowBubbleSize { Val = false });
        return new C.DoughnutChart(new C.VaryColors { Val = true }, series, labels,
            new C.FirstSliceAngle { Val = 270 }, new C.HoleSize { Val = 62 });
    }

    private static C.RadarChart RadarPlot(WorkbookChart chart)
    {
        var plot = new C.RadarChart(new C.RadarStyle { Val = C.RadarStyleValues.Marker }, new C.VaryColors { Val = false });
        for (var index = 0; index < chart.Series.Length; index++)
        {
            var column = chart.Series[index];
            var color = SeriesColor(chart.Source.Data.Columns[column], index);
            plot.Append(new C.RadarChartSeries(
                new C.Index { Val = (uint)index }, new C.Order { Val = (uint)index }, SeriesName(chart.Source, column),
                SeriesLine(color), SeriesMarker(color), SeriesCategories(chart), SeriesValues(chart.Source, column)));
        }
        plot.Append(new C.AxisId { Val = CategoryId }, new C.AxisId { Val = ValueId });
        return plot;
    }

    private static C.BarChart BarPlot(WorkbookChart chart)
    {
        var plot = new C.BarChart(new C.BarDirection { Val = chart.Kind == ChartKind.Bar ? C.BarDirectionValues.Bar : C.BarDirectionValues.Column },
            new C.BarGrouping { Val = C.BarGroupingValues.Clustered }, new C.VaryColors { Val = false });
        for (var index = 0; index < chart.Series.Length; index++)
        {
            var column = chart.Series[index];
            plot.Append(new C.BarChartSeries(
                new C.Index { Val = (uint)index }, new C.Order { Val = (uint)index }, SeriesName(chart.Source, column),
                SeriesFill(SeriesColor(chart.Source.Data.Columns[column], index)), SeriesCategories(chart), SeriesValues(chart.Source, column)));
        }
        plot.Append(new C.GapWidth { Val = 78 }, new C.Overlap { Val = 0 }, new C.AxisId { Val = CategoryId }, new C.AxisId { Val = ValueId });
        return plot;
    }

    private static C.CategoryAxis CategoryAxis(WorkbookChart chart, bool horizontal)
    {
        var dateLabels = DateCategories(chart);
        var axis = new C.CategoryAxis(new C.AxisId { Val = CategoryId },
            new C.Scaling(new C.Orientation { Val = horizontal ? C.OrientationValues.MaxMin : C.OrientationValues.MinMax }),
            new C.Delete { Val = false },
            new C.AxisPosition { Val = horizontal ? C.AxisPositionValues.Left : C.AxisPositionValues.Bottom });
        if (dateLabels) axis.Append(new C.NumberingFormat { FormatCode = "dd/mm", SourceLinked = false });
        axis.Append(new C.MajorTickMark { Val = C.TickMarkValues.None }, new C.MinorTickMark { Val = C.TickMarkValues.None },
            new C.TickLabelPosition { Val = C.TickLabelPositionValues.Low }, AxisText(),
            new C.CrossingAxis { Val = ValueId }, new C.Crosses { Val = C.CrossesValues.AutoZero },
            new C.AutoLabeled { Val = !dateLabels }, new C.LabelAlignment { Val = C.LabelAlignmentValues.Center }, new C.LabelOffset { Val = 100 });
        if (dateLabels && chart.Source.Data.Rows.Length > 14) axis.Append(new C.TickLabelSkip { Val = 2 });
        return axis;
    }

    private static C.ValueAxis NumberAxis(WorkbookChart chart, bool horizontal)
    {
        var competency = chart.Kind is ChartKind.Radar or ChartKind.Column;
        var scale = new C.Scaling(new C.Orientation { Val = C.OrientationValues.MinMax });
        if (competency) scale.Append(new C.MaxAxisValue { Val = 3 });
        scale.Append(new C.MinAxisValue { Val = 0 });

        var axis = new C.ValueAxis(new C.AxisId { Val = ValueId }, scale, new C.Delete { Val = false },
            new C.AxisPosition { Val = horizontal ? C.AxisPositionValues.Bottom : C.AxisPositionValues.Left },
            new C.MajorGridlines(new C.ShapeProperties(new A.Outline(new A.SolidFill(new A.RgbColorModelHex { Val = "E5EDE9" })))),
            ChartTitle(chart.Units),
            new C.NumberingFormat { FormatCode = "0", SourceLinked = false },
            new C.MajorTickMark { Val = C.TickMarkValues.None }, new C.MinorTickMark { Val = C.TickMarkValues.None },
            new C.TickLabelPosition { Val = C.TickLabelPositionValues.Low }, AxisText(),
            new C.CrossingAxis { Val = CategoryId }, new C.Crosses { Val = horizontal ? C.CrossesValues.Maximum : C.CrossesValues.AutoZero },
            new C.CrossBetween { Val = chart.Kind == ChartKind.Line ? C.CrossBetweenValues.MidpointCategory : C.CrossBetweenValues.Between });
        var max = chart.Source.Data.Rows.SelectMany(row => chart.Series.Select(column => row[column]))
            .Where(IsNumber).Max(value => value.GetDouble());
        axis.Append(new C.MajorUnit { Val = competency ? 1 : Math.Max(1, Math.Ceiling(max / 4)) });
        return axis;
    }

    private static C.TextProperties AxisText() => new(new A.BodyProperties(), new A.ListStyle(),
        new A.Paragraph(new A.ParagraphProperties(
            new A.DefaultRunProperties(new A.SolidFill(new A.RgbColorModelHex { Val = "435752" }),
                new A.LatinFont { Typeface = "Arial" }) { FontSize = 900 }),
            new A.EndParagraphRunProperties { Language = "vi-VN" }));

    private static C.Title ChartTitle(string title) => new(
        new C.ChartText(new C.RichText(new A.BodyProperties(), new A.ListStyle(),
            new A.Paragraph(new A.Run(
                new A.RunProperties(new A.LatinFont { Typeface = "Arial" }) { FontSize = 1100, Bold = true },
                new A.Text(XmlText(title)))))),
        new C.Overlay { Val = false });

    private static string SeriesColor(string label, int index) => label switch
    {
        "Hoàn thành" or "Hiện tại" => Palette[0],
        "Bắt đầu" or "Cần học" or "Đầu vào" or "Đang học" => Palette[1],
        "Chờ duyệt" or "Trần phòng ban" => Palette[2],
        "Chưa bắt đầu" => Palette[3],
        _ => Palette[index % Palette.Length],
    };

    private static C.ShapeProperties SeriesLine(string color) =>
        new(new A.Outline(new A.SolidFill(new A.RgbColorModelHex { Val = color })) { Width = 30000 });

    private static C.ShapeProperties SeriesFill(string color) => new(new A.SolidFill(new A.RgbColorModelHex { Val = color }));

    private static C.Marker SeriesMarker(string color) =>
        new(new C.Symbol { Val = C.MarkerStyleValues.Circle }, new C.Size { Val = 5 },
            new C.ShapeProperties(new A.SolidFill(new A.RgbColorModelHex { Val = color }),
                new A.Outline(new A.SolidFill(new A.RgbColorModelHex { Val = color }))));

    private static C.SeriesText SeriesName(ChartSource source, int column) =>
        new(new C.StringReference(new C.Formula(Range(source.Name, column + 1, DataHeader, DataHeader)),
            new C.StringCache(new C.PointCount { Val = 1 }, new C.StringPoint(new C.NumericValue(XmlText(source.Data.Columns[column]))) { Index = 0 })));

    private static bool DateCategories(WorkbookChart chart) =>
        chart.Kind == ChartKind.Line && chart.Source.Data.Rows.All(row => TryDate(row[chart.Category], out _));

    private static C.CategoryAxisData SeriesCategories(WorkbookChart chart)
    {
        var rows = chart.Source.Data.Rows;
        var range = Range(chart.Source.Name, chart.Category + 1, FirstDataRow, DataHeader + (uint)rows.Length);
        if (DateCategories(chart))
        {
            var dates = new C.NumberingCache(new C.FormatCode("dd/mm"), new C.PointCount { Val = (uint)rows.Length });
            for (var index = 0; index < rows.Length; index++)
            {
                TryDate(rows[index][chart.Category], out var date);
                dates.Append(Point(index, date.ToOADate().ToString(CultureInfo.InvariantCulture)));
            }
            return new C.CategoryAxisData(new C.NumberReference(new C.Formula(range), dates));
        }

        var labels = new C.StringCache(new C.PointCount { Val = (uint)rows.Length });
        for (var index = 0; index < rows.Length; index++)
            labels.Append(new C.StringPoint(new C.NumericValue(XmlText(CellLabel(rows[index][chart.Category])))) { Index = (uint)index });
        return new C.CategoryAxisData(new C.StringReference(new C.Formula(range), labels));
    }

    private static C.Values SeriesValues(ChartSource source, int column)
    {
        var rows = source.Data.Rows;
        var cache = new C.NumberingCache(new C.FormatCode("General"), new C.PointCount { Val = (uint)rows.Length });
        for (var index = 0; index < rows.Length; index++)
            if (IsNumber(rows[index][column])) cache.Append(Point(index, rows[index][column].GetRawText()));
        var formula = Range(source.Name, column + 1, FirstDataRow, DataHeader + (uint)rows.Length);
        return new C.Values(new C.NumberReference(new C.Formula(formula), cache));
    }

    private static bool IsNumber(JsonElement value) => value.ValueKind == JsonValueKind.Number;

    private static C.NumericPoint Point(int index, string value) =>
        new(new C.NumericValue(value)) { Index = (uint)index };
}
