import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Download, Printer } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useDownloadReport, usePostAssessmentReport } from '@/hooks/use-assessment-grading';
import type { PostAssessmentReport, ReportFilter, ReportOption, ReportPerson } from '@/services/assessment-grading.service';
import { LoadError, Pill } from './parts';
import { NeedsHelpList, ProgressChart } from './ReportCharts';
import { errorText, formatDay } from '../lib/post-assessment';
import { deskOf, gradingPath } from '../lib/paths';
import {
  drillPeople,
  drillTitle,
  filterSummary,
  formatShare,
  formatStamp,
  hasFilter,
  mergeOptions,
  passShare,
  REASON,
  STAGE,
  type Drill,
} from '../lib/report';
import { printReport } from '../report-print';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment-grading.css';
import '../post-assessment-report.css';

/**
 * The "Báo cáo" tab of a campaign (OW-51, the whole company) and of a head's task (MG-17, their departments): filters in
 * one row, the progress per task (C1) and the people who need help (C5) — since v3.20 (spec §22) a grade is Đạt / Chưa đạt
 * with a comment, so there are no scores, criteria or levels to chart —, "Tải Excel" (built on the server) and "In / lưu
 * PDF" (the browser's print dialog). A mark opens the people behind it; a person opens their paper and the comment.
 */
export function ReportPanel({ campaignId }: { campaignId: string }) {
  const [filter, setFilter] = useState<ReportFilter>({});
  const [drill, setDrill] = useState<Drill | null>(null);
  const [options, setOptions] = useState<{ departments: ReportOption[]; positions: ReportOption[] }>({ departments: [], positions: [] });
  const { data: report, isLoading, isError, error, isFetching, isPlaceholderData } = usePostAssessmentReport(campaignId, filter);
  const download = useDownloadReport();
  const [printing, setPrinting] = useState(false);

  // A filter keeps the choices it had once another filter narrows the report.
  useEffect(() => {
    if (!report) return;
    setOptions((previous) => ({
      departments: mergeOptions(previous.departments, report.departments),
      positions: mergeOptions(previous.positions, report.positions),
    }));
  }, [report]);

  const change = (patch: Partial<ReportFilter>) => setFilter((current) => ({ ...current, ...patch }));

  const excel = async () => {
    try {
      const name = await download.mutateAsync({ campaignId, filter });
      toast.success(`Đã tải ${name}.`);
    } catch (e) {
      toast.error(errorText(e, 'Không tải được file Excel.'));
    }
  };
  const print = async () => {
    if (!report) return;
    setPrinting(true);
    try {
      await printReport(report);
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Không mở được bản in.');
    } finally {
      setPrinting(false);
    }
  };

  if (isLoading) return <p className="pas-muted" role="status">Đang tải báo cáo…</p>;
  if (isError || !report) return <LoadError error={error} fallback="Không tải được báo cáo." />;

  const refreshing = isFetching && isPlaceholderData;
  return (
    <div className={`pas-report${refreshing ? ' is-refreshing' : ''}`} aria-busy={refreshing}>
      <div className="pas-rbar" role="group" aria-label="Bộ lọc báo cáo">
        <div className="pas-rfilters">
          <FilterSelect label="Bộ phận" value={filter.departmentId} options={options.departments} onChange={(departmentId) => change({ departmentId })} />
          <FilterSelect label="Vị trí" value={filter.positionId} options={options.positions} onChange={(positionId) => change({ positionId })} />
          <label className="pas-check pas-rfilters__check">
            <input type="checkbox" checked={Boolean(filter.includeUnpublished)} onChange={(e) => change({ includeUnpublished: e.target.checked })} />
            <span>Gồm kết quả chưa công bố</span>
          </label>
          {hasFilter(filter) && <button type="button" className="pas-textbtn" onClick={() => setFilter({})}>Bỏ lọc</button>}
        </div>
        <div className="pas-ractions">
          <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={download.isPending} onClick={excel}>
            <Download size={14} aria-hidden="true" />{download.isPending ? 'Đang tạo file…' : 'Tải Excel'}
          </button>
          <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={printing} onClick={print}>
            <Printer size={14} aria-hidden="true" />{printing ? 'Đang mở bản in…' : 'In / lưu PDF'}
          </button>
        </div>
      </div>

      <Figures report={report} />

      {report.assigned === 0 && report.eligible === 0 ? (
        <p className="pas-rempty pas-rempty--page">
          {hasFilter(filter) ? 'Không có ai khớp bộ lọc này.' : 'Chưa có ai đủ điều kiện hay được giao bài trong phạm vi này.'}
        </p>
      ) : (
        <div className="pas-rgrid">
          <ProgressChart report={report} onDrill={setDrill} />
          <NeedsHelpList report={report} onDrill={setDrill} />
        </div>
      )}

      <p className="pas-rstamp">{report.scope} · {filterSummary(report)} · cập nhật {formatStamp(report.generatedAt)}</p>

      {drill && <DrillDialog report={report} drill={drill} onDrill={setDrill} onClose={() => setDrill(null)} />}
    </div>
  );
}

