import { useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowDown, ArrowLeft, ArrowUp, Check, CircleAlert, Eye, GripVertical, Loader2, Lock, Plus, Trash2, X } from 'lucide-react';
import { Modal } from '@/components/shared';
import { PageLoading } from '@/components/shared/LoadingState';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useCourseQuestions, usePaperPage, usePaperSaver, type PaperSaver } from '@/hooks/use-assessment-paper';
import { usePostAssessmentTask } from '@/hooks/use-post-assessments';
import { assessmentPaperService, type NewPaper, type Paper, type PaperPage, type PaperSection, type SectionContent, type SectionKind } from '@/services/assessment-paper.service';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import { AnswerControl, BlockCard, BlockIcon, BlockMenu, QuestionKey } from '../components/blocks';
import { CourseQuestionPicker } from '../components/CourseQuestionPicker';
import { LoadError } from '../components/parts';
import { useFlip } from '../components/relay/use-flip';
import { PaperStart } from '../components/PaperStart';
import { StartContext } from '../components/StartContext';
import { SectionEditor, type Update } from '../components/SectionEditor';
import { ANSWER_MODE_LABEL, answerModeOf, BLOCKS, blockInfo, contentOf, emptyDraft, PAPER_LIMITS, type AnswerDraft } from '../lib/paper';
import { errorCode, errorText } from '../lib/post-assessment';
import { deskOf, POST_ASSESSMENT_PATHS, taskHome, type Desk } from '../lib/paths';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-relay.css';

/**
 * SHR-08 "Soạn bài đánh giá": the paper of one task, built from blocks. On the left the blocks in order with what is still
 * missing; on the right the block being written. Everything saves itself; a paper handed out is only read.
 */
export function PaperBuilderPage() {
  const { taskId } = useParams();
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  const { data, isLoading, isError, error, refetch } = usePaperPage(taskId);
  if (isLoading) return <PageLoading label="Đang tải bài đánh giá" variant="detail" />;
  const back = taskHome(desk, data?.campaignId, taskId!);
  const home = desk === 'OWNER' ? POST_ASSESSMENT_PATHS.list : desk === 'MANAGER' ? POST_ASSESSMENT_PATHS.managerTasks : taskHome(desk, undefined, taskId!);
  return (
    <div className="po-owner pas-page pas-builder" style={PULSE_TOKENS}>
      {isError || !data ? (
        <>
          <Link className="pas-back" to={home}><ArrowLeft size={15} aria-hidden="true" />{desk === 'RND' || desk === 'MENTOR' ? 'Hỗ trợ đánh giá' : 'Đánh giá sau học'}</Link>
          <LoadError error={error} fallback="Không tìm thấy bài đánh giá." />
        </>
      ) : (
        // A new paper (start over) or the end of editing starts from what the server has.
        <Builder key={`${data.paper?.id ?? 'none'}:${data.canEdit}`} taskId={taskId!} page={data} desk={desk} back={back} reload={refetch} />
      )}
    </div>
  );
}

function Builder({ taskId, page, desk, back, reload }: { taskId: string; page: PaperPage; desk: Desk; back: string; reload: () => Promise<unknown> }) {
  const saver = usePaperSaver(taskId);
  const [starting, setStarting] = useState(false);
  const { paper } = page;
  // who the paper is for and by when: only whoever runs the task reads it (R&D or a mentor helping does not)
  const task = usePostAssessmentTask(!paper && (desk === 'OWNER' || desk === 'MANAGER') ? taskId : undefined);
  const backLink = <Link className="pas-back" to={back}><ArrowLeft size={15} aria-hidden="true" />{page.taskTitle} · {page.campaignName}</Link>;

  const start = async (input: NewPaper) => {
    setStarting(true);
    try {
      await saver.run(() => assessmentPaperService.create(taskId, input));
    } catch (error) {
      toast.error(errorText(error, 'Chưa tạo được bài.'));
      if (errorCode(error) === 'PAPER_EXISTS') await reload();
    } finally {
      setStarting(false);
    }
  };

  if (!paper) {
    return (
      <>
        {backLink}
        <header className="pas-head"><div><h1>Soạn bài đánh giá</h1></div></header>
        <div className="pas-startwrap">
          <div className="pas-startpage">
            {page.canEdit
              ? <PaperStart taskId={taskId} busy={starting} onStart={start} campaignName={page.campaignName} />
              : <p className="pas-lock"><Lock size={15} aria-hidden="true" />Chưa có bài đánh giá.</p>}
            <StartContext page={page} detail={task.data} />
          </div>
        </div>
      </>
    );
  }
  if (!paper.canEdit) return <ReadOnlyPaper paper={paper} backLink={backLink} />;
  return <Editor taskId={taskId} page={page} paper={paper} back={back} backLink={backLink} saver={saver} reload={reload} />;
}

