import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Info, Lock } from 'lucide-react';
import { Modal } from '@/components/shared';
import { PageLoading } from '@/components/shared/LoadingState';
import { useOpenCampaign, usePostAssessmentCampaign, usePostAssessmentFormOptions, useSaveCampaign } from '@/hooks/use-post-assessments';
import type { CampaignDetail, CampaignForm, FormOptions } from '@/services/post-assessment.service';
import { CriteriaEditor } from '../components/CriteriaEditor';
import { CriteriaList } from '../components/parts';
import { ScopeStep } from '../components/ScopeStep';
import {
  emptyForm,
  errorText,
  formatDay,
  formForSave,
  formFromDetail,
  formProblems,
  levelLabel,
  LIMITS,
  missingToOpen,
  todayInVietnam,
  WIZARD_STEPS,
  type WizardStep,
} from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import '../post-assessment.css';

/**
 * OW-49 "Tạo đợt đánh giá" / OW-50 "Sửa đợt đánh giá": 4 steps (Thông tin → Khóa & đối tượng → Thời gian & tiêu chí →
 * Xem lại). A draft changes freely; once opened only the name, objective, departments and later deadlines change.
 */
export function CampaignFormPage() {
  const { id } = useParams();
  const options = usePostAssessmentFormOptions();
  const campaign = usePostAssessmentCampaign(id);

  if (options.isLoading || (id && campaign.isLoading)) return <PageLoading label="Đang tải biểu mẫu" variant="detail" />;
  if (options.isError || !options.data || (id && (campaign.isError || !campaign.data))) {
    return (
      <div className="pas-page pas-page--narrow">
        <p role="alert" className="pas-problems" style={{ listStyle: 'none', paddingLeft: 14 }}>Không tải được đợt đánh giá.</p>
        <Link className="pas-back" to={POST_ASSESSMENT_PATHS.list}><ArrowLeft size={15} aria-hidden="true" />Đánh giá sau học</Link>
      </div>
    );
  }
  if (campaign.data && !campaign.data.canEdit) {
    return (
      <div className="pas-page pas-page--narrow">
        <Link className="pas-back" to={POST_ASSESSMENT_PATHS.campaign(campaign.data.id)}><ArrowLeft size={15} aria-hidden="true" />{campaign.data.name}</Link>
        <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt này đã đóng, hủy hoặc lưu trữ nên không sửa được.</p>
      </div>
    );
  }
  return <CampaignWizard key={id ?? 'new'} options={options.data} detail={campaign.data} />;
}

