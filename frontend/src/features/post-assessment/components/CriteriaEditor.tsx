import { Plus, Trash2 } from 'lucide-react';
import type { CriterionInput, FormOptions } from '@/services/post-assessment.service';
import { emptyRubric, LEVELS, LIMITS, rubricForEditing } from '../lib/post-assessment';

interface Props {
  criteria: CriterionInput[];
  options: FormOptions;
  /** Domains of the chosen courses, listed first with their highest level. */
  courseLevels: Map<string, number>;
  locked: boolean;
  onChange: (criteria: CriterionInput[]) => void;
}

/**
 * Criteria = a competency of the framework + the level to reach + what each level looks like in the company's work.
 * The company writes the rubric (what the task asks and how it is graded is the company's call).
 */
export function CriteriaEditor({ criteria, options, courseLevels, locked, onChange }: Props) {
  const domainOf = new Map(options.domains.flatMap((d) => d.competencies.map((c) => [c.id, d.categoryId] as const)));
  const domains = [...options.domains].sort((a, b) =>
    Number(courseLevels.has(b.categoryId)) - Number(courseLevels.has(a.categoryId)) || a.number - b.number);
  const used = new Set(criteria.map((c) => c.competencyId));

  const update = (index: number, patch: Partial<CriterionInput>) =>
    onChange(criteria.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  const pick = (index: number, competencyId: string) => {
    const level = courseLevels.get(domainOf.get(competencyId) ?? '');
    update(index, { competencyId, ...(level ? { targetLevel: level } : {}) });
  };

  const add = () => onChange([...criteria, { competencyId: '', targetLevel: 1, rubric: emptyRubric() }]);

  return (
    <div className="pas-criteria">
      {criteria.length === 0 && <p className="pas-muted" style={{ margin: 0 }}>Chưa có tiêu chí. Cần ít nhất một tiêu chí để mở đợt.</p>}
      {criteria.map((criterion, index) => {
        const rubric = rubricForEditing(criterion.rubric);
        const selectId = `pas-crit-${index}`;
        return (
          <fieldset key={index} className="pas-criterion" disabled={locked} style={{ margin: 0 }}>
            <legend className="sr-only">Tiêu chí {index + 1}</legend>
            <div className="pas-criterion__head">
              <div className="pas-field">
                <label htmlFor={selectId}>Tiêu chí {index + 1} · Năng lực</label>
                <select id={selectId} className="pas-select" value={criterion.competencyId} onChange={(e) => pick(index, e.target.value)}>
                  <option value="">Chọn năng lực…</option>
                  {domains.map((domain) => (
                    <optgroup key={domain.categoryId} label={`${domain.number}. ${domain.name}${courseLevels.has(domain.categoryId) ? ' · khóa đã chọn' : ''}`}>
                      {domain.competencies.map((c) => (
                        <option key={c.id} value={c.id} disabled={used.has(c.id) && c.id !== criterion.competencyId}>
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div className="pas-field">
                <span className="pas-label" id={`${selectId}-level`}>Mức cần đạt</span>
                <div className="pas-seg" role="group" aria-labelledby={`${selectId}-level`}>
                  {LEVELS.map((level) => (
                    <button key={level.value} type="button" aria-pressed={criterion.targetLevel === level.value} onClick={() => update(index, { targetLevel: level.value })}>
                      {level.label}
                    </button>
                  ))}
                </div>
              </div>
              {!locked && (
                <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" onClick={() => onChange(criteria.filter((_, i) => i !== index))} aria-label={`Xóa tiêu chí ${index + 1}`}>
                  <Trash2 size={14} aria-hidden="true" />Xóa
                </button>
              )}
            </div>
            <div className="pas-rubric">
              {rubric.levels.map((level) => (
                <div key={level.level} className={`pas-field${level.level === criterion.targetLevel ? ' is-target' : ''}`}>
                  <label htmlFor={`${selectId}-r${level.level}`}>
                    {LEVELS[level.level - 1]!.label}{level.level === criterion.targetLevel ? ' · mức cần đạt' : ''}
                  </label>
                  <textarea
                    id={`${selectId}-r${level.level}`}
                    className="pas-textarea"
                    maxLength={LIMITS.rubricText}
                    placeholder="Làm được gì trong công việc ở mức này (tùy chọn)"
                    value={level.description}
                    onChange={(e) => update(index, {
                      rubric: { ...rubric, levels: rubric.levels.map((l) => (l.level === level.level ? { ...l, description: e.target.value } : l)) },
                    })}
                  />
                </div>
              ))}
            </div>
            <div className="pas-field">
              <label htmlFor={`${selectId}-guide`}>Hướng dẫn chấm (tùy chọn)</label>
              <textarea
                id={`${selectId}-guide`}
                className="pas-textarea"
                style={{ minHeight: 60 }}
                maxLength={LIMITS.rubricText}
                value={rubric.guidance ?? ''}
                onChange={(e) => update(index, { rubric: { ...rubric, guidance: e.target.value } })}
              />
            </div>
          </fieldset>
        );
      })}
      {!locked && criteria.length < LIMITS.criteria && (
        <button type="button" className="pas-btn pas-btn--ghost" style={{ justifySelf: 'start' }} onClick={add}>
          <Plus size={15} aria-hidden="true" />Thêm tiêu chí
        </button>
      )}
    </div>
  );
}
