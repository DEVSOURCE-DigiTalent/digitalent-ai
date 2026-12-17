import { useId, useRef, useState, type ReactNode } from 'react';
import { Check, ClipboardList, FileUp, Headphones, ListChecks, MonitorPlay, PenLine, Plus, Video, X } from 'lucide-react';
import type { AnswerFile, PaperSection, SectionKind, SubmissionAnswer } from '@/services/assessment-paper.service';
import {
  answerModeOf,
  blockInfo,
  documentRule,
  fileProblem,
  formatPoints,
  isAudio,
  isVideo,
  PAPER_LIMITS,
  type AnswerDraft,
} from '../lib/paper';
import type { RecorderApi } from '../lib/recorder';
import { errorText } from '../lib/post-assessment';
import { AnswerFiles, FileChip, MediaPlayer } from './media';
import { RecorderField, UploadBar } from './RecorderField';

const ICONS: Record<SectionKind, typeof Check> = {
  MULTIPLE_CHOICE: ListChecks,
  ESSAY: PenLine,
  FILE_UPLOAD: FileUp,
  VIDEO_PRESENTATION: Video,
  AUDIO_SCENARIO: Headphones,
  VIDEO_SCENARIO: MonitorPlay,
};

export function BlockIcon({ kind, size = 'md' }: { kind: SectionKind; size?: 'sm' | 'md' }) {
  const Icon = ICONS[kind] ?? ClipboardList;
  return <span className={`pas-bicon pas-bicon--${size}`} data-kind={kind} aria-hidden="true"><Icon size={size === 'sm' ? 14 : 18} /></span>;
}

/** The blocks of a paper as small icons with their names for screen readers: "Nộp file, Tự luận". */
export function BlockKinds({ kinds, named = false }: { kinds: SectionKind[]; named?: boolean }) {
  if (named) {
    return (
      <span className="pas-kinds pas-kinds--named">
        {kinds.map((kind, i) => <span key={`${kind}-${i}`}><BlockIcon kind={kind} size="sm" />{blockInfo(kind).label}</span>)}
      </span>
    );
  }
  return (
    <span className="pas-kinds" role="img" aria-label={kinds.map((k) => blockInfo(k).label).join(', ')}>
      {kinds.map((kind, i) => <BlockIcon key={`${kind}-${i}`} kind={kind} size="sm" />)}
    </span>
  );
}

/** A block as it is read: number, title, points, the task, the file to work from, then what `children` adds. */
export function BlockCard({ section, number, badge, id, children }: {
  section: PaperSection; number: number; badge?: ReactNode; id?: string; children: ReactNode;
}) {
  const label = blockInfo(section.kind).label;
  return (
    <section className="pas-card pas-block" id={id} aria-labelledby={`${id ?? section.id}-title`} tabIndex={-1}>
      <header className="pas-block__head">
        <BlockIcon kind={section.kind} />
        <div>
          <h2 id={`${id ?? section.id}-title`}>{number}. {section.title}</h2>
          <p>{section.title !== label && `${label} · `}{formatPoints(section.points)} điểm</p>
        </div>
        {badge}
      </header>
      {section.prompt && <p className="pas-prompt">{section.prompt}</p>}
      {section.material && <Material section={section} />}
      {children}
    </section>
  );
}

function Material({ section }: { section: PaperSection }) {
  const file = section.material!;
  if (isAudio(file) || isVideo(file)) {
    return (
      <div className="pas-material" data-kind={isAudio(file) ? 'audio' : 'video'}>
        <MediaPlayer file={file} label={isAudio(file) ? 'Audio tình huống' : 'Video tình huống'} />
      </div>
    );
  }
  return <div className="pas-filelist"><span className="pas-label">File đề bài</span><FileChip file={file} /></div>;
}

// ----- Answering ----------------------------------------------------------------

/** What a block needs to send files and recordings; null on the author's preview. */
export interface AnswerMedia {
  recorder: (sectionId: string) => RecorderApi;
  upload: (sectionId: string, file: File, onProgress: (percent: number) => void) => Promise<void>;
  remove: (sectionId: string, fileId: string) => Promise<void>;
  stored: (sectionId: string, files: AnswerFile[]) => void;
  busy: (sectionId: string, busy: boolean) => void;
}

