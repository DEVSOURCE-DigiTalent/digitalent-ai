import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, UNSAFE_DataRouterContext, useBlocker, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BadgeCheck, Check, CircleAlert, Lock } from 'lucide-react';
import { Modal } from '@/components/shared';
import { PageLoading } from '@/components/shared/LoadingState';
import { useCurrentUser } from '@/hooks/use-current-user';
import { MY_ASSESSMENT_KEYS, useMyAssessment, useStartAssessment, useStoreAnswerFiles, useSubmitAssessment } from '@/hooks/use-my-assessments';
import { myAssessmentService, type AnswerFile, type MyPaperDetail, type PaperSection } from '@/services/assessment-paper.service';
import { AnswerContent, AnswerControl, BlockCard, BlockIcon, BlockKinds, type AnswerMedia } from '../components/blocks';
import { LoadError, Pill } from '../components/parts';
import { answersToSend, campaignOf, clearDraft, draftKey, emptyDraft, equipmentFor, formatPoints, isSubmitted, missingIn, paperDue, readDraft, writeDraft, type AnswerDraft } from '../lib/paper';
import { formatPercent, formatScore, levelName } from '../lib/grading';
import { errorText, formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-grading.css';

/**
 * EM-18: the employee's own paper. What it asks for first; then the blocks, answered in any order and over several visits
 * (text and choices stay on this device, files and recordings go up at once); handed in once, all at once.
 */
export function MyAssessmentPage() {
  const { assignmentId } = useParams();
  const { data, isLoading, isError, error } = useMyAssessment(assignmentId);
  if (isLoading) return <PageLoading label="Đang tải bài đánh giá" variant="detail" />;
  return (
    <div className="pas-page pas-page--me">
      <Link className="pas-back" to={POST_ASSESSMENT_PATHS.mine}><ArrowLeft size={15} aria-hidden="true" />Bài đánh giá</Link>
      {isError || !data ? <LoadError error={error} fallback="Không tìm thấy bài đánh giá." /> : <Paper key={data.id} paper={data} />}
    </div>
  );
}

function Paper({ paper }: { paper: MyPaperDetail }) {
  const due = paperDue(paper);
  const head = (
    <header className="pas-head">
      <div>
        <div className="pas-head__title">
          <h1>{paper.title}</h1>
          {paper.status === 'CANCELLED' ? <Pill tone="neutral">Đã thu hồi</Pill> : <Pill tone={due.tone}>{due.text}</Pill>}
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

/** Before it is started: what is in it and what is needed, so nobody begins a video without a camera. */
function Intro({ paper }: { paper: MyPaperDetail }) {
  const start = useStartAssessment(paper.id);
  const recording = paper.sectionKinds.some((k) => k === 'VIDEO_PRESENTATION' || k === 'AUDIO_SCENARIO' || k === 'VIDEO_SCENARIO');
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
      <BlockKinds kinds={paper.sectionKinds} named />
      {paper.instructions && <p className="pas-prompt">{paper.instructions}</p>}
      <ul className="pas-intro__facts">
        <li>Làm nhiều lần được, đến hết ngày {formatDay(paper.dueAt)}.</li>
        <li>Nộp một lần. Nộp rồi không sửa được.</li>
        {recording && <li>Chuẩn bị tai nghe, micro và camera nếu bài yêu cầu ghi âm hoặc quay video.</li>}
      </ul>
      {paper.canAnswer ? (
        <button type="button" className="pas-btn pas-btn--primary pas-btn--big" disabled={start.isPending} onClick={() => void begin()}>{start.isPending ? 'Đang mở…' : 'Bắt đầu làm'}</button>
      ) : <p className="pas-lock"><Lock size={15} aria-hidden="true" />{CLOSED}</p>}
    </section>
  );
}

const filesOf = (paper: MyPaperDetail, sectionId: string): AnswerFile[] => paper.answers.find((a) => a.sectionId === sectionId)?.files ?? [];

function Workspace({ paper }: { paper: MyPaperDetail }) {
  const userId = useCurrentUser((s) => s.user?.id);
  const key = draftKey(userId, paper.id);
  const [draft, setDraft] = useState<AnswerDraft>(() => readDraft(key) ?? emptyDraft());
  const [kept, setKept] = useState(true);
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
      setKept(writeDraft(key, draft));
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
        <div className="pas-card">
          <p className="pas-flat"><strong>{sections.length - left.length}/{sections.length}</strong> phần đã xong</p>
          <ol className="pas-steps">
            {sections.map((section) => {
              const problem = missing.get(section.id);
              return (
                <li key={section.id}>
                  <button type="button" onClick={() => goTo(section)}>
                    <BlockIcon kind={section.kind} size="sm" />
                    <span><b>{section.title}</b>{problem && <small>{problem}</small>}</span>
                    {problem ? <i aria-hidden="true" /> : <Check size={16} className="is-ok" aria-label="Đã xong" />}
                  </button>
                </li>
              );
            })}
          </ol>
          {open && (
            <>
              <button type="button" className="pas-btn pas-btn--primary pas-btn--big" disabled={busy || submit.isPending} onClick={press}>
                {submit.isPending ? 'Đang nộp…' : busy ? 'Đang ghi hoặc tải lên…' : 'Nộp bài'}
              </button>
              {tried && left.length > 0 && <p className="pas-inline-error" role="alert">Còn {left.length} phần chưa xong.</p>}
              {kept ? <small className="pas-muted">Câu trả lời đang viết được giữ trên máy này.</small> : (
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
      <p className="pas-done"><Check size={18} aria-hidden="true" />Bạn đã nộp ngày {formatDay(paper.submittedAt)}. Kết quả sẽ báo cho bạn khi người chấm hoàn tất.</p>
      {blocks}
    </>
  );
}

/** EM-19: the published result (spec §9): score against the pass mark, the levels reached, the comments; never the key. */
function Result({ paper }: { paper: MyPaperDetail }) {
  const result = paper.result!;
  const passed = result.verdict === 'PASSED';
  return (
    <section className="pas-card pas-myresult" aria-labelledby="pas-myresult-title">
      <div className="pas-myresult__hero">
        <div>
          <h2 id="pas-myresult-title">Kết quả</h2>
          <p className="pas-muted">Công bố ngày {formatDay(result.publishedAt)} · đạt từ {result.passPercent}%</p>
        </div>
        <div className={`pas-myresult__score ${passed ? 'is-ok' : 'is-bad'}`}>
          <strong>{formatPercent(result.overallScore)}</strong>
          <span>{passed ? 'Đạt' : 'Chưa đạt'}</span>
        </div>
      </div>
      <span className="pas-overall__bar" aria-hidden="true">
        <span style={{ width: `${Math.min(100, result.overallScore)}%` }} />
        <i style={{ left: `${result.passPercent}%` }} />
      </span>
      {result.feedback && (
        <div className="pas-myresult__feedback">
          <h3>Nhận xét</h3>
          <p>{result.feedback}</p>
        </div>
      )}
      {result.criteria.length > 0 && (
        <div className="pas-myresult__part">
          <h3>Năng lực được đánh giá</h3>
          <ul className="pas-mycrit">
            {result.criteria.map((c) => {
              const reached = (c.achievedLevel ?? 0) >= c.targetLevel;
              return (
                <li key={c.competencyCode}>
                  <span className="pas-mycrit__name">
                    <b>{c.competencyName}</b>
                    <small>Lĩnh vực {c.domainNumber}: {c.domainName}</small>
                  </span>
                  <span className="pas-mycrit__level">
                    <span className={reached ? 'is-ok' : 'is-warn'}>{c.achievedLevel != null ? levelName(c.achievedLevel) : '—'}</span>
                    <small>cần {levelName(c.targetLevel)}</small>
                  </span>
                  {c.confirmed && c.confirmedLevel != null && (
                    <span className="pas-mycrit__badge"><BadgeCheck size={13} aria-hidden="true" />Ghi nhận {levelName(c.confirmedLevel)}</span>
                  )}
                  {c.comment && <p className="pas-mycrit__note">{c.comment}</p>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {result.sections.length > 0 && (
        <div className="pas-myresult__part">
          <h3>Điểm từng phần</h3>
          <ul className="pas-mysections">
            {result.sections.map((section, index) => (
              <li key={section.sectionId}>
                <div className="pas-mysections__head">
                  <span>{index + 1}. {section.title}</span>
                  <b>{formatScore(section.earned)}/{formatPoints(section.maxPoints)}</b>
                </div>
                {section.scores.length > 0 && (
                  <ul>
                    {section.scores.map((score, i) => (
                      <li key={i}>
                        <span>{score.title}</span>
                        <b>{formatScore(score.points)}/{formatPoints(score.maxPoints)}</b>
                        {score.comment && <small>{score.comment}</small>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
