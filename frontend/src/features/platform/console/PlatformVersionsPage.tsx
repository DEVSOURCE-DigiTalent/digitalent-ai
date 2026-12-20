import { translateUi, useUiLanguage } from '@/lib/i18n';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  useCatalogVersion,
  useCatalogVersions,
  useCreateCatalogCourse,
  useCreateDraft,
  useDiscardDraft,
  useFramework,
  useFrameworks,
  usePublishCheck,
  usePublishVersion,
  useRemoveCatalogCourse,
} from '@/hooks/use-platform-catalog';
import { usePermission, PERMISSIONS } from '@/hooks/use-permission';
import { useDialogFocus } from '@/hooks/use-dialog-focus';
import { followRenumberedVersions, useCourseHistoryStore } from '../builder/course-history';
import { useFollowMovedDraft } from './use-follow-moved-draft';
import { nextDraftName, versionName, versionNameOf } from './lib/version-name';
import './catalog-drafts.css';
import type { CatalogCourseRow, CatalogVersionDetail, CatalogVersionSummary, CatalogVersionsOutput } from '@/services/platform-catalog.service';
import { Footer, LoadError, Loading, Pill } from '../components/pulse-ui';
import { CHANGE_KIND, LEVEL_NAMES, errorMessage, formatDate, formatMoney } from '../components/pulse-format';
import {
  Anchor,
  Plus,
  Search,
  ArrowRight,
  Edit3,
  CheckCircle2,
  Trash2,
  X,
  Sparkles,
  RefreshCw,
  Layers,
  AlertTriangle,
  FilePlus2,
  GitMerge,
} from 'lucide-react';

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,29}$/;

/** Open drafts, newest first (older servers only give the newest one). */
function draftNumbers(versions: CatalogVersionsOutput | undefined): number[] {
  if (!versions) return [];
  const fromItems = versions.items.filter((v) => v.status === 'DRAFT').map((v) => v.versionNo);
  const listed = versions.draftVersionNos ?? (versions.draftVersionNo !== null ? [versions.draftVersionNo] : []);
  return [...new Set([...listed, ...fromItems])].sort((a, b) => b - a);
}

/**
 * PA-03 / PA-12 · Phiên bản khóa học: catalog version management. Several drafts may be open at once (each copied
 * from the version in use, published on its own); a draft can be deleted.
 */
