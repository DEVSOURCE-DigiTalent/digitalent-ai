import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CopyPlus, Download, FileJson, FilePlus2, FileText, Upload, X } from 'lucide-react';
import { useDialogFocus } from '@/hooks/use-dialog-focus';
import { useCircularAction } from '@/hooks/use-platform-circulars';
import {
  CircularImportError,
  platformCircularsService,
  type CircularContent,
  type CircularDetail,
  type CircularImportResult,
  type CircularInfo,
  type CircularSummary,
} from '@/services/platform-circulars.service';
import { CircularFileError, circularCounts, circularFile, circularFileName, circularProblems, parseCircularFile } from '@/lib/circulars';
import { saveBlob } from '@/lib/download';
import { ProgressMeter } from '@/features/sign-language/ProgressMeter';
import { errorMessage } from '../components/pulse-format';
import { countsLabel } from './circular-labels';

export type CreateMode = 'copy' | 'word' | 'file' | 'empty';

const MODES: { id: CreateMode; label: string; hint: string; Icon: typeof CopyPlus }[] = [
  { id: 'copy', label: 'Sao chép thông tư có sẵn', hint: 'Cho thông tư sửa đổi, bổ sung: sửa vài chỗ thay vì nhập lại.', Icon: CopyPlus },
  { id: 'word', label: 'Từ file Word (AI đọc)', hint: 'AI đọc văn bản .docx và điền khung năng lực theo mẫu; bạn rà lại trước khi xuất bản.', Icon: FileText },
  { id: 'file', label: 'Từ file JSON', hint: 'File cùng cấu trúc với "Tải xuống → JSON".', Icon: FileJson },
  { id: 'empty', label: 'Bắt đầu trống', hint: 'Tự nhập từng miền, năng lực và yêu cầu.', Icon: FilePlus2 },
];

interface Reading {
  label: string;
  percent: number;
  startedAt: number;
}

/**
 * "Thêm thông tư": a new circular, always a draft (companies do not see it until it is published). Its framework is
 * copied from the circular it amends, read by the AI from a Word file, read from a JSON file in the browser, or empty.
 */
