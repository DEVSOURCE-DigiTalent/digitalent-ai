import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { Crosshair } from 'lucide-react';
import type { ReportFinding } from './report-findings';
import type { Cell, DocumentSection, ReportDocument } from './report-document';
import { radarPoint, statusSegments, trendStep } from './report-chart-geometry';
import { reportTableChart } from './ReportTableCharts';
import { sectionIcons } from './report-section-icons';
import { groupReportPages, type SectionType } from './report-definition';
import './report-document.css';

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const seriesColors = ['var(--rs-accent)', 'var(--rs-secondary)', 'var(--rs-tertiary)', 'var(--rs-quaternary)'];

function display(value: Cell) {
  if (value === null) return '—';
  return typeof value === 'number' ? number.format(value) : value;
}

function Table({ section: { columns, rows, title }, focusRow }: { section: DocumentSection; focusRow?: number }) {
  return (
    <table className="rs-data-table" aria-label={title}>
      <thead><tr>{columns.map((column) => <th scope="col" key={column} data-column={column}>{column}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}
        tabIndex={focusRow === index ? -1 : undefined} data-insight-evidence={focusRow === index || undefined}>{row.map((value, column) =>
        <td key={column} data-number={typeof value === 'number'}>{display(value)}</td>)}</tr>)}</tbody>
    </table>
  );
}

function Legend({ labels }: { labels: string[] }) {
  return <ul className="rs-chart-legend">{labels.map((label, index) =>
    <li key={label}><i style={{ background: seriesColors[index] }} />{label}</li>)}</ul>;
}

function Trend({ section, focusRow }: { section: DocumentSection; focusRow?: number }) {
  const { rows } = section;
  const step = trendStep(rows);
  const x = (index: number) => 44 + (rows.length <= 1 ? 230 : index * 472 / (rows.length - 1));
  const y = (value: Cell) => 162 - Number(value) * 138 / (step * 3);
  return <>
    <svg viewBox="0 0 554 192" role="img" aria-label="Lượt bắt đầu và hoàn thành theo tuần" className="rs-chart">
      {focusRow !== undefined && <g data-insight-evidence tabIndex={-1} aria-label={`Tuần bắt đầu ${rows[focusRow]?.[0]}`}>
        <rect className="rs-trend-focus" x={x(focusRow) - 11} y="15" width="22" height="158" rx="4" />
        <line className="rs-trend-focus-line" x1={x(focusRow)} x2={x(focusRow)} y1="16" y2="173" />
      </g>}
      {[0, step, step * 2, step * 3].map((value) => <g key={value}>
        <line x1="44" x2="516" y1={y(value)} y2={y(value)} stroke="var(--rs-doc-line)" />
        <text x="36" y={y(value) + 4} textAnchor="end">{value}</text>
      </g>)}
      {[1, 2].map((column) => <g key={column}>
        <polyline fill="none" stroke={seriesColors[column - 1]} strokeWidth="2.5"
          points={rows.map((row, index) => `${x(index)},${y(row[column])}`).join(' ')} />
        {rows.map((row, index) => <circle key={index} cx={x(index)} cy={y(row[column])} r={index === focusRow ? 5 : 3} fill={seriesColors[column - 1]}>
          <title>{`${row[0]} · ${section.columns[column]} · ${row[column]}`}</title>
        </circle>)}
      </g>)}
      {rows.map((row, index) => {
        const isFocused = index === focusRow;
        const labelEvery = Math.max(1, Math.ceil(rows.length / 7));
        if (!isFocused && (index % labelEvery !== 0 || (focusRow !== undefined && Math.abs(index - focusRow) < labelEvery && rows.length >= 16))) return null;
        return <text key={index} x={x(index)} y="182" textAnchor="middle" className={isFocused ? 'rs-focus-axis-label' : undefined}>
          {String(row[0]).slice(5).split('-').reverse().join('/')}
        </text>;
      })}
    </svg>
    <Legend labels={section.columns.slice(1)} />
    <details className="rs-chart-details"><summary>Xem số liệu theo tuần</summary><Table section={section} /></details>
  </>;
}