export function PlatformVersionsPage() {
  useUiLanguage();
  const { versionNo: param } = useParams<{ versionNo?: string }>();
  const versions = useCatalogVersions();
  const { can } = usePermission();
  const canManage = can(PERMISSIONS.PLATFORM_CATALOG_MANAGE);
  const [creating, setCreating] = useState(false);
  const selected = param !== undefined ? Number(param) : (versions.data?.draftVersionNo ?? versions.data?.currentVersionNo ?? undefined);
  const version = useCatalogVersion(Number.isFinite(selected) ? selected : undefined);
  const data = versions.data;
  // A draft opened by its number and moved to another one while the page was open: open it there.
  useFollowMovedDraft(
    param !== undefined && selected !== undefined ? selected : Number.NaN,
    version.data && { versionId: version.data.version.versionId, status: version.data.version.status },
    Boolean(version.error),
  );

  const handleRefresh = () => {
    void versions.refetch();
    if (selected !== undefined) {
      void version.refetch();
    }
  };

  return (
    <>
      <header className="pa-ov-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 aria-label="Mỗi lần thêm hoặc sửa khóa là một phiên bản.">
              {translateUi('Phiên bản khóa học')}
            </h1>
            {data?.currentVersionNo && (
              <span className="pa-rp-version-badge">{translateUi(`Đang dùng phiên bản ${data.currentVersionNo}`)}</span>
            )}
          </div>
          <p className="pa-ov-subtitle">
            {translateUi('Sửa khóa học trong bản nháp rồi công bố. Mỗi doanh nghiệp tự duyệt bản mới; bản sửa lỗi gấp thì áp cho tất cả lúc công bố.')}
          </p>
        </div>

        <div className="pa-ov-actions">
          <button
            type="button"
            className="btn btn-outline btn-small inline-flex items-center gap-1.5"
            onClick={handleRefresh}
            disabled={versions.isFetching}
            title="Tải lại danh sách phiên bản từ máy chủ"
          >
            <RefreshCw size={14} className={versions.isFetching ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{versions.isFetching ? translateUi('Đang tải...') : translateUi('Làm mới')}</span>
          </button>

          {data && canManage && data.currentVersionNo !== null && (
            <button
              type="button"
              className="btn btn-primary btn-small inline-flex items-center gap-1.5"
              onClick={() => setCreating(true)}
            >
              <Plus size={14} />
              <span>{translateUi('Tạo bản nháp mới')}</span>
            </button>
          )}
        </div>
      </header>

      {versions.isLoading && <Loading />}
      {versions.error && <LoadError error={versions.error} />}
      {data && (
        <div className="pa-ver-layout">
          <VersionList versions={data} selected={selected} />
          <div className="stack pa-min0">
            {version.isLoading && <Loading />}
            {version.error && <LoadError error={version.error} />}
            {version.data && (
              <VersionCourses
                key={version.data.version.versionNo}
                detail={version.data}
                canManage={canManage}
                currentVersionNo={data.currentVersionNo}
              />
            )}
          </div>
        </div>
      )}
      {creating && data && <CreateDraftDialog versions={data} onClose={() => setCreating(false)} />}
      <Footer />
    </>
  );
}

function VersionStatus({ version, compact = false }: { version: CatalogVersionSummary; compact?: boolean }) {
  useUiLanguage();
  if (version.status === 'CURRENT') {
    if (compact) {
      return (
        <span className="pa-ver-badge is-live" style={{ padding: '3px 6px' }} title={translateUi("Phiên bản chính thức")}>
          <span className="pa-ver-badge-dot" style={{ margin: 0 }} />
        </span>
      );
    }
    return (
      <span className="pa-ver-badge is-live">
        <span className="pa-ver-badge-dot" />
        {translateUi("Đang dùng")}
      </span>
    );
  }
  if (version.status === 'DRAFT') {
    return (
      <span className="pa-ver-badge is-draft">
        <Edit3 size={11} />
        {translateUi("Bản nháp")}
      </span>
    );
  }
  return (
    <span className="pa-ver-badge is-archived">
      {translateUi("Bản cũ")}
    </span>
  );
}

function VersionList({ versions, selected }: { versions: CatalogVersionsOutput; selected: number | undefined }) {
  useUiLanguage();
  const current = versions.items.find((v) => v.status === 'CURRENT');
  const drafts = versions.items.filter((v) => v.status === 'DRAFT').sort((a, b) => b.versionNo - a.versionNo);
  const archived = versions.items.filter((v) => v.status === 'RETIRED');
  const standardIds = new Set([current?.versionNo, ...drafts.map((v) => v.versionNo), ...archived.map((v) => v.versionNo)]);
  const others = versions.items.filter((v) => !standardIds.has(v.versionNo));
  const currentNo = versions.currentVersionNo;

  const renderCard = (v: CatalogVersionSummary) => {
    const isCurrent = v.versionNo === selected;
    const behind = v.status === 'DRAFT' && currentNo !== null && v.basedOnVersionNo !== null && v.basedOnVersionNo !== currentNo;
    return (
      <Link
        key={v.versionNo}
        to={`/platform/versions/${v.versionNo}`}
        className={`pa-ver-card ${isCurrent ? 'is-selected' : ''}`}
        aria-current={isCurrent ? 'page' : undefined}
      >
        <div className="pa-ver-card-top">
          <span className="pa-ver-card-title">{translateUi(`Phiên bản ${versionName(v, versions.items)}`)}</span>
          <VersionStatus version={v} compact={v.status === 'CURRENT'} />
        </div>
        <div className="pa-ver-card-meta">
          {v.status === 'DRAFT' ? (
            <>
              <span>{translateUi(`chép từ phiên bản ${v.basedOnVersionNo ?? '—'}`)}</span>
              <span className="pa-ver-meta-dot">·</span>
              <span>{translateUi(`tạo ${formatDate(v.createdAt)}`)}</span>
            </>
          ) : (
            <>
              <span>{v.courseCount} {translateUi("khóa")}</span>
              <span className="pa-ver-meta-dot">·</span>
              <span>{translateUi(`công bố ${formatDate(v.publishedAt)}`)}</span>
            </>
          )}
        </div>
        {v.status === 'DRAFT' && (
          <div className="pa-ver-changes-tag">
            {changeSummary(v)}
          </div>
        )}
        {behind && (
          <div className="pa-ver-behind" title={translateUi(`Phiên bản ${currentNo} được công bố sau khi tạo bản nháp này. Khi công bố, các khóa bản nháp không sửa sẽ lấy nội dung của phiên bản ${currentNo}.`)}>
            <GitMerge size={12} aria-hidden="true" />
            <span>{translateUi(`Sẽ gộp với phiên bản ${currentNo}`)}</span>
          </div>
        )}
        {v.status !== 'DRAFT' && (v.organizationCount ?? 0) > 0 && (
          <div className="pa-ver-changes-tag">{translateUi(`Đang dùng ở ${v.organizationCount} doanh nghiệp`)}</div>
        )}
        {v.releaseNote && (
          <div className="pa-ver-card-note" title={v.releaseNote}>
            “{v.releaseNote}”
          </div>
        )}
      </Link>
    );
  };

  return (
    <nav className="pa-ver-sidebar pa-ver-list" aria-label="Các phiên bản">
      {drafts.length > 0 && (
        <div className="pa-ver-section">
          <div className="pa-ver-section-label">{drafts.length > 1 ? translateUi(`Bản nháp (${drafts.length})`) : translateUi('Bản nháp')}</div>
          <div className="pa-ver-history-list">
            {drafts.map(renderCard)}
          </div>
        </div>
      )}
      {current && (
        <div className="pa-ver-section">
          <div className="pa-ver-section-label">{translateUi('Mới nhất')}</div>
          {renderCard(current)}
        </div>
      )}
      {archived.length > 0 && (
        <div className="pa-ver-section">
          <div className="pa-ver-section-label">{translateUi(`Bản cũ (${archived.length})`)}</div>
          <div className="pa-ver-history-list">
            {archived.map(renderCard)}
          </div>
        </div>
      )}
      {others.length > 0 && (
        <div className="pa-ver-section">
          <div className="pa-ver-section-label">Phiên bản khác</div>
          <div className="pa-ver-history-list">
            {others.map(renderCard)}
          </div>
        </div>
      )}
    </nav>
  );
}

function VersionCourses({ detail, canManage, currentVersionNo }: { detail: CatalogVersionDetail; canManage: boolean; currentVersionNo: number | null }) {
  useUiLanguage();
  const { version } = detail;
  const versionItems = useCatalogVersions().data?.items;
  const name = versionName(version, versionItems);
  const editable = detail.editable && canManage;
  const [adding, setAdding] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Another draft was published since this one was copied: publishing this one merges it with the version in use.
  const behind = version.status === 'DRAFT' && currentVersionNo !== null && version.basedOnVersionNo !== null && version.basedOnVersionNo !== currentVersionNo;
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'ALL' | number>('ALL');
  const [changedOnly, setChangedOnly] = useState(false);

  const term = search.trim().toLowerCase();
  const rows = detail.courses.filter(
    (c) =>
      (!changedOnly || isChanged(c)) &&
      (levelFilter === 'ALL' || c.level === levelFilter) &&
      (!term || c.title.toLowerCase().includes(term) || c.code.toLowerCase().includes(term) || c.domainName.toLowerCase().includes(term)),
  );

  const totalCount = detail.courses.length;
  const basicCount = detail.courses.filter((c) => c.level === 1).length;
  const interCount = detail.courses.filter((c) => c.level === 2).length;
  const advCount = detail.courses.filter((c) => c.level === 3).length;
  const changedCount = detail.courses.filter(isChanged).length;

  const navigate = useNavigate();
  const remove = useRemoveCatalogCourse(detail.version.versionNo);
  const [confirm, setConfirm] = useState<string | null>(null);
  const open = (c: CatalogCourseRow) => navigate(`/platform/versions/${detail.version.versionNo}/courses/${c.courseId}`);

  const onRemove = (c: CatalogCourseRow) =>
    remove.mutate(c.courseId, {
      onSuccess: () => {
        toast.success(`Đã bỏ ${c.code} khỏi bản nháp.`);
        setConfirm(null);
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  const frameworkName = cleanFrameworkName(detail.courses[0]?.frameworkName || 'Khung chuẩn năng lực số doanh nghiệp');

  const summary =
    version.status === 'DRAFT'
      ? `Sao chép từ phiên bản ${version.basedOnVersionNo ?? '—'}. ${changeSummary(version)}.`
      : version.status === 'CURRENT'
        ? 'Bản mới nhất. Tổ chức đăng ký mới nhận bản này, tổ chức khác nhận khi được áp ở hồ sơ tổ chức.'
        : 'Bản cũ (chỉ xem). Vẫn áp được cho một tổ chức ở hồ sơ tổ chức khi cần quay lại.';

  return (
    <>
      {adding && <AddCourseForm versionNo={version.versionNo} versionLabel={name} onClose={() => setAdding(false)} />}
      <section className="pa-ver-detail-panel" aria-labelledby="version-courses">
        <div className="pa-ver-detail-head">
          <div className="pa-ver-detail-head-left">
            <div className="pa-ver-title-row">
              <h2 id="version-courses" className="panel-title" style={{ fontSize: 17, fontWeight: 700, color: '#0f172a', margin: 0 }}>
                {translateUi(`Khóa học trong phiên bản ${name}`)}
              </h2>
              {version.status !== 'CURRENT' && <VersionStatus version={version} />}
            </div>
            <p className="panel-desc" style={{ fontSize: 13, color: '#64748b', margin: 0 }}>{summary}</p>
            {version.status === 'DRAFT' && (version.releaseNote || version.createdByEmail) && (
              <p className="pa-ver-draft-meta">
                {version.releaseNote && <span className="pa-ver-draft-note">“{version.releaseNote}”</span>}
                {version.createdByEmail && <span>{translateUi(`Tạo bởi ${version.createdByEmail}`)}</span>}
              </p>
            )}
          </div>
          {editable && (
            <div className="pa-ver-detail-actions">
              <button
                type="button"
                className="btn btn-outline pa-ver-delete"
                onClick={() => setDeleting(true)}
                aria-label={translateUi(`Xóa phiên bản ${name}`)}
                title={translateUi(`Xóa phiên bản ${name}`)}
              >
                <Trash2 size={15} aria-hidden="true" />
                <span>{translateUi('Xóa')}</span>
              </button>
              {!adding && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setAdding(true)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, fontSize: 13 }}
                >
                  <Plus size={15} />
                  Thêm khóa học
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setPublishing(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 36, fontSize: 13 }}
              >
                <Sparkles size={15} />
                {translateUi(`Công bố phiên bản ${name}`)}
              </button>
            </div>
          )}
        </div>

        {behind && (
          <div className="pa-ver-merge-note" role="note">
            <GitMerge size={16} aria-hidden="true" />
            <div>
              <strong>{translateUi(`Phiên bản ${currentVersionNo} đã được công bố sau khi tạo bản nháp này.`)}</strong>
              <span>
                {translateUi(
                  `Khi công bố, khóa bản nháp chưa sửa sẽ lấy nội dung của phiên bản ${currentVersionNo}; khóa đã sửa ở cả hai bản giữ nội dung của bản nháp.`,
                )}
              </span>
            </div>
          </div>
        )}

        {/* Filter toolbar */}
        <div className="pa-ver-filter-toolbar">
          <div className="pa-ver-search-box">
            <Search size={15} className="pa-ver-search-icon" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên, mã khóa hoặc lĩnh vực..."
              aria-label={translateUi("Tìm khóa học")}
              className="pa-ver-search-input"
            />
            {search && (
              <button
                type="button"
                className="pa-ver-search-clear"
                onClick={() => setSearch('')}
                aria-label="Xóa tìm kiếm"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="pa-ver-filter-group">
            <div className="pa-ver-level-tabs" role="group" aria-label="Lọc theo cấp độ">
              <button
                type="button"
                className={`pa-ver-level-tab ${levelFilter === 'ALL' ? 'is-active' : ''}`}
                onClick={() => setLevelFilter('ALL')}
              >
                Tất cả ({totalCount})
              </button>
              <button
                type="button"
                className={`pa-ver-level-tab ${levelFilter === 1 ? 'is-active' : ''}`}
                onClick={() => setLevelFilter(1)}
              >
                Cơ bản ({basicCount})
              </button>
              <button
                type="button"
                className={`pa-ver-level-tab ${levelFilter === 2 ? 'is-active' : ''}`}
                onClick={() => setLevelFilter(2)}
              >
                Trung cấp ({interCount})
              </button>
              <button
                type="button"
                className={`pa-ver-level-tab ${levelFilter === 3 ? 'is-active' : ''}`}
                onClick={() => setLevelFilter(3)}
              >
                Nâng cao ({advCount})
              </button>
            </div>

            {version.status === 'DRAFT' && (
              <label className="pa-ver-changed-toggle">
                <input
                  type="checkbox"
                  checked={changedOnly}
                  onChange={(e) => setChangedOnly(e.target.checked)}
                />
                Chỉ khóa đã thay đổi ({changedCount})
              </label>
            )}
          </div>
        </div>

        <div className="pa-ver-table-wrapper">
          <div className="pa-ver-table-context-strip">
            <div className="pa-ver-table-context-left">
              <Layers size={14} className="pa-ver-context-icon" />
              <span className="pa-ver-context-title">{frameworkName}</span>
            </div>
            <span className="pa-ver-context-meta">
              {term || levelFilter !== 'ALL' || changedOnly
                ? `Hiển thị ${rows.length} / ${totalCount} khóa`
                : `${totalCount} khóa học`}
            </span>
          </div>

          <table className="pa-ver-table pa-course-table">
            <thead>
              <tr>
                <th style={{ textAlign: 'left', minWidth: 260 }}>Khóa học</th>
                <th style={{ textAlign: 'center', width: 110 }}>{translateUi("Cấp độ")}</th>
                <th style={{ textAlign: 'center', width: 85 }}>Mô đun</th>
                <th style={{ textAlign: 'center', width: 85 }}>Câu hỏi</th>
                <th style={{ textAlign: 'right', width: 120 }}>{translateUi("Giá khóa")}</th>
                <th style={{ textAlign: 'center', width: 110 }}>{translateUi("Thay đổi")}</th>
                <th style={{ width: 105, textAlign: 'right' }}>{translateUi("Thao tác")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <CourseRowItem
                  key={c.courseId}
                  c={c}
                  editable={editable}
                  open={open}
                  onRemove={onRemove}
                  confirm={confirm}
                  setConfirm={setConfirm}
                  isRemoving={remove.isPending}
                />
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ padding: '40px 16px', textAlign: 'center', color: '#64748b', fontSize: 13 }}>
                    {detail.courses.length === 0 ? 'Phiên bản chưa có khóa học nào.' : 'Không có khóa học nào khớp bộ lọc.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      {publishing && <PublishDialog detail={detail} onClose={() => setPublishing(false)} />}
      {deleting && <DeleteDraftDialog version={version} onClose={() => setDeleting(false)} />}
    </>
  );
}

/** A course the draft changed: new or other content, or only priced anew (a price is not content). */
function isChanged(c: CatalogCourseRow): boolean {
  return c.changeKind !== 'UNCHANGED' || Boolean(c.priceChanged);
}

/** "1 khóa mới, 2 khóa đã sửa, 3 khóa đổi giá" (the price part only when some course is priced anew). */
function changeSummary(v: CatalogVersionSummary): string {
  const priced = v.priceChangedCount ?? 0;
  return `${v.newCount} khóa mới, ${v.editedCount} khóa đã sửa${priced > 0 ? `, ${priced} khóa đổi giá` : ''}`;
}

function cleanFrameworkName(rawName: string): string {
  const sanitized = rawName.replace(/\s*\(?Thông tư\s*02\/2025[^)]*\)?/gi, '').trim();
  return sanitized || 'Khung chuẩn năng lực số doanh nghiệp';
}

function CourseRowItem({
  c,
  editable,
  open,
  onRemove,
  confirm,
  setConfirm,
  isRemoving,
}: {
  c: CatalogCourseRow;
  editable: boolean;
  open: (c: CatalogCourseRow) => void;
  onRemove: (c: CatalogCourseRow) => void;
  confirm: string | null;
  setConfirm: (id: string | null) => void;
  isRemoving: boolean;
}) {
  useUiLanguage();
  const kind = CHANGE_KIND[c.changeKind];
  const levelClass = c.level === 1 ? 'is-basic' : c.level === 2 ? 'is-inter' : 'is-adv';

  return (
    <tr className="pa-ver-course-row pa-row-link" onClick={() => open(c)}>
      <td>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="pa-ver-code-badge">
            {c.code}
          </span>
          <div>
            <strong style={{ fontSize: 13, color: '#0f172a', display: 'block' }}>{translateUi(c.title)}</strong>
            <small style={{ fontSize: 12, color: '#64748b' }}>{translateUi(c.domainName)}</small>
          </div>
        </div>
      </td>
      <td style={{ textAlign: 'center' }}>
        <span className={`pa-ver-level-badge ${levelClass}`}>
          {translateUi(LEVEL_NAMES[c.level]) ?? c.levelName}
        </span>
      </td>
      <td style={{ textAlign: 'center', fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
        {c.moduleCount}
      </td>
      <td style={{ textAlign: 'center', fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
        {c.questionCount}
      </td>
      <td style={{ textAlign: 'right', fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
        {c.level === 1 ? (
          <span style={{ color: '#15803d' }}>{translateUi("Miễn phí")}</span>
        ) : (
          <>
            {c.priceChanged && c.previousPrice != null && (
              <s className="pa-ver-old-price" aria-label={`Giá cũ ${formatMoney(c.previousPrice)}`}>{formatMoney(c.previousPrice)}</s>
            )}
            {formatMoney(c.price)}
          </>
        )}
      </td>
      <td style={{ textAlign: 'center' }}>
        {/* A new price is not content: a course only priced anew stays "Giữ nguyên" for companies, so it shows "Đổi giá" alone. */}
        {!(c.changeKind === 'UNCHANGED' && c.priceChanged) && <Pill tone={kind?.tone}>{translateUi(kind?.label) ?? c.changeKind}</Pill>}
        {c.priceChanged && (
          <span className="pa-ver-price-tag" title="Chỉ đổi giá: doanh nghiệp không phải cập nhật, người học không phải học lại">
            Đổi giá
          </span>
        )}
        {c.salesStatus === 'PAUSED' && (
          <span style={{ marginLeft: 4 }}>
            <Pill tone="coral">Tạm ngưng</Pill>
          </span>
        )}
      </td>
      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
        {confirm === c.courseId ? (
          <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-small pa-danger" onClick={() => onRemove(c)} disabled={isRemoving}>
              Bỏ
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirm(null)}>
              Giữ
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-small btn-light"
              onClick={() => open(c)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 30, padding: '0 10px' }}
            >
              {editable ? translateUi('Sửa') : translateUi('Xem')}
              <ArrowRight size={12} />
            </button>
            {editable && c.changeKind === 'NEW' && (
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => setConfirm(c.courseId)}
                aria-label={translateUi(`Bỏ ${c.code} khỏi bản nháp`)}
                style={{ color: '#dc2626', height: 30, padding: '0 6px' }}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

function AddCourseForm({ versionNo, versionLabel, onClose }: { versionNo: number; versionLabel: string; onClose: () => void }) {
  useUiLanguage();
  const navigate = useNavigate();
  const frameworks = useFrameworks();
  const create = useCreateCatalogCourse(versionNo);
  const [form, setForm] = useState({ frameworkId: '', domainId: '', level: 1, code: '', title: '' });
  const frameworkId = form.frameworkId || frameworks.data?.items[0]?.id || '';
  const framework = useFramework(frameworkId || undefined);
  const codeValid = CODE_PATTERN.test(form.code.trim().toUpperCase());
  const valid = codeValid && form.title.trim().length >= 3 && Boolean(form.domainId);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      { code: form.code.trim().toUpperCase(), title: form.title.trim(), domainId: form.domainId, level: form.level },
      {
        onSuccess: (course) => {
          toast.success(`Đã thêm ${course.code} vào phiên bản ${versionLabel}.`, { description: 'Tiếp theo: thêm mô đun và nội dung.' });
          navigate(`/platform/versions/${versionNo}/courses/${course.courseId}`);
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };

  return (
    <form className="surface pad" onSubmit={submit} aria-labelledby="add-course-title">
      <div className="pa-card-head">
        <h2 id="add-course-title" className="panel-title">
          {translateUi(`Thêm khóa học vào phiên bản ${versionLabel}`)}
        </h2>
        <button type="button" className="btn btn-ghost btn-small" onClick={onClose}>{translateUi("Hủy")}</button>
      </div>
      <div className="pa-fields-3">
        <label className="field">
          Khung chuẩn
          <select value={frameworkId} onChange={(e) => setForm({ ...form, frameworkId: e.target.value, domainId: '' })}>
            {(frameworks.data?.items ?? []).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
                {f.status === 'DRAFT' ? ' (nháp)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="field">{translateUi("Lĩnh vực")}<select value={form.domainId} onChange={(e) => setForm({ ...form, domainId: e.target.value })} required>
            <option value="" disabled>
              {framework.isLoading ? translateUi('Đang tải…') : 'Chọn lĩnh vực'}
            </option>
            {(framework.data?.domains ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">{translateUi("Cấp độ")}<select value={form.level} onChange={(e) => setForm({ ...form, level: Number(e.target.value) })}>
            {[1, 2, 3].map((l) => (
              <option key={l} value={l}>
                {translateUi(LEVEL_NAMES[l])}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="inline-fields">
        <label className="field">
          Mã khóa học
          <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} maxLength={30} placeholder="VD: AI1-F" required />
          <small className={`field-hint ${form.code && !codeValid ? 'pa-error' : ''}`}>Chữ in hoa, chữ số, dấu gạch ngang; không trùng khóa khác.</small>
        </label>
        <label className="field">{translateUi("Tên khóa học")}<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={250} placeholder="VD: Viết câu lệnh AI cho công việc hằng ngày" required />
        </label>
      </div>
      <p className="field-hint">
        {form.level === 1 ? 'Khóa Cơ bản luôn miễn phí.' : 'Giá mặc định theo cấp, sửa được trong trang soạn khóa.'} Khóa mới chỉ hiện với tổ chức sau khi công bố v
        {versionNo}.
      </p>
      <button type="submit" className="btn btn-primary" disabled={!valid || create.isPending}>
        {create.isPending ? 'Đang thêm…' : 'Thêm và soạn nội dung →'}
      </button>
    </form>
  );
}

function PublishDialog({ detail, onClose }: { detail: CatalogVersionDetail; onClose: () => void }) {
  useUiLanguage();
  const versionNo = detail.version.versionNo;
  const check = usePublishCheck(versionNo, true);
  const publish = usePublishVersion(versionNo);
  const versions = useCatalogVersions();
  const name = versionName(detail.version, versions.data?.items);
  const navigate = useNavigate();
  // The note written when the draft was created is kept unless changed here.
  const [note, setNote] = useState(detail.version.releaseNote ?? '');
  // Off: organizations keep the version they learn from; the admin applies the new one per organization.
  const [applyToAll, setApplyToAll] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const changed = detail.courses.filter((c) => c.changeKind !== 'UNCHANGED');
  const currentNo = versions.data?.currentVersionNo;
  // The number it is published under (a draft "1.2" becomes the next published number); older servers keep the
  // draft's own number. Unknown until the check answers.
  const publishAs = check.data ? (check.data.publishAsVersionNo ?? versionNo) : null;
  const fromCurrent = check.data?.fromCurrent ?? [];
  const conflicts = check.data?.conflicts ?? [];
  const priceConflicts = check.data?.priceConflicts ?? [];
  const priceChanges = check.data?.priceChanges ?? [];
  const merging = check.data != null && check.data.basedOnVersionNo != null && check.data.currentVersionNo != null && check.data.basedOnVersionNo !== check.data.currentVersionNo;

  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Awaited rather than given to mutate(): mutate() drops its callbacks once the dialog unmounts, and the draft's
  // page may re-render meanwhile (a renumbered draft no longer exists), so the admin would stay on a dead page.
  const onPublish = async () => {
    let published: CatalogVersionDetail;
    const before = versions.data?.items;
    try {
      published = await publish.mutateAsync({ note: note.trim() || undefined, applyToAll });
    } catch (err) {
      toast.error(errorMessage(err));
      return;
    }
    // A draft that held the number taken is moved: its undo steps follow it (matched by id once the list is read).
    void versions.refetch().then((result) => followRenumberedVersions(before, result.data?.items));
    const no = published.version.versionNo;
    toast.success(name === String(no) ? `Đã công bố phiên bản ${no}` : `Đã công bố phiên bản ${name} thành phiên bản ${no}`, {
      description: changed.length === 0
        ? 'Chỉ đổi giá: giá mới áp dụng cho đơn mua từ bây giờ, doanh nghiệp không phải cập nhật gì.'
        : applyToAll
          ? 'Mọi doanh nghiệp đã chuyển sang phiên bản mới.'
          : 'Doanh nghiệp đã nhận thông báo và tự quyết định áp dụng hay giữ bản đang dùng.',
    });
    onClose();
    navigate(`/platform/versions/${no}`);
  };

  // Rendered on <body>: inside the console a transformed ancestor turns `position: fixed` into page-relative, so the
  // dialog sat below the fold with its buttons cut off. The .pulse-ui wrapper keeps the console button styles.
  return createPortal(
    <div className="pulse-ui" style={{ minHeight: 0, background: 'transparent' }}>
    <div className="pa-overlay" onClick={onClose} style={{ display: 'grid', placeItems: 'center', background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(4px)', zIndex: 1000, position: 'fixed', inset: 0 }}>
      <div
        className="pa-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="publish-title"
        onClick={(e) => e.stopPropagation()}
        style={{ width: '92%', maxWidth: 580, maxHeight: '90vh', overflowY: 'auto', borderRadius: 16, background: '#fff', border: '1px solid #e2e8f0', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 24px', borderBottom: '1px solid #f1f5f9' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: '#fef3c7', color: '#b45309', display: 'grid', placeItems: 'center' }}>
              <Anchor size={18} />
            </div>
            <div>
              <h2 id="publish-title" style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#0f172a' }}>
                {translateUi(`Công bố phiên bản ${name}`)}
              </h2>
              <small style={{ fontSize: 12, color: '#64748b' }}>Chuyển mốc neo chính thức của nền tảng</small>
            </div>
          </div>
          <button ref={closeButton} type="button" className="btn btn-ghost btn-small" onClick={onClose} style={{ padding: 6, borderRadius: 8 }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '20px 24px', display: 'grid', gap: 18 }}>
          <div style={{ padding: '12px 16px', borderRadius: 10, background: '#eff6ff', border: '1px solid #bfdbfe', fontSize: 13, color: '#1e40af' }}>
            Sau khi công bố, mốc neo ⚓ sẽ chuyển {currentNo ? translateUi(`từ phiên bản ${currentNo} `) : ''}sang <strong>{publishAs !== null ? translateUi(`phiên bản ${publishAs}`) : translateUi('phiên bản mới')}</strong>.{' '}
            {applyToAll
              ? translateUi('Mọi doanh nghiệp chuyển sang bản này ngay, kể cả nơi đang dùng bản cũ hơn.')
              : translateUi('Mỗi doanh nghiệp nhận thông báo và tự quyết định áp dụng hay giữ bản đang dùng. Doanh nghiệp đang dùng thử và doanh nghiệp đăng ký sau nhận bản này ngay.')}{' '}
            {translateUi('Khi một doanh nghiệp áp dụng, nhân viên học lại các khóa đổi nội dung từ đầu, kể cả người đã đạt; chứng nhận đã cấp vẫn giữ. Khóa chỉ đổi giá không bắt ai học lại.')}
          </div>

          {merging && check.data && (
            <div className="pa-pub-merge" role="note">
              <div className="pa-pub-merge-head">
                <GitMerge size={15} aria-hidden="true" />
                <strong>
                  {translateUi(`Gộp với phiên bản ${check.data.currentVersionNo} (công bố sau khi tạo bản nháp từ phiên bản ${check.data.basedOnVersionNo})`)}
                </strong>
              </div>
              {fromCurrent.length > 0 && (
                <p>
                  {translateUi(`${fromCurrent.length} khóa bản nháp không đụng tới sẽ lấy nội dung của phiên bản ${check.data.currentVersionNo}:`)}{' '}
                  <span className="pa-pub-merge-codes">{fromCurrent.map((c) => c.code).join(', ')}</span>
                </p>
              )}
              {conflicts.length > 0 && (
                <p className="pa-pub-merge-warn">
                  <AlertTriangle size={13} aria-hidden="true" />
                  <span>
                    {translateUi(`${conflicts.length} khóa đã sửa ở cả hai bản, giữ nội dung của bản nháp (phần sửa ở phiên bản ${check.data.currentVersionNo} sẽ không còn):`)}{' '}
                    <span className="pa-pub-merge-codes">{conflicts.map((c) => c.code).join(', ')}</span>
                  </span>
                </p>
              )}
              {priceConflicts.length > 0 && (
                <p className="pa-pub-merge-warn">
                  <AlertTriangle size={13} aria-hidden="true" />
                  <span>
                    {translateUi(`${priceConflicts.length} khóa đổi giá ở cả hai bản, giữ giá của bản nháp:`)}{' '}
                    <span className="pa-pub-merge-codes">{priceConflicts.map((c) => c.code).join(', ')}</span>
                  </span>
                </p>
              )}
              {fromCurrent.length === 0 && conflicts.length === 0 && priceConflicts.length === 0 && (
                <p>{translateUi('Không có khóa nào bị ảnh hưởng: các khóa thay đổi ở hai bản không trùng nhau.')}</p>
              )}
            </div>
          )}

          <div>
            <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#475569', display: 'block', marginBottom: 8 }}>
              Các khóa đổi nội dung ({changed.length})
            </span>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
              {changed.map((c) => (
                <li key={c.courseId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 13 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <Pill tone={CHANGE_KIND[c.changeKind]?.tone}>{translateUi(CHANGE_KIND[c.changeKind]?.label)}</Pill>
                    <span style={{ fontWeight: 600, color: '#0f172a', whiteSpace: 'nowrap' }}>{c.code}</span>
                    <span style={{ minWidth: 0 }}>· {translateUi(c.title)}</span>
                  </div>
                  <small style={{ color: '#64748b', whiteSpace: 'nowrap', flexShrink: 0 }}>
                    {c.moduleCount} mô đun · {c.questionCount} câu hỏi
                  </small>
                </li>
              ))}
              {changed.length === 0 && <li style={{ padding: '8px 12px', fontSize: 13, color: '#64748b', fontStyle: 'italic' }}>Không có khóa nào được thêm hay sửa nội dung.</li>}
            </ul>
          </div>

          {priceChanges.length > 0 && (
            <div className="pa-pub-prices">
              <span className="pa-pub-prices-title">Đổi giá ({priceChanges.length})</span>
              <p className="pa-pub-prices-note">
                Doanh nghiệp không phải cập nhật, người học không phải học lại. Giá mới áp dụng cho đơn mua từ lúc công bố; doanh nghiệp đã mua không trả thêm.
              </p>
              <ul>
                {priceChanges.map((c) => (
                  <li key={c.courseId}>
                    <span className="pa-pub-prices-course">
                      <strong>{c.code}</strong> · {translateUi(c.title)}
                    </span>
                    <span className="pa-pub-prices-money">
                      {c.fromPrice !== c.toPrice ? (
                        <>
                          <s>{formatMoney(c.fromPrice)}</s> → <strong>{formatMoney(c.toPrice)}</strong>
                        </>
                      ) : (
                        formatMoney(c.toPrice)
                      )}
                      {c.fromSalesStatus !== c.toSalesStatus && (
                        <em>{c.toSalesStatus === 'PAUSED' ? ' · tạm ngưng bán' : ' · mở bán lại'}</em>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#475569', display: 'block', marginBottom: 8 }}>
              Kiểm tra điều kiện xuất bản
            </span>
            {check.isLoading && <p style={{ fontSize: 13, color: '#64748b' }}>Đang tự động rà soát nội dung…</p>}
            {check.error && <LoadError error={check.error} />}
            {check.data && (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
                {check.data.items.map((item, i) => (
                  <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 8, background: item.level === 'BLOCK' ? '#fff1f2' : '#fffbeb', border: item.level === 'BLOCK' ? '1px solid #fecdd3' : '1px solid #fde68a', fontSize: 13 }}>
                    <span style={{ padding: '2px 6px', borderRadius: 4, background: item.level === 'BLOCK' ? '#e11d48' : '#d97706', color: '#fff', fontSize: 10, fontWeight: 800 }}>
                      {item.level === 'BLOCK' ? 'CHẶN' : 'NÊN SỬA'}
                    </span>
                    <div style={{ flex: 1, color: item.level === 'BLOCK' ? '#9f1239' : '#92400e' }}>
                      {item.courseCode && item.courseId ? (
                        <Link to={`/platform/versions/${versionNo}/courses/${item.courseId}`} onClick={onClose} style={{ fontWeight: 700, color: 'inherit', textDecoration: 'underline' }}>
                          {item.courseCode}
                        </Link>
                      ) : null}
                      {item.courseCode ? ' · ' : ''}
                      {translateUi(item.message)}
                    </div>
                  </li>
                ))}
                {check.data.items.length === 0 && (
                  <li style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: 13, color: '#166534' }}>
                    <CheckCircle2 size={16} style={{ color: '#16a34a' }} />
                    <div>Đạt chuẩn: Mọi khóa thay đổi đã đầy đủ nội dung, câu hỏi và đề bài kiểm tra cuối khóa.</div>
                  </li>
                )}
              </ul>
            )}
          </div>

          <label
            style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', borderRadius: 10, border: '1px solid #e2e8f0', background: applyToAll ? '#fff7ed' : '#f8fafc', cursor: 'pointer', fontSize: 13 }}
          >
            <input type="checkbox" checked={applyToAll} onChange={(e) => setApplyToAll(e.target.checked)} style={{ marginTop: 2 }} />
            <span>
              <strong style={{ color: '#0f172a' }}>{translateUi('Áp ngay cho tất cả doanh nghiệp')}</strong>
              <span style={{ display: 'block', color: '#64748b', marginTop: 2 }}>
                {translateUi('Chỉ dùng cho bản sửa lỗi gấp, không chờ doanh nghiệp duyệt. Bỏ chọn thì mỗi doanh nghiệp tự duyệt; admin vẫn áp riêng được ở hồ sơ tổ chức.')}
              </span>
            </span>
          </label>

          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#0f172a', marginBottom: 6 }}>
              Ghi chú phát hành phiên bản
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              placeholder="VD: Cập nhật chuẩn hóa nội dung học liệu quý 4/2026..."
              style={{ width: '100%', height: 70, padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, borderTop: '1px solid #f1f5f9' }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>{translateUi("Hủy bỏ")}</button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onPublish}
              disabled={!check.data?.canPublish || publish.isPending}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Anchor size={15} />
              {publish.isPending
                ? 'Đang xuất bản…'
                : publishAs !== null ? translateUi(`Công bố thành phiên bản ${publishAs}`) : translateUi('Xác nhận công bố')}
            </button>
          </div>
        </div>
      </div>
    </div>
    </div>,
    document.body,
  );
}

/** Shell of the draft dialogs, rendered on <body> like the publish dialog (Tab stays inside, Escape closes). */
function DraftDialog({ titleId, title, subtitle, icon, tone, onClose, children, footer }: {
  titleId: string;
  title: string;
  subtitle?: string;
  icon: ReactNode;
  tone: 'create' | 'danger';
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  useUiLanguage();
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(true, panel, onClose);
  return createPortal(
    <div className="pulse-ui pa-dd-root">
      <div className="pa-dd-overlay" onClick={onClose}>
        <div ref={panel} className="pa-dd" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
          <div className="pa-dd-head">
            <span className={`pa-dd-icon is-${tone}`} aria-hidden="true">{icon}</span>
            <div className="pa-dd-titles">
              <h2 id={titleId}>{title}</h2>
              {subtitle && <small>{subtitle}</small>}
            </div>
            <button type="button" className="btn btn-ghost btn-small pa-dd-close" onClick={onClose} aria-label={translateUi('Đóng')}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="pa-dd-body">{children}</div>
          <div className="pa-dd-foot">{footer}</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A new draft copied from the version in use; the drafts already open stay as they are. */
function CreateDraftDialog({ versions, onClose }: { versions: CatalogVersionsOutput; onClose: () => void }) {
  useUiLanguage();
  const navigate = useNavigate();
  const createDraft = useCreateDraft();
  const [note, setNote] = useState('');
  const open = draftNumbers(versions).map((no) => versionNameOf(no, versions.items));
  const currentNo = versions.currentVersionNo;
  const nextName = nextDraftName(versions.items, currentNo);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    createDraft.mutate(note, {
      onSuccess: (draft) => {
        toast.success(`Đã tạo phiên bản ${versionName(draft.version, versions.items)}`, {
          description: `Bản nháp chép toàn bộ khóa của phiên bản ${draft.version.basedOnVersionNo ?? '—'}.`,
        });
        onClose();
        navigate(`/platform/versions/${draft.version.versionNo}`);
      },
      onError: (err) => toast.error(errorMessage(err)),
    });
  };

  return (
    <DraftDialog
      titleId="create-draft-title"
      title={translateUi('Tạo bản nháp mới')}
      subtitle={translateUi(`Chép toàn bộ khóa học của phiên bản ${currentNo ?? '—'} (bản đang dùng)`)}
      icon={<FilePlus2 size={18} />}
      tone="create"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{translateUi('Hủy')}</button>
          <button type="submit" form="create-draft-form" className="btn btn-primary pa-dd-main" disabled={createDraft.isPending}>
            <Plus size={15} aria-hidden="true" />
            {createDraft.isPending ? translateUi('Đang tạo…') : translateUi(`Tạo phiên bản ${nextName}`)}
          </button>
        </>
      }
    >
      <form id="create-draft-form" onSubmit={submit} className="pa-dd-form">
        <p className="pa-dd-text">
          {translateUi('Mỗi bản nháp sửa và công bố riêng, không ảnh hưởng bản đang dùng hay bản nháp khác.')}
        </p>
        {open.length > 0 && (
          <p className="pa-dd-hint">
            {translateUi(`Đang mở ${open.length} bản nháp: phiên bản ${open.join(', ')}.`)}{' '}
            {translateUi('Bản nào công bố sau sẽ tự gộp với bản đã công bố trước.')}
          </p>
        )}
        <label className="pa-dd-field">
          <span>{translateUi('Ghi chú')} <small>{translateUi('(không bắt buộc)')}</small></span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder={translateUi('VD: Sửa lỗi chính tả khóa M1-F')}
          />
        </label>
      </form>
    </DraftDialog>
  );
}

/** Deletes a draft and everything edited in it; the version in use and the other drafts are not touched. */
function DeleteDraftDialog({ version, onClose }: { version: CatalogVersionSummary; onClose: () => void }) {
  useUiLanguage();
  const navigate = useNavigate();
  const discard = useDiscardDraft();
  const clearHistory = useCourseHistoryStore((s) => s.clearVersion);
  const changes = version.newCount + version.editedCount + (version.priceChangedCount ?? 0);
  const name = versionName(version, useCatalogVersions().data?.items);

  // Awaited rather than given to mutate(): mutate() drops its callbacks once the dialog unmounts, and the page of
  // the deleted draft may re-render on its failed refetch first, leaving the admin on a version that is gone.
  const onDelete = async () => {
    let versions: CatalogVersionsOutput;
    try {
      versions = await discard.mutateAsync(version.versionNo);
    } catch (err) {
      toast.error(errorMessage(err));
      return;
    }
    // The number of a deleted draft may be given to the next one: its undo steps must not follow.
    clearHistory(version.versionNo);
    toast.success(`Đã xóa phiên bản ${name}`);
    onClose();
    const next = versions.currentVersionNo ?? versions.draftVersionNo;
    navigate(next != null ? `/platform/versions/${next}` : '/platform/versions', { replace: true });
  };

  return (
    <DraftDialog
      titleId="delete-draft-title"
      title={translateUi(`Xóa phiên bản ${name}?`)}
      subtitle={version.releaseNote ? `“${version.releaseNote}”` : translateUi(`Bản nháp chép từ phiên bản ${version.basedOnVersionNo ?? '—'}`)}
      icon={<Trash2 size={18} />}
      tone="danger"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{translateUi('Giữ bản nháp')}</button>
          <button type="button" className="btn pa-danger pa-dd-main" onClick={onDelete} disabled={discard.isPending}>
            <Trash2 size={15} aria-hidden="true" />
            {discard.isPending ? translateUi('Đang xóa…') : translateUi(`Xóa phiên bản ${name}`)}
          </button>
        </>
      }
    >
      <p className="pa-dd-text">
        {changes > 0
          ? translateUi(`Mọi chỉnh sửa trong bản nháp sẽ mất: ${changeSummary(version)}.`)
          : translateUi('Bản nháp chưa có chỉnh sửa nào.')}{' '}
        {translateUi('Không hoàn tác được.')}
      </p>
      <p className="pa-dd-hint">
        {translateUi('Bản đang dùng, các bản đã công bố và những bản nháp khác vẫn giữ nguyên. Tệp ảnh, video đã tải lên vẫn còn trong kho.')}
      </p>
    </DraftDialog>
  );
}
