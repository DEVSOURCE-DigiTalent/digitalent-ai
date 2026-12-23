import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, Clock, Eye, GraduationCap, Layers, Lock, Plus, Settings, ShoppingCart, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Modal } from '@/components/shared/Modal';
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/features/onboarding/components/styles';
import { GraceDaysChoice } from '@/components/shared/GraceDaysChoice';
import { DEFAULT_GRACE_DAYS, switchDay, type GraceDays } from '@/lib/grace-days';
import { CourseUpdateBanner } from '@/features/organization/components/CourseUpdateBanner';
import { useCurrentUser } from '@/hooks/use-current-user';
import { apiErrorMessage } from '@/lib/utils';
import { LessonSlide } from '@/features/pulse-employee/components/LessonSlide';
import { BUY_COURSES_PATH } from '@/features/trial-program/lib/buy-courses';
import { CourseBuilderHeader, CourseBuilderLayout, CourseBuilderPanel, CourseLevelBadge, CourseOutlineItem } from '@/features/platform/builder/CourseBuilderLayout';
import { CourseBuilderServiceContext } from '@/features/platform/builder/course-builder-service';
import { FinalEditor } from '@/features/platform/builder/FinalEditor';
import { LearnerPreview } from '@/features/platform/builder/LearnerPreview';
import { ModuleEditor } from '@/features/platform/builder/ModuleEditor';
import { LEVEL_NAMES } from '@/features/platform/components/pulse-format';
import { Loading } from '@/features/platform/components/pulse-ui';
import '@/features/platform/pulse-mock.css';
import '@/features/platform/pulse-admin.css';
import '@/features/platform/pulse-catalog.css';
import '@/features/platform/pulse-admin-shell.css';
import '@/features/platform/pulse-admin-polish.css';
import '@/features/platform/pulse-admin-owner-look.css';
import '@/features/pulse-employee/pulse-lesson.css';
import {
  finishedLearners, hasUnappliedDraft, someoneLearning, useApproveResearchReview, useResearchAccess, useResearchCourses, useResearchPreview,
  useSaveResearchCourse, type ResearchCourse,
} from './research-api';
import { useResearchAuthoring } from './research-authoring';
import { ResearchCourseTree } from './ResearchCourseTree';
import { domainName, domainOf } from './research-domains';

const smallButton = 'btn btn-outline btn-small inline-flex items-center gap-1.5';
const two = (value: number) => String(value).padStart(2, '0');
type Section = 'info' | 'practice' | 'final' | number;
type EditorAction = 'apply' | 'discard' | 'unpublish';
const EMPTY = { title: '', objective: '', practice: '' };
const sameInfo = (a: typeof EMPTY, b: typeof EMPTY) => a.title === b.title && a.objective === b.objective && a.practice === b.practice;

/** Where a problem the server reports can be fixed ("Mô đun 2: …" → module 2). */
function problemTarget(problem: string): Section | undefined {
  const module = /^Mô đun (\d+):/.exec(problem);
  if (module) return Number(module[1]) - 1;
  if (/cuối khóa/i.test(problem)) return 'final';
  if (/^Mục tiêu/.test(problem)) return 'info';
  return undefined;
}

