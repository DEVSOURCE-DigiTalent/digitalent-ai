import { useRealtimeHold } from '@/hooks/use-realtime-hold';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, UNSAFE_DataRouterContext, useBlocker, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarClock, Check, CircleAlert, Lock, ShieldCheck } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useCurrentUser } from '@/hooks/use-current-user';
import { MY_ASSESSMENT_KEYS, useMyAssessment, useStartAssessment, useStoreAnswerFiles, useSubmitAssessment } from '@/hooks/use-my-assessments';
import { myAssessmentService, type AnswerFile, type MyPaperDetail, type PaperSection } from '@/services/assessment-paper.service';
import { AnswerContent, AnswerControl, BlockCard, BlockIcon, type AnswerMedia } from '../components/blocks';
import { DeviceCheck } from '../components/DeviceCheck';
import { LoadError, Pill } from '../components/parts';
import { Stamp } from '../components/PaperTicket';
import { useActiveBlock } from '../components/use-active-block';
import { WorkRoad } from '../components/WorkRoad';
import {
  answersToSend, blockInfo, campaignOf, clearDraft, devicesFor, draftKey, emptyDraft, equipmentFor, isSubmitted, KIND_HINT, missingIn, paperDue,
  readDraft, seenKey, stampOf, writeDraft, type AnswerDraft,
} from '../lib/paper';
import { errorText, formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-grading.css';
import '../post-assessment-me.css';

/**
 * EM-18: the employee's own paper. What it asks for first; then the blocks, answered in any order and over several visits
 * (text and choices stay on this device, files and recordings go up at once); handed in once, all at once.
 */
export function MyAssessmentPage() {
  const { assignmentId } = useParams();
  const { data, isLoading, isError, error } = useMyAssessment(assignmentId);
  return (
    <div className="pas-page pas-page--me">
      <Link className="pas-back" to={POST_ASSESSMENT_PATHS.mine}><ArrowLeft size={15} aria-hidden="true" />Bài đánh giá</Link>
      {isLoading ? (
        <div className="pas-card pas-skel-card" role="status" aria-label="Đang tải bài đánh giá"><span className="pas-skel pas-skel--name" /><span className="pas-skel pas-skel--line" /></div>
      ) : isError || !data ? <LoadError error={error} fallback="Không tìm thấy bài đánh giá." /> : <Paper key={data.id} paper={data} />}
    </div>
  );
}

function Paper({ paper }: { paper: MyPaperDetail }) {
  const due = paperDue(paper);
  // Handing in unmounts the workspace; the stamp that then lands on the paper is the one moment of the flow that overshoots.
  const wasWorking = useRef(false);
  if (paper.status === 'IN_PROGRESS') wasWorking.current = true;
  const justSent = isSubmitted(paper.status) && wasWorking.current;
  const stamp = isSubmitted(paper.status) && !paper.result ? stampOf(paper.status) : null;
  const head = (
    <header className="pas-head">
      <div>
        <div className="pas-head__title">
          <h1>{paper.title}</h1>
          {paper.status === 'CANCELLED' ? <Pill tone="neutral">Đã thu hồi</Pill>
            : stamp ? <Stamp tone={stamp.tone} drop={justSent}>{stamp.text}</Stamp>
              : paper.result ? null : <Pill tone={due.tone}>{due.text}</Pill>}
        </div>
        <p>{[campaignOf(paper), paper.assignedByName && `${paper.assignedByName} giao`, !isSubmitted(paper.status) && `Hạn nộp ${formatDay(paper.dueAt)}`].filter(Boolean).join(' · ')}</p>
      </div>
    </header>
  );
  if (paper.status === 'CANCELLED') {
    return <>{head}<p className="pas-lock"><Lock size={15} aria-hidden="true" />Bài này đã được thu hồi{paper.cancelReason ? `: ${paper.cancelReason}` : '.'}</p></>;
  }
  if (paper.status === 'EXPIRED') {
    return <>{head}<p className="pas-lock"><Lock size={15} aria-hidden="true" />Bạn không nộp bài trước hạn {formatDay(paper.dueAt)}. Kết quả ghi là không nộp.</p></>;
  }
  if (isSubmitted(paper.status)) return <>{head}{paper.result && <Result paper={paper} />}<Submitted paper={paper} folded={Boolean(paper.result)} /></>;
  if (paper.status === 'ASSIGNED') return <>{head}<Intro paper={paper} /></>;
  return <>{head}<Workspace paper={paper} /></>;
}

const CLOSED = 'Đã hết hạn nộp. Hãy nhờ người giao bài gia hạn cho bạn.';

/** Before it is started: the parts of the paper in order, what it needs, and a quick check of the camera and microphone. */
function Intro({ paper }: { paper: MyPaperDetail }) {
  const start = useStartAssessment(paper.id);
  const devices = devicesFor(paper.sectionKinds);
  const begin = async () => {
    try {
      await start.mutateAsync();
      window.scrollTo({ top: 0 });
    } catch (error) {
      toast.error(errorText(error, 'Chưa mở được bài.'));
    }
  };
  return (
    <section className="pas-card pas-intro">
      {paper.instructions && <p className="pas-prompt">{paper.instructions}</p>}
      <ol className="pas-parts" aria-label="Các phần của bài">
        {paper.sectionKinds.map((kind, index) => (
          <li key={`${kind}-${index}`}>
            <BlockIcon kind={kind} />
            <span><b>{blockInfo(kind).label}</b><small>{KIND_HINT[kind]}</small></span>
          </li>
        ))}
      </ol>
      <ul className="pas-intro__facts">
        <li><CalendarClock size={16} aria-hidden="true" /><span>Bạn có thể thoát ra và làm tiếp đến hết {formatDay(paper.dueAt)}.</span></li>
        <li><ShieldCheck size={16} aria-hidden="true" /><span>Chỉ nộp được một lần. Nộp rồi không sửa được.</span></li>
      </ul>
      {devices.micro && <DeviceCheck camera={devices.camera} />}
      {paper.canAnswer ? (
        <button type="button" className="pas-btn pas-btn--primary pas-btn--big" disabled={start.isPending} onClick={() => void begin()}>{start.isPending ? 'Đang mở…' : 'Bắt đầu làm'}</button>
      ) : <p className="pas-lock"><Lock size={15} aria-hidden="true" />{CLOSED}</p>}
    </section>
  );
}

const filesOf = (paper: MyPaperDetail, sectionId: string): AnswerFile[] => paper.answers.find((a) => a.sectionId === sectionId)?.files ?? [];

const clock = (at: number) => new Date(at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

function Workspace({ paper }: { paper: MyPaperDetail }) {
  const userId = useCurrentUser((s) => s.user?.id);
  const key = draftKey(userId, paper.id);
  // Mounted only while the paper is being answered: nothing is reloaded under the writer.
  useRealtimeHold(true);
  const [draft, setDraft] = useState<AnswerDraft>(() => readDraft(key) ?? emptyDraft());
  const [kept, setKept] = useState(true);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [busyBlocks, setBusyBlocks] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [tried, setTried] = useState(false);
  const submit = useSubmitAssessment(paper.id);
  const storeFiles = useStoreAnswerFiles(paper.id);
  const store = useRef(storeFiles);
  store.current = storeFiles;
  const dataRouter = useContext(UNSAFE_DataRouterContext);
  const queryClient = useQueryClient();
  const { sections } = paper;
  const open = paper.canAnswer;
  const busy = busyBlocks.length > 0;
  const active = useActiveBlock(sections.map((s) => s.id));

  // Saved 400 ms after the last key; leaving sooner writes what is pending at once.
  const pending = useRef<(() => void) | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return undefined;
    }
    const save = () => {
      pending.current = null;
      const ok = writeDraft(key, draft);
      setKept(ok);
      if (ok) setSavedAt(Date.now());
    };
    pending.current = save;
    const timer = window.setTimeout(save, 400);
    return () => window.clearTimeout(timer);
  }, [draft, key]);
  useEffect(() => {
    const flush = () => pending.current?.();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  // The due date passes while the page is open: it closes by itself instead of refusing the whole paper at the end.
  useEffect(() => {
    if (!open) return undefined;
    const left = Date.parse(paper.dueAt) - Date.now();
    if (left > 2 ** 31 - 1) return undefined;
    const timer = window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: MY_ASSESSMENT_KEYS.all }), Math.max(0, left) + 1500);
    return () => window.clearTimeout(timer);
  }, [open, paper.dueAt, queryClient]);

  useEffect(() => {
    if (!busy) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  const media = useMemo<AnswerMedia>(() => ({
    recorder: (sectionId) => ({
      start: (tracks) => myAssessmentService.startRecording(paper.id, sectionId, tracks),
      append: (fileId, seq, chunk) => myAssessmentService.appendChunk(paper.id, fileId, seq, chunk),
      end: (fileId, count, durationMs) => myAssessmentService.endRecording(paper.id, fileId, count, durationMs),
    }),
    upload: async (sectionId, file, onProgress) => store.current(sectionId, await myAssessmentService.uploadFile(paper.id, sectionId, file, onProgress)),
    remove: async (sectionId, fileId) => store.current(sectionId, await myAssessmentService.removeFile(paper.id, fileId)),
    stored: (sectionId, files) => store.current(sectionId, files),
    busy: (sectionId, on) => setBusyBlocks((list) => (on === list.includes(sectionId) ? list : on ? [...list, sectionId] : list.filter((id) => id !== sectionId))),
  }), [paper.id]);

  const missing = new Map(sections.map((s) => [s.id, missingIn(s, draft, filesOf(paper, s.id))]));
  const left = sections.filter((s) => missing.get(s.id));
  const equipment = equipmentFor(sections);

  const goTo = (section: PaperSection) => {
    const block = document.getElementById(`block-${section.id}`);
    block?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    block?.focus({ preventScroll: true });
  };
  const press = () => {
    setTried(true);
    if (left.length > 0) goTo(left[0]!);
    else setConfirming(true);
  };
  const send = async () => {
    try {
      await submit.mutateAsync(answersToSend(sections, draft));
      pending.current = null;
      clearDraft(key);
      toast.success('Đã nộp bài.');
      window.scrollTo({ top: 0 });
    } catch (error) {
      setConfirming(false);
      toast.error(errorText(error, 'Chưa nộp được bài. Vui lòng thử lại.'));
    }
  };

  return (
    <div className="pas-work">
      {dataRouter && <LeaveGuard active={busy} />}
      <div className="pas-work__main">
        {!open && <p className="pas-lock"><Lock size={15} aria-hidden="true" />{CLOSED}</p>}
        {paper.instructions && <p className="pas-prompt pas-card">{paper.instructions}</p>}
        {open && equipment.length > 0 && <p className="pas-note">Bài này cần {equipment.join(' và ')}. Hãy ngồi nơi yên tĩnh khi ghi.</p>}
        {sections.map((section, index) => {
          const problem = missing.get(section.id);
          return (
            <BlockCard
              key={section.id}
              id={`block-${section.id}`}
              section={section}
              number={index + 1}
              badge={!problem ? <Pill tone="ok"><Check size={12} aria-hidden="true" />Xong</Pill> : tried ? <Pill tone="bad">{problem}</Pill> : undefined}
            >
              <AnswerControl
                section={section}
                draft={draft}
                files={filesOf(paper, section.id)}
                media={media}
                disabled={!open || submit.isPending}
                onText={(id, text) => setDraft((d) => ({ ...d, texts: { ...d.texts, [id]: text } }))}
                onChoice={(q, o) => setDraft((d) => ({ ...d, choices: { ...d.choices, [q]: o } }))}
              />
            </BlockCard>
          );
        })}
      </div>

      <aside className="pas-work__side" aria-label="Tiến độ bài làm">
        <div className="pas-card pas-sidebox">
          <p className="pas-flat"><strong>{sections.length - left.length}/{sections.length}</strong> phần đã xong</p>
          <WorkRoad sections={sections} missing={missing} tried={tried} active={active} onGo={goTo} />
          {open && (
            <>
              <button type="button" className="pas-btn pas-btn--primary pas-btn--big" disabled={busy || submit.isPending} onClick={press}>
                {submit.isPending ? 'Đang nộp…' : busy ? 'Đang ghi hoặc tải lên…' : 'Nộp bài'}
              </button>
              {tried && left.length > 0 && <p className="pas-inline-error" role="alert">Còn {left.length} phần chưa xong.</p>}
              {kept ? (
                <small className="pas-saved" aria-live="polite">
                  {savedAt ? (
                    <>
                      <svg key={savedAt} viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
                      Đã lưu trên máy này lúc {clock(savedAt)}
                    </>
                  ) : 'Phần đang viết được giữ trên máy này.'}
                </small>
              ) : (
                <small className="pas-inline-error"><CircleAlert size={13} aria-hidden="true" /> Trình duyệt không giữ được bài viết dở. Đừng đóng trang trước khi nộp.</small>
              )}
            </>
          )}
        </div>
      </aside>

      <Modal
        open={confirming}
        onClose={() => !submit.isPending && setConfirming(false)}
        size="sm"
        title="Nộp bài?"
        footer={(
          <>
            <button type="button" className="pas-btn pas-btn--ghost" disabled={submit.isPending} onClick={() => setConfirming(false)}>Xem lại</button>
            <button type="button" className="pas-btn pas-btn--primary" disabled={submit.isPending} onClick={() => void send()}>{submit.isPending ? 'Đang nộp…' : 'Nộp bài'}</button>
          </>
        )}
      >
        <p className="pas-flat">Nộp rồi không sửa được nữa.</p>
      </Modal>
    </div>
  );
}

/** Asks before leaving while something is being recorded or sent. */
function LeaveGuard({ active }: { active: boolean }) {
  const blocker = useBlocker(active);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Đang ghi hoặc tải file lên. Rời trang sẽ mất phần này. Bạn có chắc?')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  return null;
}

/** After handing in: the employee reads their own answers; once published they sit under the result, folded. */
function Submitted({ paper, folded }: { paper: MyPaperDetail; folded: boolean }) {
  const blocks = paper.sections.map((section, index) => {
    const answer = paper.answers.find((a) => a.sectionId === section.id);
    return (
      <BlockCard key={section.id} section={section} number={index + 1}>
        {section.kind === 'MULTIPLE_CHOICE' ? (
          <AnswerControl section={section} draft={{ texts: {}, choices: answer?.choices ?? {} }} files={[]} media={null} disabled onText={() => undefined} onChoice={() => undefined} />
        ) : (
          <div className="pas-handin"><h3>Bài làm của bạn</h3><AnswerContent section={section} text={answer?.text} files={answer?.files ?? []} /></div>
        )}
      </BlockCard>
    );
  });
  if (folded) {
    return (
      <details className="pas-myanswers">
        <summary>Bài làm của bạn · nộp {formatDay(paper.submittedAt)}</summary>
        <div className="pas-myanswers__blocks">{blocks}</div>
      </details>
    );
  }
  return (
    <>
      <p className="pas-quiet">Bạn nộp ngày {formatDay(paper.submittedAt)}. Người chấm sẽ báo kết quả cho bạn.</p>
      {blocks}
    </>
  );
}

/** Opened for the first time after publication: the verdict stamp lands once (remembered per person and paper), then the comment fades in. */
function useFirstView(id: string): boolean {
  const userId = useCurrentUser((s) => s.user?.id);
  const key = seenKey(userId, id);
  const [first] = useState(() => {
    try {
      return localStorage.getItem(key) === null;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, '1');
    } catch {
      // nothing to remember
    }
  }, [key]);
  return first;
}