// ----- Writing --------------------------------------------------------------------------

function Editor({ taskId, page, paper, back, backLink, saver, reload }: {
  taskId: string; page: PaperPage; paper: Paper; back: string; backLink: ReactNode; saver: PaperSaver; reload: () => Promise<unknown>;
}) {
  const navigate = useNavigate();
  const [head, setHead] = useState({ title: paper.title, instructions: paper.instructions });
  /** What is typed, per block, over what the server has. The ref is what an undo or a fast second change builds on. */
  const typed = useRef<Record<string, SectionContent>>({});
  const [, redraw] = useState(0);
  const [selected, setSelected] = useState<string | null>(paper.sections.find((s) => paper.problems.some((p) => p.sectionId === s.id))?.id ?? paper.sections[0]?.id ?? null);
  const [adding, setAdding] = useState(paper.sections.length === 0);
  const [preview, setPreview] = useState(false);
  const [picking, setPicking] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const outline = useRef<HTMLOListElement>(null);
  /** The block (or 'head') blinking after "Còn N chỗ cần sửa" took the author there. */
  const [flashing, setFlashing] = useState<string | null>(null);
  const fixAt = useRef(0);

  const sections: PaperSection[] = paper.sections.map((section) => {
    const content = typed.current[section.id];
    return content ? { ...section, ...content } : section;
  });
  const current = sections.find((s) => s.id === selected) ?? null;
  const problemsOf = (id: string) => paper.problems.filter((p) => p.sectionId === id);
  const left = paper.problems.length;
  // a block moved by a button, a drag or an undo slides to its new place (plan §5.6)
  useFlip(outline, sections.map((s) => s.id).join(','), { duration: 200 });
  const questionSources = useCourseQuestions(taskId, current?.kind === 'MULTIPLE_CHOICE');
  const pickHint = !questionSources.data ? null
    : questionSources.data.some((c) => !c.locked && c.questions.length > 0) ? null
      : questionSources.data.some((c) => !c.locked) ? 'Khóa bạn đã học xong chưa có câu hỏi ôn tập để lấy.'
        : 'Học xong một khóa để lấy câu hỏi của khóa đó.';

  const changeHead = (patch: Partial<typeof head>) => {
    const next = { ...head, ...patch };
    setHead(next);
    saver.saveHead(next);
  };
  const change = (section: PaperSection): Update<SectionContent> => (update) => {
    const next = update(typed.current[section.id] ?? contentOf(section));
    typed.current = { ...typed.current, [section.id]: next };
    redraw((n) => n + 1);
    saver.saveSection(section.id, next);
  };

  /** Adding, moving, removing: what is typed goes first; a refusal shows the paper as it really is. */
  const run = async (action: () => Promise<Paper>, fallback: string): Promise<Paper | null> => {
    setBusy(true);
    try {
      return await saver.run(action);
    } catch (error) {
      toast.error(errorText(error, fallback));
      if (errorCode(error)) await reload();
      return null;
    } finally {
      setBusy(false);
    }
  };

  const show = (id: string | null) => {
    setSelected(id);
    setAdding(id === null);
    // On a phone the block opens under the list.
    window.requestAnimationFrame(() => {
      if (window.matchMedia?.('(max-width: 900px)').matches) editor.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    });
  };

  const add = async (kind: SectionKind) => {
    const before = new Set(paper.sections.map((s) => s.id));
    const next = await run(() => assessmentPaperService.addSection(taskId, kind), 'Chưa thêm được khối.');
    const added = next?.sections.find((s) => !before.has(s.id));
    if (added) show(added.id);
  };
  const move = (id: string, toIndex: number) => {
    if (toIndex < 0 || toIndex >= sections.length || sections[toIndex]?.id === id) return;
    void run(() => assessmentPaperService.moveSection(taskId, id, toIndex), 'Chưa đổi được thứ tự.');
  };
  const remove = async (section: PaperSection) => {
    const index = sections.findIndex((s) => s.id === section.id);
    const next = await run(() => assessmentPaperService.removeSection(taskId, section.id), 'Chưa xóa được khối.');
    if (!next) return;
    saver.forget(section.id);
    const { [section.id]: _gone, ...rest } = typed.current;
    typed.current = rest;
    show(next.sections[Math.min(index, next.sections.length - 1)]?.id ?? null);
    toast.message(`Đã xóa khối “${section.title}”.`, {
      action: {
        label: 'Hoàn tác',
        onClick: () => void run(() => assessmentPaperService.restoreSection(taskId, section.id), 'Chưa khôi phục được khối.').then((p) => p && show(section.id)),
      },
    });
  };
  const restart = async (input: NewPaper) => {
    const next = await run(() => assessmentPaperService.create(taskId, { ...input, replace: true }), 'Chưa tạo được bài mới.');
    if (next) setRestarting(false);
  };
  /** "Còn N chỗ cần sửa": each press opens the next place to fix, and its card blinks twice. */
  const toFix = () => {
    const problem = paper.problems[fixAt.current % paper.problems.length];
    fixAt.current += 1;
    if (!problem) return;
    if (problem.sectionId) show(problem.sectionId);
    else document.getElementById('paper-title')?.focus();
    // off first, so the same place blinks again on a second press
    setFlashing(null);
    window.requestAnimationFrame(() => setFlashing(problem.sectionId ?? 'head'));
  };
  /** "Giao bài": a finished paper goes back to the task, where the people are picked; an unfinished one shows what is left. */
  const done = async () => {
    if (left > 0) { toFix(); return; }
    if (await saver.flush()) navigate(back);
  };

  if (preview) {
    return <Preview title={head.title} instructions={head.instructions} sections={sections} onClose={() => setPreview(false)} />;
  }

  return (
    <>
      <div className="pas-builder__bar">
        {backLink}
        <div className="pas-actions">
          <SaveStatus saver={saver} />
          <button type="button" className="pas-btn pas-btn--ghost" disabled={sections.length === 0} onClick={() => setPreview(true)}><Eye size={15} aria-hidden="true" />Xem như nhân viên</button>
          {left > 0 && <button type="button" className="pas-fixlink" onClick={toFix}><CircleAlert size={15} aria-hidden="true" />Còn {left} chỗ cần sửa</button>}
          <button type="button" className="pas-btn pas-btn--primary" onClick={() => void done()}>Giao bài</button>
        </div>
      </div>

      <header className={`pas-card pas-paperhead${flashing === 'head' ? ' is-flash' : ''}`} onAnimationEnd={(e) => e.target === e.currentTarget && setFlashing(null)}>
        <div className="pas-field">
          <label htmlFor="paper-title">Tên bài</label>
          <input id="paper-title" className="pas-input pas-input--title" value={head.title} maxLength={PAPER_LIMITS.title} onChange={(e) => changeHead({ title: e.target.value })} />
        </div>
        <div className="pas-field">
          <label htmlFor="paper-instructions">Hướng dẫn chung (nếu có)</label>
          <textarea id="paper-instructions" className="pas-textarea pas-textarea--short" value={head.instructions} maxLength={PAPER_LIMITS.instructions} onChange={(e) => changeHead({ instructions: e.target.value })} />
        </div>
      </header>

      <div className="pas-builder__body">
        <aside className="pas-outline" aria-label="Các khối của bài">
          <div className="pas-card">
            <div className="pas-card__head"><h2>{sections.length} khối</h2></div>
            {sections.length > 0 && (
              <ol className="pas-outline__list" ref={outline}>
                {sections.map((section, index) => {
                  const bad = problemsOf(section.id);
                  return (
                    <li
                      key={section.id}
                      data-flip={section.id}
                      className={over === index && dragged ? 'is-over' : undefined}
                      draggable={!busy}
                      onDragStart={(e) => {
                        setDragged(section.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', section.id);
                      }}
                      onDragOver={(e) => {
                        if (!dragged) return;
                        e.preventDefault();
                        setOver(index);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragged) move(dragged, index);
                        setDragged(null);
                        setOver(null);
                      }}
                      onDragEnd={() => { setDragged(null); setOver(null); }}
                    >
                      <GripVertical size={14} className="pas-outline__grip" aria-hidden="true" />
                      <button type="button" aria-current={section.id === selected && !adding ? 'true' : undefined} onClick={() => show(section.id)}>
                        <BlockIcon kind={section.kind} size="sm" />
                        <span><b>{section.title.trim() || blockInfo(section.kind).label}</b><small>{outlineNote(section)}</small></span>
                        {bad.length > 0 ? <CircleAlert size={16} className="is-warn" aria-label={`Còn thiếu ${bad.length} mục`} /> : <Check size={16} className="is-ok" aria-label="Đã đủ" />}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
            {sections.length < PAPER_LIMITS.sections && (
              <button type="button" className="pas-btn pas-btn--ghost" aria-pressed={adding} onClick={() => { setAdding(true); setSelected(null); }}><Plus size={15} aria-hidden="true" />Thêm khối</button>
            )}
          </div>

          <div className="pas-card pas-cover">
            {page.campaignObjective.trim() && (
              <>
                <h2>Mục tiêu của đợt</h2>
                <p>{page.campaignObjective.trim()}</p>
              </>
            )}
            <button type="button" className="pas-linkbtn" onClick={() => setRestarting(true)}>Làm lại từ bài khác</button>
          </div>
        </aside>

        <div ref={editor} className="pas-builder__main">
          {adding || !current ? (
            <section className="pas-card" aria-labelledby="pas-add-title">
              <h2 id="pas-add-title">Thêm khối</h2>
              <BlockMenu blocks={BLOCKS} disabled={busy} onPick={(kind) => void add(kind)} />
            </section>
          ) : (
            <section className={`pas-card${flashing === current.id ? ' is-flash' : ''}`} key={current.id} aria-labelledby="pas-block-title" onAnimationEnd={(e) => e.target === e.currentTarget && setFlashing(null)}>
              <header className="pas-block__head">
                <BlockIcon kind={current.kind} />
                <div><h2 id="pas-block-title">Khối {sections.indexOf(current) + 1}: {blockInfo(current.kind).label}</h2></div>
                <div className="pas-block__tools">
                  <button type="button" className="pas-iconbtn" aria-label="Đưa khối lên" disabled={busy || sections[0]?.id === current.id} onClick={() => move(current.id, sections.indexOf(current) - 1)}><ArrowUp size={16} aria-hidden="true" /></button>
                  <button type="button" className="pas-iconbtn" aria-label="Đưa khối xuống" disabled={busy || sections.at(-1)?.id === current.id} onClick={() => move(current.id, sections.indexOf(current) + 1)}><ArrowDown size={16} aria-hidden="true" /></button>
                  <button type="button" className="pas-iconbtn pas-iconbtn--danger" aria-label="Xóa khối" disabled={busy} onClick={() => void remove(current)}><Trash2 size={16} aria-hidden="true" /></button>
                </div>
              </header>
              {problemsOf(current.id).length > 0 && (
                <ul className="pas-missing" aria-label="Khối này còn thiếu">
                  {problemsOf(current.id).slice(0, 6).map((p) => <li key={p.message}>{p.message}</li>)}
                  {problemsOf(current.id).length > 6 && <li>Và {problemsOf(current.id).length - 6} mục khác.</li>}
                </ul>
              )}
              <SectionEditor
                section={current}
                content={typed.current[current.id] ?? contentOf(current)}
                onChange={change(current)}
                onUpload={async (file, onProgress, signal) => { await saver.run(() => assessmentPaperService.uploadMaterial(taskId, current.id, file, onProgress, signal)); }}
                onRemoveFile={async () => { await saver.run(() => assessmentPaperService.removeMaterial(taskId, current.id)); }}
                onPickQuestions={() => setPicking(true)}
                pickHint={pickHint}
              />
            </section>
          )}
        </div>
      </div>

      {picking && current && (
        <CourseQuestionPicker
          taskId={taskId}
          taken={(typed.current[current.id] ?? contentOf(current)).questions.map((q) => q.text)}
          onClose={() => setPicking(false)}
          onAdd={(questions) => {
            // The empty question a new block starts with makes room for the real ones.
            change(current)((c) => ({ ...c, questions: [...c.questions.filter((q) => q.text.trim() || q.options.some((o) => o.text.trim())), ...questions] }));
            setPicking(false);
            toast.success(`Đã thêm ${questions.length} câu.`);
          }}
        />
      )}
      <Modal open={restarting} onClose={() => !busy && setRestarting(false)} size="lg" title="Làm lại từ bài khác" description="Các khối đang có sẽ được thay bằng bài bạn chọn.">
        <PaperStart taskId={taskId} busy={busy} onStart={(input) => void restart(input)} campaignName={page.campaignName} />
      </Modal>
    </>
  );
}

/** Under a block's name in the outline: how many questions, or how it is answered. */
const outlineNote = (section: PaperSection) =>
  section.kind === 'MULTIPLE_CHOICE' ? `${section.questions.length} câu` : ANSWER_MODE_LABEL[answerModeOf(section)];

function SaveStatus({ saver }: { saver: PaperSaver }) {
  if (saver.state === 'error') {
    return (
      <span className="pas-save is-bad" role="alert">
        <CircleAlert size={15} aria-hidden="true" />{errorText(saver.error, 'Chưa lưu được.')}
        <button type="button" className="pas-linkbtn" onClick={() => void saver.flush()}>Thử lại</button>
      </span>
    );
  }
  return (
    <span className="pas-save" role="status">
      {saver.state === 'saved' ? <><Check size={15} aria-hidden="true" />Đã lưu</> : <><Loader2 size={15} className="pas-spin" aria-hidden="true" />Đang lưu…</>}
    </span>
  );
}

// ----- Reading ---------------------------------------------------------------------------

/** The paper as the employee will have it; answers typed here go nowhere. */
function Preview({ title, instructions, sections, onClose }: { title: string; instructions: string; sections: PaperSection[]; onClose: () => void }) {
  const [draft, setDraft] = useState<AnswerDraft>(emptyDraft);
  return (
    <div className="pas-page--me pas-preview">
      <div className="pas-previewbar">
        <span><Eye size={16} aria-hidden="true" />Nhân viên sẽ thấy bài như thế này. Câu trả lời ở đây không được lưu.</span>
        <button type="button" className="pas-btn pas-btn--primary pas-btn--small" onClick={onClose}><X size={14} aria-hidden="true" />Thoát xem thử</button>
      </div>
      <header className="pas-head"><div><h1>{title}</h1>{instructions && <p className="pas-prompt">{instructions}</p>}</div></header>
      {sections.map((section, index) => (
        <BlockCard key={section.id} section={section} number={index + 1}>
          <AnswerControl
            section={section}
            draft={draft}
            files={[]}
            media={null}
            onText={(id, text) => setDraft((d) => ({ ...d, texts: { ...d.texts, [id]: text } }))}
            onChoice={(q, o) => setDraft((d) => ({ ...d, choices: { ...d.choices, [q]: o } }))}
          />
        </BlockCard>
      ))}
    </div>
  );
}

function ReadOnlyPaper({ paper, backLink }: { paper: Paper; backLink: ReactNode }) {
  return (
    <>
      {backLink}
      <header className="pas-head"><div><h1>{paper.title}</h1><p>{paper.sections.length} khối</p></div></header>
      <p className="pas-lock"><Lock size={15} aria-hidden="true" />{paper.locked ? 'Bài đã giao nên không sửa được nữa.' : 'Bạn chỉ xem bài này.'}</p>
      {paper.instructions && <p className="pas-prompt pas-card">{paper.instructions}</p>}
      {paper.sections.map((section, index) => (
        <BlockCard key={section.id} section={section} number={index + 1}>
          {section.kind === 'MULTIPLE_CHOICE' && <QuestionKey section={section} />}
        </BlockCard>
      ))}
    </>
  );
}