export function CircularCreateDialog({
  circulars,
  initialMode,
  basedOnId,
  onClose,
  onCreated,
}: {
  circulars: CircularSummary[];
  initialMode: CreateMode;
  basedOnId?: string | null;
  onClose: () => void;
  onCreated: (circular: CircularDetail) => void;
}) {
  const sources = circulars.filter((c) => c.status !== 'ARCHIVED' || c.id === basedOnId);
  const [mode, setMode] = useState<CreateMode>(initialMode);
  const [source, setSource] = useState(basedOnId ?? sources[0]?.id ?? '');
  const [documentNumber, setDocumentNumber] = useState('');
  const [title, setTitle] = useState('');
  const [issuer, setIssuer] = useState('Bộ Giáo dục và Đào tạo');
  const [issuedOn, setIssuedOn] = useState('');
  const [effectiveOn, setEffectiveOn] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [file, setFile] = useState<{ name: string; content: CircularContent } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [word, setWord] = useState<{ name: string; result: CircularImportResult } | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [wordError, setWordError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const create = useCircularAction();
  const jsonPicker = useRef<HTMLInputElement>(null);
  const wordPicker = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const box = useRef<HTMLFormElement>(null);
  const busy = create.isPending || reading !== null;
  useDialogFocus(true, box, () => { if (!busy) onClose(); });
  useEffect(() => () => abort.current?.abort(), []);
  // Opened before the list arrived: pick the first circular to copy once it is there.
  const firstSource = sources[0]?.id;
  useEffect(() => { if (!source && firstSource) setSource(firstSource); }, [source, firstSource]);

  /** The file's identity fills what is still empty; what was typed is kept. */
  const fill = (info: Partial<CircularInfo>) => {
    if (info.documentNumber) setDocumentNumber((v) => v || info.documentNumber!);
    if (info.title) setTitle((v) => v || info.title!);
    if (info.issuer) setIssuer((v) => (v && v !== 'Bộ Giáo dục và Đào tạo' ? v : info.issuer!));
    if (info.issuedOn) setIssuedOn((v) => v || info.issuedOn!);
    if (info.effectiveOn) setEffectiveOn((v) => v || info.effectiveOn!);
    if (info.changeNote) setChangeNote((v) => v || info.changeNote!);
  };

  const readJson = async (picked: File | undefined) => {
    if (!picked) return;
    setFileError(null);
    try {
      const parsed = parseCircularFile(await picked.text());
      setFile({ name: picked.name, content: parsed.content });
      fill(parsed.info);
    } catch (err) {
      setFile(null);
      setFileError(err instanceof CircularFileError ? err.message : 'Không đọc được file.');
    }
  };

  const readWord = async (picked: File | undefined) => {
    if (!picked) return;
    setWord(null);
    setWordError(null);
    const controller = new AbortController();
    abort.current = controller;
    setReading({ label: `Đang gửi ${picked.name}`, percent: 2, startedAt: Date.now() });
    try {
      const result = await platformCircularsService.importFile(picked, (event) => {
        if (event.kind === 'start') setReading((r) => r && { ...r, label: `Đã đọc ${event.characters.toLocaleString('vi-VN')} ký tự. AI bắt đầu đọc văn bản`, percent: 5 });
        if (event.kind === 'progress') {
          setReading((r) => r && { ...r, label: event.label, percent: 5 + (90 * event.step) / Math.max(1, event.steps) });
        }
      }, controller.signal);
      setWord({ name: picked.name, result });
      fill({
        documentNumber: result.info.documentNumber ?? undefined,
        title: result.info.title ?? undefined,
        issuer: result.info.issuer ?? undefined,
        issuedOn: result.info.issuedOn ?? undefined,
        effectiveOn: result.info.effectiveOn ?? undefined,
      });
    } catch (err) {
      if (controller.signal.aborted) setWordError('Đã dừng đọc file.');
      else setWordError(err instanceof CircularImportError ? err.message : errorMessage(err));
    } finally {
      abort.current = null;
      setReading(null);
    }
  };

  const downloadWordJson = () => {
    if (!word) return;
    const text = circularFile({
      documentNumber: documentNumber.trim() || word.result.info.documentNumber || '', title: title.trim() || word.result.info.title || '',
      issuer: issuer.trim() || null, issuedOn: issuedOn || null, effectiveOn: effectiveOn || null, changeNote: changeNote.trim() || null,
      content: word.result.content,
    });
    saveBlob(new Blob([text], { type: 'application/json' }), circularFileName(documentNumber.trim() || word.name.replace(/\.[^.]+$/, ''), '.json'));
  };

  const fileErrors = file ? circularProblems(file.content).filter((p) => p.severity === 'ERROR') : [];
  const wordProblems = word ? circularProblems(word.result.content) : [];
  const wordErrors = wordProblems.filter((p) => p.severity === 'ERROR');
  const wordGaps = wordProblems.filter((p) => p.severity === 'GAP');
  const missing = [
    !documentNumber.trim() ? 'số hiệu' : null,
    !title.trim() ? 'tên thông tư' : null,
    mode === 'copy' && !source ? 'thông tư gốc' : null,
    mode === 'file' && !file ? 'file JSON' : null,
    mode === 'word' && !word ? 'file Word AI đã đọc' : null,
  ].filter(Boolean);
  const datesWrong = Boolean(issuedOn && effectiveOn && effectiveOn < issuedOn);
  const blocked = (mode === 'file' && fileErrors.length > 0) || (mode === 'word' && wordErrors.length > 0);
  const canCreate = missing.length === 0 && !datesWrong && !blocked && !busy;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canCreate) return;
    setError(null);
    try {
      const created = await create.mutateAsync(() => platformCircularsService.create({
        documentNumber: documentNumber.trim(),
        title: title.trim(),
        issuer: issuer.trim() || null,
        issuedOn: issuedOn || null,
        effectiveOn: effectiveOn || null,
        changeNote: changeNote.trim() || null,
        basedOnId: mode === 'copy' ? source : null,
        content: mode === 'file' ? file!.content : mode === 'word' ? word!.result.content : null,
      }));
      onCreated(created);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="pa-overlay" onClick={() => { if (!busy) onClose(); }}>
      <form ref={box} className="pa-dialog pa-ci-create" role="dialog" aria-modal="true" aria-labelledby="ci-create-title"
        onClick={(e) => e.stopPropagation()} onSubmit={(e) => void submit(e)}>
        <header className="pa-ci-dialog-head">
          <div>
            <h2 id="ci-create-title">Thêm thông tư</h2>
            <p>Thông tư mới ở dạng đang soạn. Công ty chỉ chọn được sau khi bạn xuất bản.</p>
          </div>
          <button type="button" className="pa-ci-icon" onClick={onClose} disabled={busy} aria-label="Đóng"><X size={16} aria-hidden="true" /></button>
        </header>

        <div className="pa-ci-dialog-body">
          <fieldset className="pa-ci-modes" disabled={reading !== null}>
            <legend>Nội dung lấy từ đâu</legend>
            {MODES.filter((m) => m.id !== 'copy' || sources.length > 0).map(({ id, label, hint, Icon }) => (
              <label key={id} className={`pa-ci-mode${mode === id ? ' is-on' : ''}`}>
                <input type="radio" name="ci-mode" value={id} checked={mode === id} onChange={() => setMode(id)} />
                <Icon size={18} aria-hidden="true" />
                <span><b>{label}</b><small>{hint}</small></span>
              </label>
            ))}
          </fieldset>

          {mode === 'copy' && (
            <label className="pa-ci-field">
              <span>Thông tư được sửa đổi, bổ sung</span>
              <select value={source} onChange={(e) => setSource(e.target.value)}>
                {sources.map((c) => <option key={c.id} value={c.id}>{c.name} · {countsLabel(c)}</option>)}
              </select>
            </label>
          )}

          {mode === 'word' && (
            <div className="pa-ci-file pa-ci-word">
              <input ref={wordPicker} type="file" accept=".docx,.txt,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" hidden
                onChange={(e) => { void readWord(e.target.files?.[0]); e.target.value = ''; }} />
              {reading ? (
                <ProgressMeter className="pa-ci-reading" label={reading.label} percent={reading.percent} startedAt={reading.startedAt}
                  detail="Văn bản dài có thể mất 1–3 phút. Nội dung file được gửi tới Gemini để đọc."
                  onStop={() => abort.current?.abort()} />
              ) : (
                <>
                  <button type="button" className="btn btn-outline btn-small" onClick={() => wordPicker.current?.click()}>
                    <Upload size={15} aria-hidden="true" /> {word ? 'Chọn file khác' : 'Chọn file Word (.docx)'}
                  </button>
                  {word && <span className="pa-ci-file-name">{word.name} · {countsLabel(circularCounts(word.result.content))}</span>}
                </>
              )}
              {wordError && <p className="pa-ci-error" role="alert">{wordError}</p>}
              {word && !reading && (
                <div className="pa-ci-read-summary" role="status">
                  {wordErrors.length > 0 && (
                    <p className="pa-ci-error">AI trả về {wordErrors.length} lỗi cấu trúc cần sửa trước khi tạo: {wordErrors.slice(0, 2).map((p) => p.message).join(' ')}</p>
                  )}
                  {word.result.unreadDomains.length > 0 && (
                    <p className="is-warn">AI chưa đọc được miền {word.result.unreadDomains.join(', ')}: các năng lực có tên nhưng chưa có bậc, nhập tay sau khi tạo.</p>
                  )}
                  <p className={word.result.mismatchCount > 0 ? 'is-warn' : 'is-ok'}>
                    {word.result.mismatchCount > 0
                      ? `${word.result.mismatchCount} yêu cầu AI chép khác nguyên văn trong file, cần rà lại:`
                      : 'Mọi yêu cầu cần đạt đều khớp nguyên văn với file.'}
                  </p>
                  {word.result.mismatches.length > 0 && (
                    <ul>{word.result.mismatches.slice(0, 5).map((m, i) => <li key={i}><b>{m.competency} · bậc {m.bac}:</b> {m.text}</li>)}</ul>
                  )}
                  <p className={wordGaps.length > 0 ? 'is-warn' : 'is-ok'}>
                    {wordGaps.length > 0 ? `Còn ${wordGaps.length} chỗ thiếu: tạo xong sửa trong trình soạn rồi mới xuất bản.` : 'Đủ để xuất bản sau khi bạn rà lại.'}
                  </p>
                  <button type="button" className="btn btn-ghost btn-small" onClick={downloadWordJson}>
                    <Download size={14} aria-hidden="true" /> Tải JSON AI vừa tạo
                  </button>
                </div>
              )}
            </div>
          )}

          {mode === 'file' && (
            <div className="pa-ci-file">
              <input ref={jsonPicker} type="file" accept=".json,application/json" hidden onChange={(e) => { void readJson(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" className="btn btn-outline btn-small" onClick={() => jsonPicker.current?.click()}>
                <Upload size={15} aria-hidden="true" /> {file ? 'Chọn file khác' : 'Chọn file JSON'}
              </button>
              {file && <span className="pa-ci-file-name">{file.name} · {countsLabel(circularCounts(file.content))}</span>}
              {fileError && <p className="pa-ci-error" role="alert">{fileError}</p>}
              {fileErrors.length > 0 && (
                <div className="pa-ci-error" role="alert">
                  File có {fileErrors.length} lỗi cần sửa trước khi nhập:
                  <ul>{fileErrors.slice(0, 5).map((p, i) => <li key={i}>{p.message}</li>)}</ul>
                </div>
              )}
            </div>
          )}

          <div className="pa-ci-grid">
            <label className="pa-ci-field">
              <span>Số hiệu <em>*</em></span>
              <input value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} placeholder="05/2027/TT-BGDĐT" maxLength={60} required />
            </label>
            <label className="pa-ci-field">
              <span>Cơ quan ban hành</span>
              <input value={issuer} onChange={(e) => setIssuer(e.target.value)} maxLength={200} />
            </label>
          </div>
          <label className="pa-ci-field">
            <span>Tên (trích yếu) <em>*</em></span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sửa đổi, bổ sung Khung năng lực số cho người học" maxLength={300} required />
          </label>
          <div className="pa-ci-grid">
            <label className="pa-ci-field">
              <span>Ngày ban hành</span>
              <input type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
            </label>
            <label className="pa-ci-field">
              <span>Ngày hiệu lực</span>
              <input type="date" value={effectiveOn} min={issuedOn || undefined} onChange={(e) => setEffectiveOn(e.target.value)} aria-invalid={datesWrong || undefined} />
            </label>
          </div>
          {datesWrong && <p className="pa-ci-error" role="alert">Ngày hiệu lực không thể trước ngày ban hành.</p>}
          <label className="pa-ci-field">
            <span>{mode === 'copy' ? 'Sửa đổi, bổ sung những gì' : 'Ghi chú'}</span>
            <textarea value={changeNote} onChange={(e) => setChangeNote(e.target.value)} rows={3} maxLength={4000}
              placeholder={mode === 'copy' ? 'Ví dụ: bổ sung năng lực 6.4, sửa yêu cầu bậc 3 của 4.2' : ''} />
          </label>
          {error && <p className="pa-ci-error" role="alert">{error}</p>}
        </div>

        <footer className="pa-ci-dialog-foot">
          {missing.length > 0 && <span className="pa-ci-hint">Còn thiếu: {missing.join(', ')}</span>}
          <button type="button" className="btn btn-ghost btn-small" onClick={onClose} disabled={busy}>Thôi</button>
          <button type="submit" className="btn btn-primary btn-small" disabled={!canCreate}>
            {create.isPending ? 'Đang tạo…' : 'Tạo thông tư'}
          </button>
        </footer>
      </form>
    </div>
  );
}