function FilterSelect({ label, value, options, onChange }: {
  label: string;
  value?: string | null;
  options: ReportOption[];
  onChange: (value: string | null) => void;
}) {
  // One choice only narrows nothing: the filter is left out until there are two.
  if (options.length < 2 && !value) return null;
  return (
    <label className="pas-rselect">
      <span>{label}</span>
      <select className="pas-select" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Tất cả</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  );
}

/** One line of the figures every chart starts from. */
function Figures({ report }: { report: PostAssessmentReport }) {
  const share = passShare(report);
  const items = [
    { value: report.assigned, label: 'bài đã giao' },
    { value: report.submitted, label: 'đã nộp' },
    { value: report.withResult, label: 'có kết quả' },
    { value: report.passed, label: share != null ? `đạt (${formatShare(share)})` : 'đạt' },
    { value: report.failed, label: 'chưa đạt' },
  ];
  return (
    <p className="pas-rfigures">
      {items.map((item) => <span key={item.label}><strong className="pas-num">{item.value}</strong> {item.label}</span>)}
      {report.overdue > 0 && <span className="is-warn"><strong className="pas-num">{report.overdue}</strong> quá hạn chưa nộp</span>}
    </p>
  );
}

// ----- Drill-down -----------------------------------------------------------------------------------

function DrillDialog({ report, drill, onDrill, onClose }: {
  report: PostAssessmentReport;
  drill: Drill;
  onDrill: (drill: Drill) => void;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<Drill[]>([]);
  const people = drillPeople(report, drill);
  const open = (next: Drill) => {
    setHistory((h) => [...h, drill]);
    onDrill(next);
  };
  const back = history.length > 0 ? () => {
    const previous = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    onDrill(previous);
  } : undefined;

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={drillTitle(report, drill)}
      description={drill.kind === 'person' ? undefined : `${people.length} người`}
      footer={(
        <>
          {back && <button type="button" className="pas-btn pas-btn--ghost" onClick={back}>Quay lại danh sách</button>}
          <button type="button" className="pas-btn pas-btn--primary" onClick={onClose}>Đóng</button>
        </>
      )}
    >
      {/* The dialog sits on <body>: it carries the page's palette itself so the dark theme reads. */}
      <div className="po-owner pas-report pas-drill" style={PULSE_TOKENS}>
        {drill.kind === 'person'
          ? (people[0] ? <PersonDetail person={people[0]} /> : <p className="pas-muted">Không còn trong phạm vi này.</p>)
          : people.length === 0 ? <p className="pas-muted">Không có ai.</p> : (
            <ul className="pas-drill__list">
              {people.map((person) => (
                <li key={person.assignmentId}>
                  <span className="pas-drill__who">
                    <button type="button" className="pas-help__name" onClick={() => open({ kind: 'person', assignmentId: person.assignmentId })}>
                      {person.fullName}
                    </button>
                    <small>{[person.departmentName, person.positionName].filter(Boolean).join(' · ')}</small>
                  </span>
                  <span className="pas-drill__what">{drillContext(drill, person)}</span>
                  <span className="pas-drill__state">
                    <Pill tone={STAGE[person.stage].tone}>{STAGE[person.stage].label}</Pill>
                  </span>
                </li>
              ))}
            </ul>
          )}
      </div>
    </Modal>
  );
}

/** What the mark measured for this person: the due date or the day the paper came in. */
function drillContext(drill: Drill, person: ReportPerson): string {
  if (drill.kind === 'overdue' || (drill.kind === 'step' && person.stage === 'ASSIGNED')) {
    return `Hạn nộp ${formatDay(person.reopenedUntil ?? person.dueAt)}`;
  }
  if (person.submittedAt) return `Nộp ${formatDay(person.submittedAt)}`;
  return '';
}

/** A person: their paper, where it stands and the grader's comment (spec §14 C5 drill-down). */
function PersonDetail({ person }: { person: ReportPerson }) {
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  const sent = person.stage !== 'ASSIGNED' && person.stage !== 'NOT_SUBMITTED';
  return (
    <div className="pas-rperson">
      <p className="pas-rperson__meta">
        {[person.employeeCode, person.departmentName, person.positionName].filter(Boolean).join(' · ')}
      </p>
      <div className="pas-rperson__paper">
        <div>
          <strong>{person.paperTitle}</strong>
          <small>{person.taskTitle} · hạn {formatDay(person.reopenedUntil ?? person.dueAt)}{person.submittedAt && ` · nộp ${formatDay(person.submittedAt)}`}</small>
        </div>
        <span className="pas-drill__state">
          <Pill tone={STAGE[person.stage].tone}>{STAGE[person.stage].label}</Pill>
        </span>
        {sent && <Link className="pas-btn pas-btn--ghost pas-btn--small" to={gradingPath(desk, person.taskId, person.assignmentId)}>Mở bài làm</Link>}
      </div>
      {person.needsHelp.length > 0 && (
        <p className="pas-rperson__why">
          {person.needsHelp.map((reason) => <Pill key={reason} tone={REASON[reason].tone}>{REASON[reason].label}</Pill>)}
        </p>
      )}
      {person.feedback && (
        <div className="pas-rperson__feedback">
          <h3>Nhận xét{person.gradedByName ? ` của ${person.gradedByName}` : ''}</h3>
          <p>{person.feedback}</p>
        </div>
      )}
    </div>
  );
}
