import { useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent, type ReactNode } from 'react';
import { Clock } from 'lucide-react';
import type { PostAssessmentReport, ReportDomain, ReportPerson } from '@/services/assessment-grading.service';
import { domainColors, domainIcon, domainShort } from '@/features/pulse-employee/components/domain-identity';
import { Pill } from './parts';
import { formatPercent, levelName } from '../lib/grading';
import {
  changeSegments,
  comparedCount,
  countTicks,
  criteriaRows,
  domainsWithResults,
  formatAverage,
  formatChange,
  formatShare,
  LEVEL_TICKS,
  levelPosition,
  missingLines,
  needsHelpPeople,
  progressBars,
  REASON,
  shortCode,
  type Drill,
} from '../lib/report';

/*
 * The charts of the campaign report (spec §14): plain HTML marks on the report's own colour roles (`--rp-*`, validated with
 * the dataviz validator in light and dark), a tooltip on hover and focus, a click opens the people behind a mark, and a
 * table for screen readers under each one. `printing` draws the same charts without buttons for the PDF.
 */

interface ChartProps {
  report: PostAssessmentReport;
  onDrill?: (drill: Drill) => void;
  printing?: boolean;
}

// ----- Tooltip ----------------------------------------------------------------------------------

interface TipRow { value: string; label: string; key?: string }
interface TipContent { title: string; rows: TipRow[] }

/** One tooltip per chart, placed over the hovered or focused mark (values lead, labels follow). */
function useTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<(TipContent & { x: number; y: number }) | null>(null);
  const place = (target: HTMLElement, content: TipContent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const mark = target.getBoundingClientRect();
    const x = Math.min(Math.max(mark.left + mark.width / 2 - box.left, 96), Math.max(box.width - 96, 96));
    setTip({ ...content, x, y: mark.top - box.top });
  };
  const bind = (content: TipContent) => ({
    onPointerEnter: (e: PointerEvent<HTMLElement>) => place(e.currentTarget, content),
    onPointerLeave: () => setTip(null),
    onFocus: (e: FocusEvent<HTMLElement>) => place(e.currentTarget, content),
    onBlur: () => setTip(null),
  });
  const node = tip ? (
    <div className="pas-tip" style={{ left: tip.x, top: tip.y }} aria-hidden="true">
      <strong className="pas-tip__title">{tip.title}</strong>
      {tip.rows.map((row) => (
        <span key={row.label} className="pas-tip__row">
          {row.key && <i className={`pas-key pas-key--${row.key}`} />}
          <b>{row.value}</b>
          <span>{row.label}</span>
        </span>
      ))}
    </div>
  ) : null;
  return { ref, bind, node };
}

type TipBinding = ReturnType<ReturnType<typeof useTip>['bind']>;

/** A mark: a button that opens its people on screen, a plain span in print. */
function Hit({ printing, onClick, label, tip, className, style, children }: {
  printing?: boolean;
  onClick?: () => void;
  label: string;
  tip?: TipBinding;
  className: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  if (printing || !onClick) return <span className={className} style={style}>{children}</span>;
  return (
    <button type="button" className={className} style={style} aria-label={label} onClick={onClick} {...tip}>
      {children}
    </button>
  );
}

// ----- Shared pieces ----------------------------------------------------------------------------

export function ChartCard({ id, title, count, legend, children }: {
  id: string;
  title: string;
  count?: ReactNode;
  legend?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="pas-rcard" aria-labelledby={id}>
      <header className="pas-rcard__head">
        <h3 id={id}>{title}</h3>
        {count && <p className="pas-rcard__n">{count}</p>}
      </header>
      {legend && <ul className="pas-rlegend">{legend}</ul>}
      {children}
    </section>
  );
}

function LegendItem({ swatch, children }: { swatch: string; children: ReactNode }) {
  return <li><i className={`pas-swatch pas-swatch--${swatch}`} aria-hidden="true" />{children}</li>;
}

function ChartEmpty({ children }: { children: ReactNode }) {
  return <p className="pas-rempty">{children}</p>;
}

function DomainLabel({ number, name, sub }: { number: number; name: string; sub?: string }) {
  const Icon = domainIcon(number);
  const [from, to] = domainColors(number);
  return (
    <span className="pas-rdomain" title={`${number}. ${name}`}>
      <span className="pas-rdomain__icon" style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }} aria-hidden="true">
        <Icon size={13} strokeWidth={2.3} />
      </span>
      <span className="pas-rdomain__text">
        <strong>{domainShort(number, name)}</strong>
        {sub && <small>{sub}</small>}
      </span>
    </span>
  );
}

