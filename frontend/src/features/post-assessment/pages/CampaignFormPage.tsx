import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Check, ChevronRight, Lock } from 'lucide-react';
import { Modal } from '@/components/shared';
import { PageLoading } from '@/components/shared/LoadingState';
import {
  useEligibilityPreview,
  useOpenCampaign,
  usePostAssessmentCampaign,
  usePostAssessmentFormOptions,
  useSaveCampaign,
} from '@/hooks/use-post-assessments';
import type { CampaignDetail, CampaignForm, FormOptions } from '@/services/post-assessment.service';
import { LoadError, OpenWarnings } from '../components/parts';
import { ReviewStep } from '../components/ReviewStep';
import { ScheduleStep } from '../components/ScheduleStep';
import { ScopeStep } from '../components/ScopeStep';
import { OpenMoment, type MomentDepartment } from '../components/relay/OpenMoment';
import {
  emptyForm,
  errorCode,
  errorText,
  formatDay,
  formForSave,
  formFromDetail,
  formProblems,
  LIMITS,
  missingItems,
  openWarnings,
  staleReferences,
  todayInVietnam,
  WIZARD_STEPS,
  wizardStepState,
  type WizardStep,
} from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import '../post-assessment.css';

/**
 * OW-49 "Tạo đợt đánh giá" / OW-50 "Sửa đợt đánh giá": 4 steps (Thông tin → Khóa & đối tượng → Thời gian →
 * Xem lại). A draft changes freely; once opened only the name, objective, departments and later deadlines change.
 */
export function CampaignFormPage() {
  const { id } = useParams();
  const options = usePostAssessmentFormOptions();
  const campaign = usePostAssessmentCampaign(id);
  const [version, setVersion] = useState(0);
  // "Tải bản mới" after somebody else saved the campaign: the wizard starts again from what is stored now
  const reload = async () => {
    await campaign.refetch();
    setVersion((v) => v + 1);
  };

  if (options.isLoading || (id && campaign.isLoading)) return <PageLoading label="Đang tải biểu mẫu" variant="detail" />;
  if (options.isError || !options.data || (id && (campaign.isError || !campaign.data))) {
    return (
      <div className="po-owner pas-page" style={PULSE_TOKENS}>
        <LoadError error={options.error ?? campaign.error} fallback="Không tải được đợt đánh giá." />
        <Link className="pas-back" to={POST_ASSESSMENT_PATHS.list}><ArrowLeft size={15} aria-hidden="true" />Đánh giá sau học</Link>
      </div>
    );
  }
  if (campaign.data && !campaign.data.canEdit) {
    return (
      <div className="po-owner pas-page" style={PULSE_TOKENS}>
        <Link className="pas-back" to={POST_ASSESSMENT_PATHS.campaign(campaign.data.id)}><ArrowLeft size={15} aria-hidden="true" />{campaign.data.name}</Link>
        <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt này đã đóng, hủy hoặc lưu trữ nên không sửa được.</p>
      </div>
    );
  }
  return <CampaignWizard key={`${id ?? 'new'}-${version}`} options={options.data} detail={campaign.data} onReload={reload} />;
}

