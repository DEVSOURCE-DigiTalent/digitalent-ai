import { useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent, type ReactNode } from 'react';
import { Clock } from 'lucide-react';
import type { PostAssessmentReport, ReportPerson } from '@/services/assessment-grading.service';
import { Pill } from './parts';
import { needsHelpPeople, progressBars, REASON, type Drill } from '../lib/report';

/*
 * The charts of the campaign report (spec §14, §22: C1 and C5 — a grade is Đạt / Chưa đạt with a comment): plain HTML marks on the report's own colour roles (`--rp-*`, validated with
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
      {/* A table ignores the 1px width of .sr-only and widens the page: the block around it clips it. */}
      <div className="sr-only">
        <table>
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
      </div>
    </ChartCard>
  );
}

// ----- C5: people who need help ----------------------------------------------------------------------

const PAGE = 8;

/** C5: who needs help — not passed, no paper sent, or late — with the grader's comment. */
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
              <span role="columnheader">Nhận xét</span>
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

function HelpRow({ person, onDrill, printing }: { person: ReportPerson } & ChartProps) {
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
      <span role="cell" className={person.feedback ? 'pas-help__note' : 'pas-help__note pas-help__note--none'}>
        {person.feedback ? <span title={printing ? undefined : person.feedback}>{person.feedback}</span> : <span className="pas-muted">—</span>}
      </span>
      <span role="cell" className="pas-help__why">
        {person.needsHelp.map((reason) => <Pill key={reason} tone={REASON[reason].tone}>{REASON[reason].label}</Pill>)}
      </span>
    </div>
  );
}