function Status({ section, focusRow }: { section: DocumentSection; focusRow?: number }) {
  const { total, segments } = statusSegments(section.rows);
  return (
    <div className="rs-donut">
      <svg viewBox="0 0 144 144" role="img" aria-label={`${display(total)} lượt học theo yêu cầu`}>
        <circle cx="72" cy="72" r="55" fill="none" stroke="var(--rs-doc-line)" strokeWidth="13" />
        {segments.map(({ label, start, share }, index) => {
          return share > 0 ? <circle key={label} cx="72" cy="72" r="55" pathLength="100" fill="none"
            stroke={seriesColors[index]} strokeWidth="13" strokeDasharray={`${share} ${100 - share}`}
            strokeDashoffset={-start} transform="rotate(-90 72 72)" /> : null;
        })}
        <text x="72" y="77" textAnchor="middle" fontSize="26" fontWeight="700" fill="var(--rs-doc-ink)">{display(total)}</text>
        <text x="72" y="95" textAnchor="middle" fontSize="10" fill="var(--rs-doc-muted)">lượt cần học</text>
      </svg>
      <ul className="rs-donut-legend">{section.rows.map(([label, value], index) => <li key={label}
        tabIndex={focusRow === index ? -1 : undefined} data-insight-evidence={focusRow === index || undefined}>
        <i style={{ background: seriesColors[index] }} /><span>{label}</span><strong>{display(value)}</strong>
      </li>)}</ul>
    </div>
  );
}

function Radar({ section, focusRow }: { section: DocumentSection; focusRow?: number }) {
  const { rows } = section;
  if (rows.length < 3) return <Table section={section} focusRow={focusRow} />;
  const point = (index: number, level: number) => radarPoint(index, rows.length, level, [160, 104], 27);
  const ring = (level: number) => rows.map((_, index) => point(index, level).join(',')).join(' ');
  return <>
    <svg viewBox="0 0 320 208" role="img" aria-label="Năng lực đầu vào, hiện tại và trần phòng ban theo lĩnh vực" className="rs-chart rs-radar">
      {[1, 2, 3].map((level) => <polygon key={level} points={ring(level)} fill="none" stroke="var(--rs-doc-line)" />)}
      {rows.map(([code, name], index) => {
        const [axisX, axisY] = point(index, 3);
        const [labelX, labelY] = point(index, 3.57);
        return <g key={code} tabIndex={focusRow === index ? -1 : undefined}
          aria-label={focusRow === index ? String(name) : undefined} data-insight-evidence={focusRow === index || undefined}>
          <line x1="160" y1="104" x2={axisX} y2={axisY}
            className={focusRow === index ? 'rs-trend-focus-line' : undefined} stroke="var(--rs-doc-line)" />
          {focusRow === index && <circle className="rs-trend-focus" cx={axisX} cy={axisY} r="7" />}
          <text x={labelX} y={labelY + 4} textAnchor="middle">{String(code).replace('TT02_', '')}<title>{name}</title></text>
        </g>;
      })}
      {[2, 3, 4].map((column, series) => <g key={column}>
        {rows.every((row) => row[column] !== null) && <polygon
          points={rows.map((row, index) => point(index, Number(row[column])).join(',')).join(' ')}
          fill={series === 1 ? seriesColors[series] : 'none'} fillOpacity=".12" stroke={seriesColors[series]}
          strokeWidth="2" strokeDasharray={series === 2 ? '4 3' : undefined} />}
        {rows.map((row, index) => {
          if (row[column] === null) return null;
          const [cx, cy] = point(index, Number(row[column]));
          return <circle key={index} cx={cx} cy={cy} r="3" fill={seriesColors[series]}><title>
            {`${row[1]} · ${section.columns[column]} · ${display(row[column])}`}
          </title></circle>;
        })}
      </g>)}
    </svg>
    <Legend labels={section.columns.slice(2, 5)} />
    <details className="rs-chart-details"><summary>Xem số liệu theo lĩnh vực</summary><Table section={section} /></details>
  </>;
}

function SectionContent({ section, focusRow }: { section: DocumentSection; focusRow?: number }): ReactNode {
  if (!section.rows.length) return <p className="rs-doc-empty">Chưa có dữ liệu phù hợp.</p>;
  switch (section.type) {
    case 'kpi':
      return <div className="rs-document-kpis">{section.rows.map(([label, value]) => <div key={label}>
        <span>{label}</span><strong>{display(value)}</strong>
      </div>)}</div>;
    case 'trend': return <Trend section={section} focusRow={focusRow} />;
    case 'status': return <Status section={section} focusRow={focusRow} />;
    case 'radar': return <Radar section={section} focusRow={focusRow} />;
    case 'notes': return <p className="rs-report-note">{section.rows[0][0]}</p>;
    default: return <Table section={section} focusRow={focusRow} />;
  }
}