export function ResearchCoursesPage() {
  const access = useResearchAccess();
  const open = access.data?.canView === true;
  const courses = useResearchCourses(open);
  const isOwner = useCurrentUser((state) => state.user?.roles.includes('OWNER') === true);
  const [params, setParams] = useSearchParams();
  // A course is picked by its code: applying the company version gives the course a new revision (a new id).
  const wanted = params.get('course');
  // Courses just bought that wait for R&D before employees learn them; the page opens on the first one.
  const waiting = (courses.data ?? []).filter((course) => course.reviewPendingSince);
  // What is open stays open: with no course in the address a reload (a new purchase waiting for review)
  // would otherwise swap the course under the writer.
  const [shownCode, setShownCode] = useState<string>();
  const selected = courses.data?.find((course) => course.code === wanted || course.courseId === wanted)
    ?? courses.data?.find((course) => course.code === shownCode) ?? waiting[0] ?? courses.data?.[0];
  if (selected && selected.code !== shownCode) setShownCode(selected.code);
  const settingsLink = isOwner && <Link className={smallButton} to="/enterprise/settings"><Settings size={14} /> Cài đặt R&D</Link>;
  const requesting = access.isPending || (open && courses.isPending);
  const failed = access.isError || (open && courses.isError);
  // A company with R&D: the R&D accounts edit and apply, the owner only views.
  const readOnly = open && access.data?.canEdit !== true;
  const drafts = (courses.data ?? []).filter(hasUnappliedDraft);

  return (
    <div className="pulse-ui pa-console !min-h-0">
      {/* A course version DigiTalent published waits for R&D's decision (shown only to who may read it). */}
      <CourseUpdateBanner />
      {requesting ? <Loading /> : failed ? (
        <p className="notice warning" role="alert">
          Không tải được dữ liệu R&D. <button type="button" className={smallButton} onClick={() => void (access.isError ? access.refetch() : courses.refetch())}>Thử lại</button>
        </p>
      ) : !open ? (
        <CourseBuilderPanel icon={<Lock size={18} aria-hidden="true" />} title="Tùy chỉnh khóa học">
          <p>{access.data?.reason ?? 'Bạn chưa dùng được phần tùy chỉnh khóa học.'}</p>
          {access.data?.purchased === false
            ? isOwner
              ? <Link className="btn btn-primary btn-small inline-flex items-center gap-1.5" to={BUY_COURSES_PATH}><ShoppingCart size={14} aria-hidden="true" /> Mua khóa học</Link>
              : <p className="pa-hint">Nhờ chủ doanh nghiệp mua khóa học để mở phần này.</p>
            : settingsLink}
        </CourseBuilderPanel>
      ) : !selected ? (
        <CourseBuilderPanel icon={<BookOpen size={18} aria-hidden="true" />} title="Tùy chỉnh khóa học">
          <p>Doanh nghiệp chưa có khóa học khả dụng.</p>
          {settingsLink}
        </CourseBuilderPanel>
      ) : (
        <>
          {readOnly && (
            <p className="notice" role="note" style={{ margin: '0 0 12px' }}>
              Công ty đã có R&D ({access.data?.researchers} tài khoản): R&D sửa và áp dụng khóa học, bạn xem được nội dung.
              Muốn tự sửa thì tắt R&D trong Cài đặt tổ chức.
            </p>
          )}
          {waiting.length > 0 && (
            <p className="notice warning" role="status" style={{ margin: '0 0 12px' }}>
              {waiting.length} khóa vừa mua chờ duyệt:{' '}
              {waiting.map((course, index) => (
                <span key={course.code}>
                  {index > 0 && ', '}
                  {course.code === selected.code
                    ? <b>{course.title}</b>
                    : <button type="button" className="font-semibold underline" onClick={() => setParams({ course: course.code })}>
                      {course.title}
                    </button>}
                </span>
              ))}.
              {readOnly
                ? ' Nhân viên học được khi R&D duyệt hoặc áp dụng bản doanh nghiệp; muốn mở ngay thì vào trang khóa học và bấm Mở ngay.'
                : ' Bấm "Duyệt, dùng bản chuẩn" ở đầu khóa, hoặc sửa rồi Áp dụng cho doanh nghiệp. Nhân viên học được sau khi duyệt.'}
            </p>
          )}
          {!readOnly && drafts.length > 0 && (
            <p className="notice" role="status" style={{ margin: '0 0 12px' }}>
              Còn {drafts.length} khóa có bản nháp chưa áp dụng: {drafts.map((course) => course.title).join(', ')}. Nhân viên chỉ thấy
              nội dung mới sau khi bấm Áp dụng cho doanh nghiệp; có thể áp dụng cùng lúc.
            </p>
          )}
          {!readOnly && <ApplyGuide course={selected} />}
          <ResearchEditor
            key={selected.code}
            course={selected}
            courses={courses.data ?? []}
            readOnly={readOnly}
            actions={<>
              <ResearchCourseTree courses={courses.data ?? []} selected={selected} onSelect={(course) => setParams({ course: course.code })} />
              {settingsLink}
            </>}
          />
        </>
      )}
    </div>
  );
}

