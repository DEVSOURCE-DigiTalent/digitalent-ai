import { Plus, Sparkles, Trash2 } from 'lucide-react';
import type { CriterionInput, FormOptions } from '@/services/post-assessment.service';
import { emptyRubric, LEVELS, levelLabel, LIMITS, rubricForEditing, suggestCriteria } from '../lib/post-assessment';

interface Props {
  criteria: CriterionInput[];
  options: FormOptions;
  /** Domains of the chosen courses with their highest level (suggestions and default levels come from it). */
  courseLevels: Map<string, number>;
  locked: boolean;
  onChange: (criteria: CriterionInput[]) => void;
}

const SUGGESTIONS_SHOWN = 8;

/**
 * Criteria = a competency of the framework + the level to reach + what that level looks like in the company's work.
 * The competencies the chosen courses teach are offered as one-click suggestions; the company writes the rubric. Only the
 * target level's description is open, the other levels and the grading note fold away.
 */
export function CriteriaEditor({ criteria, options, courseLevels, locked, onChange }: Props) {
  const domainOf = new Map(options.domains.flatMap((d) => d.competencies.map((c) => [c.id, d.categoryId] as const)));
  const domains = [...options.domains].sort((a, b) =>
    Number(courseLevels.has(b.categoryId)) - Number(courseLevels.has(a.categoryId)) || a.number - b.number);
  const used = criteria.map((c) => c.competencyId);
  const suggestions = locked ? [] : suggestCriteria(options.domains, courseLevels, used);
  const room = LIMITS.criteria - criteria.length;

  const update = (index: number, patch: Partial<CriterionInput>) =>
    onChange(criteria.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  const pick = (index: number, competencyId: string) => {
    const level = courseLevels.get(domainOf.get(competencyId) ?? '');
    update(index, { competencyId, ...(level ? { targetLevel: level } : {}) });
  };

  const add = (items: { competencyId: string; targetLevel: number }[]) =>
    onChange([...criteria, ...items.slice(0, room).map((i) => ({ ...i, rubric: emptyRubric() }))]);

  return (
    <div className="pas-criteria">
      {!locked && (
        courseLevels.size === 0 ? (
          <p className="pas-muted" style={{ margin: 0, fontSize: 13 }}>Chọn khóa học ở bước 2 để có gợi ý tiêu chí theo năng lực khóa dạy.</p>
        ) : suggestions.length > 0 && room > 0 && (
          <section className="pas-suggest" aria-labelledby="pas-suggest-title">
            <div className="pas-suggest__head">
              <h3 id="pas-suggest-title"><Sparkles size={15} aria-hidden="true" />Năng lực các khóa đã chọn</h3>
              {suggestions.length > 1 && (
                <button type="button" className="pas-textbtn" onClick={() => add(suggestions)}>
                  Thêm cả {Math.min(suggestions.length, room)}
                </button>
              )}
            </div>
            <ul>
              {suggestions.slice(0, SUGGESTIONS_SHOWN).map((s) => (
                <li key={s.competencyId}>
                  <button type="button" className="pas-suggest__chip" onClick={() => add([s])} title={`Thêm tiêu chí: ${s.name} · cần đạt ${levelLabel(s.targetLevel)}`}>
                    <Plus size={13} aria-hidden="true" />
                    <span>{s.name}</span>
                    <small>{levelLabel(s.targetLevel)}</small>
                  </button>
                </li>
              ))}
              {suggestions.length > SUGGESTIONS_SHOWN && <li className="pas-muted" style={{ alignSelf: 'center', fontSize: 12.5 }}>+{suggestions.length - SUGGESTIONS_SHOWN} năng lực khác</li>}
            </ul>
          </section>
        )
      )}

      {criteria.length === 0 && <p className="pas-muted" style={{ margin: 0 }}>Chưa có tiêu chí. Cần ít nhất một tiêu chí để mở đợt.</p>}

      {criteria.map((criterion, index) => {
        const rubric = rubricForEditing(criterion.rubric);
        const selectId = `pas-crit-${index}`;
        const target = rubric.levels.find((l) => l.level === criterion.targetLevel)!;
        const others = rubric.levels.filter((l) => l.level !== criterion.targetLevel);
        const hasMore = others.some((l) => l.description.trim()) || Boolean(rubric.guidance?.trim());
        const setLevelText = (level: number, description: string) => update(index, {
          rubric: { ...rubric, levels: rubric.levels.map((l) => (l.level === level ? { ...l, description } : l)) },
        });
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
                        <option key={c.id} value={c.id} disabled={used.includes(c.id) && c.id !== criterion.competencyId}>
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

            <div className="pas-field">
              <label htmlFor={`${selectId}-r${target.level}`}>Ở mức {levelLabel(target.level)}, nhân viên làm được gì trong công việc? (tùy chọn)</label>
              <textarea
                id={`${selectId}-r${target.level}`}
                className="pas-textarea"
                style={{ minHeight: 64 }}
                maxLength={LIMITS.rubricText}
                placeholder="Ví dụ: tự lọc được danh sách khách hàng theo nhu cầu và ghi lại nguồn dữ liệu."
                value={target.description}
                onChange={(e) => setLevelText(target.level, e.target.value)}
              />
            </div>

            <details className="pas-more" open={hasMore || undefined}>
              <summary>Mô tả các mức khác và hướng dẫn chấm</summary>
              <div className="pas-rubric">
                {others.map((level) => (
                  <div key={level.level} className="pas-field">
                    <label htmlFor={`${selectId}-r${level.level}`}>{levelLabel(level.level)}</label>
                    <textarea
                      id={`${selectId}-r${level.level}`}
                      className="pas-textarea"
                      maxLength={LIMITS.rubricText}
                      placeholder="Làm được gì ở mức này (tùy chọn)"
                      value={level.description}
                      onChange={(e) => setLevelText(level.level, e.target.value)}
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
            </details>
          </fieldset>
        );
      })}
      {!locked && room > 0 && (
        <button type="button" className="pas-btn pas-btn--ghost" style={{ justifySelf: 'start' }} onClick={() => add([{ competencyId: '', targetLevel: 1 }])}>
          <Plus size={15} aria-hidden="true" />Thêm tiêu chí khác
        </button>
      )}
    </div>
  );
}
