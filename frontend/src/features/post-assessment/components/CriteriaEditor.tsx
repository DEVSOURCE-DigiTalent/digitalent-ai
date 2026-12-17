import { useState } from 'react';
import { toast } from 'sonner';
import { Archive, Check, ChevronDown } from 'lucide-react';
import type { CampaignCriterion, CriterionInput, DomainOption, FormOptions } from '@/services/post-assessment.service';
import { domainColors, domainIcon, domainShort } from '@/features/pulse-employee/components/domain-identity';
import {
  emptyRubric,
  hasRubricText,
  LEVELS,
  levelLabel,
  LIMITS,
  orderCriteria,
  rubricForEditing,
  shortCompetencyCode,
} from '../lib/post-assessment';

/** The group of the criteria whose competency has left the framework: not a domain. */
const RETIRED = 'retired';

interface Props {
  criteria: CriterionInput[];
  options: FormOptions;
  /** Domains of the chosen courses with their highest level (shown first; a ticked criterion takes that level). */
  courseLevels: Map<string, number>;
  locked: boolean;
  /** The campaign's criteria as saved: names the ones whose competency has left the framework since. */
  saved?: CampaignCriterion[];
  onChange: (criteria: CriterionInput[]) => void;
  onGoToCourses: () => void;
}

/**
 * Criteria = competencies of the framework ticked in a list: the domains of the chosen courses first, the others folded.
 * A ticked one gets the level of the course it comes from (changeable) and an optional scale ("Thang chấm"), folded too.
 * Nothing to type to have a criterion.
 */