/** EM-19: the published result (spec §22): Đạt / Chưa đạt, the comment, right answers counted for reference; never the key. */
function Result({ paper }: { paper: MyPaperDetail }) {
  const result = paper.result!;
  const passed = result.verdict === 'PASSED';
  const fresh = useFirstView(paper.id);
  return (
    <section className={`pas-card pas-myresult${fresh ? ' is-fresh' : ''}`} aria-labelledby="pas-myresult-title">
      <div className="pas-myresult__hero">
        <div>
          <h2 id="pas-myresult-title">Kết quả</h2>
          <p className="pas-muted">{[`Công bố ngày ${formatDay(result.publishedAt)}`, result.reviewerName && `Người chấm: ${result.reviewerName}`].filter(Boolean).join(' · ')}</p>
        </div>
        {result.verdict && <Stamp tone={passed ? 'ok' : 'neutral'} drop={fresh}>{passed ? 'Đạt' : 'Chưa đạt'}</Stamp>}
      </div>
      {result.feedback && (
        <div className="pas-myresult__feedback">
          <h3>Nhận xét</h3>
          <p>{result.feedback}</p>
        </div>
      )}
      {result.choices.length > 0 && (
        <div className="pas-myresult__part">
          <h3>Trắc nghiệm</h3>
          <ul className="pas-mysections">
            {result.choices.map((choice) => (
              <li key={choice.sectionId}>
                <div className="pas-mysections__head">
                  <span>{choice.title}</span>
                  <b>{choice.correct}/{choice.total} câu đúng</b>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
