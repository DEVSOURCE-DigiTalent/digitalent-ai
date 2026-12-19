import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Download, Printer } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useDownloadReport, usePostAssessmentReport } from '@/hooks/use-assessment-grading';
import type { PostAssessmentReport, ReportFilter, ReportOption, ReportPerson } from '@/services/assessment-grading.service';
import { domainShort } from '@/features/pulse-employee/components/domain-identity';
import { LoadError, Pill } from './parts';
import { ChangeChart, CriteriaChart, DomainLevelsChart, NeedsHelpList, ProgressChart, ScoreChart } from './ReportCharts';
import { errorText, formatDay } from '../lib/post-assessment';
import { formatPercent, levelName } from '../lib/grading';
import { deskOf, gradingPath } from '../lib/paths';
import {
  drillPeople,
  drillTitle,
  filterSummary,
  formatShare,
  formatStamp,
  hasFilter,
  mergeOptions,
  missingLines,
  passShare,
  REASON,
  shortCode,
  STAGE,
  type Drill,
} from '../lib/report';
import { printReport } from '../report-print';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment-grading.css';
import '../post-assessment-report.css';

/**
 * The "Báo cáo" tab of a campaign (OW-51, the whole company) and of a head's task (MG-17, their departments): filters in
 * one row, the charts C1–C6 of spec §14, "Tải Excel" (built on the server) and "In / lưu PDF" (the browser's print dialog).
 * Each chart opens the people behind a mark; a person opens their levels, criteria and paper.
 */
