import { useId, useMemo } from 'react';
import { Check, Lock, Minus } from 'lucide-react';
import { useEligibilityPreview } from '@/hooks/use-post-assessments';
import type { CampaignDepartment, CampaignForm, FormOptions } from '@/services/post-assessment.service';
import { domainColors, domainIcon, domainShort } from '@/features/pulse-employee/components/domain-identity';
import { personInitials } from '@/lib/utils';
import { courseGrid, LEVELS, levelState, noHeadLabel, toggleLevel, type CourseCell } from '../lib/post-assessment';

interface Props {
  form: CampaignForm;
  options: FormOptions;
  /** Departments already in the campaign (an archived one may stay but cannot be added again). */
  keptDepartments: CampaignDepartment[];
  locked: boolean;
  onChange: (patch: Partial<CampaignForm>) => void;
}

/**
 * Step 2 "Khóa & đối tượng": a domain × level grid of the courses (a course not bought is only a lock), the completion
 * day, then the departments as tiles with their head and how many of them finished a chosen course.
 */
export function ScopeStep({ form, options, keptDepartments, locked, onChange }: Props) {
  const rows = useMemo(() => courseGrid(options.courses), [options.courses]);
  const selected = new Set(form.courseCodes);
  const anyLocked = rows.some((row) => row.cells.some((cell) => cell && !cell.owned));
  const toggle = (code: string) => onChange({
    courseCodes: selected.has(code) ? form.courseCodes.filter((c) => c !== code) : [...form.courseCodes, code],
  });

  return (
    <div className="pas-scope">
      <section className="pas-card" aria-labelledby="pas-courses-title">
        <div className="pas-card__head">
          <h2 id="pas-courses-title">Khóa học</h2>
          <span className="pas-count-chip" aria-live="polite">{form.courseCodes.length} khóa</span>
        </div>
        <p className="pas-hint">Ai học xong ít nhất một khóa được chọn sẽ vào đợt.</p>
        {locked && <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt đã mở: không đổi khóa học và ngày học xong.</p>}

        <div className="pas-pick" role="group" aria-label="Chọn khóa học">
          <div className="pas-pick__head">
            <span aria-hidden="true" />
            {LEVELS.map((level) => {
              const state = levelState(form.courseCodes, rows, level.value);
              return (
                <span key={level.value}>
                  <button
                    type="button"
                    role="checkbox"
                    className="pas-pick__level"
                    aria-checked={state === 'some' ? 'mixed' : state === 'all'}
                    aria-label={`Chọn cả mức ${level.label}`}
                    title={state === 'none-owned' ? 'Chưa mua khóa nào ở mức này' : undefined}
                    disabled={locked || state === 'none-owned'}
                    onClick={() => onChange({ courseCodes: toggleLevel(form.courseCodes, rows, level.value) })}
                  >
                    <span className="pas-box" aria-hidden="true">
                      {state === 'all' && <Check size={12} strokeWidth={3} />}
                      {state === 'some' && <Minus size={12} strokeWidth={3} />}
                    </span>
                    {level.label}
                  </button>
                </span>
              );
            })}
          </div>
          {rows.map((row) => {
            const Icon = domainIcon(row.domainNumber);
            const [from, to] = domainColors(row.domainNumber);
            return (
              <div key={row.categoryId} className="pas-pick__row">
                <span className="pas-pick__domain" title={`${row.domainNumber}. ${row.domainName}`}>
                  <span className="pas-pick__icon" style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }} aria-hidden="true">
                    <Icon size={15} strokeWidth={2.2} />
                  </span>
                  <span>{domainShort(row.domainNumber, row.domainName)}</span>
                </span>
                {row.cells.map((cell, index) => cell
                  ? <CourseTile key={cell.code} cell={cell} level={LEVELS[index]!.label} pressed={selected.has(cell.code)} locked={locked} onToggle={toggle} />
                  : <span key={index} className="pas-tile pas-tile--none" aria-hidden="true" />)}
              </div>
            );
          })}
        </div>

        <div className="pas-pick__foot">
          <div className="pas-inline-field">
            <label htmlFor="pas-completed-from">Học xong từ ngày</label>
            <input
              id="pas-completed-from"
              className="pas-input"
              type="date"
              value={form.completedFrom ?? ''}
              max={form.startDate}
              disabled={locked}
              aria-describedby="pas-completed-hint"
              onChange={(e) => onChange({ completedFrom: e.target.value || null })}
            />
            <small id="pas-completed-hint">Để trống: tính mọi lần học xong</small>
          </div>
          {anyLocked && <span className="pas-legend"><Lock size={13} aria-hidden="true" />Chưa mua</span>}
        </div>
      </section>

      <DepartmentPicker form={form} options={options} keptDepartments={keptDepartments} onChange={onChange} />
    </div>
  );
}