function CampaignWizard({ options, detail }: { options: FormOptions; detail?: CampaignDetail }) {
  const navigate = useNavigate();
  const [form, setForm] = useState<CampaignForm>(() => (detail ? formFromDetail(detail) : emptyForm()));
  const [step, setStep] = useState<WizardStep>('info');
  const [showProblems, setShowProblems] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const save = useSaveCampaign();
  const open = useOpenCampaign();
  const locked = Boolean(detail?.fieldsLocked);
  const isDraft = !detail || detail.status === 'DRAFT';

  const patch = (change: Partial<CampaignForm>) => setForm((current) => ({ ...current, ...change }));
  const problems = formProblems(form);
  const missing = missingToOpen(form);
  const stepIndex = WIZARD_STEPS.findIndex((s) => s.id === step);

  const courseLevels = useMemo(() => {
    const levels = new Map<string, number>();
    for (const course of options.courses) {
      if (form.courseCodes.includes(course.code)) levels.set(course.categoryId, Math.max(levels.get(course.categoryId) ?? 0, course.tier));
    }
    return levels;
  }, [options.courses, form.courseCodes]);

  const persist = async (): Promise<CampaignDetail | null> => {
    if (problems.length > 0) {
      setShowProblems(true);
      setStep(problems[0]!.step);
      return null;
    }
    try {
      return await save.mutateAsync({ id: detail?.id, form: formForSave(form) });
    } catch (error) {
      toast.error(errorText(error, 'Không lưu được đợt đánh giá.'));
      return null;
    }
  };

  const saveOnly = async () => {
    const saved = await persist();
    if (!saved) return;
    toast.success(isDraft ? 'Đã lưu bản nháp.' : 'Đã lưu thay đổi.');
    navigate(POST_ASSESSMENT_PATHS.campaign(saved.id));
  };

  const saveAndOpen = async () => {
    const saved = await persist();
    if (!saved) { setConfirmOpen(false); return; }
    try {
      const opened = await open.mutateAsync(saved.id);
      toast.success(opened.status === 'OPEN' ? 'Đã mở đợt. Trưởng phòng đã nhận nhiệm vụ.' : `Đã lên lịch: đợt mở ngày ${formatDay(opened.startDate)}.`);
      navigate(POST_ASSESSMENT_PATHS.campaign(saved.id));
    } catch (error) {
      setConfirmOpen(false);
      toast.error(errorText(error, 'Không mở được đợt.'));
      navigate(POST_ASSESSMENT_PATHS.edit(saved.id), { replace: true });
    }
  };

  const busy = save.isPending || open.isPending;
  const back = detail
    ? { to: POST_ASSESSMENT_PATHS.campaign(detail.id), label: detail.name }
    : { to: POST_ASSESSMENT_PATHS.list, label: 'Đánh giá sau học' };
  const fieldProblem = (field: string) => (showProblems ? problems.find((p) => p.field === field)?.message : undefined);

  return (
    <div className="pas-page pas-page--narrow">
      <Link className="pas-back" to={back.to}><ArrowLeft size={15} aria-hidden="true" />{back.label}</Link>
      <header className="pas-head">
        <div>
          <h1>{detail ? 'Sửa đợt đánh giá' : 'Tạo đợt đánh giá'}</h1>
          <p>{locked
            ? 'Đợt đã mở: đổi được tên, mục tiêu, bộ phận tham gia và lùi các hạn.'
            : 'Lưu nháp lúc nào cũng được. Trưởng phòng chỉ nhận nhiệm vụ khi bạn mở đợt.'}</p>
        </div>
      </header>

      <ol className="pas-steps" aria-label="Các bước">
        {WIZARD_STEPS.map((s, index) => (
          <li key={s.id}>
            <button
              type="button"
              aria-current={s.id === step ? 'step' : undefined}
              data-problem={showProblems && problems.some((p) => p.step === s.id)}
              onClick={() => setStep(s.id)}
            >
              <span>{index + 1}</span>{s.label}
            </button>
          </li>
        ))}
      </ol>

      {showProblems && problems.length > 0 && (
        <ul className="pas-problems" role="alert">
          {problems.map((p) => <li key={`${p.field}-${p.message}`}>{p.message}</li>)}
        </ul>
      )}

      {step === 'info' && (
        <section className="pas-card" aria-label="Thông tin">
          <div className="pas-field">
            <label htmlFor="pas-name">Tên đợt</label>
            <input
              id="pas-name"
              className="pas-input"
              maxLength={LIMITS.name}
              value={form.name}
              aria-invalid={Boolean(fieldProblem('name'))}
              placeholder="Ví dụ: Áp dụng phân tích dữ liệu quý I"
              onChange={(e) => patch({ name: e.target.value })}
            />
            {fieldProblem('name') && <span className="pas-error">{fieldProblem('name')}</span>}
          </div>
          <div className="pas-field">
            <label htmlFor="pas-objective">Mục tiêu</label>
            <textarea
              id="pas-objective"
              className="pas-textarea"
              style={{ minHeight: 120 }}
              maxLength={LIMITS.objective}
              value={form.objective}
              placeholder="Doanh nghiệp muốn thấy nhân viên làm được gì trong công việc sau khi học."
              onChange={(e) => patch({ objective: e.target.value })}
            />
            <small>Cần có trước khi mở đợt. Trưởng phòng đọc mục tiêu này khi giao bài.</small>
          </div>
        </section>
      )}

      {step === 'scope' && (
        <ScopeStep form={form} options={options} keptDepartments={detail?.departments ?? []} locked={locked} onChange={patch} />
      )}

      {step === 'schedule' && (
        <>
          <section className="pas-card" aria-labelledby="pas-dates-title">
            <h2 id="pas-dates-title">Thời gian</h2>
            <div className="pas-grid4">
              <DateField id="pas-start" label="Ngày bắt đầu" value={form.startDate} disabled={locked} onChange={(v) => patch({ startDate: v })} hint="Trưởng phòng nhận nhiệm vụ từ ngày này." />
              <DateField id="pas-assign" label="Hạn giao bài" value={form.assignDueDate} min={detail?.fieldsLocked ? detail.assignDueDate : undefined} onChange={(v) => patch({ assignDueDate: v })} hint="Trưởng phòng giao bài trước ngày này." />
              <DateField id="pas-submit" label="Hạn nộp bài" value={form.submitDueDate} min={detail?.fieldsLocked ? detail.submitDueDate : undefined} onChange={(v) => patch({ submitDueDate: v })} hint="Nhân viên nộp bài trước ngày này." />
              <DateField id="pas-review" label="Hạn chấm" value={form.reviewDueDate} min={detail?.fieldsLocked ? detail.reviewDueDate : undefined} onChange={(v) => patch({ reviewDueDate: v })} hint="Chấm xong và công bố trước ngày này." />
            </div>
            {fieldProblem('dates') && <span className="pas-error" style={{ color: 'var(--pas-bad)', fontSize: 12.5, fontWeight: 700 }}>{fieldProblem('dates')}</span>}
            {locked && <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt đã mở: ngày bắt đầu và ngưỡng đạt giữ nguyên, các hạn chỉ lùi được.</p>}
            <div className="pas-field" style={{ maxWidth: 220 }}>
              <label htmlFor="pas-pass">Ngưỡng đạt (% điểm tổng)</label>
              <input
                id="pas-pass"
                className="pas-input"
                type="number"
                min={1}
                max={100}
                value={Number.isFinite(form.passPercent) ? form.passPercent : ''}
                disabled={locked}
                aria-invalid={Boolean(fieldProblem('passPercent'))}
                onChange={(e) => patch({ passPercent: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
              />
              {fieldProblem('passPercent') && <span className="pas-error">{fieldProblem('passPercent')}</span>}
            </div>
          </section>
          <section className="pas-card" aria-labelledby="pas-criteria-title">
            <div className="pas-card__head">
              <h2 id="pas-criteria-title">Tiêu chí</h2>
              <span className="pas-muted">{form.criteria.length}/{LIMITS.criteria}</span>
            </div>
            {locked && <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt đã mở: tiêu chí giữ nguyên để mọi bộ phận chấm cùng một thước đo.</p>}
            <CriteriaEditor criteria={form.criteria} options={options} courseLevels={courseLevels} locked={locked} onChange={(criteria) => patch({ criteria })} />
          </section>
        </>
      )}

      {step === 'review' && <ReviewStep form={form} options={options} detail={detail} missing={isDraft ? missing : []} />}

      <div className="pas-wizard-foot">
        <div className="pas-actions">
          {stepIndex > 0 && (
            <button type="button" className="pas-btn pas-btn--ghost" onClick={() => setStep(WIZARD_STEPS[stepIndex - 1]!.id)}>
              <ArrowLeft size={15} aria-hidden="true" />Quay lại
            </button>
          )}
        </div>
        <div className="pas-actions">
          <button type="button" className="pas-btn pas-btn--ghost" disabled={busy} onClick={saveOnly}>
            {save.isPending ? 'Đang lưu…' : isDraft ? 'Lưu bản nháp' : 'Lưu thay đổi'}
          </button>
          {stepIndex < WIZARD_STEPS.length - 1 ? (
            <button type="button" className="pas-btn pas-btn--primary" onClick={() => setStep(WIZARD_STEPS[stepIndex + 1]!.id)}>
              Tiếp <ArrowRight size={15} aria-hidden="true" />
            </button>
          ) : isDraft && (
            <button
              type="button"
              className="pas-btn pas-btn--primary"
              disabled={busy || missing.length > 0}
              title={missing.length > 0 ? `Còn thiếu: ${missing.join(', ')}` : undefined}
              onClick={() => (problems.length > 0 ? void persist() : setConfirmOpen(true))}
            >
              Lưu và mở đợt
            </button>
          )}
        </div>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => !busy && setConfirmOpen(false)}
        title="Mở đợt đánh giá?"
        description={form.startDate <= todayInVietnam()
          ? 'Trưởng phòng của các bộ phận tham gia nhận nhiệm vụ và thông báo ngay.'
          : `Đợt sẽ tự mở ngày ${formatDay(form.startDate)}; khi đó trưởng phòng nhận nhiệm vụ.`}
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" disabled={busy} onClick={() => setConfirmOpen(false)}>Để sau</button>
            <button type="button" className="pas-btn pas-btn--primary" disabled={busy} onClick={saveAndOpen}>{busy ? 'Đang mở…' : 'Mở đợt'}</button>
          </>
        )}
      >
        <p style={{ margin: 0, fontSize: 14 }}>
          Sau khi mở, khóa học, ngày hoàn thành, ngày bắt đầu, ngưỡng đạt và tiêu chí không đổi được nữa.
        </p>
      </Modal>
    </div>
  );
}