function ReportHeading({ report, title, compact }: { report: ReportDocument; title: string; compact?: boolean }) {
  return <header className={compact ? 'rs-paper-header rs-paper-header--compact' : 'rs-paper-header'}>
    <div className="rs-paper-identity">
      <span>{report.organization || 'DigiTalent AI'}</span><span>{report.department}</span>
    </div>
    {compact ? <p className="rs-paper-title">{title}</p> : <h2>{title}</h2>}
    <p className="rs-paper-date">Ngày dữ liệu <time dateTime={report.generatedAt}>
      {new Intl.DateTimeFormat('vi-VN', { dateStyle: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(report.generatedAt))}
    </time></p>
  </header>;
}

export type ReportSectionTools = (type: SectionType) => {
  dropProps: HTMLAttributes<HTMLElement>;
  selectProps: ButtonHTMLAttributes<HTMLButtonElement>;
  grip: ReactNode;
};

export function DocumentView({ report, sectionTools, printing = false, findings, focusedFinding, onInspect }: {
  report: ReportDocument;
  sectionTools?: ReportSectionTools;
  printing?: boolean;
  findings?: ReportFinding[];
  focusedFinding?: ReportFinding;
  onInspect?: (finding: ReportFinding) => void;
}) {
  const pages = groupReportPages(report.sections);

  const charts = new Map(report.sections.map((section) => [
    section.type, reportTableChart(section, focusedFinding?.section === section.type ? focusedFinding.row : undefined),
  ]));
  const appendix = printing ? report.sections.filter((section) => charts.get(section.type)) : [];
  return <div className="rs-paper-stack" data-report-theme={report.theme}>
    {pages.map((page, index) => <article className="rs-paper" key={index}>
      <ReportHeading report={report} title={report.title} compact={index !== 0} />
      <div className="rs-paper-grid">
        {page.map((section) => {
          const figure = charts.get(section.type);
          const Icon = sectionIcons[section.type];
          const finding = findings?.find(({ section: type }) => type === section.type);
          const focusRow = focusedFinding?.section === section.type ? focusedFinding.row : undefined;
          const tools = sectionTools?.(section.type);
          return <section key={section.type} className="rs-document-section"
            data-width={section.width} data-selected={tools?.selectProps['aria-pressed']}
            data-kind={section.type} tabIndex={focusRow !== undefined ? -1 : undefined}
            data-insight-target={focusRow !== undefined || undefined} data-results-table={!figure && (section.type === 'courses' || section.type === 'competency')}
            {...tools?.dropProps}>
            {tools && <button className="rs-section-select" type="button" aria-label={`Chọn khối ${section.title}`} {...tools.selectProps} />}
            <div className="rs-section-heading">
              <h3><Icon size={15} aria-hidden="true" />{section.title}</h3>
              {tools?.grip}
              {finding && onInspect && <button type="button" className="rs-insight-marker" onClick={() => onInspect(finding)}
                aria-label={`Điểm cần xem trong ${section.title}`}><Crosshair size={14} aria-hidden="true" />Điểm cần xem</button>}
            </div>
            {focusRow !== undefined && focusedFinding && <div className="rs-evidence-summary">
              <strong>{focusedFinding.context}</strong>
              <span>{focusedFinding.metrics.map(({ label, value }) => `${label} ${display(value)}`).join(' · ')}</span>
            </div>}
            {figure ? <>{figure}{!printing && <details className="rs-chart-details">
              <summary>Xem bảng số liệu</summary><Table section={section} focusRow={focusRow} />
            </details>}</> : <SectionContent section={section} focusRow={focusRow} />}
            {section.caption && <p className="rs-document-caption">{section.caption}</p>}
          </section>;
        })}
      </div>
      <footer className="rs-paper-foot"><span>DigiTalent AI · Report Studio</span>{pages.length > 1 && <span>Phần {index + 1} / {pages.length}</span>}</footer>
    </article>)}
    {appendix.length > 0 && <article className="rs-paper rs-paper-appendix">
      <ReportHeading report={report} title="Phụ lục số liệu" />
      {appendix.map((section) => <section key={section.type} className="rs-appendix-section">
        <h3>{section.title}</h3>
        <Table section={section} />
        {section.caption && <p className="rs-document-caption">{section.caption}</p>}
      </section>)}
      <footer className="rs-paper-foot"><span>DigiTalent AI · Report Studio</span></footer>
    </article>}
  </div>;
}
