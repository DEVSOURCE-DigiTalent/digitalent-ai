import { useId, useState } from 'react';
import { AlertTriangle, BookOpenText, CheckCircle2, CircleDashed, CircleHelp, Loader2, ShieldCheck, Sparkles, Wand2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { ContentAiCircularOption, ContentOutcomeStatus, ModuleContentCheck, PageReviewStatus } from '@/services/content-ai.service';
import { errorMessage, formatDate } from '../components/pulse-format';
import type { AiCircular } from './use-ai-circular';
import type { CatalogBlock } from '@/services/platform-catalog.service';
import type { ModuleAi } from './use-module-ai';
import { SuggestionBoard } from './suggestion-build/SuggestionBoard';
import { CircularTextDialog } from './CircularTextDialog';
import { pageTitle } from './suggestion-build/page-title';
import './module-ai-panel.css';
import { sanitizeHtml } from '@/lib/sanitize-html';

export { moduleAiInput, textPages, useModuleAi } from './use-module-ai';

const VERDICT: Record<ModuleContentCheck['verdict'], { label: string; tone: string }> = {
  DAT: { label: 'Đạt yêu cầu', tone: 'ok' },
  CAN_SUA: { label: 'Cần sửa', tone: 'warn' },
  CHUA_DAT: { label: 'Chưa đạt', tone: 'bad' },
};

const STATUS: Record<ContentOutcomeStatus, { label: string; tone: string; Icon: typeof CheckCircle2 }> = {
  MET: { label: 'Đạt', tone: 'ok', Icon: CheckCircle2 },
  PARTIAL: { label: 'Sơ sài', tone: 'warn', Icon: CircleDashed },
  MISSING: { label: 'Thiếu', tone: 'bad', Icon: XCircle },
  UNCHECKED: { label: 'AI chưa xét', tone: 'muted', Icon: CircleHelp },
};

const PAGE: Record<PageReviewStatus, { label: string; tone: string; Icon: typeof CheckCircle2 }> = {
  PROBLEM: { label: 'Cần sửa', tone: 'bad', Icon: XCircle },
  WEAK: { label: 'Còn sơ sài', tone: 'warn', Icon: AlertTriangle },
  OK: { label: 'Ổn', tone: 'ok', Icon: CheckCircle2 },
};

const ISSUE: Record<string, string> = {
  SAI_KIEN_THUC: 'Sai kiến thức',
  LAC_DE: 'Lạc đề',
  VUOT_MUC: 'Vượt mức',
  THIEU_VI_DU: 'Thiếu ví dụ',
  KHO_HIEU: 'Khó hiểu',
};

function circularLabel(option: ContentAiCircularOption): string {
  return [
    option.name + (option.isDefault ? ' (mặc định)' : ''),
    option.status === 'DRAFT' ? 'đang soạn' : null,
    option.effectiveOn ? `hiệu lực ${formatDate(option.effectiveOn)}` : null,
  ].filter(Boolean).join(' · ');
}

/**
 * "AI quét theo": the circular the suggestions and checks use (schema v3.14). A company's choice applies to every
 * course and every R&D account; whoever only views the company's courses sees it without changing it. DigiTalent staff
 * pick for this browser, drafts included.
 */
function CircularPicker({ circular, disabled, courseCode, moduleIndex }: {
  circular: AiCircular; disabled: boolean; courseCode?: string; moduleIndex?: number;
}) {
  const id = useId();
  const [reading, setReading] = useState(false);
  const { options, effective, chosenId, defaultOption, canChoose, saving } = circular;
  if (circular.isLoading) return <p className="ai-circular" role="status">Đang tải danh sách thông tư…</p>;
  if (!options) return null; // the AI actions report their own errors
  if (options.items.length === 0) {
    return <p className="ai-circular ai-circular--warn" role="alert">Chưa có thông tư nào để AI quét. Platform Admin cần xuất bản một thông tư.</p>;
  }

  const change = async (value: string) => {
    const next = value || null;
    try {
      await circular.select(next);
      if (options.company) {
        const name = options.items.find((i) => i.id === next)?.name ?? `bản mặc định (${defaultOption?.name ?? 'chưa có'})`;
        toast.success(`Cả công ty quét theo ${name} từ bây giờ.`);
      }
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="ai-circular">
      <label htmlFor={id}>AI quét theo</label>
      {canChoose ? (
        <select id={id} value={chosenId ?? ''} onChange={(e) => void change(e.target.value)} disabled={disabled || saving}>
          <option value="">Bản mặc định{defaultOption ? ` (hiện là ${defaultOption.name})` : ''}</option>
          {options.items.map((option) => <option key={option.id} value={option.id}>{circularLabel(option)}</option>)}
        </select>
      ) : (
        <strong id={id}>{effective?.name ?? 'Chưa có thông tư'}</strong>
      )}
      {effective && (
        <button type="button" className="ai-circular__read" onClick={() => setReading(true)} aria-haspopup="dialog">
          <BookOpenText size={14} aria-hidden="true" />Xem toàn văn
        </button>
      )}
      <span className="ai-circular__scope">
        {saving ? 'Đang lưu…' : options.company ? (canChoose ? 'Áp dụng cho cả công ty' : 'R&D chọn cho cả công ty') : 'Chỉ trên trình duyệt này'}
      </span>
      {reading && effective && (
        <CircularTextDialog circularId={effective.id} courseCode={courseCode} moduleIndex={moduleIndex} onClose={() => setReading(false)} />
      )}
      {options.chosenUnavailable && (
        <p className="ai-circular__note" role="status">Thông tư công ty chọn trước đây đã ngừng dùng, AI đang quét theo bản mặc định.</p>
      )}
    </div>
  );
}

/**
 * "Trợ lý soạn nội dung theo thông tư" at the top of a module (admin catalog draft and company R&D draft alike):
 * the circular the AI scans with, the two actions, the verdict with the checklist of the circular's requirements and
 * the AI's suggestions. The notes of each page sit under the page itself (<see cref="BlockAiNote"/>), the question flags
 * under each question.
 */
export function ModuleAiPanel({ ai, editable, moduleId }: { ai: ModuleAi; editable: boolean; moduleId: string }) {
  const { busy, check, suggestion } = ai;
  const competency = (check ?? suggestion)?.competencies;
  const flaggedPages = check ? [...ai.pageOf.values()].filter((p) => p.status !== 'OK').length : 0;
  const counts = check?.outcomes.reduce<Record<string, number>>((acc, o) => ({ ...acc, [o.status]: (acc[o.status] ?? 0) + 1 }), {});
  const scanning = ai.circular.effective?.name ?? 'thông tư';
  // The last check was made with another circular than the one picked now: say so instead of mixing them up.
  const otherCircular = check?.circular && ai.circular.effective && check.circular.id !== ai.circular.effective.id;

  return (
    <section className="ai-panel" aria-labelledby={`ai-panel-${moduleId}`}>
      <header className="ai-panel__head">
        <div>
          <h3 id={`ai-panel-${moduleId}`}><Sparkles size={16} aria-hidden="true" />Trợ lý soạn nội dung theo thông tư</h3>
          <CircularPicker circular={ai.circular} disabled={busy !== null} courseCode={ai.courseCode} moduleIndex={ai.moduleIndex} />
          <p>
            {competency?.length === 1
              ? `Năng lực ${competency[0].code} ${competency[0].name} · mức ${competency[0].levelName} (bậc ${competency[0].bac})`
              : 'Kiểm tra để AI đánh dấu từng trang và từng câu hỏi ngay trong mô-đun. AI chỉ gợi ý, bạn quyết định.'}
          </p>
        </div>
        <div className="ai-panel__actions">
          {editable && (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => void ai.runSuggest()} disabled={busy !== null}>
              {busy === 'suggest' ? <Loader2 size={14} className="ai-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
              Gợi ý bằng AI
            </button>
          )}
          <button type="button" className="btn btn-primary btn-small" onClick={() => void ai.runCheck()} disabled={busy !== null}>
            {busy === 'check' ? <Loader2 size={14} className="ai-spin" aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />}
            {check ? 'Kiểm tra lại' : 'Kiểm tra theo Thông tư'}
          </button>
        </div>
      </header>

      {busy === 'check' && <p className="ai-panel__wait" role="status">AI đang đọc mô-đun và yêu cầu của {scanning}… thường mất 10–40 giây.</p>}


      {check && (
        <div className="ai-result" aria-label="Kết quả kiểm tra">
          <p className="ai-verdict" data-tone={VERDICT[check.verdict]?.tone}>
            <strong>{VERDICT[check.verdict]?.label ?? check.verdict}</strong>
            {check.summary && <span>{check.summary}</span>}
          </p>
          {check.circular && (
            <p className={`ai-basis${otherCircular ? ' is-other' : ''}`}>
              Kết quả theo {check.circular.name}
              {otherCircular && ` · khác thông tư đang chọn (${ai.circular.effective?.name}), bấm "Kiểm tra lại" để chấm theo bản mới.`}
            </p>
          )}
          <p className="ai-legend">
            {flaggedPages > 0
              ? `${flaggedPages} trang cần xem lại${check.questionProblems.length ? `, ${check.questionProblems.length} câu hỏi cần sửa` : ''}: dải màu nằm ngay dưới từng trang và từng câu.`
              : check.questionProblems.length
                ? `${check.questionProblems.length} câu hỏi cần sửa: xem dải đỏ dưới từng câu.`
                : 'Các trang đều ổn theo AI.'}
          </p>

          <details className="ai-details">
            <summary>
              Yêu cầu của thông tư ({check.outcomes.length})
              <span className="ai-counts">
                {(['MET', 'PARTIAL', 'MISSING'] as const).filter((s) => counts?.[s]).map((s) => (
                  <span key={s} data-tone={STATUS[s].tone}>{STATUS[s].label} {counts?.[s]}</span>
                ))}
              </span>
            </summary>
            <ul className="ai-outcomes">
              {check.outcomes.map((o) => {
                const s = STATUS[o.status] ?? STATUS.UNCHECKED;
                return (
                  <li key={o.id} data-tone={s.tone}>
                    <s.Icon size={16} aria-hidden="true" />
                    <div>
                      <p><span className="ai-tag">{s.label}</span> Bậc {o.bac} · {o.text}</p>
                      {o.evidence && <small>{o.evidence}</small>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </details>

          {(check.issues.length > 0 || check.suggestions.length > 0) && (
            <details className="ai-details">
              <summary>Vấn đề và gợi ý sửa ({check.issues.length + check.suggestions.length})</summary>
              {check.issues.length > 0 && (
                <ul className="ai-plain">{check.issues.map((i, n) => <li key={n}><strong>{ISSUE[i.kind] ?? i.kind}:</strong> {i.detail}</li>)}</ul>
              )}
              {check.suggestions.length > 0 && (
                <ul className="ai-plain">{check.suggestions.map((s, n) => <li key={n}>{s}</li>)}</ul>
              )}
            </details>
          )}
        </div>
      )}

      {/* Streamed: each page and question is written in place as soon as the AI has it */}
      {(busy === 'suggest' || suggestion) && <SuggestionBoard ai={ai} editable={editable} streaming={busy === 'suggest'} />}
    </section>
  );
}

/**
 * Under a text page, once the module was checked: red (wrong / off topic), amber (thin) or green (fine), what to
 * fix, which requirements the page meets, and "Viết lại bằng AI" with the new version to compare and keep or not.
 */
export function BlockAiNote({ ai, block, editable }: { ai: ModuleAi; block: CatalogBlock; editable: boolean }) {
  if (!ai.check || block.type !== 'TEXT') return null;
  const review = ai.pageOf.get(block.blockId);
  const rewrite = ai.rewrites.get(block.blockId);
  const outcomes = new Map(ai.check.outcomes.map((o) => [o.id, o]));

  if (rewrite?.state === 'replaced') {
    return (
      <div className="ai-note-strip" data-tone="ok" role="note">
        <p className="ai-note-strip__title"><CheckCircle2 size={15} aria-hidden="true" />AI · Đã thay trang bằng bản AI. Bấm "Kiểm tra lại" để chấm lại.</p>
      </div>
    );
  }

  if (!review) {
    return (
      <div className="ai-note-strip" data-tone="muted" role="note">
        <p className="ai-note-strip__title"><CircleHelp size={15} aria-hidden="true" />AI chưa xét trang này (trang mới thêm sau lần kiểm tra?)</p>
      </div>
    );
  }

  const page = PAGE[review.status] ?? PAGE.WEAK;
  return (
    <div className="ai-note-strip" data-tone={page.tone} role="note" aria-label={`AI nhận xét trang ${review.number}`}>
      <div className="ai-note-strip__head">
        <p className="ai-note-strip__title"><page.Icon size={15} aria-hidden="true" />AI · Trang {review.number}: {page.label}</p>
        {editable && review.status !== 'OK' && rewrite?.state !== 'ready' && (
          <button type="button" className="btn btn-ghost btn-small" disabled={rewrite?.state === 'loading'} onClick={() => void ai.rewritePage(block.blockId)}>
            {rewrite?.state === 'loading' ? <Loader2 size={14} className="ai-spin" aria-hidden="true" /> : <Wand2 size={14} aria-hidden="true" />}
            {rewrite?.state === 'loading' ? 'AI đang viết lại…' : 'Viết lại bằng AI'}
          </button>
        )}
      </div>
      {review.notes.length > 0 && <ul className="ai-plain">{review.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      {review.covers.length > 0 && (
        <p className="ai-covers">
          Đáp ứng:{' '}
          {review.covers.map((id) => {
            const o = outcomes.get(id);
            return <span key={id} title={o?.text}>{o ? `Bậc ${o.bac} · ${o.text.slice(0, 48)}${o.text.length > 48 ? '…' : ''}` : id}</span>;
          })}
        </p>
      )}
      {rewrite?.state === 'ready' && (
        <div className="ai-rewrite">
          <p className="ai-rewrite__label"><Wand2 size={14} aria-hidden="true" />Bản AI viết lại{rewrite.page.title ? `: ${pageTitle(rewrite.page.title)}` : ''}</p>
          {rewrite.page.note && <p className="ai-note">{rewrite.page.note}</p>}
          <div className="ai-html" dangerouslySetInnerHTML={{ __html: sanitizeHtml(rewrite.page.html) }} />
          <div className="ai-rewrite__actions">
            <button type="button" className="btn btn-primary btn-small" onClick={() => void ai.replacePage(block.blockId)}>Thay trang này bằng bản AI</button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => ai.discardRewrite(block.blockId)}>Giữ bản cũ</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Under a review question the AI flagged in the last check. */
export function QuestionAiFlag({ problem }: { problem: string }) {
  return (
    <p className="ai-note-strip ai-note-strip--question" data-tone="bad" role="note">
      <AlertTriangle size={14} aria-hidden="true" /><span><strong>AI:</strong> {problem}</span>
    </p>
  );
}
