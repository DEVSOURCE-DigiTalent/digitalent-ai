import { useMemo } from 'react';
import { Lock } from 'lucide-react';
import { useEligibilityPreview } from '@/hooks/use-post-assessments';
import type { CampaignDepartment, CampaignForm, FormOptions } from '@/services/post-assessment.service';
import { courseGrid, LEVELS, toggleLevel } from '../lib/post-assessment';

interface Props {
  form: CampaignForm;
  options: FormOptions;
  /** Departments already in the campaign (an archived one may stay but cannot be added again). */
  keptDepartments: CampaignDepartment[];
  locked: boolean;
  onChange: (patch: Partial<CampaignForm>) => void;
}

/** Step 2 "Khóa & đối tượng": courses (domain × level), the completion date and the departments with who each would cover. */
export function ScopeStep({ form, options, keptDepartments, locked, onChange }: Props) {
  const rows = useMemo(() => courseGrid(options.courses), [options.courses]);
  const selected = new Set(form.courseCodes);
  const toggle = (code: string) => onChange({
    courseCodes: selected.has(code) ? form.courseCodes.filter((c) => c !== code) : [...form.courseCodes, code],
  });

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
  const preview = useEligibilityPreview({ courseCodes: form.courseCodes, completedFrom: form.completedFrom || null, departmentIds: allIds });
  const chosen = useEligibilityPreview({ courseCodes: form.courseCodes, completedFrom: form.completedFrom || null, departmentIds: form.departmentIds });
  const counts = new Map((preview.data?.departments ?? []).map((d) => [d.departmentId, d]));
  const noCourse = form.courseCodes.length === 0;

  const toggleDepartment = (id: string) => onChange({
    departmentIds: form.departmentIds.includes(id) ? form.departmentIds.filter((d) => d !== id) : [...form.departmentIds, id],
  });

  return (
    <div className="pas-scope" style={{ display: 'grid', gap: 18 }}>
      <section className="pas-card" aria-labelledby="pas-courses-title">
        <div className="pas-card__head">
          <h2 id="pas-courses-title">Khóa học đã học</h2>
          <span className="pas-muted">{form.courseCodes.length} khóa đã chọn</span>
        </div>
        <p className="pas-muted" style={{ margin: 0, fontSize: 13 }}>
          Người đủ điều kiện là người đã học xong ít nhất một khóa đã chọn. Khóa chưa mua thì chưa ai học xong nên không chọn được.
        </p>
        {locked && <p className="pas-lock"><Lock size={15} aria-hidden="true" />Đợt đã mở: không đổi khóa học và ngày hoàn thành.</p>}
        <div className="pas-courses" role="group" aria-label="Chọn khóa học">
          <div className="pas-courses__head">
            <span>Lĩnh vực</span>
            {LEVELS.map((level) => (
              <span key={level.value}>
                {locked ? level.label : (
                  <button type="button" onClick={() => onChange({ courseCodes: toggleLevel(form.courseCodes, rows, level.value) })}>
                    Cả mức {level.label}
                  </button>
                )}
              </span>
            ))}
          </div>
          {rows.map((row) => (
            <div key={row.categoryId} className="pas-courses__row">
              <span className="pas-courses__domain">{row.domainNumber}. {row.domainName}</span>
              {row.cells.map((cell, index) => cell ? (
                <button
                  key={cell.code}
                  type="button"
                  className="pas-course"
                  aria-pressed={selected.has(cell.code)}
                  disabled={locked || (!cell.owned && !selected.has(cell.code))}
                  onClick={() => toggle(cell.code)}
                  title={cell.owned ? cell.title : 'Doanh nghiệp chưa mua khóa này'}
                >
                  {cell.title}
                  <small>{LEVELS[index]!.label}{cell.owned ? '' : ' · Chưa mua'}</small>
                </button>
              ) : <span key={index} className="pas-course pas-course--none" aria-hidden="true" />)}
            </div>
          ))}
        </div>
        <div className="pas-field" style={{ maxWidth: 320 }}>
          <label htmlFor="pas-completed-from">Chỉ tính người học xong từ ngày (tùy chọn)</label>
          <input
            id="pas-completed-from"
            className="pas-input"
            type="date"
            value={form.completedFrom ?? ''}
            max={form.startDate}
            disabled={locked}
            onChange={(e) => onChange({ completedFrom: e.target.value || null })}
          />
          <small>Để trống: tính mọi lần học xong, kể cả trước khi có đợt.</small>
        </div>
      </section>

      <section className="pas-card" aria-labelledby="pas-depts-title">
        <div className="pas-card__head">
          <h2 id="pas-depts-title">Bộ phận tham gia</h2>
          <span className="pas-muted">{form.departmentIds.length} bộ phận</span>
        </div>
        <p className="pas-muted" style={{ margin: 0, fontSize: 13 }}>
          Mỗi bộ phận có một nhiệm vụ cho trưởng phòng. Trưởng phòng không tự đánh giá mình: họ thuộc nhiệm vụ “Các trưởng phòng” do bạn làm.
        </p>
        {departments.length === 0 ? <p className="pas-muted">Doanh nghiệp chưa có bộ phận nào.</p> : (
          <ul className="pas-depts">
            {departments.map((d) => {
              const count = counts.get(d.id);
              const checked = form.departmentIds.includes(d.id);
              return (
                <li key={d.id} className="pas-dept">
                  <input
                    id={`pas-dept-${d.id}`}
                    type="checkbox"
                    checked={checked}
                    disabled={d.archived && !checked}
                    onChange={() => toggleDepartment(d.id)}
                  />
                  <label htmlFor={`pas-dept-${d.id}`} className="pas-dept__name">
                    {d.name}{d.archived ? ' (đã lưu trữ)' : ''}
                    {d.hasActiveHead
                      ? <small>Trưởng phòng: {d.headName}</small>
                      : <small className="is-warn">Chưa có trưởng phòng — nhiệm vụ sẽ vào “Cần xử lý” của bạn</small>}
                  </label>
                  <span className="pas-dept__count" aria-live="polite">
                    {noCourse ? <span>Chọn khóa để đếm</span> : count ? (
                      <>
                        <strong>{count.eligibleCount}</strong>
                        <span>người đủ điều kiện</span>
                        {count.notCompletedCount > 0 && <span>{count.notCompletedCount} chưa học xong</span>}
                      </>
                    ) : <span>Đang đếm…</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {!noCourse && form.departmentIds.length > 0 && chosen.data && (
          <p className="pas-total" aria-live="polite">
            <strong>{chosen.data.totalEligible}</strong>
            <span>người sẽ được đánh giá</span>
            <span className="pas-muted">
              trong đó {chosen.data.managersEligibleCount} trưởng phòng ở nhiệm vụ “Các trưởng phòng”
              {chosen.data.managersNotCompletedCount > 0 ? ` (${chosen.data.managersNotCompletedCount} trưởng phòng chưa học xong)` : ''}
            </span>
          </p>
        )}
      </section>
    </div>
  );
}
