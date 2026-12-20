import { useId, useMemo } from 'react';
import { Check, GraduationCap } from 'lucide-react';
import { useEligibilityPreview } from '@/hooks/use-post-assessments';
import type { CampaignDepartment, CampaignForm, FormOptions } from '@/services/post-assessment.service';
import { personInitials } from '@/lib/utils';
import { noHeadLabel } from '../lib/post-assessment';

interface Props {
  form: CampaignForm;
  options: FormOptions;
  /** Departments already in the campaign (an archived one may stay but cannot be added again). */
  keptDepartments: CampaignDepartment[];
  onChange: (patch: Partial<CampaignForm>) => void;
}

/**
 * Step 2 "Đối tượng" (v3.21): no courses to pick. The owner picks the departments; in each one, whoever finished every
 * course their position requires is assessed. A tile shows its head and "x/y học xong" from the eligibility preview.
 */
export function ScopeStep({ form, options, keptDepartments, onChange }: Props) {
  const baseId = useId();
  const departments = useMemo(() => {
    const list = options.departments.map((d) => ({ id: d.id, name: d.name, headName: d.headName ?? null, hasActiveHead: d.hasActiveHead, archived: false }));
    for (const kept of keptDepartments) {
      if (!list.some((d) => d.id === kept.departmentId)) {
        list.push({ id: kept.departmentId, name: kept.name, headName: kept.headName ?? null, hasActiveHead: kept.hasActiveHead, archived: kept.archived });
      }
    }
    return list;
  }, [options.departments, keptDepartments]);

  const allIds = useMemo(() => departments.map((d) => d.id), [departments]);
  const selectable = departments.filter((d) => !d.archived).map((d) => d.id);
  const preview = useEligibilityPreview({ departmentIds: allIds });
  const chosen = useEligibilityPreview({ departmentIds: form.departmentIds });
  const counts = new Map((preview.data?.departments ?? []).map((d) => [d.departmentId, d]));
  const allChosen = selectable.length > 0 && selectable.every((id) => form.departmentIds.includes(id));

  const toggle = (id: string) => onChange({
    departmentIds: form.departmentIds.includes(id) ? form.departmentIds.filter((d) => d !== id) : [...form.departmentIds, id],
  });
  const toggleAll = () => onChange({
    departmentIds: allChosen
      ? form.departmentIds.filter((id) => !selectable.includes(id))
      : [...new Set([...form.departmentIds, ...selectable])],
  });

  return (
    <section className="pas-card pas-scope" aria-labelledby="pas-depts-title">
      <div className="pas-card__head">
        <h2 id="pas-depts-title">Bộ phận tham gia</h2>
        <div className="pas-card__tools">
          {selectable.length > 1 && (
            <button type="button" className="pas-linkbtn" onClick={toggleAll}>{allChosen ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</button>
          )}
          <span className="pas-count-chip">{form.departmentIds.length}/{departments.length}</span>
        </div>
      </div>

      <p className="pas-rule">
        <span className="pas-rule__icon" aria-hidden="true"><GraduationCap size={16} /></span>
        <span>Ai học xong đủ khóa của vị trí mình sẽ được đánh giá. Mỗi bộ phận là một việc của trưởng phòng.</span>
      </p>

      {departments.length === 0 ? <p className="pas-muted">Doanh nghiệp chưa có bộ phận nào.</p> : (
        <ul className="pas-dtiles">
          {departments.map((d) => {
            const count = counts.get(d.id);
            const checked = form.departmentIds.includes(d.id);
            const nameId = `${baseId}-${d.id}-name`;
            const metaId = `${baseId}-${d.id}-meta`;
            const finished = count ? count.eligibleCount : 0;
            const members = count ? count.eligibleCount + count.notCompletedCount : 0;
            return (
              <li key={d.id}>
                <label className={`pas-dtile${checked ? ' is-on' : ''}${d.hasActiveHead ? '' : ' is-warn'}`}>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={checked}
                    disabled={d.archived && !checked}
                    aria-labelledby={nameId}
                    aria-describedby={metaId}
                    onChange={() => toggle(d.id)}
                  />
                  <span className="pas-box" aria-hidden="true">{checked && <Check size={12} strokeWidth={3} />}</span>
                  <span className="pas-dtile__name" id={nameId}>{d.name}{d.archived ? ' (đã lưu trữ)' : ''}</span>
                  <span className="pas-dtile__count" aria-live="polite">
                    {!count ? <span className="pas-muted">…</span>
                      : members === 0 ? <span className="pas-dtile__empty">Chưa có ai</span>
                        : <><strong>{finished}</strong>/{members} học xong</>}
                  </span>
                  <span className="pas-dtile__meta" id={metaId}>
                    {d.hasActiveHead ? (
                      <span className="pas-dtile__head">
                        <span className="pas-avatar pas-avatar--xs" aria-hidden="true">{personInitials(d.headName ?? '')}</span>
                        {d.headName}
                      </span>
                    ) : <span className="pas-dtile__nohead">{d.archived && !checked ? 'Đã bỏ khỏi đợt' : noHeadLabel(d)}</span>}
                    {count && members > 0 && <span className="sr-only">, {finished} trên {members} người đã học xong</span>}
                  </span>
                  {members > 0 && (
                    <span className="pas-dtile__bar" aria-hidden="true">
                      <i style={{ transform: `scaleX(${finished / members})` }} />
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <p className="pas-total" aria-live="polite">
        {form.departmentIds.length === 0 ? <span className="pas-muted">Chọn bộ phận tham gia.</span>
          : chosen.data ? (
            <>
              <strong>{chosen.data.totalEligible}</strong>
              <span>người sẽ được đánh giá</span>
              {chosen.data.managersEligibleCount > 0 && (
                <span className="pas-muted">gồm {chosen.data.managersEligibleCount} trưởng phòng do bạn đánh giá</span>
              )}
            </>
          ) : <span className="pas-muted">Đang đếm…</span>}
      </p>
    </section>
  );
}