export function AnswerControl({ section, draft, files, media, disabled, onText, onChoice }: {
  section: PaperSection;
  draft: AnswerDraft;
  files: AnswerFile[];
  media: AnswerMedia | null;
  disabled?: boolean;
  onText: (sectionId: string, text: string) => void;
  onChoice: (questionId: string, optionId: string) => void;
}) {
  const mode = answerModeOf(section);
  const scoring = section.rubric.length > 0 && (
    <p className="pas-scoring">Chấm theo: {section.rubric.map((r) => `${r.title} (${formatPoints(r.maxPoints)} điểm)`).join(' · ')}</p>
  );
  if (mode === 'CHOICE') {
    return <Choices section={section} chosen={draft.choices} disabled={disabled} onChoice={onChoice} />;
  }
  if (mode === 'TEXT') {
    const text = draft.texts[section.id] ?? '';
    return (
      <>
        <div className="pas-field">
          <label htmlFor={`answer-${section.id}`}>Bài làm của bạn</label>
          <textarea
            id={`answer-${section.id}`}
            className="pas-textarea pas-textarea--answer"
            value={text}
            maxLength={PAPER_LIMITS.answer}
            disabled={disabled}
            onChange={(e) => onText(section.id, e.target.value)}
          />
          {text.length > PAPER_LIMITS.answer - 1000 && <small>{text.length.toLocaleString('vi-VN')} / {PAPER_LIMITS.answer.toLocaleString('vi-VN')} ký tự</small>}
        </div>
        {scoring}
      </>
    );
  }
  if (mode === 'FILE') {
    return <><Documents section={section} files={files} media={media} disabled={disabled} />{scoring}</>;
  }
  const upload = media && section.settings.allowUpload
    ? (file: File, onProgress: (percent: number) => void) => media.upload(section.id, file, onProgress)
    : undefined;
  return (
    <>
      <RecorderField
        mode={mode}
        source={section.settings.source ?? 'CAMERA'}
        maxMinutes={section.settings.maxMinutes ?? 5}
        files={files}
        api={media ? media.recorder(section.id) : null}
        disabled={disabled}
        onDone={(stored) => media?.stored(section.id, stored)}
        onUpload={upload}
        onBusyChange={(busy) => media?.busy(section.id, busy)}
      />
      {scoring}
    </>
  );
}

function Choices({ section, chosen, disabled, onChoice }: {
  section: PaperSection; chosen: Record<string, string>; disabled?: boolean; onChoice: (questionId: string, optionId: string) => void;
}) {
  return (
    <ol className="pas-questions">
      {section.questions.map((question, index) => (
        <li key={question.id}>
          <fieldset disabled={disabled}>
            <legend><span>{index + 1}.</span> {question.text}</legend>
            {question.options.map((option) => (
              <label key={option.id} className="pas-option">
                <input
                  type="radio"
                  name={`q-${question.id}`}
                  checked={chosen[question.id] === option.id}
                  onChange={() => onChoice(question.id, option.id)}
                />
                <span>{option.text}</span>
              </label>
            ))}
          </fieldset>
        </li>
      ))}
    </ol>
  );
}