/** "Cách áp dụng": from picking a course to employees learning the company version (shown to whoever edits). */
function ApplyGuide({ course }: { course: ResearchCourse }) {
  const waitsOnly = Boolean(course.reviewPendingSince) && !hasUnappliedDraft(course);
  return (
    <section className="rd-guide" aria-label="Cách áp dụng nội dung cho nhân viên">
      <p className="rd-guide-head">
        Cách áp dụng nội dung cho nhân viên
        {waitsOnly && <span>Khóa này đang chờ duyệt: không cần sửa thì bấm "Duyệt, dùng bản chuẩn".</span>}
      </p>
      <ol>
        <li><b>Chọn khóa</b><span>Bấm ô "Khóa đang sửa", mở lĩnh vực rồi chọn mức.</span></li>
        <li><b>Sửa nội dung</b><span>Thông tin, mô-đun, bài cuối khóa. Thay đổi lưu thành bản nháp, nhân viên chưa thấy.</span></li>
        <li><b>Xem thử</b><span>Bấm "Xem thử như nhân viên" để xem trang học.</span></li>
        <li><b>Áp dụng</b><span>Bấm "Áp dụng cho doanh nghiệp" và chọn thời hạn cho người đang học dở.</span></li>
      </ol>
    </section>
  );
}

