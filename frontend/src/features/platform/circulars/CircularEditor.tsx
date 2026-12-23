import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AxiosError } from 'axios';
import { AlertTriangle, Archive, CopyPlus, FileUp, RotateCcw, Send, Star } from 'lucide-react';
import { toast } from 'sonner';
import { useCircular, useCircularAction } from '@/hooks/use-platform-circulars';
import { platformCircularsService, type CircularContent, type CircularDetail, type CircularProblem } from '@/services/platform-circulars.service';
import {
  CircularFileError,
  circularCounts,
  circularFile,
  circularFileName,
  circularProblems,
  outcomesFromText,
  parseCircularFile,
} from '@/lib/circulars';
import { circularPrintHtml } from '@/lib/circular-print';
import { saveBlob } from '@/lib/download';
import { LoadError } from '../components/pulse-ui';
import { errorMessage, formatDateTime } from '../components/pulse-format';
import { CIRCULAR_STATUS, countsLabel, formatDay, liveNote } from './circular-labels';
import { ConfirmBox } from './ConfirmBox';
import { DownloadMenu, type DownloadKind } from './DownloadMenu';
import { printHtml } from '@/lib/print-html';
import { CourseLevelsEditor, FrameworkEditor, type FrameworkSelection } from './FrameworkEditor';
import { useRealtimeHold } from '@/hooks/use-realtime-hold';

interface Draft {
  documentNumber: string;
  title: string;
  issuer: string;
  issuedOn: string;
  effectiveOn: string;
  changeNote: string;
  content: CircularContent;
}

const draftOf = (c: CircularDetail): Draft => ({
  documentNumber: c.documentNumber,
  title: c.title,
  issuer: c.issuer ?? '',
  issuedOn: c.issuedOn ?? '',
  effectiveOn: c.effectiveOn ?? '',
  changeNote: c.changeNote ?? '',
  content: c.content,
});

/** What is compared to tell unsaved changes: requirement lines as the server keeps them (empty lines dropped). */
const comparable = (d: Draft) => JSON.stringify({
  ...d,
  documentNumber: d.documentNumber.trim(),
  title: d.title.trim(),
  issuer: d.issuer.trim(),
  changeNote: d.changeNote.trim(),
  content: {
    ...d.content,
    note: d.content.note?.trim() || null,
    domains: d.content.domains.map((dm) => ({
      ...dm,
      competencies: dm.competencies.map((c) => ({ ...c, levels: c.levels.map((l) => ({ ...l, outcomes: outcomesFromText(l.outcomes.join('\n')) })) })),
    })),
  },
});

type Tab = 'framework' | 'levels' | 'info';
type Pending = 'publish' | 'default' | 'archive' | null;

const codeOf = (err: unknown) => (err instanceof AxiosError ? (err.response?.data as { errors?: { message?: string }[] })?.errors?.[0]?.message : undefined);

/**
 * One circular in PA-19: its framework, the course levels and its identity, edited in the browser and saved at once
 * ("Lưu"). A published circular is edited in place: the companies scanning with it use the new text from their next
 * check, so it must stay complete. Publishing, the default and archiving are confirmed first.
 */