function DateField({ id, label, value, min, disabled, hint, onChange }: {
  id: string; label: string; value: string; min?: string; disabled?: boolean; hint: string; onChange: (value: string) => void;
}) {
  return (
    <div className="pas-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="pas-input" type="date" value={value} min={min} disabled={disabled} required onChange={(e) => e.target.value && onChange(e.target.value)} />
      <small>{hint}</small>
    </div>
  );
}

function ReviewStep({ form, options, detail, missing }: { form: CampaignForm; options: FormOptions; detail?: CampaignDetail; missing: string[] }) {
  const courses = options.courses.filter((c) => form.courseCodes.includes(c.code));
  const departments = form.departmentIds.map((id) =>
    options.departments.find((d) => d.id === id)?.name ?? detail?.departments.find((d) => d.departmentId === id)?.name ?? '');
  const competencies = new Map(options.domains.flatMap((d) => d.competencies.map((c) => [c.id, { ...c, domain: d }] as const)));
  const criteria = form.criteria.filter((c) => c.competencyId).map((c, index) => {
    const competency = competencies.get(c.competencyId);
    return {
      id: `${index}`,
      competencyId: c.competencyId,
      competencyCode: competency?.code ?? '',
      competencyName: competency?.name ?? '',
      categoryId: competency?.domain.categoryId ?? '',
      domainNumber: competency?.domain.number ?? 0,
      domainName: competency?.domain.name ?? '',
      targetLevel: c.targetLevel,
      rubric: { levels: c.rubric.levels.filter((l) => l.description.trim()), guidance: c.rubric.guidance?.trim() || null },
    };
  });

  return (
    <>
      {missing.length > 0 && (
        <p className="pas-note"><Info size={15} aria-hidden="true" />Lưu nháp được. Để mở đợt còn thiếu: {missing.join(', ')}.</p>
      )}
      <section className="pas-card" aria-labelledby="pas-review-title">
        <h2 id="pas-review-title">Xem lại</h2>
        <dl className="pas-summary">
          <dt>Tên đợt</dt><dd>{form.name || <span className="pas-muted">Chưa đặt</span>}</dd>
          <dt>Mục tiêu</dt><dd style={{ whiteSpace: 'pre-line' }}>{form.objective || <span className="pas-muted">Chưa có</span>}</dd>
          <dt>Khóa học</dt>
          <dd>{courses.length === 0 ? <span className="pas-muted">Chưa chọn</span> : (
            <ul className="pas-tags">{courses.map((c) => <li key={c.code}>{c.title} · {levelLabel(c.tier)}</li>)}</ul>
          )}</dd>
          <dt>Học xong từ</dt><dd>{form.completedFrom ? formatDay(form.completedFrom) : 'Mọi lần học xong'}</dd>
          <dt>Bộ phận</dt>
          <dd>{departments.length === 0 ? <span className="pas-muted">Chưa chọn</span> : <ul className="pas-tags">{departments.map((name, i) => <li key={`${name}-${i}`}>{name}</li>)}</ul>}</dd>
          <dt>Thời gian</dt>
          <dd>Bắt đầu {formatDay(form.startDate)} · giao bài trước {formatDay(form.assignDueDate)} · nộp trước {formatDay(form.submitDueDate)} · chấm trước {formatDay(form.reviewDueDate)}</dd>
          <dt>Ngưỡng đạt</dt><dd>{Number.isFinite(form.passPercent) ? `${form.passPercent}% điểm tổng` : '—'}</dd>
        </dl>
      </section>
      <section className="pas-card" aria-labelledby="pas-review-criteria">
        <h2 id="pas-review-criteria">Tiêu chí</h2>
        <CriteriaList criteria={criteria} />
      </section>
      <p className="pas-note"><Info size={15} aria-hidden="true" />Bài mẫu gắn sẵn cho đợt sẽ có khi thư viện bài đánh giá ra mắt.</p>
    </>
  );
}