function ResearchEditor({ course, courses, actions, readOnly }: {
  course: ResearchCourse; courses: ResearchCourse[]; actions: ReactNode; readOnly: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const formId = useId();
  const saved = course.draft ?? course.applied ?? EMPTY;
  const [content, setContent] = useState(saved);
  // The form follows what is saved (the owner watches R&D save), unless something typed is not saved yet.
  const [copied, setCopied] = useState(saved);
  if (!sameInfo(saved, copied)) {
    if (sameInfo(content, copied)) setContent(saved);
    setCopied(saved);
  }
  const [previewIndex, setPreviewIndex] = useState<number>();
  const [editorAction, setEditorAction] = useState<EditorAction>();
  const [graceDays, setGraceDays] = useState<GraceDays>(DEFAULT_GRACE_DAYS);
  // Every other edited course is applied together with this one.
  const otherDrafts = courses.filter((other) => other.code !== course.code && hasUnappliedDraft(other));
  const involvedIn = (action: EditorAction) => (action === 'apply' ? [course, ...otherDrafts] : [course]);
  // The time for people half-way is asked only when someone is half-way; otherwise the new content applies at once.
  const daysFor = (action: EditorAction) => (someoneLearning(involvedIn(action)) ? graceDays : 0);
  const openEditorAction = (action: EditorAction) => {
    setGraceDays(DEFAULT_GRACE_DAYS);
    setEditorAction(action);
  };
  const [busy, setBusy] = useState(false);
  const save = useSaveResearchCourse();
  const approve = useApproveResearchReview();
  const approveReview = async () => {
    if (approve.isPending) return;
    try {
      await approve.mutateAsync(course.courseId);
      toast.success(`Đã duyệt. Nhân viên học được khóa "${course.title}" với bản chuẩn.`);
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Không duyệt được khóa học.'));
    }
  };
  const authoring = useResearchAuthoring(course.courseId);
  const builder = authoring.data?.course;
  const modules = builder ? builder.modules.map((module) => module.title) : course.modules;
  const raw = params.get('s');
  const section: Section = raw === 'practice' || raw === 'final' ? raw
    : raw && /^\d+$/.test(raw) && Number(raw) < modules.length ? Number(raw) : 'info';
  const preview = useResearchPreview(course.courseId, !builder && (previewIndex !== undefined || typeof section === 'number'));
  const hasApplied = Boolean(authoring.data?.hasApplied || course.applied);
  const hasDraft = Boolean(authoring.data?.hasDraft || course.draft);
  const status = hasApplied ? (hasDraft ? 'Bản doanh nghiệp · có thay đổi chưa áp dụng' : 'Đang dùng bản doanh nghiệp')
    : hasDraft ? 'Bản nháp chưa áp dụng' : 'Đang dùng bản chuẩn';
  // Edited = a saved draft or information typed and not saved yet. A course waiting for R&D and not edited only needs
  // approving; once edited, only applying makes sense (approving would publish the standard content instead).
  const edited = hasDraft || !sameInfo(content, saved);
  const approveOnly = Boolean(course.reviewPendingSince) && !edited;
  const objective = content.objective.trim();
  // The same rules as a DigiTalent publication; the objective is checked here because the form is not saved yet.
  const problems = [
    ...(objective && objective.length < 10 ? ['Mục tiêu học tập cần ít nhất 10 ký tự (để trống thì dùng mục tiêu của khóa chuẩn).'] : []),
    ...(authoring.data?.problems ?? []),
  ];
  const problemSections = new Set(problems.map(problemTarget));
  const accessLabel = course.tier === 1 ? 'Miễn phí' : 'Đã mua';
  const go = (target: Section) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (target === 'info') next.delete('s');
      else next.set('s', String(target));
      return next;
    }, { replace: true });
  };
  const runEditorAction = async (action: 'add' | EditorAction) => {
    if (!builder || busy) return;
    setBusy(true);
    try {
      if (action === 'add') {
        const updated = await authoring.service.addModule(builder.versionNo, builder.courseId, `Mô đun ${two(modules.length + 1)}`);
        go(updated.modules.length - 1);
      } else if (action === 'apply') {
        const others = otherDrafts;
        const days = daysFor(action);
        if (others.length > 0) {
          await authoring.applyMany(content, others.map((other) => ({ courseId: other.courseId, revision: other.editorRevision ?? 0 })),
            days);
        } else {
          await authoring.apply(content, days);
        }
        const count = others.length + 1;
        toast.success(!someoneLearning(involvedIn(action)) ? `Đã áp dụng ${count} khóa. Nhân viên học được ngay.`
          : days > 0 ? `Đã áp dụng ${count} khóa. Người đang học có tới ${switchDay(days)} để học xong bản cũ.`
            : `Đã áp dụng ${count} khóa. Người đang học học lại từ đầu nội dung mới.`);
      } else if (action === 'discard') {
        await authoring.discardDraft();
        setContent(course.applied ?? EMPTY);
        go('info');
        toast.success('Đã bỏ các thay đổi chưa áp dụng.');
      } else {
        const days = daysFor(action);
        await authoring.removeApplied(days);
        toast.success(!someoneLearning(involvedIn(action)) ? 'Đã gỡ bản doanh nghiệp. Nhân viên học bản chuẩn của DigiTalent.'
          : days > 0 ? `Đã gỡ bản doanh nghiệp. Người đang học có tới ${switchDay(days)} để học xong bản này.`
            : 'Đã gỡ bản doanh nghiệp. Người đang học học lại từ đầu nội dung chuẩn.');
      }
      setEditorAction(undefined);
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Không hoàn thành được thao tác.'));
    } finally {
      setBusy(false);
    }
  };
  const saveInfo = async () => {
    if (save.isPending) return;
    try {
      const result = await save.mutateAsync({ courseId: course.courseId, content });
      if (result.draft) setContent(result.draft);
      toast.success('Đã lưu bản nháp.');
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Không lưu được bản nháp.'));
    }
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void saveInfo();
  };
  const renderLessons = (index: number) => {
    if (preview.isPending) return <Loading />;
    if (preview.isError) {
      return <p role="alert">Không tải được mô đun. <button type="button" className={smallButton} onClick={() => void preview.refetch()}>Thử lại</button></p>;
    }
    const lessons = preview.data?.[index]?.lessons ?? [];
    return lessons.length ? lessons.map((lesson) => <LessonSlide key={lesson.lessonId} slide={lesson} />)
      : <p className="pa-hint">Chưa có bài học trong mô đun này.</p>;
  };

  return (
    <>
      <CourseBuilderHeader
        title={course.title} level={course.tier}
        stacked
        status={<>
          {/* A course waiting for R&D and not edited still uses the standard content: one badge says both. */}
          {!approveOnly && (
            <span className={hasDraft || !hasApplied ? 'pa-cb-version-draft-badge' : 'pa-cb-version-current-badge'}>
              {hasDraft && <Sparkles size={12} aria-hidden="true" />}
              {status}
            </span>
          )}
          {course.reviewPendingSince && <span className="pa-cb-review-badge"><Clock size={12} aria-hidden="true" />Chờ duyệt</span>}
        </>}
        subtitle={<p className="pa-ov-subtitle" style={{ margin: 0 }}>{domainName(domainOf(course))} · {modules.length} mô đun</p>}
        actions={<>
          {actions}
          <button type="button" className={smallButton} onClick={() => setPreviewIndex(typeof section === 'number' ? section : 0)}
            disabled={modules.length === 0}><Eye size={14} /> Xem thử như nhân viên</button>
          {!readOnly && <>
            {hasDraft && <button type="button" className={smallButton} disabled={busy || !builder} onClick={() => setEditorAction('discard')}>Bỏ bản nháp</button>}
            {hasApplied && <button type="button" className={smallButton} disabled={busy || !builder} onClick={() => openEditorAction('unpublish')}>Gỡ bản doanh nghiệp</button>}
            {approveOnly ? (
              <button type="button" className="btn btn-primary btn-small inline-flex items-center gap-1.5" disabled={approve.isPending || busy}
                onClick={() => void approveReview()}
                title="Nhân viên học khóa này với bản chuẩn DigiTalent. Muốn dùng bản của công ty thì sửa nội dung trước, nút sẽ đổi thành Áp dụng.">
                <CheckCircle2 size={14} aria-hidden="true" /> {approve.isPending ? 'Đang duyệt…' : 'Duyệt, dùng bản chuẩn'}
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-small inline-flex items-center gap-1.5" disabled={busy || !builder}
                onClick={() => openEditorAction('apply')}>
                <CheckCircle2 size={14} aria-hidden="true" /> Áp dụng cho doanh nghiệp
              </button>
            )}
          </>}
        </>}
      />

      {authoring.isError && <p className="notice warning" role="alert">
        {apiErrorMessage(authoring.error, 'Không tải được bản biên soạn mô đun.')}
        <button type="button" className={smallButton} onClick={() => void authoring.refetch()}>Tải lại</button>
      </p>}
      <CourseBuilderLayout moduleCount={modules.length} outline={<>
        <CourseOutlineItem icon={<SlidersHorizontal size={14} aria-hidden="true" />} title="Thông tin khóa học"
          detail={`${LEVEL_NAMES[course.tier]} · ${accessLabel}`} active={section === 'info'} onClick={() => go('info')} />
        <div className="pa-ol-label">Mô đun</div>
        {modules.map((title, index) => (
          <CourseOutlineItem key={builder?.modules[index]?.moduleId ?? index} number={two(index + 1)} title={title}
            detail={builder
              ? `${builder.modules[index]?.blocks.length} khối · ${builder.modules[index]?.questions.length} câu hỏi${problemSections.has(index) ? ' · cần sửa' : ''}`
              : 'Nội dung khóa gốc'}
            active={section === index} onClick={() => go(index)} />
        ))}
        {builder && !readOnly && <button type="button" className="pa-ol-add" disabled={busy} onClick={() => void runEditorAction('add')}>
          <Plus size={14} /> Thêm mô đun
        </button>}
        <div className="pa-ol-label">Cuối khóa</div>
        {builder && <CourseOutlineItem icon={<GraduationCap size={14} aria-hidden="true" />} title={builder.final.title || 'Bài cuối khóa'}
          detail={problemSections.has('final') ? 'Cần sửa' : 'Đề bài và tiêu chí chấm'} active={section === 'final'} onClick={() => go('final')} />}
        <CourseOutlineItem icon={<GraduationCap size={14} aria-hidden="true" />} title="Thực hành nội bộ" detail="Không bắt buộc"
          active={section === 'practice'} onClick={() => go('practice')} />
      </>}>
        {builder && (typeof section === 'number' || section === 'final') ? (
          <CourseBuilderServiceContext.Provider value={authoring.service}>
            {typeof section === 'number' && builder.modules[section] && <ModuleEditor
              // A viewer has nothing to lose: rebuild when the saved content changes, the editors keep their own copies.
              key={readOnly ? JSON.stringify(builder.modules[section]) : builder.modules[section].moduleId} course={builder} module={builder.modules[section]} editable={!readOnly} internal
              edit={(operation) => operation(builder.versionNo, builder.courseId)} onNavigate={go}
            />}
            {section === 'final' && <FinalEditor key={JSON.stringify(builder.final)} course={builder} editable={!readOnly}
              edit={(operation) => operation(builder.versionNo, builder.courseId)} internal showWeights
            />}
          </CourseBuilderServiceContext.Provider>
        ) : <form id={formId} onSubmit={onSubmit}>
          {section === 'info' && <>
            <CourseBuilderPanel icon={<Layers size={18} aria-hidden="true" />} title="Phân loại" description="Cấp độ và quyền truy cập khóa học.">
              <div className="pa-cb-grid-3">
                <div className="pa-cb-meta-cell"><span className="pa-cb-meta-label">Lĩnh vực</span><span className="pa-cb-meta-value">{domainName(domainOf(course))}</span></div>
                <div className="pa-cb-meta-cell"><span className="pa-cb-meta-label">Cấp độ</span><div><CourseLevelBadge level={course.tier} /></div></div>
                <div className="pa-cb-meta-cell"><span className="pa-cb-meta-label">Quyền truy cập</span><span className="pa-cb-meta-value">{accessLabel}</span></div>
              </div>
            </CourseBuilderPanel>
            <CourseBuilderPanel icon={<BookOpen size={18} aria-hidden="true" />} title="Tên và mục tiêu"
              description="Không bắt buộc. Để trống thì nhân viên thấy tên và mục tiêu của khóa chuẩn.">
              <div>
                <label className="pa-cb-field-label" htmlFor={`${formId}-title`}>Tên hiển thị nội bộ<span aria-hidden="true">{content.title.length}/200</span></label>
                <input id={`${formId}-title`} className="pa-cb-input" value={content.title} maxLength={200} placeholder={course.title} disabled={save.isPending || readOnly}
                  onChange={(event) => setContent({ ...content, title: event.target.value })} />
              </div>
              <div>
                <label className="pa-cb-field-label" htmlFor={`${formId}-objective`}>Mục tiêu học tập của doanh nghiệp<span aria-hidden="true">{content.objective.length}/2000</span></label>
                <textarea id={`${formId}-objective`} className="pa-cb-textarea" rows={4} maxLength={2000} value={content.objective} disabled={save.isPending || readOnly}
                  placeholder={course.description ?? undefined}
                  onChange={(event) => setContent({ ...content, objective: event.target.value })} />
              </div>
            </CourseBuilderPanel>
          </>}

          {typeof section === 'number' && (
            <CourseBuilderPanel icon={<Layers size={18} aria-hidden="true" />} title={course.modules[section]} description="Nội dung khóa gốc">
              {renderLessons(section)}
            </CourseBuilderPanel>
          )}

          {section === 'practice' && (
            <CourseBuilderPanel icon={<GraduationCap size={18} aria-hidden="true" />} title="Thực hành nội bộ"
              description="Không bắt buộc. Nhân viên thấy hướng dẫn này ở trang khóa học.">
              <label className="pa-cb-field-label" htmlFor={`${formId}-practice`}>Hướng dẫn thực hành nội bộ<span aria-hidden="true">{content.practice.length}/8000</span></label>
              <textarea id={`${formId}-practice`} className="pa-cb-textarea" rows={7} maxLength={8000} value={content.practice} disabled={save.isPending || readOnly}
                onChange={(event) => setContent({ ...content, practice: event.target.value })} />
            </CourseBuilderPanel>
          )}

          <div className="pa-cb-action-footer flex-wrap">
            {!readOnly && <button type="submit" className={smallButton} disabled={save.isPending}>Lưu nháp</button>}
            {section !== 'practice' && (
              <button type="button" className={smallButton}
                onClick={() => go(section === 'info' && course.modules.length > 0 ? 0 : typeof section === 'number' && section + 1 < course.modules.length ? section + 1 : 'practice')}>
                Tiếp <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </form>}
      </CourseBuilderLayout>

      {previewIndex !== undefined && builder && <LearnerPreview course={builder} moduleIndex={previewIndex} onClose={() => setPreviewIndex(undefined)} />}
      {previewIndex !== undefined && !builder && (
        <Modal open onClose={() => setPreviewIndex(undefined)} title="Xem thử như nhân viên" description={content.title.trim() || course.title} size="xl">
          <div className="pulse-ui pa-console !min-h-0">
            <label className="pa-cb-field-label" htmlFor={`${formId}-preview`}>Mô đun</label>
            <select id={`${formId}-preview`} className="pa-cb-input mb-3" value={previewIndex}
              onChange={(event) => setPreviewIndex(Number(event.target.value))}>
              {course.modules.map((module, index) => <option key={index} value={index}>{two(index + 1)} · {module}</option>)}
            </select>
            {renderLessons(previewIndex)}
          </div>
        </Modal>
      )}
      {editorAction && <EditorActionDialog action={editorAction} busy={busy} problems={problems}
        graceDays={graceDays} onGraceDays={setGraceDays} askDays={someoneLearning(involvedIn(editorAction))}
        finished={finishedLearners(involvedIn(editorAction))}
        current={course} otherDrafts={otherDrafts}
        onCancel={() => !busy && setEditorAction(undefined)} onConfirm={() => void runEditorAction(editorAction)}
        onFix={(target) => { setEditorAction(undefined); go(target); }} />}
    </>
  );
}

function EditorActionDialog({ action, busy, problems, graceDays, onGraceDays, askDays, finished,
  current, otherDrafts, onCancel, onConfirm, onFix }: {
  action: EditorAction; busy: boolean; problems: string[];
  graceDays: GraceDays; onGraceDays: (days: GraceDays) => void;
  /** Someone is half-way through a course concerned: ask how long they keep the old content. */
  askDays: boolean;
  /** People who finished a course concerned (they learn it again). */
  finished: number;
  current: ResearchCourse; otherDrafts: ResearchCourse[];
  onCancel: () => void; onConfirm: () => void; onFix: (target: Section) => void;
}) {
  const blocked = action === 'apply' && problems.length > 0;
  // Everyone learns a changed course again: the only choice is how long people half-way may finish the old content,
  // asked only when someone is half-way (a course just bought has nobody: the new content applies at once).
  const involved = action === 'apply' ? [current, ...otherDrafts] : [current];
  // Nobody half-way: say what applying does for employees, not who is not learning.
  const allWaiting = involved.every((course) => course.reviewPendingSince);
  const relearn = finished > 0 && <p className="mt-2 text-sm text-pretty">{finished} người đã học xong sẽ học lại để lấy chứng nhận mới, chứng nhận cũ vẫn giữ.</p>;
  const applyNow = <>
    <p className="text-sm text-pretty">
      {allWaiting ? `${involved.length > 1 ? 'Các khóa' : 'Khóa'} sẽ mở cho nhân viên với nội dung bạn vừa sửa.`
        : 'Áp dụng xong, nhân viên học ngay nội dung bạn vừa sửa.'}
    </p>
    {relearn}
  </>;
  const choices = askDays ? <GraceDaysChoice value={graceDays} onChange={onGraceDays} disabled={busy} /> : relearn;
  const title = blocked ? 'Chưa áp dụng được'
    : action === 'apply' ? 'Áp dụng cho doanh nghiệp?' : action === 'discard' ? 'Bỏ bản nháp?' : 'Gỡ bản doanh nghiệp?';
  return (
    <Modal open onClose={onCancel} title={title}
      footer={<>
        {/* The dialog renders outside the page (portal), where the builder's .btn styles do not reach. */}
        <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={onCancel}>{blocked ? 'Đóng' : 'Hủy'}</button>
        {!blocked && <button type="button" className={PRIMARY_BUTTON} disabled={busy} onClick={onConfirm}>
          {action === 'apply' ? 'Áp dụng' : action === 'discard' ? 'Bỏ bản nháp' : 'Gỡ bản doanh nghiệp'}
        </button>}
      </>}>
      {blocked ? <>
        <p>Sửa các mục sau rồi bấm Áp dụng lại (cùng điều kiện DigiTalent dùng khi công bố khóa học):</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {problems.map((problem) => {
            const target = problemTarget(problem);
            return <li key={problem}>
              {target === undefined ? problem
                : <button type="button" className="text-left underline" onClick={() => onFix(target)}>{problem}</button>}
            </li>;
          })}
        </ul>
      </> : action === 'apply' ? <>
        {otherDrafts.length > 0 && (
          <p className="mb-3 text-sm">Áp dụng cùng lúc {involved.length} khóa đã sửa: {involved.map((item) => item.title).join(', ')}.</p>
        )}
        {askDays ? <GraceDaysChoice value={graceDays} onChange={onGraceDays} disabled={busy} hideLegend /> : applyNow}
      </> : action === 'discard'
        ? <p>Bỏ các thay đổi chưa áp dụng (nội dung và thông tin khóa học). Nhân viên không bị ảnh hưởng.</p>
        : <>
          <p>Người bắt đầu học từ giờ học nội dung chuẩn của DigiTalent. Bản doanh nghiệp được giữ lại làm bản nháp để bạn sửa và áp dụng lại.</p>
          {choices}
        </>}
    </Modal>
  );
}