/** "Nộp file": choose or drop, one upload after the other, each refused with its own reason. */
function Documents({ section, files, media, disabled }: { section: PaperSection; files: AnswerFile[]; media: AnswerMedia | null; disabled?: boolean }) {
  const rule = documentRule(section.settings.documentTypes ?? []);
  const maxFiles = section.settings.maxFiles ?? PAPER_LIMITS.maxFiles;
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<{ name: string; percent: number } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const room = maxFiles - files.length;

  const add = async (picked: File[]) => {
    if (!media || disabled || uploading || picked.length === 0) return;
    const problems: string[] = [];
    const accepted = picked.slice(0, Math.max(0, room));
    if (picked.length > accepted.length) problems.push(`Phần này nhận tối đa ${maxFiles} file.`);
    media.busy(section.id, true);
    for (const file of accepted) {
      const problem = fileProblem(file, rule);
      if (problem) {
        problems.push(`${file.name}: ${problem}`);
        continue;
      }
      setUploading({ name: file.name, percent: 0 });
      try {
        await media.upload(section.id, file, (percent) => setUploading({ name: file.name, percent }));
      } catch (error) {
        problems.push(`${file.name}: ${errorText(error, 'Chưa tải được. Vui lòng thử lại.')}`);
      }
    }
    setUploading(null);
    setErrors(problems);
    media.busy(section.id, false);
  };

  const remove = async (fileId: string) => {
    if (!media) return;
    setRemoving(fileId);
    setErrors([]);
    try {
      await media.remove(section.id, fileId);
    } catch (error) {
      setErrors([errorText(error, 'Chưa bỏ được file.')]);
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div className="pas-docs">
      {files.length > 0 && (
        <div className="pas-filelist">
          {files.map((f) => f.file && (
            <FileChip key={f.id} file={f.file} removing={removing === f.id} onRemove={disabled ? undefined : () => void remove(f.id)} />
          ))}
        </div>
      )}
      {uploading ? (
        <div className="pas-drop is-busy"><span>{uploading.name}</span><UploadBar percent={uploading.percent} /></div>
      ) : !disabled && room > 0 && (
        <button
          type="button"
          className={`pas-drop${over ? ' is-over' : ''}`}
          disabled={!media}
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void add([...e.dataTransfer.files]);
          }}
        >
          <FileUp size={20} aria-hidden="true" />
          <strong>{files.length === 0 ? 'Chọn file' : 'Thêm file'}</strong>
          <small>{rule.label}{maxFiles > 1 ? ` · ${files.length}/${maxFiles} file` : ''}</small>
        </button>
      )}
      {errors.map((error) => <p key={error} className="pas-inline-error" role="alert">{error}</p>)}
      <input
        ref={input}
        type="file"
        hidden
        multiple={room > 1}
        accept={rule.extensions.join(',')}
        onChange={(event) => {
          void add([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
    </div>
  );
}

// ----- Reading what was answered ---------------------------------------------------

/** Questions with the right answer marked, and what was picked when an answer is given. */
export function QuestionKey({ section, answer }: { section: PaperSection; answer?: SubmissionAnswer }) {
  return (
    <ol className="pas-questions pas-questions--key">
      {section.questions.map((question, index) => {
        const choice = answer?.choices.find((c) => c.questionId === question.id);
        return (
          <li key={question.id}>
            <p className="pas-questions__text">
              <span>{index + 1}.</span> {question.text}
              {choice && (
                <b className={choice.isCorrect ? 'is-ok' : 'is-bad'}>{formatPoints(choice.points)}/{formatPoints(question.points)} điểm</b>
              )}
            </p>
            <ul>
              {question.options.map((option) => {
                const picked = choice?.optionId === option.id;
                const tone = option.isCorrect ? 'is-ok' : picked ? 'is-bad' : undefined;
                return (
                  <li key={option.id} className={tone}>
                    {option.isCorrect ? <Check size={15} aria-label="Đáp án đúng" /> : picked ? <X size={15} aria-label="Sai" /> : <i aria-hidden="true" />}
                    <span>{option.text}</span>
                    {picked && <small>Đã chọn</small>}
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

/** The score sheet of a block, to read. */
export function RubricList({ section, names }: { section: PaperSection; names?: Map<string, string> }) {
  const id = useId();
  if (section.rubric.length === 0) return null;
  return (
    <div className="pas-sheet">
      <h3 id={id}>Thang chấm</h3>
      <ul aria-labelledby={id}>
        {section.rubric.map((item) => (
          <li key={item.id}>
            <span>
              <b>{item.title}</b>
              {/* the criterion only when the line is not already named after it */}
              {item.competencyId && names?.get(item.competencyId) && names.get(item.competencyId) !== item.title.trim() && <small>{names.get(item.competencyId)}</small>}
              {item.description && <span className="pas-sheet__text">{item.description}</span>}
            </span>
            <strong>{formatPoints(item.maxPoints)} điểm</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What an employee handed in for a person-graded block. */
export function AnswerContent({ section, text, files }: { section: PaperSection; text?: string | null; files: AnswerFile[] }) {
  if (answerModeOf(section) === 'TEXT') {
    return <p className="pas-answer">{text?.trim() || 'Không có câu trả lời.'}</p>;
  }
  return files.length > 0 ? <AnswerFiles files={files} /> : <p className="pas-muted">Không có file.</p>;
}

/** The cards of "Thêm khối". */
export function BlockMenu({ disabled, onPick, blocks }: { disabled?: boolean; onPick: (kind: SectionKind) => void; blocks: { kind: SectionKind; label: string; hint: string }[] }) {
  return (
    <ul className="pas-blockmenu">
      {blocks.map((block) => (
        <li key={block.kind}>
          <button type="button" disabled={disabled} onClick={() => onPick(block.kind)}>
            <BlockIcon kind={block.kind} />
            <span><b>{block.label}</b><small>{block.hint}</small></span>
            <Plus size={16} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
