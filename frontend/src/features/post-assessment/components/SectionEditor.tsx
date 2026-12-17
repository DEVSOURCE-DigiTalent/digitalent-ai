import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { BookOpenCheck, ChevronDown, FileUp, Mic, Plus, Square, Trash2, X } from 'lucide-react';
import type { PaperQuestion, PaperSection, PaperSettings, RubricItem, SectionContent } from '@/services/assessment-paper.service';
import type { CampaignCriterion } from '@/services/post-assessment.service';
import {
  ANSWER_MODE_LABEL,
  answerModeOf,
  AUDIO_MINUTES,
  blockInfo,
  DOCUMENT_TYPES,
  fileProblem,
  formatDuration,
  formatPoints,
  isAudio,
  isVideo,
  materialLabel,
  materialRule,
  needsMaterial,
  newId,
  PAPER_LIMITS,
  parsePoints,
  pointsOf,
  questionProblem,
  SOURCES,
  VIDEO_MINUTES,
} from '../lib/paper';
import { AnswerRecorder, canRecord, IDLE, localRecorderApi, type RecorderSnapshot } from '../lib/recorder';
import { errorText, levelLabel, shortCompetencyCode } from '../lib/post-assessment';
import { FileChip, MediaPlayer, VoiceLevel } from './media';
import { UploadBar } from './RecorderField';

/** A change applied to what the block holds now, so an undo a few seconds later never brings back old text. */
export type Update<T> = (change: (current: T) => T) => void;

const criterionName = (c: CampaignCriterion) => `${shortCompetencyCode(c.competencyCode)} ${c.competencyName}`;

/** Everything a block is made of, in the order it is thought of: the task, how it is answered, the file, the scores. */
export function SectionEditor({ section, content, criteria, onChange, onUpload, onRemoveFile, onPickQuestions }: {
  section: PaperSection;
  content: SectionContent;
  criteria: CampaignCriterion[];
  onChange: Update<SectionContent>;
  onUpload: (file: File, onProgress: (percent: number) => void, signal: AbortSignal) => Promise<void>;
  onRemoveFile: () => Promise<void>;
  onPickQuestions: () => void;
}) {
  const choice = section.kind === 'MULTIPLE_CHOICE';
  const set = (patch: Partial<SectionContent>) => onChange((current) => ({ ...current, ...patch }));
  const total = formatPoints(pointsOf(section.kind, content));
  return (
    <div className="pas-editor">
      <div className="pas-field">
        <label htmlFor={`title-${section.id}`}>Tên khối</label>
        <input
          id={`title-${section.id}`}
          className="pas-input"
          value={content.title}
          maxLength={PAPER_LIMITS.title}
          placeholder={blockInfo(section.kind).label}
          onChange={(e) => set({ title: e.target.value })}
        />
      </div>
      <div className="pas-field">
        <label htmlFor={`prompt-${section.id}`}>{choice ? 'Hướng dẫn (nếu có)' : 'Đề bài'}</label>
        <textarea
          id={`prompt-${section.id}`}
          className={choice ? 'pas-textarea pas-textarea--short' : 'pas-textarea pas-textarea--prompt'}
          value={content.prompt}
          maxLength={PAPER_LIMITS.prompt}
          onChange={(e) => set({ prompt: e.target.value })}
        />
      </div>

      {!choice && needsMaterial(section.kind) && <MaterialField section={section} onUpload={onUpload} onRemove={onRemoveFile} />}
      {!choice && <SettingsFields section={section} settings={content.settings} onChange={(settings) => set({ settings })} />}
      {!choice && !needsMaterial(section.kind) && <MaterialField section={section} onUpload={onUpload} onRemove={onRemoveFile} />}

      {choice ? (
        <QuestionList questions={content.questions} criteria={criteria} total={total} onChange={(change) => onChange((c) => ({ ...c, questions: change(c.questions) }))} onPick={onPickQuestions} />
      ) : (
        <RubricEditor rubric={content.rubric} criteria={criteria} total={total} onChange={(change) => onChange((c) => ({ ...c, rubric: change(c.rubric) }))} />
      )}
    </div>
  );
}

// ----- How it is answered ------------------------------------------------------------

function Segments<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  return (
    <div className="pas-setting" role="group" aria-label={label}>
      <span className="pas-label">{label}</span>
      <div className="pas-seg">
        {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
      </div>
    </div>
  );
}

