import { useMemo, type ReactNode } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Pencil } from 'lucide-react';
import { useEligibilityPreview } from '@/hooks/use-post-assessments';
import type { CampaignCourse, CampaignCriterion, CampaignDetail, CampaignForm, FormOptions } from '@/services/post-assessment.service';
import { domainColors, domainIcon } from '@/features/pulse-employee/components/domain-identity';
import { personInitials } from '@/lib/utils';
import { CriterionRow } from './parts';
import {
  daysBetween,
  formatDay,
  levelLabel,
  missingItems,
  noHeadLabel,
  orderCriteria,
  phases,
  staleReferences,
  todayInVietnam,
  WIZARD_STEPS,
  type WizardStep,
} from '../lib/post-assessment';

interface Props {
  form: CampaignForm;
  options: FormOptions;
  detail?: CampaignDetail;
  isDraft: boolean;
  onEdit: (step: WizardStep) => void;
}

/**
 * Step 4 "Xem lại": what opening still needs (each item a button to its step) or "Sẵn sàng mở đợt", then one block per
 * step — the campaign, who is assessed (courses, departments with their head and count), the dates on a short line, the
 * criteria with the pass mark — each with "Sửa" back to its step.
 */
export function ReviewStep({ form, options, detail, isDraft, onEdit }: Props) {
  const missing = isDraft ? missingItems(form, todayInVietnam(), staleReferences(form, options, detail)) : [];

  const courses = useMemo(() => {
    const pool = new Map<string, CampaignCourse>();
    for (const c of [...(detail?.courses ?? []), ...options.courses]) pool.set(c.code, c);
    return form.courseCodes.map((code) => pool.get(code)).filter((c): c is CampaignCourse => Boolean(c))
      .sort((a, b) => a.domainNumber - b.domainNumber || a.tier - b.tier);
  }, [form.courseCodes, options.courses, detail?.courses]);

  const preview = useEligibilityPreview({ courseCodes: form.courseCodes, completedFrom: form.completedFrom || null, departmentIds: form.departmentIds });
  const departments = form.departmentIds.map((id) => {
    const counted = preview.data?.departments.find((d) => d.departmentId === id);
    const option = options.departments.find((d) => d.id === id);
    const kept = detail?.departments.find((d) => d.departmentId === id);
    return {
      id,
      name: counted?.name ?? option?.name ?? kept?.name ?? '',
      archived: kept?.archived ?? false,
      headName: counted?.headName ?? option?.headName ?? kept?.headName ?? null,
      hasActiveHead: counted?.hasActiveHead ?? option?.hasActiveHead ?? kept?.hasActiveHead ?? false,
      eligible: counted?.eligibleCount,
    };
  });

  const criteria = useMemo((): CampaignCriterion[] => {
    const competencies = new Map(options.domains.flatMap((d) => d.competencies.map((c) => [c.id, { ...c, domain: d }] as const)));
    return orderCriteria(form.criteria.filter((c) => c.competencyId), options.domains).map((c, index) => {
      const competency = competencies.get(c.competencyId);
      // a competency that has left the framework is still named from the campaign as saved
      const was = detail?.criteria.find((s) => s.competencyId === c.competencyId);
      return {
        id: `${index}`,
        competencyId: c.competencyId,
        competencyCode: competency?.code ?? was?.competencyCode ?? '',
        competencyName: competency?.name ?? was?.competencyName ?? '',
        categoryId: competency?.domain.categoryId ?? was?.categoryId ?? '',
        domainNumber: competency?.domain.number ?? was?.domainNumber ?? 0,
        domainName: competency?.domain.name ?? was?.domainName ?? '',
        targetLevel: c.targetLevel,
        rubric: { levels: c.rubric.levels.filter((l) => l.description.trim()), guidance: c.rubric.guidance?.trim() || null },
      };
    });
  }, [form.criteria, options.domains, detail?.criteria]);

  const stops = [
    { label: 'Bắt đầu', day: form.startDate },
    { label: 'Hạn giao bài', day: form.assignDueDate },
    { label: 'Hạn nộp bài', day: form.submitDueDate },
    { label: 'Hạn chấm', day: form.reviewDueDate },
  ];
  const gaps = phases(form);
  const total = daysBetween(form.startDate, form.reviewDueDate);
  const opensNow = form.startDate <= todayInVietnam();

  return (
    <div className="pas-review">
      <h2 className="sr-only">Xem lại</h2>

      {isDraft && (missing.length > 0 ? (
        <div className="pas-ready is-warn">
          <AlertCircle size={20} aria-hidden="true" />
          <div className="pas-ready__text">
            <strong>Còn thiếu {missing.length} mục để mở đợt</strong>
            <span>Vẫn lưu nháp được.</span>
          </div>
          <ul className="pas-ready__fix" aria-label="Còn thiếu">
            {missing.map((item) => (
              <li key={item.label}>
                <button type="button" onClick={() => onEdit(item.step)} aria-label={`${item.label}: đến bước ${stepLabel(item.step)}`}>
                  {item.short}<ArrowRight size={13} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="pas-ready is-ok" role="status">
          <CheckCircle2 size={20} aria-hidden="true" />
          <div className="pas-ready__text">
            <strong>Sẵn sàng mở đợt</strong>
            <span>{opensNow ? 'Trưởng phòng nhận nhiệm vụ ngay khi mở.' : `Đợt tự mở ngày ${formatDay(form.startDate)}.`}</span>
          </div>
        </div>
      ))}

      <section className="pas-card pas-rv" aria-labelledby="pas-rv-info">
        <BlockHead step="info" id="pas-rv-info" onEdit={onEdit} />
        <p className={`pas-rv__name${form.name.trim() ? '' : ' is-missing'}`}>{form.name.trim() || 'Chưa đặt tên'}</p>
        <p className={`pas-rv__objective${form.objective.trim() ? '' : ' is-missing'}`}>{form.objective.trim() || 'Chưa có mục tiêu'}</p>
      </section>

      <div className="pas-rv-grid">
        <section className="pas-card pas-rv" aria-labelledby="pas-rv-scope">
          <BlockHead step="scope" id="pas-rv-scope" onEdit={onEdit} />
          <p className="pas-rv__total" aria-live="polite">
            {courses.length === 0 || departments.length === 0 ? <span className="pas-muted">Chưa biết ai được đánh giá</span>
              : preview.data ? (
                <>
                  <strong>{preview.data.totalEligible}</strong>
                  <span>người được đánh giá</span>
                  {preview.data.managersEligibleCount > 0 && (
                    <span className="pas-muted">gồm {preview.data.managersEligibleCount} trưởng phòng do bạn đánh giá</span>
                  )}
                </>
              ) : <span className="pas-muted">Đang đếm…</span>}
          </p>

          <h4 className="pas-rv__label">Khóa học{courses.length > 0 ? ` · ${courses.length}` : ''}</h4>
          {courses.length === 0 ? <p className="pas-rv__none">Chưa chọn khóa học</p> : (
            <ul className="pas-rv-courses">
              {courses.map((c) => {
                const Icon = domainIcon(c.domainNumber);
                const [from, to] = domainColors(c.domainNumber);
                return (
                  <li key={c.code}>
                    <span className="pas-rv-courses__icon" style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }} aria-hidden="true">
                      <Icon size={12} strokeWidth={2.4} />
                    </span>
                    <span className="pas-rv-courses__title">{c.title}</span>
                    <span className="pas-rv-courses__level">{levelLabel(c.tier)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="pas-rv__fact">Học xong: <b>{form.completedFrom ? `từ ${formatDay(form.completedFrom)}` : 'mọi lần học xong'}</b></p>

          <h4 className="pas-rv__label">Bộ phận{departments.length > 0 ? ` · ${departments.length}` : ''}</h4>
          {departments.length === 0 ? <p className="pas-rv__none">Chưa chọn bộ phận</p> : (
            <ul className="pas-rv-depts">
              {departments.map((d) => (
                <li key={d.id}>
                  <span className="pas-rv-depts__name">{d.name}{d.archived ? ' (đã lưu trữ)' : ''}</span>
                  {d.hasActiveHead ? (
                    <span className="pas-rv-depts__head">
                      <span className="pas-avatar pas-avatar--xs" aria-hidden="true">{personInitials(d.headName ?? '')}</span>
                      {d.headName}
                    </span>
                  ) : <span className="pas-rv-depts__nohead">{noHeadLabel(d)}</span>}
                  <span className="pas-rv-depts__count">{d.eligible === undefined ? '' : `${d.eligible} người`}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="pas-card pas-rv" aria-labelledby="pas-rv-time">
          <BlockHead step="schedule" id="pas-rv-time" title="Thời gian" onEdit={onEdit} />
          <ol className="pas-rv-time">
            {stops.map((stop, index) => {
              const gap = gaps[index];
              return (
                <li key={stop.label}>
                  <span className="pas-rv-time__dot" aria-hidden="true" />
                  <span className="pas-rv-time__label">{stop.label}</span>
                  <strong className="pas-rv-time__day">{formatDay(stop.day)}</strong>
                  {gap && (
                    <span className={`pas-rv-time__gap${gap.days <= 0 ? ' is-bad' : ''}`}>
                      {gap.days <= 0 ? 'Sai thứ tự' : `${gap.days} ngày ${gap.label.toLowerCase()}`}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          {total > 0 && <p className="pas-rv__fact">Cả đợt: <b>{total} ngày</b></p>}
        </section>
      </div>

      <section className="pas-card pas-rv" aria-labelledby="pas-rv-criteria">
        <BlockHead step="schedule" id="pas-rv-criteria" title={`Tiêu chí chấm${criteria.length > 0 ? ` · ${criteria.length}` : ''}`} onEdit={onEdit}>
          <span className="pas-rv__pass">Đạt từ <b>{Number.isFinite(form.passPercent) ? `${form.passPercent}%` : '—'}</b> điểm tổng</span>
        </BlockHead>
        {criteria.length === 0 ? <p className="pas-rv__none">Chưa chọn tiêu chí</p> : (
          <ul className="pas-crits__list" aria-labelledby="pas-rv-criteria">
            {criteria.map((c) => <CriterionRow key={c.id} criterion={c} />)}
          </ul>
        )}
      </section>
    </div>
  );
}

const stepLabel = (step: WizardStep) => WIZARD_STEPS.find((s) => s.id === step)?.label ?? '';

/** A block's title with the number of its step and "Sửa" back to that step. */
function BlockHead({ step, id, title, onEdit, children }: {
  step: WizardStep; id: string; title?: string; onEdit: (step: WizardStep) => void; children?: ReactNode;
}) {
  const index = WIZARD_STEPS.findIndex((s) => s.id === step);
  const label = title ?? stepLabel(step);
  return (
    <div className="pas-rv__head">
      <span className="pas-rv__step" aria-hidden="true">{index + 1}</span>
      <h3 id={id}>{label}</h3>
      {children}
      <button type="button" className="pas-rv__edit" onClick={() => onEdit(step)} aria-label={`Sửa ${label.split(' · ')[0]!.toLowerCase()}`}>
        <Pencil size={13} aria-hidden="true" />Sửa
      </button>
    </div>
  );
}
