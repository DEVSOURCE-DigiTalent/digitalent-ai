import { COURSE_COLUMNS } from './report-definition';
import type { Cell, DocumentSection } from './report-document';

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const courseLimit = 12;
const courseStates = [
  [COURSE_COLUMNS.completed, 'var(--rs-accent)'],
  [COURSE_COLUMNS.review, 'var(--rs-secondary)'],
  [COURSE_COLUMNS.learning, 'var(--rs-tertiary)'],
  [COURSE_COLUMNS.notStarted, 'var(--rs-quaternary)'],
] as const;
const competencyColors = ['var(--rs-secondary)', 'var(--rs-accent)', 'var(--rs-tertiary)'];

function measure(value: Cell | undefined) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function ColorKey({ items }: { items: readonly (readonly [string, string])[] }) {
  return <ul className="rs-chart-legend">{items.map(([label, color]) =>
    <li key={label}><i style={{ background: color }} />{label}</li>)}</ul>;
}

function courseChart({ columns, rows }: DocumentSection, focusRow?: number) {
  const nameColumn = columns.indexOf(COURSE_COLUMNS.title);
  const codeColumn = columns.indexOf(COURSE_COLUMNS.code);
  const requiredColumn = columns.indexOf(COURSE_COLUMNS.required);
  const hasValues = (column: number) => column >= 0 && rows.some((row) => measure(row[column]) !== null);
  const states = courseStates.filter(([label]) => hasValues(columns.indexOf(label)));
  const required = hasValues(requiredColumn);
  const fallback = [COURSE_COLUMNS.required, COURSE_COLUMNS.beyond, COURSE_COLUMNS.learningProgress]
    .find((label) => hasValues(columns.indexOf(label)));
  if (!states.length && !fallback) return null;

  const series: readonly (readonly [string, string])[] = states.length ? states : [[fallback!, 'var(--rs-accent)']];
  const seriesColumns = series.map(([label]) => columns.indexOf(label));
  const showTarget = states.length > 0 && required;
  const rate = !states.length && fallback === COURSE_COLUMNS.learningProgress;
  const plotted = rows.flatMap((row, index) => {
    const values = seriesColumns.map((column) => measure(row[column]));
    const target = showTarget ? measure(row[requiredColumn]) : null;
    if (values.every((value) => value === null) && target === null) return [];
    const sum = values.some((value) => value !== null)
      ? values.reduce<number>((total, value) => total + (value ?? 0), 0)
      : null;
    return [{
      name: String(row[nameColumn] || row[codeColumn] || `Khóa học ${index + 1}`), values, target, sum, index,
    }];
  }).slice(0, courseLimit);
  const max = Math.max(1, ...plotted.map(({ sum, target }) => Math.max(sum ?? 0, target ?? 0)));
  const step = rate && max <= 100 ? 25 : Math.ceil(max / 4);
  const scale = step * 4;
  const percent = (value: number) => `${100 * value / scale}%`;

  return <figure className="rs-data-figure rs-course-figure" aria-label="Biểu đồ thanh ngang theo khóa học">
    <figcaption>{states.length ? 'Lượt học theo trạng thái' : fallback}</figcaption>
    <div className="rs-course-axis">
      <div>{[0, step, step * 2, step * 3, scale].map((tick) => <span key={tick}>{number.format(tick)}{rate ? '%' : ''}</span>)}</div>
      <span>{states.length ? 'Tổng' : rate ? '%' : 'Lượt'}</span>
    </div>
    <div className="rs-course-lanes">
      {plotted.map(({ name, values, sum, target, index }) => {
        const description = series.flatMap(([label], col) => values[col] === null ? [] : [`${label} ${number.format(values[col])}`]);
        if (target !== null) description.push(`${COURSE_COLUMNS.required} ${number.format(target)}`);
        return <div key={index} className="rs-course-row"
          tabIndex={focusRow === index ? -1 : undefined} data-insight-evidence={focusRow === index || undefined}>
          <span className="rs-course-name" title={name}>{name}</span>
          <div className="rs-course-track" role="img" aria-label={`${name}. ${description.join(', ')}`}>
            <div className="rs-course-fill" aria-hidden="true">
              {values.map((value, col) => value !== null && value > 0 && <i key={series[col][0]}
                title={`${series[col][0]} · ${number.format(value)}`}
                style={{ width: percent(value), background: series[col][1] }} />)}
            </div>
            {target !== null && <i className="rs-course-target" aria-hidden="true" title={`${COURSE_COLUMNS.required} · ${number.format(target)}`}
              style={{ left: percent(target) }} />}
          </div>
          <strong aria-hidden="true">{sum === null ? '—' : `${number.format(sum)}${rate ? '%' : ''}`}</strong>
        </div>;
      })}
    </div>
    {states.length > 0 && <div className="rs-figure-key">
      <ColorKey items={series} />
      {showTarget && <span><i className="rs-target-key" />{COURSE_COLUMNS.required}</span>}
    </div>}
    {plotted.length < rows.length && <p className="rs-figure-note">
      Biểu đồ hiển thị {plotted.length}/{rows.length} khóa theo thứ tự báo cáo. Bảng chi tiết chứa toàn bộ khóa.
    </p>}
  </figure>;
}

function competencyChart({ columns, rows }: DocumentSection, focusRow?: number) {
  if (!rows.some((row) => row.slice(2, 5).some((value) => typeof value === 'number'))) return null;
  const labels = columns.slice(2, 5);
  const missing = rows.some((row) => row.slice(2, 5).some((value) => measure(value) === null));

  return <figure className="rs-data-figure rs-competency-figure" aria-label="Biểu đồ cột năng lực theo lĩnh vực TT02">
    <figcaption>So sánh mức năng lực theo lĩnh vực <span>Thang 0–3</span></figcaption>
    <div className="rs-competency-chart">
      <div className="rs-competency-axis" aria-hidden="true">{[3, 2, 1, 0].map((tick) => <span key={tick}>{tick}</span>)}</div>
      <div className="rs-competency-groups" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
        {rows.map(([code, name, ...scores], row) => <div key={code} className="rs-competency-group"
          tabIndex={focusRow === row ? -1 : undefined} aria-label={focusRow === row ? String(name) : undefined}
          data-insight-evidence={focusRow === row || undefined}>
          <div className="rs-competency-bars">
            {scores.slice(0, 3).map((score, index) => {
              const value = measure(score);
              const text = value === null ? '—' : number.format(value);
              const title = `${name} · ${labels[index]} · ${value === null ? 'Chưa có dữ liệu' : text}`;
              return <div key={labels[index]} className="rs-competency-bar" role="img" title={title} aria-label={title}>
                <i aria-hidden="true" style={{ height: `${100 * Math.min(value ?? 0, 3) / 3}%`, background: competencyColors[index] }} />
                <span aria-hidden="true" data-missing={value === null}>{text}</span>
              </div>;
            })}
          </div>
          <strong title={String(name)}>{String(code).replace('TT02_', '')}</strong>
        </div>)}
      </div>
    </div>
    <ColorKey items={labels.map((label, index) => [label, competencyColors[index]])} />
    {missing && <p className="rs-figure-note">Dấu — thể hiện chưa có số liệu.</p>}
  </figure>;
}

export function reportTableChart(section: DocumentSection, focusRow?: number) {
  if (section.type === 'courses') return courseChart(section, focusRow);
  if (section.type === 'competency') return competencyChart(section, focusRow);
  return null;
}