export function CriteriaEditor({ criteria, options, courseLevels, locked, saved, onChange, onGoToCourses }: Props) {
  const [openRubric, setOpenRubric] = useState<string | null>(null);
  const byId = new Map(criteria.map((c) => [c.competencyId, c]));
  const room = LIMITS.criteria - criteria.length;
  const domains = [...options.domains].sort((a, b) => a.number - b.number);
  const courseDomains = domains.filter((d) => courseLevels.has(d.categoryId));
  const otherDomains = domains.filter((d) => !courseLevels.has(d.categoryId));
  const shown = locked ? domains.filter((d) => d.competencies.some((c) => byId.has(c.id))) : courseDomains;
  const others = locked ? [] : otherDomains;
  const otherPicked = others.reduce((n, d) => n + d.competencies.filter((c) => byId.has(c.id)).length, 0);

  const known = new Set(domains.flatMap((d) => d.competencies.map((c) => c.id)));
  const retired = criteria.filter((c) => !known.has(c.competencyId));
  const retiredDomain: DomainOption = {
    categoryId: RETIRED,
    number: 0,
    name: 'Không còn trong Khung năng lực số',
    competencies: retired.map((c) => {
      const was = saved?.find((s) => s.competencyId === c.competencyId);
      return { id: c.competencyId, code: was?.competencyCode ?? '', name: was?.competencyName || 'Năng lực đã bỏ' };
    }),
  };

  const commit = (next: CriterionInput[], removed: CriterionInput[] = []) => {
    const previous = criteria;
    onChange(orderCriteria(next, options.domains));
    // a scale written by hand is not lost by a wrong click
    if (removed.some((c) => hasRubricText(c.rubric))) {
      toast('Đã bỏ tiêu chí có thang chấm.', { action: { label: 'Hoàn tác', onClick: () => onChange(previous) } });
    }
  };

  const levelFor = (domain: DomainOption) => courseLevels.get(domain.categoryId) ?? 1;
  const toggle = (domain: DomainOption, competencyId: string) => {
    const current = byId.get(competencyId);
    if (current) {
      commit(criteria.filter((c) => c.competencyId !== competencyId), [current]);
      if (openRubric === competencyId) setOpenRubric(null);
    } else if (room > 0) {
      commit([...criteria, { competencyId, targetLevel: levelFor(domain), rubric: emptyRubric() }]);
    }
  };
  const toggleDomain = (domain: DomainOption, all: boolean) => {
    const ids = domain.competencies.map((c) => c.id);
    if (all) {
      commit(criteria.filter((c) => !ids.includes(c.competencyId)), criteria.filter((c) => ids.includes(c.competencyId)));
    } else {
      const added = ids.filter((id) => !byId.has(id)).slice(0, room)
        .map((competencyId) => ({ competencyId, targetLevel: levelFor(domain), rubric: emptyRubric() }));
      commit([...criteria, ...added]);
    }
  };
  const update = (competencyId: string, patch: Partial<CriterionInput>) =>
    onChange(criteria.map((c) => (c.competencyId === competencyId ? { ...c, ...patch } : c)));

  const group = (domain: DomainOption) => (
    <DomainGroup
      key={domain.categoryId}
      domain={domain}
      courseLevel={courseLevels.get(domain.categoryId)}
      byId={byId}
      locked={locked}
      full={room <= 0}
      openRubric={openRubric}
      onToggle={(id) => toggle(domain, id)}
      onToggleAll={(all) => toggleDomain(domain, all)}
      onLevel={(id, targetLevel) => update(id, { targetLevel })}
      onRubric={(id, rubric) => update(id, { rubric })}
      onOpenRubric={(id) => setOpenRubric((current) => (current === id ? null : id))}
    />
  );

  return (
    <div className="pas-criteria">
      {!locked && (
        <p className="pas-hint">
          {courseDomains.length > 0
            ? 'Tích năng lực muốn đánh giá. Mức cần đạt lấy theo khóa đã chọn.'
            : <>Chưa chọn khóa học nên chưa có gợi ý. <button type="button" className="pas-linkbtn" onClick={onGoToCourses}>Chọn khóa học</button></>}
        </p>
      )}
      {locked && criteria.length === 0 && <p className="pas-muted" style={{ margin: 0 }}>Đợt chưa có tiêu chí.</p>}

      {retired.length > 0 && (
        <div className="pas-cretired">
          {!locked && <p className="pas-inline-error">Bỏ các tiêu chí này để mở được đợt.</p>}
          {group(retiredDomain)}
        </div>
      )}

      {shown.map(group)}

      {others.length > 0 && (
        <details className="pas-cother" open={courseDomains.length === 0 || otherPicked > 0 || undefined}>
          <summary>
            <ChevronDown size={16} aria-hidden="true" />
            {courseDomains.length > 0 ? 'Năng lực ngoài khóa đã chọn' : 'Mọi năng lực'}
            {otherPicked > 0 && <span className="pas-count-chip">{otherPicked} đã tích</span>}
          </summary>
          <div className="pas-cother__body">{others.map(group)}</div>
        </details>
      )}
    </div>
  );
}