function CampaignWizard({ options, detail, onReload }: { options: FormOptions; detail?: CampaignDetail; onReload: () => void }) {
  const navigate = useNavigate();
  const [form, setForm] = useState<CampaignForm>(() => (detail ? formFromDetail(detail) : emptyForm()));
  const [step, setCurrentStep] = useState<WizardStep>('info');
  // the furthest step opened: steps are taken one after another, a saved campaign may go anywhere
  const [reached, setReached] = useState<WizardStep>(detail ? 'review' : 'info');
  const indexOf = (id: WizardStep) => WIZARD_STEPS.findIndex((s) => s.id === id);
  const setStep = (next: WizardStep) => {
    setCurrentStep(next);
    setReached((current) => (indexOf(next) > indexOf(current) ? next : current));
  };
  const [showProblems, setShowProblems] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // "Mở đợt": the heads light up one after another, then the campaign page (≤ 700 ms, skipped under reduced motion)
  const [moment, setMoment] = useState<{ id: string; name: string; departments: MomentDepartment[] } | null>(null);
  // The campaign this form was filled from: not `detail.updatedAt`, which follows a refetch while the form does not.
  const [basedOn, setBasedOn] = useState(detail?.updatedAt);
  const save = useSaveCampaign();
  const open = useOpenCampaign();
  const locked = Boolean(detail?.fieldsLocked);
  const isDraft = !detail || detail.status === 'DRAFT';

  const patch = (change: Partial<CampaignForm>) => setForm((current) => ({ ...current, ...change }));
  const problems = formProblems(form, locked && detail ? formFromDetail(detail) : undefined);
  const missing = isDraft ? missingItems(form, todayInVietnam(), staleReferences(form, detail)) : [];
  const stepIndex = WIZARD_STEPS.findIndex((s) => s.id === step);

  const persist = async (): Promise<CampaignDetail | null> => {
    if (problems.length > 0) {
      setShowProblems(true);
      setStep(problems[0]!.step);
      return null;
    }
    try {
      const saved = await save.mutateAsync({ id: detail?.id, form: formForSave(form), expectedUpdatedAt: basedOn });
      setBasedOn(saved.updatedAt);
      return saved;
    } catch (error) {
      toast.error(errorText(error, 'Không lưu được đợt đánh giá.'),
        errorCode(error) === 'CAMPAIGN_CHANGED' ? { action: { label: 'Tải bản mới', onClick: onReload } } : undefined);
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
      if (opened.status === 'OPEN') {
        setConfirmOpen(false);
        setMoment({
          id: saved.id,
          name: saved.name,
          departments: options.departments
            .filter((d) => form.departmentIds.includes(d.id))
            .map((d) => ({ id: d.id, name: d.name, headName: d.hasActiveHead ? d.headName : null })),
        });
        return;
      }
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
    <div className="po-owner pas-page" style={PULSE_TOKENS}>
      <Link className="pas-back" to={back.to}><ArrowLeft size={15} aria-hidden="true" />{back.label}</Link>
      <header className="pas-head">
        <div>
          <h1>{detail ? 'Sửa đợt đánh giá' : 'Tạo đợt đánh giá'}</h1>
          <p>{locked
            ? 'Đợt đã mở: đổi được tên, mục tiêu, bộ phận tham gia và lùi các hạn.'
            : 'Lưu nháp lúc nào cũng được. Trưởng phòng chỉ nhận nhiệm vụ khi bạn mở đợt.'}</p>
        </div>
      </header>

      <ol className="pas-wsteps" aria-label="Các bước">
        {WIZARD_STEPS.map((s, index) => {
          const state = wizardStepState(s.id, problems, missing, showProblems, reached);
          const current = s.id === step;
          const reachedIndex = indexOf(reached);
          // the connector after this step: travelled (solid), the way on from the furthest step (moving dashes), or ahead
          const line = index < reachedIndex ? ' line-travelled' : current ? ' line-next' : '';
          return (
            <li key={s.id} className={`pas-wstep is-${state}${current ? ' is-current' : ''}${line}${index > reachedIndex ? ' is-ahead' : ''}`}>
              <button
                type="button"
                aria-current={current ? 'step' : undefined}
                disabled={index > reachedIndex}
                title={index > reachedIndex ? 'Làm xong bước trước rồi bấm Tiếp' : undefined}
                onClick={() => setStep(s.id)}
              >
                <span className="pas-wstep__dot" aria-hidden="true">
                  {index + 1}
                  {state !== 'todo' && (
                    <span className="pas-wstep__badge">{state === 'problem' ? '!' : <Check size={9} strokeWidth={4} />}</span>
                  )}
                </span>
                <span className="pas-wstep__label">{s.label}</span>
                {state !== 'todo' && <span className="sr-only">{state === 'done' ? ', đã xong' : ', cần sửa'}</span>}
              </button>
              {index < WIZARD_STEPS.length - 1 && (
                <span className="pas-wstep__line" aria-hidden="true"><ChevronRight size={18} strokeWidth={2.5} /></span>
              )}
            </li>
          );
        })}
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
              aria-invalid={Boolean(fieldProblem('objective')) || undefined}
              placeholder="Doanh nghiệp muốn thấy nhân viên làm được gì trong công việc sau khi học."
              onChange={(e) => patch({ objective: e.target.value })}
            />
            {fieldProblem('objective') && <span className="pas-error">{fieldProblem('objective')}</span>}
            <small>Cần có trước khi mở đợt. Trưởng phòng đọc mục tiêu này khi giao bài.</small>
          </div>
        </section>
      )}

      {step === 'scope' && (
        <ScopeStep form={form} options={options} keptDepartments={detail?.departments ?? []} onChange={patch} />
      )}

      {step === 'schedule' && (
        <ScheduleStep
          form={form}
          locked={locked}
          minDates={detail?.fieldsLocked ? { assignDueDate: detail.assignDueDate, submitDueDate: detail.submitDueDate, reviewDueDate: detail.reviewDueDate } : undefined}
          problem={fieldProblem}
          onChange={patch}
        />
      )}

      {step === 'review' && <ReviewStep form={form} options={options} detail={detail} isDraft={isDraft} onEdit={setStep} />}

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
              title={missing.length > 0 ? `Còn thiếu: ${missing.map((item) => item.label).join(', ')}` : undefined}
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
          Sau khi mở, ngày bắt đầu không đổi được nữa.
        </p>
        <FormOpenWarnings form={form} />
      </Modal>
      {moment && (
        <OpenMoment
          name={moment.name}
          departments={moment.departments}
          onDone={() => navigate(POST_ASSESSMENT_PATHS.campaign(moment.id), { viewTransition: true })}
        />
      )}
    </div>
  );
}

/** Counted on the form as it is now (the same question as the review step, so it is already answered). */
function FormOpenWarnings({ form }: { form: CampaignForm }) {
  const { data } = useEligibilityPreview({ departmentIds: form.departmentIds });
  return data ? <OpenWarnings warnings={openWarnings(data.departments, data.managersEligibleCount)} /> : null;
}