export function CircularEditor({
  id,
  canManage,
  onCopy,
  onDirtyChange,
}: {
  id: string;
  canManage: boolean;
  onCopy: (circular: CircularDetail) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const detail = useCircular(id);
  const action = useCircularAction();
  const server = detail.data;
  const [draft, setDraft] = useState<Draft | null>(null);
  // The server version the draft was taken from: what counts as unsaved is measured against it, so a save made
  // elsewhere does not look like an edit made here.
  const [loaded, setLoaded] = useState<{ revision: number; draft: Draft } | null>(null);
  const [tab, setTab] = useState<Tab>('framework');
  const [selection, setSelection] = useState<FrameworkSelection | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [downloading, setDownloading] = useState<DownloadKind | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const take = useCallback((circular: CircularDetail) => {
    setDraft(draftOf(circular));
    setLoaded({ revision: circular.revision, draft: draftOf(circular) });
  }, []);
  const dirty = Boolean(draft && loaded && comparable(draft) !== comparable(loaded.draft));
  useRealtimeHold(dirty);
  // A newer version from the server (another tab, a publish) replaces the draft only when nothing is being edited.
  useEffect(() => {
    if (server && (draft === null || (server.revision !== loaded?.revision && !dirty))) take(server);
  }, [server, draft, loaded, dirty, take]);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const problems = useMemo(() => (draft ? circularProblems(draft.content) : []), [draft]);
  if (detail.error) return <LoadError error={detail.error} />;
  if (!server || !draft) return <div className="pa-ci-pane-empty" role="status"><p>Đang tải thông tư…</p></div>;

  const status = CIRCULAR_STATUS[server.status];
  const archived = server.status === 'ARCHIVED';
  const published = server.status === 'PUBLISHED';
  const readOnly = !canManage || archived;
  const errors = problems.filter((p) => p.severity === 'ERROR');
  const gaps = problems.filter((p) => p.severity === 'GAP');
  const warnings = problems.filter((p) => p.severity === 'WARNING');
  const infoMissing = !draft.documentNumber.trim() || !draft.title.trim();
  const datesWrong = Boolean(draft.issuedOn && draft.effectiveOn && draft.effectiveOn < draft.issuedOn);
  // A published circular is live: it is saved only complete. A draft may be saved with gaps.
  const blockers = errors.length + (published ? gaps.length : 0);
  const canSave = dirty && !readOnly && blockers === 0 && !infoMissing && !datesWrong && !action.isPending;
  const counts = circularCounts(draft.content);

  const change = (update: (content: CircularContent) => CircularContent) => setDraft((d) => (d ? { ...d, content: update(d.content) } : d));
  const reload = async () => {
    const fresh = await detail.refetch();
    if (fresh.data) take(fresh.data);
  };

  const save = async () => {
    try {
      const saved = await action.mutateAsync(() => platformCircularsService.update(id, {
        revision: loaded?.revision ?? server.revision,
        documentNumber: draft.documentNumber.trim(),
        title: draft.title.trim(),
        issuer: draft.issuer.trim() || null,
        issuedOn: draft.issuedOn || null,
        effectiveOn: draft.effectiveOn || null,
        changeNote: draft.changeNote.trim() || null,
        content: draft.content,
      }));
      take(saved);
      toast.success(published ? 'Đã lưu. Từ lần quét sau, AI của các công ty dùng nội dung mới.' : 'Đã lưu thông tư.');
    } catch (err) {
      if (codeOf(err) === 'CIRCULAR_REVISION_CHANGED') {
        toast.error(errorMessage(err), { action: { label: 'Tải lại', onClick: () => void reload() }, duration: 10_000 });
      } else {
        toast.error(errorMessage(err));
      }
    }
  };

  const run = async (kind: Exclude<Pending, null>) => {
    const call = { publish: platformCircularsService.publish, default: platformCircularsService.setDefault, archive: platformCircularsService.archive }[kind];
    try {
      await action.mutateAsync(() => call(id));
      toast.success({ publish: 'Đã xuất bản: các công ty chọn được thông tư này.', default: 'Đã đặt làm thông tư mặc định.', archive: 'Đã ngừng dùng thông tư.' }[kind]);
      setPending(null);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const restore = async () => {
    try {
      const restored = await action.mutateAsync(() => platformCircularsService.restore(id));
      toast.success(restored.status === 'PUBLISHED' ? 'Đã dùng lại: công ty chọn được thông tư này.' : 'Đã đưa về đang soạn.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const download = () => {
    const blob = new Blob([circularFile({ ...server, ...draft, issuer: draft.issuer || null, issuedOn: draft.issuedOn || null, effectiveOn: draft.effectiveOn || null, changeNote: draft.changeNote || null })], { type: 'application/json' });
    saveBlob(blob, circularFileName(draft.documentNumber || server.documentNumber));
  };

  /** Word and PDF are the saved circular (the menu asks to save first); JSON is what the editor holds now. */
  const downloadAs = async (kind: DownloadKind) => {
    if (kind === 'json') { download(); return; }
    setDownloading(kind);
    try {
      if (kind === 'word') {
        saveBlob(await platformCircularsService.word(id), circularFileName(server.documentNumber, '.docx'));
        toast.success('Đã tải file Word.');
      } else {
        toast.info('Trong hộp thoại in, chọn "Lưu dưới dạng PDF" để có file PDF.');
        await printHtml(circularPrintHtml(server));
      }
    } catch {
      toast.error(kind === 'word' ? 'Chưa tải được file Word, thử lại sau ít phút.' : 'Trình duyệt chưa mở được bản in. Thử lại, hoặc tải file Word.');
    } finally {
      setDownloading(null);
    }
  };

  const replaceFromFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { content } = parseCircularFile(await file.text());
      setDraft((d) => (d ? { ...d, content } : d));
      setSelection(null);
      toast.info(`Đã nạp ${countsLabel(circularCounts(content))} từ ${file.name}. Xem lại rồi bấm "Lưu".`);
    } catch (err) {
      toast.error(err instanceof CircularFileError ? err.message : 'Không đọc được file.');
    }
  };

  const jumpTo = (problem: CircularProblem) => {
    const di = draft.content.domains.findIndex((d) => d.number === problem.domain);
    if (problem.competency) {
      const domainIndex = di >= 0 ? di : draft.content.domains.findIndex((d) => d.competencies.some((c) => c.code.trim() === problem.competency));
      const ci = domainIndex >= 0 ? draft.content.domains[domainIndex].competencies.findIndex((c) => c.code.trim() === problem.competency) : -1;
      if (ci >= 0) { setTab('framework'); setSelection({ domain: domainIndex, competency: ci }); return; }
    }
    if (di >= 0) { setTab('framework'); setSelection({ domain: di, competency: null }); return; }
    if (/Mức /.test(problem.message)) setTab('levels');
  };

  const listed = [...errors, ...gaps];

  return (
    <div className="pa-ci-editor">
      <header className="pa-ci-head">
        <div className="pa-ci-head-text">
          <p className="pa-ci-chips">
            <span className={`pa-ci-status is-${status.tone}`}>{status.label}</span>
            {server.isDefault && <span className="pa-ci-status is-default"><Star size={12} aria-hidden="true" />Mặc định</span>}
            {server.companiesChoosing > 0 && <span className="pa-ci-chip">{server.companiesChoosing} công ty đã chọn</span>}
          </p>
          <h2>{server.name}</h2>
          <p className="pa-ci-title">{server.title}</p>
          <p className="pa-ci-meta">
            {[
              server.issuer,
              server.issuedOn && `ban hành ${formatDay(server.issuedOn)}`,
              server.effectiveOn && `hiệu lực ${formatDay(server.effectiveOn)}`,
              server.basedOnName && `sửa đổi, bổ sung ${server.basedOnName}`,
            ].filter(Boolean).join(' · ')}
          </p>
        </div>
        {canManage && (
          <div className="pa-ci-head-actions">
            {server.status === 'DRAFT' && (
              <button type="button" className="btn btn-primary btn-small" onClick={() => setPending('publish')}
                disabled={dirty || gaps.length + errors.length > 0 || action.isPending}
                title={dirty ? 'Lưu thay đổi trước khi xuất bản' : gaps.length + errors.length > 0 ? 'Còn chỗ thiếu, xem danh sách bên dưới' : undefined}>
                <Send size={15} aria-hidden="true" /> Xuất bản
              </button>
            )}
            {published && !server.isDefault && (
              <button type="button" className="btn btn-outline btn-small" onClick={() => setPending('default')} disabled={action.isPending}>
                <Star size={15} aria-hidden="true" /> Đặt làm mặc định
              </button>
            )}
            {!archived && (
              <button type="button" className="btn btn-outline btn-small" onClick={() => onCopy(server)} disabled={action.isPending}>
                <CopyPlus size={15} aria-hidden="true" /> Tạo bản sửa đổi
              </button>
            )}
            {archived && (
              <button type="button" className="btn btn-outline btn-small" onClick={() => void restore()} disabled={action.isPending}>
                <RotateCcw size={15} aria-hidden="true" /> Dùng lại
              </button>
            )}
          </div>
        )}
      </header>

      {published && canManage && (
        <p className="pa-ci-live" role="note">
          <AlertTriangle size={15} aria-hidden="true" />
          {liveNote(server)}
        </p>
      )}
      {archived && <p className="pa-ci-live is-off" role="note">Đã ngừng dùng: công ty không chọn được; công ty từng chọn đang quét theo bản mặc định. Bấm "Dùng lại" để sửa.</p>}

      <div className="pa-ci-summary">
        <span>{countsLabel(counts)}</span>
        {listed.length > 0 ? (
          <button type="button" className={`pa-ci-summary-problems${errors.length ? ' is-error' : ''}`} aria-expanded={showProblems}
            onClick={() => setShowProblems((v) => !v)}>
            {errors.length > 0 ? `${errors.length} lỗi` : null}{errors.length > 0 && gaps.length > 0 ? ' · ' : null}
            {gaps.length > 0 ? `${gaps.length} chỗ thiếu${published ? '' : ' trước khi xuất bản'}` : null}
          </button>
        ) : (
          <span className="pa-ci-summary-ok">Đủ để công ty dùng</span>
        )}
        {warnings.map((w, i) => <span key={i} className="pa-ci-summary-warn">{w.message}</span>)}
      </div>
      {showProblems && listed.length > 0 && (
        <ul className="pa-ci-problems">
          {listed.slice(0, 60).map((p, i) => (
            <li key={i} data-severity={p.severity}>
              <button type="button" onClick={() => jumpTo(p)}>{p.message}</button>
            </li>
          ))}
          {listed.length > 60 && <li className="pa-ci-muted">… và {listed.length - 60} chỗ khác</li>}
        </ul>
      )}

      <nav className="pa-ci-tabs" aria-label="Phần của thông tư">
        {([['framework', 'Khung năng lực'], ['levels', 'Mức khóa học'], ['info', 'Thông tin']] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</button>
        ))}
        <span className="pa-ci-tabs-tools">
          <DownloadMenu dirty={dirty} busy={downloading} onPick={(kind) => void downloadAs(kind)} />
          {!readOnly && (
            <>
              <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => { void replaceFromFile(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" className="btn btn-ghost btn-small" onClick={() => picker.current?.click()}><FileUp size={14} aria-hidden="true" /> Thay bằng file</button>
            </>
          )}
        </span>
      </nav>

      <div className="pa-ci-tabpane">
      {tab === 'framework' && (
        <FrameworkEditor content={draft.content} problems={problems} readOnly={readOnly} selection={selection} onSelect={setSelection} onChange={change} />
      )}
      {tab === 'levels' && <CourseLevelsEditor content={draft.content} readOnly={readOnly} onChange={change} />}
      {tab === 'info' && (
        <fieldset className="pa-ci-form" disabled={readOnly}>
          <div className="pa-ci-grid">
            <label className="pa-ci-field">
              <span>Số hiệu <em>*</em></span>
              <input value={draft.documentNumber} onChange={(e) => setDraft({ ...draft, documentNumber: e.target.value })} maxLength={60} aria-invalid={!draft.documentNumber.trim() || undefined} />
            </label>
            <label className="pa-ci-field">
              <span>Cơ quan ban hành</span>
              <input value={draft.issuer} onChange={(e) => setDraft({ ...draft, issuer: e.target.value })} maxLength={200} />
            </label>
          </div>
          <label className="pa-ci-field">
            <span>Tên (trích yếu) <em>*</em></span>
            <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={300} aria-invalid={!draft.title.trim() || undefined} />
          </label>
          <div className="pa-ci-grid">
            <label className="pa-ci-field">
              <span>Ngày ban hành</span>
              <input type="date" value={draft.issuedOn} onChange={(e) => setDraft({ ...draft, issuedOn: e.target.value })} />
            </label>
            <label className="pa-ci-field">
              <span>Ngày hiệu lực</span>
              <input type="date" value={draft.effectiveOn} min={draft.issuedOn || undefined} onChange={(e) => setDraft({ ...draft, effectiveOn: e.target.value })} aria-invalid={datesWrong || undefined} />
            </label>
          </div>
          {datesWrong && <p className="pa-ci-error" role="alert">Ngày hiệu lực không thể trước ngày ban hành.</p>}
          <label className="pa-ci-field">
            <span>{server.basedOnName ? `Sửa đổi, bổ sung gì so với ${server.basedOnName}` : 'Ghi chú thay đổi'}</span>
            <textarea rows={3} value={draft.changeNote} onChange={(e) => setDraft({ ...draft, changeNote: e.target.value })} maxLength={4000} />
          </label>
          <label className="pa-ci-field">
            <span>Ghi chú về phạm vi <small>(ví dụ bậc nào ngoài phạm vi khóa học)</small></span>
            <textarea rows={2} value={draft.content.note ?? ''} onChange={(e) => change((c) => ({ ...c, note: e.target.value }))} maxLength={2000} />
          </label>
          <p className="pa-ci-muted">
            Sửa lần {server.revision}, {formatDateTime(server.updatedAt)}{server.updatedByName ? ` · ${server.updatedByName}` : ''}
            {server.publishedAt ? ` · xuất bản ${formatDateTime(server.publishedAt)}` : ''}
          </p>
          {!server.isDefault && !archived && canManage && (
            <div className="pa-ci-danger-zone">
              <div>
                <b>Ngừng dùng thông tư</b>
                <p>Công ty không chọn được nữa; công ty đang chọn sẽ quét theo bản mặc định. Có thể dùng lại sau.</p>
              </div>
              <button type="button" className="btn btn-small pa-ci-danger" onClick={() => setPending('archive')} disabled={action.isPending}>
                <Archive size={14} aria-hidden="true" /> Ngừng dùng
              </button>
            </div>
          )}
        </fieldset>
      )}
      </div>

      {!readOnly && (dirty || action.isPending) && (
        <div className="pa-ci-savebar" role="region" aria-label="Lưu thay đổi">
          <span>
            {blockers > 0
              ? `Sửa ${errors.length > 0 ? `${errors.length} lỗi` : `${gaps.length} chỗ thiếu`} trước khi lưu${published ? ' (thông tư đang dùng phải đủ)' : ''}.`
              : infoMissing ? 'Nhập số hiệu và tên thông tư.'
                : published ? 'Thay đổi áp dụng ngay khi lưu.' : 'Có thay đổi chưa lưu.'}
          </span>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => take(server)} disabled={action.isPending}>Bỏ thay đổi</button>
          <button type="button" className="btn btn-primary btn-small" onClick={() => void save()} disabled={!canSave}>
            {action.isPending ? 'Đang lưu…' : 'Lưu'}
          </button>
        </div>
      )}

      {pending === 'publish' && (
        <ConfirmBox title={`Xuất bản ${server.name}?`} confirmLabel="Xuất bản" busy={action.isPending} onConfirm={() => void run('publish')} onClose={() => setPending(null)}>
          <p>Các công ty (R&D, hoặc chủ doanh nghiệp khi chưa có R&D) chọn được thông tư này để AI gợi ý và kiểm tra khóa học. {countsLabel(counts)}.</p>
        </ConfirmBox>
      )}
      {pending === 'default' && (
        <ConfirmBox title={`Đặt ${server.name} làm mặc định?`} confirmLabel="Đặt làm mặc định" busy={action.isPending} onConfirm={() => void run('default')} onClose={() => setPending(null)}>
          <p>Mọi công ty chưa tự chọn thông tư sẽ quét theo bản này từ lần sau. Công ty đã chọn thông tư khác giữ lựa chọn của mình.</p>
        </ConfirmBox>
      )}
      {pending === 'archive' && (
        <ConfirmBox title={`Ngừng dùng ${server.name}?`} confirmLabel="Ngừng dùng" danger busy={action.isPending} onConfirm={() => void run('archive')} onClose={() => setPending(null)}>
          <p>
            Công ty không chọn được thông tư này nữa.
            {server.companiesChoosing > 0 ? ` ${server.companiesChoosing} công ty đang chọn sẽ quét theo bản mặc định cho tới khi chọn lại.` : ''}
          </p>
        </ConfirmBox>
      )}
    </div>
  );
}
