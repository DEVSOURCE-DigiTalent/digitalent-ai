import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useCatalogCourse, useCatalogVersions, useCourseEdit, useCreateDraft } from '@/hooks/use-platform-catalog';
import { usePermission, PERMISSIONS } from '@/hooks/use-permission';
import { platformCatalogService, type CatalogCourseDetail } from '@/services/platform-catalog.service';
import { Footer, LoadError, Loading } from '../components/pulse-ui';
import { LEVEL_NAMES, errorMessage, formatMoney } from '../components/pulse-format';
import { CourseBuilderHeader, CourseBuilderLayout, CourseOutlineItem } from '../builder/CourseBuilderLayout';
import { CourseInfoForm } from '../builder/CourseInfoForm';
import { FinalEditor } from '../builder/FinalEditor';
import { LearnerPreview } from '../builder/LearnerPreview';
import { ModuleEditor } from '../builder/ModuleEditor';
import { useCourseHistory } from '../builder/use-course-history';
import { versionName, versionNameOf } from './lib/version-name';
import { useFollowMovedDraft } from './use-follow-moved-draft';
import './catalog-drafts.css';
import {
  ArrowLeft,
  Eye,
  Lock,
  Sparkles,
  SlidersHorizontal,
  GraduationCap,
  Plus,
  Undo2,
  Redo2,
} from 'lucide-react';

type Section = 'info' | 'final' | number;

const two = (n: number) => String(n).padStart(2, '0');

/**
 * PA-04 · Soạn khóa học: a course of one catalog version. In the draft version everything is editable and saved as
 * it changes (outline: course info → modules → course-final); published versions are read-only.
 */
export function PlatformCourseBuilderPage() {
  useUiLanguage();
  const params = useParams<{ versionNo: string; courseId: string }>();
  const versionNo = Number(params.versionNo);
  const courseId = params.courseId!;
  const course = useCatalogCourse(Number.isFinite(versionNo) ? versionNo : undefined, courseId);
  // A draft moved to another number while this page was open: open it there.
  useFollowMovedDraft(versionNo, course.data && { versionId: course.data.versionId, status: course.data.versionStatus }, Boolean(course.error));

  return (
    <>
      {course.isLoading && <Loading />}
      {course.error && <LoadError error={course.error} />}
      {course.data && <Builder key={`${versionNo}-${courseId}`} course={course.data} />}
      <Footer />
    </>
  );
}

