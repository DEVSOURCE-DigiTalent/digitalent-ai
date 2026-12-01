import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { CircularCompetency, CircularContent, CircularDomain, CircularLevel, CircularProblem } from '@/services/platform-circulars.service';
import { COURSE_LEVELS, COURSE_LEVEL_NAMES, MAX_BAC, competencyNotes, levelBacs, mappedBacs, newCompetency, newLevel } from '@/lib/circulars';

/** Where the editor is: a domain (competency null) or one of its competencies, by position. */
export interface FrameworkSelection {
  domain: number;
  competency: number | null;
}

type Change = (update: (content: CircularContent) => CircularContent) => void;

const gapsOf = (problems: CircularProblem[], match: (p: CircularProblem) => boolean) =>
  problems.filter((p) => p.severity !== 'WARNING' && match(p)).length;

/**
 * "Khung năng lực" of a circular: the domains and their component competencies on the left, the selected one on the
 * right. A competency has one card per bậc (the circular's level): the context sentence and the requirements, one per
 * line — what the AI checks a module against. The bậc the course levels cover are marked; each needs requirements.
 */
export function FrameworkEditor({
  content,
  problems,
  readOnly,
  selection,
  onSelect,
  onChange,
}: {
  content: CircularContent;
  problems: CircularProblem[];
  readOnly: boolean;
  selection: FrameworkSelection | null;
  onSelect: (selection: FrameworkSelection | null) => void;
  onChange: Change;
}) {
  const domain = selection ? content.domains[selection.domain] : undefined;
  const competency = domain && selection?.competency != null ? domain.competencies[selection.competency] : undefined;
  const pane = useRef<HTMLElement>(null);
  // Picked low in a long tree: bring the form's top back into view.
  useEffect(() => {
    const el = pane.current;
    if (!el || !selection || el.getBoundingClientRect().top >= 64) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' });
  }, [selection?.domain, selection?.competency]); // eslint-disable-line react-hooks/exhaustive-deps

  const addDomain = () => {
    const used = content.domains.map((d) => d.number);
    const number = used.length ? Math.max(...used) + 1 : 1;
    onChange((c) => ({ ...c, domains: [...c.domains, { number, name: '', overview: null, description: null, competencies: [] }] }));
    onSelect({ domain: content.domains.length, competency: null });
  };

  const addCompetency = (index: number) => {
    const target = content.domains[index];
    const next = newCompetency(content, target.number);
    onChange((c) => ({ ...c, domains: c.domains.map((d, i) => (i === index ? { ...d, competencies: [...d.competencies, next] } : d)) }));
    onSelect({ domain: index, competency: target.competencies.length });
  };

  return (
    <div className="pa-ci-framework">
      <nav className="pa-ci-tree" aria-label="Miền và năng lực">
        {content.domains.length === 0 && <p className="pa-ci-tree-empty">Chưa có miền năng lực nào.</p>}
        {content.domains.map((d, di) => {
          const domainGaps = gapsOf(problems, (p) => p.domain === d.number);
          return (
            <div key={di} className="pa-ci-tree-domain">
              <button type="button" className={`pa-ci-tree-row is-domain${selection?.domain === di && selection.competency == null ? ' is-on' : ''}`}
                aria-current={selection?.domain === di && selection.competency == null ? 'true' : undefined}
                onClick={() => onSelect({ domain: di, competency: null })}>
                <span className="pa-ci-tree-code">Miền {d.number}</span>
                <span className="pa-ci-tree-name">{d.name || 'Chưa đặt tên'}</span>
                {domainGaps > 0 && <span className="pa-ci-dot" title={`${domainGaps} chỗ cần sửa`} aria-label={`${domainGaps} chỗ cần sửa`} />}
              </button>
              {d.competencies.map((c, ci) => {
                const gaps = gapsOf(problems, (p) => p.competency === c.code.trim());
                const on = selection?.domain === di && selection.competency === ci;
                return (
                  <button key={ci} type="button" className={`pa-ci-tree-row${on ? ' is-on' : ''}`} aria-current={on ? 'true' : undefined}
                    onClick={() => onSelect({ domain: di, competency: ci })}>
                    <span className="pa-ci-tree-code">{c.code || '?'}</span>
                    <span className="pa-ci-tree-name">{c.name || 'Chưa đặt tên'}</span>
                    {gaps > 0 && <span className="pa-ci-dot" title={`${gaps} chỗ cần sửa`} aria-label={`${gaps} chỗ cần sửa`} />}
                  </button>
                );
              })}
              {!readOnly && (
                <button type="button" className="pa-ci-tree-add" onClick={() => addCompetency(di)}>
                  <Plus size={14} aria-hidden="true" /> Năng lực {newCompetency(content, d.number).code}
                </button>
              )}
            </div>
          );
        })}
        {!readOnly && (
          <button type="button" className="btn btn-outline btn-small pa-ci-tree-new" onClick={addDomain} disabled={content.domains.length >= 12}>
            <Plus size={15} aria-hidden="true" /> Thêm miền
          </button>
        )}
      </nav>

      <section ref={pane} className="pa-ci-pane" aria-label="Chi tiết">
        {competency && selection?.competency != null ? (
          <CompetencyForm
            key={`${selection.domain}-${selection.competency}`}
            content={content}
            domain={domain!}
            competency={competency}
            problems={problems.filter((p) => p.competency === competency.code.trim())}
            readOnly={readOnly}
            onChange={(update) => onChange((c) => ({
              ...c,
              domains: c.domains.map((d, i) => (i !== selection.domain ? d : {
                ...d,
                competencies: d.competencies.map((x, j) => (j === selection.competency ? update(x) : x)),
              })),
            }))}
            onRemove={() => {
              onChange((c) => ({
                ...c,
                domains: c.domains.map((d, i) => (i !== selection.domain ? d : { ...d, competencies: d.competencies.filter((_, j) => j !== selection.competency) })),
              }));
              onSelect({ domain: selection.domain, competency: null });
            }}
          />
        ) : domain && selection ? (
          <DomainForm
            key={selection.domain}
            domain={domain}
            taken={content.domains.filter((_, i) => i !== selection.domain).map((d) => d.number)}
            problems={problems.filter((p) => p.domain === domain.number && !p.competency)}
            readOnly={readOnly}
            onChange={(update) => onChange((c) => ({ ...c, domains: c.domains.map((d, i) => (i === selection.domain ? update(d) : d)) }))}
            onRemove={() => {
              onChange((c) => ({ ...c, domains: c.domains.filter((_, i) => i !== selection.domain) }));
              onSelect(null);
            }}
          />
        ) : (
          <div className="pa-ci-pane-empty">
            <p>Chọn một miền hoặc một năng lực bên trái để xem và sửa.</p>
            <p className="pa-ci-muted">Mô-đun thứ 2 của khóa M3-I dạy năng lực 3.2. AI chỉ đọc yêu cầu ở các bậc của mức khóa học.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function ProblemList({ problems }: { problems: CircularProblem[] }) {
  const notes = competencyNotes(problems);
  if (notes.length === 0) return null;
  return (
    <ul className="pa-ci-inline-problems">
      {notes.map((p, i) => <li key={i} data-severity={p.severity}>{p.message}</li>)}
    </ul>
  );
}

function DomainForm({
  domain,
  taken,
  problems,
  readOnly,
  onChange,
  onRemove,
}: {
  domain: CircularDomain;
  taken: number[];
  problems: CircularProblem[];
  readOnly: boolean;
  onChange: (update: (domain: CircularDomain) => CircularDomain) => void;
  onRemove: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  // Renumbering a domain renumbers its competencies too (their code starts with the domain number).
  const renumber = (value: string) => {
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1 || number > 12) return;
    onChange((d) => ({
      ...d,
      number,
      competencies: d.competencies.map((c) => ({ ...c, code: c.code.replace(/^\d{1,2}(?=\.)/, String(number)) })),
    }));
  };
  return (
    <fieldset className="pa-ci-form" disabled={readOnly}>
      <header className="pa-ci-form-head">
        <h3>Miền {domain.number}</h3>
        {!readOnly && (
          confirming ? (
            <span className="pa-ci-inline-confirm">
              Xóa miền và {domain.competencies.length} năng lực?
              <button type="button" className="btn btn-small pa-ci-danger" onClick={onRemove}>Xóa</button>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirming(false)}>Thôi</button>
            </span>
          ) : (
            <button type="button" className="pa-ci-icon pa-ci-icon--danger" onClick={() => (domain.competencies.length ? setConfirming(true) : onRemove())} aria-label="Xóa miền">
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )
        )}
      </header>
      <ProblemList problems={problems} />
      <div className="pa-ci-grid pa-ci-grid--narrow">
        <label className="pa-ci-field">
          <span>Số miền</span>
          <select value={domain.number} onChange={(e) => renumber(e.target.value)}>
            {Array.from({ length: 12 }, (_, i) => i + 1).filter((n) => n === domain.number || !taken.includes(n)).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="pa-ci-field">
          <span>Tên miền</span>
          <input value={domain.name} onChange={(e) => onChange((d) => ({ ...d, name: e.target.value }))} maxLength={200} placeholder="Khai thác dữ liệu và thông tin" />
        </label>
      </div>
      <label className="pa-ci-field">
        <span>Tổng quan</span>
        <textarea rows={3} value={domain.overview ?? ''} onChange={(e) => onChange((d) => ({ ...d, overview: e.target.value }))} maxLength={4000} />
      </label>
      <label className="pa-ci-field">
        <span>Mô tả</span>
        <textarea rows={4} value={domain.description ?? ''} onChange={(e) => onChange((d) => ({ ...d, description: e.target.value }))} maxLength={4000} />
      </label>
      <p className="pa-ci-muted">Khóa M{domain.number}-F, M{domain.number}-I, M{domain.number}-A được AI kiểm tra theo miền này.</p>
    </fieldset>
  );
}

function CompetencyForm({
  content,
  domain,
  competency,
  problems,
  readOnly,
  onChange,
  onRemove,
}: {
  content: CircularContent;
  domain: CircularDomain;
  competency: CircularCompetency;
  problems: CircularProblem[];
  readOnly: boolean;
  onChange: (update: (competency: CircularCompetency) => CircularCompetency) => void;
  onRemove: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [newBac, setNewBac] = useState('');
  const mapped = mappedBacs(content);
  const levels = [...competency.levels].sort((a, b) => a.bac - b.bac);
  const usedBacs = levels.map((l) => l.bac);
  const missingMapped = mapped.filter((b) => !usedBacs.includes(b));
  const freeBacs = Array.from({ length: MAX_BAC }, (_, i) => i + 1).filter((b) => !usedBacs.includes(b));
  const courseLevelOf = (bac: number) => COURSE_LEVELS.find((l) => levelBacs(content, l).includes(bac));

  const setLevel = (bac: number, update: (level: CircularLevel) => CircularLevel) =>
    onChange((c) => ({ ...c, levels: c.levels.map((l) => (l.bac === bac ? update(l) : l)) }));
  const addLevel = (bac: number) =>
    onChange((c) => ({ ...c, levels: [...c.levels, newLevel(content, bac)].sort((a, b) => a.bac - b.bac) }));

  return (
    <fieldset className="pa-ci-form" disabled={readOnly}>
      <header className="pa-ci-form-head">
        <h3>{competency.code} · {competency.name || 'Năng lực chưa đặt tên'}</h3>
        {!readOnly && (
          confirming ? (
            <span className="pa-ci-inline-confirm">
              Xóa năng lực {competency.code}?
              <button type="button" className="btn btn-small pa-ci-danger" onClick={onRemove}>Xóa</button>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirming(false)}>Thôi</button>
            </span>
          ) : (
            <button type="button" className="pa-ci-icon pa-ci-icon--danger" onClick={() => setConfirming(true)} aria-label={`Xóa năng lực ${competency.code}`}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )
        )}
      </header>
      <ProblemList problems={problems} />
      <div className="pa-ci-grid pa-ci-grid--narrow">
        <label className="pa-ci-field">
          <span>Mã</span>
          <input value={competency.code} onChange={(e) => onChange((c) => ({ ...c, code: e.target.value }))} maxLength={5} placeholder={`${domain.number}.1`} />
        </label>
        <label className="pa-ci-field">
          <span>Tên năng lực</span>
          <input value={competency.name} onChange={(e) => onChange((c) => ({ ...c, name: e.target.value }))} maxLength={200} />
        </label>
      </div>
      <label className="pa-ci-field">
        <span>Mô tả</span>
        <textarea rows={3} value={competency.description} onChange={(e) => onChange((c) => ({ ...c, description: e.target.value }))} maxLength={4000} />
      </label>

      <div className="pa-ci-levels" role="list" aria-label="Các bậc">
        {levels.map((level) => {
          const courseLevel = courseLevelOf(level.bac);
          const lines = level.outcomes.filter((o) => o.trim()).length;
          const lacking = Boolean(courseLevel) && lines === 0;
          return (
            <article key={level.bac} className={`pa-ci-level${courseLevel ? ' is-mapped' : ''}${lacking ? ' is-lacking' : ''}`} role="listitem">
              <header>
                <h4>Bậc {level.bac}</h4>
                {courseLevel
                  ? <span className="pa-ci-chip is-mapped">Khóa {COURSE_LEVEL_NAMES[courseLevel]}</span>
                  : <span className="pa-ci-chip">Tham chiếu, AI không đọc</span>}
                <span className="pa-ci-level-count">{lacking ? 'Cần ít nhất 1 yêu cầu' : `${lines} yêu cầu`}</span>
                {!readOnly && (
                  <button type="button" className="pa-ci-icon pa-ci-icon--danger" onClick={() => onChange((c) => ({ ...c, levels: c.levels.filter((l) => l.bac !== level.bac) }))}
                    aria-label={`Xóa bậc ${level.bac}`}>
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                )}
              </header>
              <div className="pa-ci-grid pa-ci-grid--level">
                <label className="pa-ci-field">
                  <span>Trình độ</span>
                  <input value={level.tier} onChange={(e) => setLevel(level.bac, (l) => ({ ...l, tier: e.target.value }))} maxLength={50} />
                </label>
                <label className="pa-ci-field">
                  <span>Câu dẫn</span>
                  <textarea className="pa-ci-oneline" rows={1} value={level.context} maxLength={500}
                    onChange={(e) => setLevel(level.bac, (l) => ({ ...l, context: e.target.value.replace(/\r?\n/g, ' ') }))}
                    placeholder="Người học có thể:" />
                </label>
              </div>
              <label className="pa-ci-field">
                <span>Yêu cầu cần đạt <small>(mỗi dòng một yêu cầu)</small></span>
                <textarea
                  rows={Math.min(10, Math.max(3, level.outcomes.length + 1))}
                  value={level.outcomes.join('\n')}
                  onChange={(e) => setLevel(level.bac, (l) => ({ ...l, outcomes: e.target.value.split(/\r?\n/) }))}
                />
              </label>
            </article>
          );
        })}
      </div>

      {!readOnly && (
        <div className="pa-ci-add-level">
          {missingMapped.map((bac) => (
            <button key={bac} type="button" className="btn btn-outline btn-small" onClick={() => addLevel(bac)}>
              <Plus size={14} aria-hidden="true" /> Bậc {bac} (khóa {COURSE_LEVEL_NAMES[courseLevelOf(bac)!]} cần)
            </button>
          ))}
          {freeBacs.length > 0 && (
            <span className="pa-ci-add-other">
              <select value={newBac} onChange={(e) => setNewBac(e.target.value)} aria-label="Bậc muốn thêm">
                <option value="">Thêm bậc khác…</option>
                {freeBacs.filter((b) => !missingMapped.includes(b)).map((b) => <option key={b} value={b}>Bậc {b}</option>)}
              </select>
              <button type="button" className="btn btn-ghost btn-small" disabled={!newBac} onClick={() => { addLevel(Number(newBac)); setNewBac(''); }}>Thêm</button>
            </span>
          )}
        </div>
      )}
    </fieldset>
  );
}

/** "Mức khóa học": which bậc of the circular each DigiTalent course level covers (Circular 02: 1–2, 3–4, 5–6). */
export function CourseLevelsEditor({ content, readOnly, onChange }: { content: CircularContent; readOnly: boolean; onChange: Change }) {
  const highest = Math.max(8, ...content.domains.flatMap((d) => d.competencies.flatMap((c) => c.levels.map((l) => l.bac))));
  const bacs = Array.from({ length: Math.min(highest, MAX_BAC) }, (_, i) => i + 1);
  const toggle = (level: number, bac: number) => onChange((c) => {
    const key = String(level);
    const current = c.systemLevels[key]?.bac ?? [];
    const next = current.includes(bac) ? current.filter((b) => b !== bac) : [...current, bac].sort((a, b) => a - b);
    return { ...c, systemLevels: { ...c.systemLevels, [key]: { name: COURSE_LEVEL_NAMES[level], bac: next } } };
  });
  return (
    <fieldset className="pa-ci-form" disabled={readOnly}>
      <p className="pa-ci-muted">
        Khóa Cơ bản (F), Trung cấp (I), Nâng cao (A) dạy những bậc nào của thông tư. AI chỉ gửi yêu cầu của các bậc đó khi gợi ý và kiểm tra mô-đun.
      </p>
      <table className="pa-ci-levels-table">
        <thead>
          <tr><th scope="col">Mức khóa học</th>{bacs.map((b) => <th key={b} scope="col">Bậc {b}</th>)}</tr>
        </thead>
        <tbody>
          {COURSE_LEVELS.map((level) => {
            const chosen = levelBacs(content, level);
            return (
              <tr key={level}>
                <th scope="row">{COURSE_LEVEL_NAMES[level]}</th>
                {bacs.map((b) => (
                  <td key={b}>
                    <input type="checkbox" checked={chosen.includes(b)} onChange={() => toggle(level, b)}
                      aria-label={`${COURSE_LEVEL_NAMES[level]} dạy bậc ${b}`} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </fieldset>
  );
}