function DomainGroup({ domain, courseLevel, byId, locked, full, openRubric, onToggle, onToggleAll, onLevel, onRubric, onOpenRubric }: {
  domain: DomainOption;
  courseLevel?: number;
  byId: Map<string, CriterionInput>;
  locked: boolean;
  full: boolean;
  openRubric: string | null;
  onToggle: (competencyId: string) => void;
  onToggleAll: (all: boolean) => void;
  onLevel: (competencyId: string, level: number) => void;
  onRubric: (competencyId: string, rubric: CriterionInput['rubric']) => void;
  onOpenRubric: (competencyId: string) => void;
}) {
  const retired = domain.categoryId === RETIRED; // no domain any more: neither an icon nor colours of one
  const Icon = retired ? Archive : domainIcon(domain.number);
  const [from, to] = retired ? ['#8a97a6', '#66748a'] : domainColors(domain.number);
  const competencies = locked ? domain.competencies.filter((c) => byId.has(c.id)) : domain.competencies;
  const picked = domain.competencies.filter((c) => byId.has(c.id)).length;
  const all = picked === domain.competencies.length;
  const titleId = `pas-cg-${domain.categoryId}`;

  return (
    <div className="pas-cgroup">
      <div className="pas-cgroup__head">
        <span className="pas-pick__icon" style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }} aria-hidden="true">
          <Icon size={15} strokeWidth={2.2} />
        </span>
        <h3 id={titleId} title={retired ? undefined : `${domain.number}. ${domain.name}`}>{domainShort(domain.number, domain.name)}</h3>
        {courseLevel && <span className="pas-cgroup__course">Khóa {levelLabel(courseLevel)}</span>}
        {!locked && (
          <button type="button" className="pas-linkbtn" onClick={() => onToggleAll(all)} disabled={!all && full}>
            {all ? 'Bỏ cả' : 'Chọn cả'}
          </button>
        )}
      </div>
      <ul className="pas-crows" aria-labelledby={titleId}>
        {competencies.map((c) => {
          const criterion = byId.get(c.id);
          const on = Boolean(criterion);
          const rubricOpen = on && openRubric === c.id;
          const panelId = `pas-rubric-${c.id}`;
          return (
            <li key={c.id} className={`pas-crow${on ? ' is-on' : ''}`}>
              <label className="pas-crow__pick">
                <input type="checkbox" className="sr-only" checked={on} disabled={locked || (!on && full)} onChange={() => onToggle(c.id)} />
                <span className="pas-box" aria-hidden="true">{on && <Check size={12} strokeWidth={3} />}</span>
                <span className="pas-crow__code">{shortCompetencyCode(c.code)}</span>
                <span className="pas-crow__name">{c.name}</span>
              </label>
              {criterion && (
                <div className="pas-crow__tools">
                  <div className="pas-seg pas-seg--sm" role="group" aria-label={`Mức cần đạt · ${c.name}`}>
                    {LEVELS.map((level) => (
                      <button key={level.value} type="button" aria-pressed={criterion.targetLevel === level.value} disabled={locked} onClick={() => onLevel(c.id, level.value)}>
                        {level.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={`pas-crow__rubric${hasRubricText(criterion.rubric) ? ' has-text' : ''}`}
                    aria-expanded={rubricOpen}
                    aria-controls={panelId}
                    aria-label={`Thang chấm · ${c.name}`}
                    onClick={() => onOpenRubric(c.id)}
                  >
                    Thang chấm<ChevronDown size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
              {criterion && rubricOpen && (
                <RubricPanel id={panelId} name={c.name} criterion={criterion} locked={locked} onChange={(rubric) => onRubric(c.id, rubric)} />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** What each level looks like in the company's work, and a note for the graders — all optional. */
function RubricPanel({ id, name, criterion, locked, onChange }: {
  id: string; name: string; criterion: CriterionInput; locked: boolean; onChange: (rubric: CriterionInput['rubric']) => void;
}) {
  const rubric = rubricForEditing(criterion.rubric);
  const setLevel = (level: number, description: string) =>
    onChange({ ...rubric, levels: rubric.levels.map((l) => (l.level === level ? { ...l, description } : l)) });

  return (
    <div className="pas-crow__panel" id={id} role="group" aria-label={`Thang chấm · ${name}`}>
      <div className="pas-rubric">
        {rubric.levels.map((level) => (
          <div key={level.level} className={`pas-field${level.level === criterion.targetLevel ? ' is-target' : ''}`}>
            <label htmlFor={`${id}-${level.level}`}>{levelLabel(level.level)}{level.level === criterion.targetLevel ? ' · cần đạt' : ''}</label>
            <textarea
              id={`${id}-${level.level}`}
              className="pas-textarea"
              maxLength={LIMITS.rubricText}
              disabled={locked}
              placeholder="Làm được gì trong công việc"
              value={level.description}
              onChange={(e) => setLevel(level.level, e.target.value)}
            />
          </div>
        ))}
      </div>
      <div className="pas-field">
        <label htmlFor={`${id}-guide`}>Ghi chú cho người chấm</label>
        <textarea
          id={`${id}-guide`}
          className="pas-textarea pas-textarea--short"
          maxLength={LIMITS.rubricText}
          disabled={locked}
          value={rubric.guidance ?? ''}
          onChange={(e) => onChange({ ...rubric, guidance: e.target.value })}
        />
      </div>
    </div>
  );
}