function Builder({ course }: { course: CatalogCourseDetail }) {
  useUiLanguage();
  const [params, setParams] = useSearchParams();
  const { can } = usePermission();
  const canManageCatalog = can(PERMISSIONS.PLATFORM_CATALOG_MANAGE);
  const editable = course.editable && canManageCatalog;
  const editCurrentWeights = course.versionStatus === 'CURRENT' && canManageCatalog && Boolean(course.finalRubric);
  const courseEdit = useCourseEdit(course.versionNo, course.courseId);
  // Every edit of a draft is recorded, so it can be undone (Hoàn tác) and done again (Làm lại).
  const history = useCourseHistory(course, (fn) => courseEdit.mutateAsync(fn), editable);
  const edit = history.edit;
  const rev = history.revision;
  // A draft is named after the version it was copied from ("1.2"); the list knows which one.
  const versions = useCatalogVersions();
  const versionLabel = versionNameOf(course.versionNo, versions.data?.items);
  const [preview, setPreview] = useState(false);
  const [creatingModule, setCreatingModule] = useState(false);

  const raw = params.get('s');
  const section: Section =
    raw === 'final' ? 'final' : raw !== null && /^\d+$/.test(raw) && Number(raw) < course.modules.length ? Number(raw) : 'info';
  const go = (target: Section) => {
    setParams(target === 'info' ? {} : { s: String(target) }, { replace: true });
    window.scrollTo?.({ top: 0 });
  };

  const handleAddModule = () => {
    if (creatingModule) return;
    setCreatingModule(true);
    const nextIndex = course.modules.length + 1;
    const defaultTitle = `Mô đun ${two(nextIndex)}`;
    edit((v, c) => platformCatalogService.addModule(v, c, defaultTitle))
      .then((detail) => {
        const newIdx = detail.modules.length - 1;
        toast.success(translateUi(`Đã tạo ${defaultTitle}. Bạn có thể nhập tên mô đun ngay.`));
        go(newIdx);
      })
      .catch((err) => {
        toast.error(errorMessage(err));
      })
      .finally(() => {
        setCreatingModule(false);
      });
  };

  const isDraft = course.versionStatus === 'DRAFT';
  const totalQuestions = course.modules.reduce((sum, m) => sum + m.questions.length, 0);

  return (
    <>
      <CourseBuilderHeader
        title={course.title}
        code={course.code}
        level={course.level}
        levelName={course.levelName}
        status={isDraft ? (
          <span className="pa-cb-version-draft-badge">
            <Sparkles size={12} aria-hidden="true" />
            <span>{translateUi(`Phiên bản ${versionLabel} · nháp`)}</span>
          </span>
        ) : (
          <span className="pa-cb-version-current-badge">
            <span>{translateUi(`Phiên bản ${versionLabel} (đang dùng)`)}</span>
          </span>
        )}
        subtitle={<>
            <p className="pa-ov-subtitle" style={{ margin: 0 }}>
              {translateUi('Khung năng lực số')} · {translateUi(course.domainName)} · {course.modules.length} {translateUi('mô đun')} · {totalQuestions} {translateUi('câu hỏi ôn tập')}
            </p>
            {editable && (
              <div className="pa-cb-autosave-indicator" title="Khối và mô đun tự lưu sau mỗi thay đổi. Thông tin khóa học cần bấm Lưu thay đổi. Ctrl+Z hoàn tác, Ctrl+Y làm lại.">
                <span className="pa-cb-pulse-dot" aria-hidden="true" />
                <span>{courseEdit.isPending ? translateUi('Đang lưu thay đổi…') : translateUi('Khối và mô đun tự lưu')}</span>
              </div>
            )}
        </>}
        actions={<>
          {editable && <HistoryButtons history={history} />}
          <Link
            className="btn btn-outline btn-small inline-flex items-center gap-1.5"
            to={`/platform/versions/${course.versionNo}`}
          >
            <ArrowLeft size={14} />
            <span>{translateUi('Phiên bản khóa học')}</span>
          </Link>
          <button
            type="button"
            className="btn btn-outline btn-small inline-flex items-center gap-1.5"
            onClick={() => setPreview(true)}
            disabled={course.modules.length === 0}
          >
            <Eye size={14} />
            <span>{translateUi('Xem thử như nhân viên')}</span>
          </button>
        </>}
      />

      {!course.editable && <ReadOnlyBar course={course} editWeightsHere={section === 'final' && editCurrentWeights} />}
      <CourseBuilderLayout moduleCount={course.modules.length} outline={<>
          <CourseOutlineItem
            icon={<SlidersHorizontal size={14} aria-hidden="true" />}
            title={translateUi('Thông tin khóa học')}
            detail={<>{translateUi(LEVEL_NAMES[course.level])} · {course.price ? formatMoney(course.price) : translateUi('Miễn phí')}</>}
            active={section === 'info'}
            onClick={() => go('info')}
          />
          <div className="pa-ol-label">{translateUi('Mô đun')}</div>
          {course.modules.map((m) => (
            <CourseOutlineItem
              key={m.moduleId}
              number={two(m.index + 1)}
              title={translateUi(m.title) || translateUi('Mô đun chưa đặt tên')}
              detail={<>{m.blocks.length} {translateUi('khối')} · {m.questions.length} {translateUi('câu hỏi')}</>}
              active={section === m.index}
              onClick={() => go(m.index)}
            />
          ))}

          {editable && (
            <button
              type="button"
              className="pa-ol-add"
              onClick={handleAddModule}
              disabled={creatingModule}
            >
              <Plus size={14} />
              <span>{creatingModule ? translateUi('Đang tạo…') : translateUi('Thêm mô đun')}</span>
            </button>
          )}

          {!editable && course.modules.length === 0 && (
            <small className="pa-hint pa-ol-pad">{translateUi("Chưa có mô đun nào.")}</small>
          )}

          <div className="pa-ol-label">{translateUi('Cuối khóa')}</div>
          <CourseOutlineItem
            icon={<GraduationCap size={14} aria-hidden="true" />}
            title={translateUi(course.final.title)}
            detail={translateUi('Quản lý phòng ban chấm')}
            active={section === 'final'}
            onClick={() => go('final')}
          />
      </>}>
          {section === 'info' && (
            <CourseInfoForm
              key={`${course.title}|${course.domainId}|${course.level}|${course.price}|${course.salesStatus}|${course.code}|${course.outcome}|${rev}`}
              course={course}
              editable={editable}
              edit={edit}
              onNext={() => go(0)}
              onAddModule={handleAddModule}
              versionLabel={versionLabel}
            />
          )}
          {typeof section === 'number' && course.modules[section] && (
            <ModuleEditor
              key={`${course.modules[section]!.moduleId}:${rev}`}
              course={course}
              module={course.modules[section]!}
              editable={editable}
              edit={edit}
              onNavigate={go}
            />
          )}
          {section === 'final' && (
            <FinalEditor key={`${JSON.stringify(course.final)}:${rev}`} course={course} editable={editable} edit={edit}
              showWeights editCurrentWeights={editCurrentWeights} />
          )}
      </CourseBuilderLayout>
      {preview && <LearnerPreview course={course} moduleIndex={typeof section === 'number' ? section : 0} onClose={() => setPreview(false)} />}
    </>
  );
}