function SettingsFields({ section, settings, onChange }: { section: PaperSection; settings: PaperSettings; onChange: (settings: PaperSettings) => void }) {
  const info = blockInfo(section.kind);
  const mode = answerModeOf({ kind: section.kind, settings });
  const minutes = mode === 'AUDIO' ? AUDIO_MINUTES : VIDEO_MINUTES;
  const maxMinutes = settings.maxMinutes ?? minutes[1]!;
  const types = settings.documentTypes ?? [];
  const recording = mode === 'AUDIO' || mode === 'VIDEO';
  if (info.answerModes.length === 1 && mode === 'TEXT') return null;
  return (
    <fieldset className="pas-settings">
      <legend>Cách trả lời</legend>
      {info.answerModes.length > 1 && (
        <Segments
          label="Trả lời bằng"
          value={mode}
          options={info.answerModes.map((m) => ({ value: m, label: ANSWER_MODE_LABEL[m] }))}
          // The other way of answering has its own limits: the server fills them in.
          onChange={(answerMode) => onChange({ answerMode })}
        />
      )}
      {mode === 'FILE' && (
        <>
          <div className="pas-setting" role="group" aria-label="Loại file nhận">
            <span className="pas-label">Loại file nhận</span>
            <div className="pas-checks">
              {DOCUMENT_TYPES.map((type) => {
                const on = types.includes(type.value);
                return (
                  <button
                    key={type.value}
                    type="button"
                    className="pas-chip"
                    aria-pressed={on}
                    // At least one type stays: a block that takes no file cannot be answered.
                    disabled={on && types.length === 1}
                    onClick={() => onChange({ ...settings, documentTypes: on ? types.filter((t) => t !== type.value) : [...types, type.value] })}
                  >
                    {type.label}
                  </button>
                );
              })}
            </div>
          </div>
          <Segments
            label="Số file tối đa"
            value={settings.maxFiles ?? PAPER_LIMITS.maxFiles}
            options={Array.from({ length: PAPER_LIMITS.maxFiles }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
            onChange={(maxFiles) => onChange({ ...settings, maxFiles })}
          />
        </>
      )}
      {section.kind === 'VIDEO_PRESENTATION' && (
        <Segments label="Quay" value={settings.source ?? 'CAMERA'} options={SOURCES} onChange={(source) => onChange({ ...settings, source })} />
      )}
      {recording && (
        <>
          <Segments
            label="Dài tối đa (phút)"
            value={maxMinutes}
            options={[...new Set([...minutes, maxMinutes])].sort((a, b) => a - b).map((m) => ({ value: m, label: String(m) }))}
            onChange={(value) => onChange({ ...settings, maxMinutes: value })}
          />
          <label className="pas-switch">
            <input type="checkbox" checked={settings.allowUpload ?? true} onChange={(e) => onChange({ ...settings, allowUpload: e.target.checked })} />
            <span>Nhận cả file {mode === 'AUDIO' ? 'ghi âm' : 'video'} có sẵn (quay bằng điện thoại)</span>
          </label>
        </>
      )}
    </fieldset>
  );
}

// ----- The block's own file --------------------------------------------------------------

function MaterialField({ section, onUpload, onRemove }: {
  section: PaperSection;
  onUpload: (file: File, onProgress: (percent: number) => void, signal: AbortSignal) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const rule = materialRule(section.kind)!;
  const audio = section.kind === 'AUDIO_SCENARIO';
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  useEffect(() => () => abort.current?.abort(), []);

  const send = async (file: File | undefined) => {
    if (!file || percent !== null) return;
    const problem = fileProblem(file, rule);
    setError(problem);
    if (problem) return;
    abort.current = new AbortController();
    setPercent(0);
    try {
      await onUpload(file, setPercent, abort.current.signal);
    } catch (e) {
      if (!abort.current.signal.aborted) setError(errorText(e, 'Chưa tải được file. Vui lòng thử lại.'));
    } finally {
      setPercent(null);
    }
  };

  const remove = async () => {
    setRemoving(true);
    setError(null);
    try {
      await onRemove();
    } catch (e) {
      setError(errorText(e, 'Chưa bỏ được file.'));
    } finally {
      setRemoving(false);
    }
  };

  const file = section.material;
  return (
    <div className="pas-field">
      <span className="pas-label">{materialLabel(section.kind)}</span>
      {file && (isAudio(file) || isVideo(file)) && (
        <div className="pas-material" data-kind={isAudio(file) ? 'audio' : 'video'}><MediaPlayer file={file} label={materialLabel(section.kind)} /></div>
      )}
      {file && <FileChip file={file} removing={removing || percent !== null} onRemove={() => void remove()} />}
      {percent !== null ? (
        <div className="pas-drop is-busy">
          <UploadBar percent={percent} />
          <button type="button" className="pas-linkbtn" onClick={() => abort.current?.abort()}>Hủy tải</button>
        </div>
      ) : (
        <div className="pas-sources" data-compact={file || !needsMaterial(section.kind) ? '' : undefined}>
          <button
            type="button"
            className={`pas-drop${over ? ' is-over' : ''}`}
            onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void send(e.dataTransfer.files[0]);
            }}
          >
            <FileUp size={20} aria-hidden="true" />
            <strong>{file ? 'Thay file khác' : 'Tải file lên'}</strong>
            <small>{rule.label}</small>
          </button>
          {audio && canRecord() && <AuthorVoice onFile={(recorded) => void send(recorded)} />}
        </div>
      )}
      {error && <p className="pas-inline-error" role="alert">{error}</p>}
      <input
        ref={input}
        type="file"
        hidden
        accept={rule.extensions.join(',')}
        onChange={(event) => {
          void send(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </div>
  );
}

/** The author says the scenario themselves: kept in the browser until it is stopped, then sent like a chosen file. */
function AuthorVoice({ onFile }: { onFile: (file: File) => void }) {
  const [state, setState] = useState<RecorderSnapshot>(IDLE);
  const recorder = useRef<AnswerRecorder | null>(null);
  useEffect(() => () => recorder.current?.dispose(), []);

  const start = async () => {
    recorder.current?.dispose();
    recorder.current = new AnswerRecorder({
      mode: 'AUDIO',
      source: 'CAMERA',
      maxMs: 10 * 60_000,
      api: localRecorderApi('tinh-huong', onFile),
      onChange: setState,
      onDone: () => undefined,
    });
    if (await recorder.current.prepare()) await recorder.current.start();
  };

  if (state.phase === 'recording' || state.phase === 'finishing') {
    return (
      <div className="pas-drop is-busy">
        <span className="pas-rec__time" role="timer" aria-label="Đã ghi">{formatDuration(state.elapsedMs)}</span>
        {state.audio && <VoiceLevel stream={state.audio} />}
        <button type="button" className="pas-btn pas-btn--rec pas-btn--small" onClick={() => void recorder.current?.stop()}><Square size={12} fill="currentColor" aria-hidden="true" />Dừng và dùng</button>
        <button type="button" className="pas-linkbtn" onClick={() => recorder.current?.cancel()}>Bỏ</button>
      </div>
    );
  }
  return (
    <button type="button" className="pas-drop" disabled={state.phase === 'asking'} onClick={() => void start()}>
      <Mic size={20} aria-hidden="true" />
      <strong>Ghi âm tại đây</strong>
      <small>{state.error ?? 'Đọc tình huống, tối đa 10 phút'}</small>
    </button>
  );
}

// ----- Points and criteria ------------------------------------------------------------------

/** Keeps what is typed; only a number the server takes goes up. */
function PointsInput({ value, label, onChange }: { value: number; label: string; onChange: (points: number) => void }) {
  const [text, setText] = useState(formatPoints(value));
  const shown = parsePoints(text) === value ? text : formatPoints(value);
  const [editing, setEditing] = useState(false);
  const invalid = editing && parsePoints(text) === null;
  return (
    <label className="pas-points" title={invalid ? `Từ 0,25 đến ${PAPER_LIMITS.maxPoints}, theo bước 0,25` : undefined}>
      <input
        className="pas-input"
        inputMode="decimal"
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={editing ? text : shown}
        onFocus={(e) => {
          setText(shown);
          setEditing(true);
          e.target.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          const points = parsePoints(e.target.value);
          if (points !== null) onChange(points);
        }}
        onBlur={() => setEditing(false)}
      />
      điểm
    </label>
  );
}

function CriterionSelect({ value, criteria, label, onChange }: {
  value?: string | null; criteria: CampaignCriterion[]; label: string; onChange: (competencyId: string | null) => void;
}) {
  const known = criteria.some((c) => c.competencyId === value);
  return (
    <select
      className="pas-select"
      aria-label={label}
      aria-invalid={!known || undefined}
      value={known ? value! : ''}
      onChange={(e) => onChange(e.target.value || null)}
    >
      {!known && <option value="">Chọn tiêu chí…</option>}
      {criteria.map((c) => <option key={c.competencyId} value={c.competencyId}>{criterionName(c)}</option>)}
    </select>
  );
}

/** Gone at once, back with one click: no "are you sure" for something that can be undone. */
function removeWithUndo<T extends { id: string }>(item: T, index: number, message: string, onChange: Update<T[]>) {
  onChange((list) => list.filter((x) => x.id !== item.id));
  toast.message(message, {
    action: {
      label: 'Hoàn tác',
      onClick: () => onChange((list) => (list.some((x) => x.id === item.id) ? list : [...list.slice(0, index), item, ...list.slice(index)])),
    },
  });
}

function RubricEditor({ rubric, criteria, total, onChange }: {
  rubric: RubricItem[]; criteria: CampaignCriterion[]; total: string; onChange: Update<RubricItem[]>;
}) {
  const patch = (id: string, change: Partial<RubricItem>) => onChange((list) => list.map((r) => (r.id === id ? { ...r, ...change } : r)));
  const unused = criteria.find((c) => !rubric.some((r) => r.competencyId === c.competencyId)) ?? criteria[0];
  const add = () => onChange((list) => [...list, {
    id: newId(), competencyId: unused?.competencyId ?? null, title: unused?.competencyName.slice(0, PAPER_LIMITS.title) ?? '', description: '', maxPoints: 10,
  }]);
  return (
    <section className="pas-group" aria-label="Thang chấm">
      <h3>Thang chấm <small>{total} điểm</small></h3>
      <ul className="pas-rubricrows">
        {rubric.map((item, index) => {
          const target = criteria.find((c) => c.competencyId === item.competencyId);
          return (
            <li key={item.id}>
              <div className="pas-rubricrow__line">
                <input
                  className="pas-input"
                  aria-label={`Mục chấm ${index + 1}`}
                  placeholder="Chấm điều gì?"
                  value={item.title}
                  maxLength={PAPER_LIMITS.title}
                  onChange={(e) => patch(item.id, { title: e.target.value })}
                />
                <PointsInput value={item.maxPoints} label={`Điểm tối đa của mục chấm ${index + 1}`} onChange={(maxPoints) => patch(item.id, { maxPoints })} />
                <button type="button" className="pas-iconbtn pas-iconbtn--danger" aria-label={`Bỏ mục chấm ${index + 1}`} onClick={() => removeWithUndo(item, index, `Đã bỏ mục chấm ${index + 1}.`, onChange)}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="pas-rubricrow__line">
                <CriterionSelect value={item.competencyId} criteria={criteria} label={`Tiêu chí của mục chấm ${index + 1}`} onChange={(competencyId) => patch(item.id, { competencyId })} />
                {target && <span className="pas-muted">Cần đạt: {levelLabel(target.targetLevel)}</span>}
              </div>
              <textarea
                className="pas-textarea pas-textarea--short"
                aria-label={`Thế nào là đạt điểm cao ở mục chấm ${index + 1}`}
                placeholder="Thế nào là đạt điểm cao? (nếu có)"
                value={item.description}
                maxLength={PAPER_LIMITS.rubricText}
                onChange={(e) => patch(item.id, { description: e.target.value })}
              />
            </li>
          );
        })}
      </ul>
      {rubric.length < PAPER_LIMITS.rubricItems && (
        <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" onClick={add}><Plus size={14} aria-hidden="true" />Thêm mục chấm</button>
      )}
    </section>
  );
}

// ----- Questions -----------------------------------------------------------------------------

const emptyQuestion = (competencyId: string | null): PaperQuestion => ({
  id: newId(), competencyId, text: '', points: 1, options: Array.from({ length: 4 }, () => ({ id: newId(), text: '', isCorrect: false })),
});

function QuestionList({ questions, criteria, total, onChange, onPick }: {
  questions: PaperQuestion[]; criteria: CampaignCriterion[]; total: string; onChange: Update<PaperQuestion[]>; onPick: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(questions.length === 1 ? questions[0]!.id : null);
  const full = questions.length >= PAPER_LIMITS.questions;
  const add = () => {
    const question = emptyQuestion(questions.at(-1)?.competencyId ?? criteria[0]?.competencyId ?? null);
    onChange((list) => [...list, question]);
    setOpenId(question.id);
  };
  return (
    <section className="pas-group" aria-label="Câu hỏi">
      <h3>Câu hỏi · {questions.length} <small>{total} điểm</small></h3>
      <ol className="pas-qrows">
        {questions.map((question, index) => (
          <QuestionRow
            key={question.id}
            question={question}
            number={index + 1}
            criteria={criteria}
            open={openId === question.id}
            onToggle={() => setOpenId((id) => (id === question.id ? null : question.id))}
            onChange={(change) => onChange((list) => list.map((q) => (q.id === question.id ? { ...q, ...change } : q)))}
            onRemove={() => removeWithUndo(question, index, `Đã xóa câu ${index + 1}.`, onChange)}
          />
        ))}
      </ol>
      {full ? <p className="pas-muted">Một khối có tối đa {PAPER_LIMITS.questions} câu.</p> : (
        <div className="pas-actions">
          <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" onClick={add}><Plus size={14} aria-hidden="true" />Thêm câu hỏi</button>
          <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" onClick={onPick}><BookOpenCheck size={14} aria-hidden="true" />Lấy câu hỏi từ khóa học</button>
        </div>
      )}
    </section>
  );
}

function QuestionRow({ question, number, criteria, open, onToggle, onChange, onRemove }: {
  question: PaperQuestion; number: number; criteria: CampaignCriterion[]; open: boolean;
  onToggle: () => void; onChange: (change: Partial<PaperQuestion>) => void; onRemove: () => void;
}) {
  const problem = useMemo(() => questionProblem(question, criteria), [question, criteria]);
  const bodyId = `question-${question.id}`;
  return (
    <li className="pas-qrow" data-open={open || undefined}>
      <div className="pas-qrow__head">
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span className="pas-qrow__num">{number}</span>
          <span className="pas-qrow__text">{question.text.trim() || 'Câu hỏi mới'}</span>
          {problem && !open && <span className="pas-qrow__bad">{problem}</span>}
          <span className="pas-muted">{formatPoints(question.points)} điểm</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        <button type="button" className="pas-iconbtn pas-iconbtn--danger" aria-label={`Xóa câu ${number}`} onClick={onRemove}><Trash2 size={16} aria-hidden="true" /></button>
      </div>
      {open && (
        <div className="pas-qrow__body" id={bodyId}>
          <Field label={`Câu hỏi ${number}`}>
            <textarea className="pas-textarea pas-textarea--short" value={question.text} maxLength={PAPER_LIMITS.question} onChange={(e) => onChange({ text: e.target.value })} />
          </Field>
          <fieldset className="pas-optionrows">
            <legend>Phương án · chọn đáp án đúng</legend>
            {question.options.map((option, i) => (
              <div key={option.id} className={option.isCorrect ? 'is-correct' : undefined}>
                <input
                  type="radio"
                  name={`correct-${question.id}`}
                  aria-label={`Phương án ${i + 1} là đáp án đúng`}
                  checked={option.isCorrect === true}
                  onChange={() => onChange({ options: question.options.map((o) => ({ ...o, isCorrect: o.id === option.id })) })}
                />
                <input
                  className="pas-input"
                  aria-label={`Phương án ${i + 1}`}
                  placeholder={`Phương án ${i + 1}`}
                  value={option.text}
                  maxLength={PAPER_LIMITS.option}
                  onChange={(e) => onChange({ options: question.options.map((o) => (o.id === option.id ? { ...o, text: e.target.value } : o)) })}
                />
                <button
                  type="button"
                  className="pas-iconbtn"
                  disabled={question.options.length <= PAPER_LIMITS.minOptions}
                  aria-label={`Bỏ phương án ${i + 1}`}
                  onClick={() => onChange({ options: question.options.filter((o) => o.id !== option.id) })}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            ))}
            {question.options.length < PAPER_LIMITS.maxOptions && (
              <button type="button" className="pas-linkbtn" onClick={() => onChange({ options: [...question.options, { id: newId(), text: '', isCorrect: false }] })}>+ Thêm phương án</button>
            )}
          </fieldset>
          <div className="pas-rubricrow__line">
            <CriterionSelect value={question.competencyId} criteria={criteria} label={`Tiêu chí của câu ${number}`} onChange={(competencyId) => onChange({ competencyId })} />
            <PointsInput value={question.points} label={`Điểm của câu ${number}`} onChange={(points) => onChange({ points })} />
          </div>
          {problem && <p className="pas-inline-error">{problem}.</p>}
        </div>
      )}
    </li>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="pas-field"><span className="pas-label">{label}</span>{children}</label>;
}