const noResultsText = (report: PostAssessmentReport) =>
  report.includeUnpublished ? 'Chưa có bài nào được chấm xong.' : 'Chưa có kết quả đã công bố. Bật “Gồm kết quả chưa công bố” để xem kết quả đã chấm.';

// ----- C1: progress per task ----------------------------------------------------------------------

/** C1: one bar per task, its nested steps (handed out → sent → graded → passed) drawn from the same baseline. */
export function ProgressChart({ report, onDrill, printing }: ChartProps) {
  const { ref, bind, node } = useTip();
  const bars = progressBars(report);
  return (
    <ChartCard
      id="pas-r-progress"
      title="Tiến độ theo bộ phận"
      count={<>{report.eligible} người đủ điều kiện · {report.assigned} bài đã giao</>}
      legend={<>
        <LegendItem swatch="s1">Đã giao</LegendItem>
        <LegendItem swatch="s2">Đã nộp</LegendItem>
        <LegendItem swatch="s3">Đã chấm</LegendItem>
        <LegendItem swatch="s4">Đạt</LegendItem>
      </>}
    >
      {bars.length === 0 ? <ChartEmpty>Chưa có nhiệm vụ nào trong phạm vi này.</ChartEmpty> : (
        <div className="pas-rrows pas-rrows--progress" ref={ref}>
          {bars.map(({ row, steps }) => (
            <div key={row.taskId} className="pas-rrow">
              <span className="pas-rrow__label">
                <strong>{row.title}</strong>
                <small>{[row.handlerName, `${row.eligible} đủ điều kiện`].filter(Boolean).join(' · ')}</small>
              </span>
              <span className="pas-pbar">
                {row.assigned === 0 ? <span className="pas-pbar__none">Chưa giao bài</span> : steps.map((step, index) => step.count > 0 && (
                  <Hit
                    key={step.key}
                    printing={printing}
                    className={`pas-pbar__step pas-pbar__step--s${index + 1}`}
                    style={{ width: `${step.share}%` }}
                    label={`${row.title}: ${step.label} ${step.count}/${row.assigned}. Xem danh sách.`}
                    onClick={onDrill && (() => onDrill({ kind: 'step', taskId: row.taskId, step: step.key }))}
                    tip={bind({
                      title: row.title,
                      rows: [
                        ...steps.map((s, i) => ({ value: `${s.count}`, label: s.label, key: `s${i + 1}` })),
                        ...(row.failed > 0 ? [{ value: `${row.failed}`, label: 'Chưa đạt' }] : []),
                        ...(row.notSubmitted > 0 ? [{ value: `${row.notSubmitted}`, label: 'Không nộp' }] : []),
                      ],
                    })}
                  />
                ))}
              </span>
              <span className="pas-rrow__end">
                {row.assigned > 0 && <span className="pas-num"><strong>{row.passed}</strong>/{row.assigned} đạt</span>}
                {row.overdue > 0 && (
                  printing ? <Pill tone="warn">{row.overdue} quá hạn</Pill> : (
                    <button type="button" className="pas-rlate" onClick={onDrill && (() => onDrill({ kind: 'overdue', taskId: row.taskId }))}>
                      <Clock size={12} aria-hidden="true" />{row.overdue} quá hạn
                    </button>
                  )
                )}
              </span>
            </div>
          ))}
          {node}
        </div>
      )}
      <table className="sr-only">
        <caption>Tiến độ theo bộ phận</caption>
        <thead><tr><th>Nhiệm vụ</th><th>Đủ điều kiện</th><th>Đã giao</th><th>Đã nộp</th><th>Đã chấm</th><th>Đạt</th><th>Chưa đạt</th><th>Không nộp</th><th>Quá hạn chưa nộp</th></tr></thead>
        <tbody>
          {bars.map(({ row }) => (
            <tr key={row.taskId}>
              <th>{row.title}</th><td>{row.eligible}</td><td>{row.assigned}</td><td>{row.submitted}</td><td>{row.graded}</td>
              <td>{row.passed}</td><td>{row.failed}</td><td>{row.notSubmitted}</td><td>{row.overdue}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ChartCard>
  );
}

// ----- C2: levels before and after ----------------------------------------------------------------

function LevelAxis() {
  return (
    <div className="pas-lvaxis" aria-hidden="true">
      <span />
      <span className="pas-lvaxis__ticks">
        {LEVEL_TICKS.map((t) => <span key={t.value} style={{ left: `${levelPosition(t.value)}%` }}>{t.label}</span>)}
      </span>
      <span />
    </div>
  );
}

function LevelGrid() {
  return <>{LEVEL_TICKS.map((t) => <i key={t.value} className="pas-lvplot__grid" style={{ left: `${levelPosition(t.value)}%` }} aria-hidden="true" />)}</>;
}

/** C2: per domain, the average level at the survey, after the courses and after the assessment, with the level required. */
export function DomainLevelsChart({ report, onDrill, printing }: ChartProps) {
  const { ref, bind, node } = useTip();
  const domains = report.domainLevels;
  const shown = domainsWithResults(report);
  return (
    <ChartCard
      id="pas-r-levels"
      title="Mức năng lực trước – sau"
      count="Trung bình mức của người có kết quả"
      legend={<>
        <LegendItem swatch="survey">Khảo sát</LegendItem>
        <LegendItem swatch="course">Sau khóa</LegendItem>
        <LegendItem swatch="assess">Sau đánh giá</LegendItem>
        <LegendItem swatch="req">Mức yêu cầu</LegendItem>
      </>}
    >
      {shown.length === 0 ? <ChartEmpty>{noResultsText(report)}</ChartEmpty> : (
        <div className="pas-rrows pas-rrows--levels" ref={ref}>
          <LevelAxis />
          {domains.map((d) => {
            const values = [d.surveyAverage, d.afterCourseAverage, d.afterAssessmentAverage].filter((v): v is number => v != null);
            const low = values.length > 0 ? Math.min(...values) : null;
            const high = values.length > 0 ? Math.max(...values) : null;
            return (
              <div key={d.categoryId} className="pas-rrow">
                <span className="pas-rrow__label"><DomainLabel number={d.number} name={d.name} sub={`${d.people} người`} /></span>
                {d.people === 0 ? <span className="pas-lvplot pas-lvplot--empty"><span>Chưa có kết quả</span></span> : (
                  <Hit
                    printing={printing}
                    className="pas-lvplot"
                    label={`${domainShort(d.number, d.name)}: khảo sát ${formatAverage(d.surveyAverage)}, sau khóa ${formatAverage(d.afterCourseAverage)}, sau đánh giá ${formatAverage(d.afterAssessmentAverage)}, yêu cầu ${formatAverage(d.requiredAverage)}. Xem từng người.`}
                    onClick={onDrill && (() => onDrill({ kind: 'domain', categoryId: d.categoryId }))}
                    tip={bind(levelTip(d))}
                  >
                    <span className="pas-lvplot__area">
                      <LevelGrid />
                      {low != null && high != null && high > low && (
                        <i className="pas-lvplot__span" style={{ left: `${levelPosition(low)}%`, width: `${levelPosition(high) - levelPosition(low)}%` }} />
                      )}
                      {d.requiredAverage != null && <i className="pas-lvplot__req" style={{ left: `${levelPosition(d.requiredAverage)}%` }} />}
                      {d.surveyAverage != null && <i className="pas-lvplot__dot pas-lvplot__dot--survey" style={{ left: `${levelPosition(d.surveyAverage)}%` }} />}
                      {d.afterCourseAverage != null && <i className="pas-lvplot__dot pas-lvplot__dot--course" style={{ left: `${levelPosition(d.afterCourseAverage)}%` }} />}
                      {d.afterAssessmentAverage != null && <i className="pas-lvplot__dot pas-lvplot__dot--assess" style={{ left: `${levelPosition(d.afterAssessmentAverage)}%` }} />}
                    </span>
                  </Hit>
                )}
                <span className="pas-rrow__end pas-num">
                  {d.withRequired > 0 && <span><strong>{d.metAfterAssessment}</strong>/{d.withRequired} đạt yêu cầu</span>}
                </span>
              </div>
            );
          })}
          {node}
        </div>
      )}
      <table className="sr-only">
        <caption>Mức năng lực trước – sau theo lĩnh vực (0 = chưa đạt Cơ bản, 3 = Nâng cao)</caption>
        <thead><tr><th>Lĩnh vực</th><th>Số người</th><th>Khảo sát (số người)</th><th>Sau khóa</th><th>Sau đánh giá</th><th>Yêu cầu</th><th>Đạt yêu cầu: khảo sát / sau khóa / sau đánh giá</th></tr></thead>
        <tbody>
          {domains.map((d) => (
            <tr key={d.categoryId}>
              <th>{d.name}</th><td>{d.people}</td><td>{formatAverage(d.surveyAverage)} ({d.surveyed})</td>
              <td>{formatAverage(d.afterCourseAverage)}</td><td>{formatAverage(d.afterAssessmentAverage)}</td><td>{formatAverage(d.requiredAverage)}</td>
              <td>{d.metAtSurvey} / {d.metAfterCourse} / {d.metAfterAssessment} trên {d.withRequired}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ChartCard>
  );
}

function levelTip(d: ReportDomain): TipContent {
  const met = (count: number) => (d.withRequired > 0 ? ` · ${count}/${d.withRequired} đạt` : '');
  return {
    title: `${domainShort(d.number, d.name)} · ${d.people} người`,
    rows: [
      { key: 'survey', value: formatAverage(d.surveyAverage), label: d.surveyed > 0 ? `Khảo sát (${d.surveyed} người)${met(d.metAtSurvey)}` : 'Khảo sát: chưa ai làm' },
      { key: 'course', value: formatAverage(d.afterCourseAverage), label: `Sau khóa${met(d.metAfterCourse)}` },
      { key: 'assess', value: formatAverage(d.afterAssessmentAverage), label: `Sau đánh giá${met(d.metAfterAssessment)}` },
      { key: 'req', value: formatAverage(d.requiredAverage), label: 'Mức yêu cầu' },
    ],
  };
}

// ----- C3: score distribution ---------------------------------------------------------------------

/** C3: the overall scores in ten bands, each split passed / not passed, with the pass mark. */
export function ScoreChart({ report, onDrill, printing }: ChartProps) {
  const { ref, bind, node } = useTip();
  const max = Math.max(0, ...report.scores.map((b) => b.passed + b.failed));
  const ticks = countTicks(max);
  const top = ticks[ticks.length - 1];
  const empty = report.withResult === 0;
  return (
    <ChartCard
      id="pas-r-scores"
      title="Phân bố điểm"
      count={<>{report.withResult} bài có kết quả{report.notSubmitted > 0 && <> · {report.notSubmitted} không nộp (không tính)</>}</>}
      legend={empty ? undefined : <>
        <LegendItem swatch="pass">Đạt</LegendItem>
        <LegendItem swatch="fail">Chưa đạt</LegendItem>
      </>}
    >
      {empty ? <ChartEmpty>{noResultsText(report)}</ChartEmpty> : (
        <div className="pas-hist" ref={ref}>
          <span className="pas-hist__y" aria-hidden="true">
            {ticks.map((t) => <span key={t} style={{ bottom: `${(t / top) * 100}%` }}>{t}</span>)}
          </span>
          <div className="pas-hist__plot">
            {ticks.map((t) => <i key={t} className="pas-hist__grid" style={{ bottom: `${(t / top) * 100}%` }} aria-hidden="true" />)}
            <span className={`pas-hist__pass${report.passPercent > 70 ? ' pas-hist__pass--end' : ''}`} style={{ left: `${report.passPercent}%` }} aria-hidden="true">
              <span>Ngưỡng {report.passPercent}%</span>
            </span>
            {report.scores.map((bucket, index) => {
              const total = bucket.passed + bucket.failed;
              return (
                <span key={bucket.from} className="pas-hist__cell">
                  {total > 0 && (
                    <Hit
                      printing={printing}
                      className="pas-hist__col"
                      style={{ height: `${(total / top) * 100}%` }}
                      label={`Điểm ${bucket.from}–${bucket.to}%: ${bucket.passed} đạt, ${bucket.failed} chưa đạt. Xem danh sách.`}
                      onClick={onDrill && (() => onDrill({ kind: 'bucket', index }))}
                      tip={bind({
                        title: `Điểm ${bucket.from}–${bucket.to}%`,
                        rows: [
                          { key: 'pass', value: `${bucket.passed}`, label: 'Đạt' },
                          { key: 'fail', value: `${bucket.failed}`, label: 'Chưa đạt' },
                        ],
                      })}
                    >
                      <span className="pas-hist__cap pas-num">{total}</span>
                      {bucket.passed > 0 && <span className="pas-hist__seg pas-hist__seg--pass" style={{ flexGrow: bucket.passed }} />}
                      {bucket.failed > 0 && <span className="pas-hist__seg pas-hist__seg--fail" style={{ flexGrow: bucket.failed }} />}
                    </Hit>
                  )}
                </span>
              );
            })}
          </div>
          <span className="pas-hist__x" aria-hidden="true">
            {[0, 20, 40, 60, 80, 100].map((v) => <span key={v} style={{ left: `${v}%` }}>{v}</span>)}
          </span>
          <span className="pas-hist__unit" aria-hidden="true">Điểm tổng (%)</span>
          {node}
        </div>
      )}
      <table className="sr-only">
        <caption>Phân bố điểm tổng, ngưỡng đạt {report.passPercent}%</caption>
        <thead><tr><th>Khoảng điểm</th><th>Đạt</th><th>Chưa đạt</th></tr></thead>
        <tbody>{report.scores.map((b) => <tr key={b.from}><th>{b.from}–{b.to}%</th><td>{b.passed}</td><td>{b.failed}</td></tr>)}</tbody>
      </table>
    </ChartCard>
  );
}

// ----- C4: criteria --------------------------------------------------------------------------------

/** C4: the average score of each criterion, lowest first, against the pass mark; and how many reached its level. */
export function CriteriaChart({ report, onDrill, printing }: ChartProps) {
  const { ref, bind, node } = useTip();
  const rows = criteriaRows(report);
  const anyGraded = rows.some((c) => c.graded > 0);
  return (
    <ChartCard id="pas-r-criteria" title="Điểm theo tiêu chí" count="Điểm trung bình, thấp nhất trước">
      {!anyGraded ? <ChartEmpty>{noResultsText(report)}</ChartEmpty> : (
        <div className="pas-rrows pas-rrows--criteria" ref={ref}>
          <div className="pas-crhead" aria-hidden="true">
            <span />
            <span className="pas-crhead__track"><span style={{ left: `${report.passPercent}%` }}>Ngưỡng {report.passPercent}%</span></span>
            <span />
          </div>
          {rows.map((c) => (
            <div key={c.competencyId} className="pas-rrow">
              <span className="pas-rrow__label" title={`${c.code} ${c.name}`}>
                <strong>{shortCode(c.code)} {c.name}</strong>
                <small>Cần {levelName(c.targetLevel)}{c.graded > 0 && <> · {c.met}/{c.graded} đạt mức</>}</small>
              </span>
              {c.graded === 0 ? <span className="pas-crbar pas-crbar--empty"><span>Chưa có bài chấm</span></span> : (
                <Hit
                  printing={printing}
                  className="pas-crbar"
                  label={`${shortCode(c.code)} ${c.name}: điểm trung bình ${formatPercent(c.averageScore)}, ${c.met}/${c.graded} đạt mức. Xem người chưa đạt mức.`}
                  onClick={onDrill && (() => onDrill({ kind: 'criterion', competencyId: c.competencyId }))}
                  tip={bind({
                    title: `${shortCode(c.code)} ${c.name}`,
                    rows: [
                      { key: 'assess', value: formatPercent(c.averageScore), label: 'Điểm trung bình' },
                      { value: `${c.met}/${c.graded}`, label: `Đạt mức ${levelName(c.targetLevel)}` },
                    ],
                  })}
                >
                  <i className="pas-crbar__ref" style={{ left: `${report.passPercent}%` }} />
                  {c.averageScore != null && <i className="pas-crbar__fill" style={{ width: `${Math.min(Math.max(c.averageScore, 0), 100)}%` }} />}
                </Hit>
              )}
              <span className="pas-rrow__end pas-num"><strong>{c.graded > 0 ? formatShare(c.averageScore) : ''}</strong></span>
            </div>
          ))}
          {node}
        </div>
      )}
      <table className="sr-only">
        <caption>Điểm theo tiêu chí, ngưỡng đạt {report.passPercent}%</caption>
        <thead><tr><th>Tiêu chí</th><th>Mức cần đạt</th><th>Số bài đã chấm</th><th>Điểm trung bình</th><th>Số người đạt mức</th></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.competencyId}>
              <th>{c.code} {c.name}</th><td>{levelName(c.targetLevel)}</td><td>{c.graded}</td><td>{formatPercent(c.averageScore)}</td><td>{c.met}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ChartCard>
  );
}

// ----- C6: after the courses vs after the assessment ----------------------------------------------

/** C6: per domain, how many people the assessment put higher, the same or lower than their courses (lower stands out). */
export function ChangeChart({ report, onDrill, printing }: ChartProps) {
  const { ref, bind, node } = useTip();
  const rows = report.domainLevels.filter((d) => comparedCount(d) > 0);
  return (
    <ChartCard
      id="pas-r-change"
      title="Sau khóa so với sau đánh giá"
      count="Chỉ để tham khảo: hệ thống không tự hạ mức"
      legend={rows.length === 0 ? undefined : <>
        <LegendItem swatch="pass">Cao hơn</LegendItem>
        <LegendItem swatch="same">Bằng</LegendItem>
        <LegendItem swatch="fail">Thấp hơn</LegendItem>
      </>}
    >
      {rows.length === 0 ? <ChartEmpty>{noResultsText(report)}</ChartEmpty> : (
        <div className="pas-rrows pas-rrows--change" ref={ref}>
          {rows.map((d) => {
            const segments = changeSegments(d);
            return (
              <div key={d.categoryId} className="pas-rrow">
                <span className="pas-rrow__label"><DomainLabel number={d.number} name={d.name} sub={`${comparedCount(d)} người`} /></span>
                <span className="pas-cmp">
                  {segments.map((s) => s.count > 0 && (
                    <Hit
                      key={s.key}
                      printing={printing}
                      className={`pas-cmp__part pas-cmp__part--${s.key.toLowerCase()}`}
                      style={{ flexGrow: s.count }}
                      label={`${domainShort(d.number, d.name)}: ${s.count} người ${s.label.toLowerCase()}. Xem danh sách.`}
                      onClick={onDrill && (() => onDrill({ kind: 'change', categoryId: d.categoryId, change: s.key }))}
                      tip={bind({
                        title: domainShort(d.number, d.name),
                        rows: [
                          ...segments.map((x) => ({ key: SEG_KEY[x.key], value: `${x.count}`, label: x.label })),
                          { value: formatChange(d.averageChange), label: 'Chênh trung bình (mức)' },
                        ],
                      })}
                    />
                  ))}
                </span>
                <span className="pas-rrow__end pas-num">
                  {d.lower > 0 ? <span className="pas-rlower"><strong>{d.lower}</strong> thấp hơn</span> : <span className="pas-muted">Không ai thấp hơn</span>}
                </span>
              </div>
            );
          })}
          {node}
        </div>
      )}
      <table className="sr-only">
        <caption>Mức sau đánh giá so với mức sau khóa, theo lĩnh vực</caption>
        <thead><tr><th>Lĩnh vực</th><th>Cao hơn</th><th>Bằng</th><th>Thấp hơn</th><th>Chênh trung bình</th></tr></thead>
        <tbody>
          {rows.map((d) => <tr key={d.categoryId}><th>{d.name}</th><td>{d.higher}</td><td>{d.same}</td><td>{d.lower}</td><td>{formatChange(d.averageChange)}</td></tr>)}
        </tbody>
      </table>
    </ChartCard>
  );
}

const SEG_KEY = { HIGHER: 'pass', SAME: 'same', LOWER: 'fail' } as const;

// ----- C5: people who need help ----------------------------------------------------------------------

const PAGE = 8;

/** C5: who needs help — not passed, a criterion below its level, no paper sent, or late — most missing criteria first. */
export function NeedsHelpList({ report, onDrill, printing }: ChartProps) {
  const [all, setAll] = useState(false);
  const people = needsHelpPeople(report);
  const shown = printing || all ? people : people.slice(0, PAGE);
  return (
    <ChartCard id="pas-r-help" title="Người cần hỗ trợ" count={people.length > 0 ? `${people.length} người` : undefined}>
      {people.length === 0 ? <ChartEmpty>Không ai cần hỗ trợ trong phạm vi này.</ChartEmpty> : (
        <>
          <div className="pas-help" role="table" aria-label="Người cần hỗ trợ">
            <div className="pas-help__row pas-help__row--head" role="row">
              <span role="columnheader">Người làm bài</span>
              <span role="columnheader">Còn thiếu</span>
              <span role="columnheader">Điểm</span>
              <span role="columnheader">Tình trạng</span>
            </div>
            {shown.map((person) => <HelpRow key={person.assignmentId} person={person} report={report} onDrill={onDrill} printing={printing} />)}
          </div>
          {!printing && people.length > PAGE && (
            <button type="button" className="pas-textbtn" onClick={() => setAll((v) => !v)}>
              {all ? 'Thu gọn' : `Xem thêm · còn ${people.length - PAGE}`}
            </button>
          )}
        </>
      )}
    </ChartCard>
  );
}

function HelpRow({ person, report, onDrill, printing }: { person: ReportPerson } & ChartProps) {
  const lines = missingLines(person, report.criteria);
  return (
    <div className="pas-help__row" role="row">
      <span role="cell" className="pas-help__who">
        {printing || !onDrill ? <strong>{person.fullName}</strong> : (
          <button type="button" className="pas-help__name" onClick={() => onDrill({ kind: 'person', assignmentId: person.assignmentId })}>
            {person.fullName}
          </button>
        )}
        <small>{[person.departmentName, person.positionName].filter(Boolean).join(' · ')}</small>
      </span>
      <span role="cell" className={lines.length === 0 ? 'pas-help__missing pas-help__missing--none' : 'pas-help__missing'}>
        {lines.length === 0 ? <span className="pas-muted">—</span> : (
          <ul>{lines.map((line) => <li key={line.text} title={line.title}>{line.text}</li>)}</ul>
        )}
      </span>
      <span role="cell" className="pas-help__score pas-num">
        <small className="pas-help__score-key" aria-hidden="true">Điểm </small>{person.score != null ? formatShare(person.score) : '—'}
      </span>
      <span role="cell" className="pas-help__why">
        {person.needsHelp.map((reason) => <Pill key={reason} tone={REASON[reason].tone}>{REASON[reason].label}</Pill>)}
      </span>
    </div>
  );
}