export function ReportPanel({ campaignId }: { campaignId: string }) {
  const [filter, setFilter] = useState<ReportFilter>({});
  const [drill, setDrill] = useState<Drill | null>(null);
  const [options, setOptions] = useState<{ departments: ReportOption[]; positions: ReportOption[]; domains: ReportOption[] }>({
    departments: [], positions: [], domains: [],
  });
  const { data: report, isLoading, isError, error, isFetching, isPlaceholderData } = usePostAssessmentReport(campaignId, filter);
  const download = useDownloadReport();
  const [printing, setPrinting] = useState(false);

  // A filter keeps the choices it had once another filter narrows the report.
  useEffect(() => {
    if (!report) return;
    setOptions((previous) => ({
      departments: mergeOptions(previous.departments, report.departments),
      positions: mergeOptions(previous.positions, report.positions),
      domains: mergeOptions(previous.domains, report.domains),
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
          <FilterSelect
            label="Lĩnh vực"
            value={filter.categoryId}
            options={options.domains.map((d) => ({ ...d, name: domainShort(d.number ?? 0, d.name) }))}
            onChange={(categoryId) => change({ categoryId })}
          />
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
          <DomainLevelsChart report={report} onDrill={setDrill} />
          <div className="pas-rgrid__pair">
            <ScoreChart report={report} onDrill={setDrill} />
            <CriteriaChart report={report} onDrill={setDrill} />
          </div>
          <ChangeChart report={report} onDrill={setDrill} />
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
  ];
  return (
    <p className="pas-rfigures">
      {items.map((item) => <span key={item.label}><strong className="pas-num">{item.value}</strong> {item.label}</span>)}
      {report.averageScore != null && <span><strong className="pas-num">{formatShare(report.averageScore)}</strong> điểm trung bình</span>}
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
          ? (people[0] ? <PersonDetail report={report} person={people[0]} /> : <p className="pas-muted">Không còn trong phạm vi này.</p>)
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
                    {person.score != null && <span className="pas-num">{formatShare(person.score)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
      </div>
    </Modal>
  );
}

/** What the mark measured for this person: levels of the domain, the criterion, or the due date. */
function drillContext(drill: Drill, person: ReportPerson): string {
  if (drill.kind === 'domain' || drill.kind === 'change') {
    const d = person.domains.find((x) => x.categoryId === drill.categoryId);
    if (!d) return '';
    return [
      d.survey != null && `Khảo sát ${levelName(d.survey)}`,
      d.afterCourse != null && `Sau khóa ${levelName(d.afterCourse)}`,
      d.afterAssessment != null && `Sau đánh giá ${levelName(d.afterAssessment)}`,
      d.required > 0 && `Cần ${levelName(d.required)}`,
    ].filter(Boolean).join(' · ');
  }
  if (drill.kind === 'criterion') {
    const c = person.criteria.find((x) => x.competencyId === drill.competencyId);
    if (!c || c.achievedLevel == null) return '';
    return `Đạt ${levelName(c.achievedLevel)} · cần ${levelName(c.targetLevel)}${c.score != null ? ` · ${formatShare(c.score)}` : ''}`;
  }
  if (drill.kind === 'overdue' || (drill.kind === 'step' && person.stage === 'ASSIGNED')) {
    return `Hạn nộp ${formatDay(person.reopenedUntil ?? person.dueAt)}`;
  }
  if (person.submittedAt) return `Nộp ${formatDay(person.submittedAt)}`;
  return '';
}

/** A person: their paper, their levels per domain and per criterion (spec §14 C5 drill-down). */
function PersonDetail({ report, person }: { report: PostAssessmentReport; person: ReportPerson }) {
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  const lines = missingLines(person, report.criteria);
  const sent = person.stage !== 'ASSIGNED' && person.stage !== 'NOT_SUBMITTED';
  const domains = report.domainLevels;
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
          {person.score != null && <strong className="pas-num">{formatShare(person.score)}</strong>}
        </span>
        {sent && <Link className="pas-btn pas-btn--ghost pas-btn--small" to={gradingPath(desk, person.taskId, person.assignmentId)}>Mở bài làm</Link>}
      </div>
      {person.needsHelp.length > 0 && (
        <p className="pas-rperson__why">
          {person.needsHelp.map((reason) => <Pill key={reason} tone={REASON[reason].tone}>{REASON[reason].label}</Pill>)}
          {lines.length > 0 && <span>{lines.map((l) => l.text).join('; ')}</span>}
        </p>
      )}

      {domains.length > 0 && (
        <table className="pas-rtable">
          <caption>Mức theo lĩnh vực</caption>
          <thead><tr><th scope="col">Lĩnh vực</th><th scope="col">Khảo sát</th><th scope="col">Sau khóa</th><th scope="col">Sau đánh giá</th><th scope="col">Yêu cầu</th></tr></thead>
          <tbody>
            {domains.map((domain) => {
              const d = person.domains.find((x) => x.categoryId === domain.categoryId);
              const cell = (value?: number | null) => (value == null ? '—' : levelName(value));
              return (
                <tr key={domain.categoryId}>
                  <th scope="row">{domainShort(domain.number, domain.name)}</th>
                  <td>{cell(d?.survey)}</td><td>{cell(d?.afterCourse)}</td><td>{cell(d?.afterAssessment)}</td>
                  <td>{d && d.required > 0 ? levelName(d.required) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {person.hasResult && person.criteria.length > 0 && (
        <table className="pas-rtable">
          <caption>Theo tiêu chí</caption>
          <thead><tr><th scope="col">Tiêu chí</th><th scope="col">Cần</th><th scope="col">Đạt</th><th scope="col">Điểm</th></tr></thead>
          <tbody>
            {person.criteria.map((c) => {
              const criterion = report.criteria.find((x) => x.competencyId === c.competencyId);
              const below = c.achievedLevel != null && c.achievedLevel < c.targetLevel;
              return (
                <tr key={c.competencyId} className={below ? 'is-below' : undefined}>
                  <th scope="row">{criterion ? `${shortCode(criterion.code)} ${criterion.name}` : 'Tiêu chí'}</th>
                  <td>{levelName(c.targetLevel)}</td>
                  <td>{c.achievedLevel == null ? '—' : levelName(c.achievedLevel)}</td>
                  <td className="pas-num">{formatPercent(c.score)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