/** Undo / redo of the draft course: the last step is named in the tooltip; Ctrl+Z / Ctrl+Y outside a text field. */
function HistoryButtons({ history }: { history: ReturnType<typeof useCourseHistory> }) {
  useUiLanguage();
  const busy = history.moving !== null;
  return (
    <div className="pa-cb-history" role="group" aria-label={translateUi('Hoàn tác và làm lại')}>
      <button
        type="button"
        className="btn btn-outline btn-small pa-cb-history-btn"
        onClick={history.undo}
        disabled={!history.undoLabel || busy}
        aria-label={history.undoLabel ? `${translateUi('Hoàn tác')}: ${history.undoLabel}` : translateUi('Hoàn tác')}
        title={history.undoLabel ? `${translateUi('Hoàn tác')}: ${history.undoLabel} (Ctrl+Z)` : translateUi('Chưa có thay đổi nào để hoàn tác')}
      >
        <Undo2 size={14} aria-hidden="true" className={history.moving === 'undo' ? 'pa-cb-history-spin' : undefined} />
        <span>{translateUi('Hoàn tác')}</span>
        {history.undoCount > 0 && <span className="pa-cb-history-count" aria-hidden="true">{history.undoCount}</span>}
      </button>
      <button
        type="button"
        className="btn btn-outline btn-small pa-cb-history-btn"
        onClick={history.redo}
        disabled={!history.redoLabel || busy}
        aria-label={history.redoLabel ? `${translateUi('Làm lại')}: ${history.redoLabel}` : translateUi('Làm lại')}
        title={history.redoLabel ? `${translateUi('Làm lại')}: ${history.redoLabel} (Ctrl+Y)` : translateUi('Chưa có bước nào để làm lại')}
      >
        <Redo2 size={14} aria-hidden="true" className={history.moving === 'redo' ? 'pa-cb-history-spin' : undefined} />
        <span>{translateUi('Làm lại')}</span>
      </button>
    </div>
  );
}

/** Content edits go through a draft (several may be open). The current final supports direct weight edits. */
function ReadOnlyBar({ course, editWeightsHere }: { course: CatalogCourseDetail; editWeightsHere: boolean }) {
  useUiLanguage();
  const navigate = useNavigate();
  const versions = useCatalogVersions();
  const createDraft = useCreateDraft();
  const { can } = usePermission();
  const drafts = versions.data
    ? (versions.data.draftVersionNos ?? (versions.data.draftVersionNo !== null ? [versions.data.draftVersionNo] : []))
    : [];
  const shown = [...drafts].sort((a, b) => b - a).slice(0, 3);
  const isCurrent = course.versionStatus === 'CURRENT';
  const nameOf = (no: number) => versionNameOf(no, versions.data?.items);
  const where = shown.length === 1 ? ` (phiên bản ${nameOf(shown[0]!)})` : '';

  const createAndOpen = () =>
    createDraft.mutate(undefined, {
      onSuccess: (draft) => {
        toast.success(`Đã tạo phiên bản ${versionName(draft.version, versions.data?.items)}.`);
        navigate(`/platform/versions/${draft.version.versionNo}/courses/${course.courseId}`);
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  return (
    <div className="pa-cb-status-bar pa-cb-status-readonly">
      <div className="pa-cb-status-left">
        <Lock size={15} className="pa-cb-status-icon text-slate-500" aria-hidden="true" />
        <span className="pa-cb-status-text">
          {editWeightsHere
            ? `Có thể chỉnh trọng số ngay trên phiên bản ${course.versionNo}. Để sửa nội dung đề hoặc tên tiêu chí, mở bản nháp.`
            : isCurrent
            ? `Bản công bố chính thức phiên bản ${course.versionNo} (chế độ chỉ xem). Để chỉnh sửa nội dung, vui lòng chuyển sang bản nháp${where}.`
            : `Bản lưu trữ lịch sử phiên bản ${course.versionNo} (chế độ chỉ xem). Để chỉnh sửa nội dung, vui lòng thao tác trên bản nháp${where}.`}
        </span>
      </div>
      {can(PERMISSIONS.PLATFORM_CATALOG_MANAGE) && (
        <div className="pa-cb-status-actions">
          {shown.map((no, i) => (
            <button
              key={no}
              type="button"
              className={`btn ${i === 0 ? 'btn-primary' : 'btn-outline'} btn-small inline-flex items-center gap-1.5`}
              onClick={() => navigate(`/platform/versions/${no}/courses/${course.courseId}`)}
            >
              <span>{translateUi(`Chuyển sang phiên bản ${nameOf(no)}`)}</span>
            </button>
          ))}
          {shown.length === 0 && (
            <button
              type="button"
              className="btn btn-primary btn-small inline-flex items-center gap-1.5"
              onClick={createAndOpen}
              disabled={createDraft.isPending || versions.isLoading}
            >
              <span>{createDraft.isPending ? translateUi('Đang tạo…') : translateUi('Tạo bản nháp mới để sửa')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