function CourseTile({ cell, level, pressed, locked, onToggle }: {
  cell: CourseCell; level: string; pressed: boolean; locked: boolean; onToggle: (code: string) => void;
}) {
  // a course not bought cannot be chosen (nobody finished it); one already chosen can still be taken off
  if (!cell.owned && !pressed) {
    return (
      <span className="pas-tile pas-tile--locked" role="img" aria-label={`${cell.title} · ${level} · Chưa mua`} title={`${cell.title} · Chưa mua`}>
        <Lock size={14} aria-hidden="true" />
      </span>
    );
  }
  return (
    <button
      type="button"
      className="pas-tile"
      aria-pressed={pressed}
      aria-label={`${cell.title} · ${level}`}
      title={cell.title}
      disabled={locked}
      onClick={() => onToggle(cell.code)}
    >
      <span className="pas-box pas-box--round" aria-hidden="true">{pressed && <Check size={12} strokeWidth={3} />}</span>
      <span className="pas-tile__title">{cell.title}</span>
      <span className="pas-tile__level">{level}</span>
    </button>
  );
}

function DepartmentPicker({ form, options, keptDepartments, onChange }: Omit<Props, 'locked'>) {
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
  const preview = useEligibilityPreview({ courseCodes: form.courseCodes, completedFrom: form.completedFrom || null, departmentIds: allIds });
  const chosen = useEligibilityPreview({ courseCodes: form.courseCodes, completedFrom: form.completedFrom || null, departmentIds: form.departmentIds });
  const counts = new Map((preview.data?.departments ?? []).map((d) => [d.departmentId, d]));
  const noCourse = form.courseCodes.length === 0;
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
    <section className="pas-card" aria-labelledby="pas-depts-title">
      <div className="pas-card__head">
        <h2 id="pas-depts-title">Bộ phận</h2>
        <div className="pas-card__tools">
          {selectable.length > 1 && (
            <button type="button" className="pas-linkbtn" onClick={toggleAll}>{allChosen ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</button>
          )}
          <span className="pas-count-chip">{form.departmentIds.length}/{departments.length}</span>
        </div>
      </div>
      <p className="pas-hint">Mỗi bộ phận là một nhiệm vụ của trưởng phòng.</p>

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
                    {noCourse ? null : count ? (
                      <><strong>{finished}</strong>/{members} học xong</>
                    ) : <span className="pas-muted">…</span>}
                  </span>
                  <span className="pas-dtile__meta" id={metaId}>
                    {d.hasActiveHead ? (
                      <span className="pas-dtile__head">
                        <span className="pas-avatar pas-avatar--xs" aria-hidden="true">{personInitials(d.headName ?? '')}</span>
                        {d.headName}
                      </span>
                    ) : <span className="pas-dtile__nohead">{d.archived && !checked ? 'Đã bỏ khỏi đợt' : noHeadLabel(d)}</span>}
                    {!noCourse && count && <span className="sr-only">, {finished} trên {members} người đã học xong</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <p className="pas-total" aria-live="polite">
        {noCourse ? <span className="pas-muted">Chọn khóa học để biết ai được đánh giá.</span>
          : form.departmentIds.length === 0 ? <span className="pas-muted">Chọn bộ phận tham gia.</span>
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
