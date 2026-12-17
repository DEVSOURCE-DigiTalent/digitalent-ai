import { useState, useMemo, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Award,
  Printer,
  Download,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  Search,
  Target,
  Zap,
} from 'lucide-react';
import { usePulseOutcome, usePulseOutcomes, usePulseOverview } from '@/hooks/use-pulse';
import type { PulseOutcome, PulseOutcomeKind, PulseOverview } from '@/services/pulse.service';
import { formatDate } from '@/lib/utils';
import { certificatePdfFileName, downloadElementAsPdf } from '@/lib/certificate-pdf';
import { toast } from 'sonner';
import { Empty, LoadError, PageSkeleton, PuLink } from '../components/ui';
import { pulseErrorMessage } from '../lib/labels';
import { PULSE_PATHS } from '../lib/paths';

/**
 * Nhãn của từng loại kết quả. CERTIFICATE (backend PulseOutcomeKind) là chứng nhận khóa học cấp ở luồng học trước:
 * cũng là một khóa đã hoàn thành, không phải chứng chỉ chuẩn chức danh.
 */
const KIND_LABELS: Record<PulseOutcomeKind, string> = {
  COURSE: 'Hoàn thành khóa học',
  PRE_ASSESSMENT: 'Công nhận qua đánh giá đầu vào',
  CERTIFICATE: 'Hoàn thành khóa học',
  PRACTICAL_TASK: 'Minh chứng thực tế',
};

type OutcomeFilter = 'ALL' | 'COURSE' | 'PRE_ASSESSMENT' | 'PRACTICAL_TASK';

/** Bộ lọc của một kết quả: chứng nhận khóa học cũ (CERTIFICATE) nằm chung với khóa học. */
const filterOf = (kind: PulseOutcomeKind): Exclude<OutcomeFilter, 'ALL'> => (kind === 'CERTIFICATE' ? 'COURSE' : kind);

const FILTER_LABELS: Record<Exclude<OutcomeFilter, 'ALL'>, string> = {
  COURSE: 'Khóa học',
  PRE_ASSESSMENT: 'Đánh giá đầu vào',
  PRACTICAL_TASK: 'Minh chứng thực tế',
};

/** Từ bao nhiêu kết quả thì có ô tìm kiếm. */
const SEARCH_FROM = 7;

/** Tiêu đề danh sách theo bộ lọc đang chọn. */
const LIST_TITLES: Record<OutcomeFilter, string> = {
  ALL: 'Tất cả kết quả đã đạt',
  COURSE: 'Khóa học đã hoàn thành',
  PRE_ASSESSMENT: 'Công nhận qua đánh giá đầu vào',
  PRACTICAL_TASK: 'Minh chứng thực tế',
};

/** Trạng thái trống theo bộ lọc đang chọn (khi không tìm kiếm). */
const EMPTY_STATES: Record<OutcomeFilter, { title: string; body: string }> = {
  ALL: {
    title: 'Bạn chưa có kết quả nào được công nhận',
    body: 'Khi bài thi cuối khóa của bạn được chấm đạt, chứng nhận của khóa sẽ xuất hiện ở đây.',
  },
  COURSE: {
    title: 'Bạn chưa hoàn thành khóa học nào',
    body: 'Học xong khóa và đạt bài thi cuối khóa để nhận chứng nhận. Chứng nhận được cấp ngay khi bài thi được chấm đạt.',
  },
  PRE_ASSESSMENT: {
    title: 'Chưa có kết quả đánh giá đầu vào',
    body: 'Mục này lưu các khóa đã được công nhận qua bài đánh giá đầu vào trước đây. Đạt bài kiểm tra miễn học hiện nay chỉ mở bài thi cuối khóa, chưa cấp chứng nhận.',
  },
  PRACTICAL_TASK: {
    title: 'Chưa có minh chứng thực tế',
    body: 'Khi nhiệm vụ thực tế của bạn được quản lý duyệt, minh chứng sẽ xuất hiện ở đây.',
  },
};

/**
 * Chứng nhận số (EM-08): kết quả đã được xác nhận của nhân viên.
 * - Tiến độ đạt chuẩn vị trí = khóa bắt buộc đã đạt / khóa bắt buộc của lộ trình (chưa phải một chứng nhận).
 * - Bộ lọc theo loại, chỉ hiện khi có từ hai loại trở lên; số trên các bộ lọc cộng lại bằng "Tất cả".
 * - Không có tra cứu công khai hay chữ ký số (backend PulseOutcomeReader): không có QR / link tra cứu, chỉ có mã để báo
 *   cho bộ phận nhân sự.
 */
export function PulseOutcomesPage() {
  const { data, isLoading, error, refetch } = usePulseOutcomes();
  const { data: overview } = usePulseOverview();

  const [activeFilter, setActiveFilter] = useState<OutcomeFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const allOutcomes = useMemo(() => data ?? [], [data]);
  const counts = useMemo(() => {
    const result: Record<Exclude<OutcomeFilter, 'ALL'>, number> = { COURSE: 0, PRE_ASSESSMENT: 0, PRACTICAL_TASK: 0 };
    for (const outcome of allOutcomes) result[filterOf(outcome.kind)] += 1;
    return result;
  }, [allOutcomes]);
  const filters = (['COURSE', 'PRE_ASSESSMENT', 'PRACTICAL_TASK'] as const).filter((key) => counts[key] > 0);

  const filteredOutcomes = useMemo(() => {
    return allOutcomes.filter((item) => {
      const matchKind = activeFilter === 'ALL' || filterOf(item.kind) === activeFilter;
      const query = searchQuery.trim().toLowerCase();
      const matchQuery =
        !query ||
        item.title.toLowerCase().includes(query) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(query)) ||
        item.reference.toLowerCase().includes(query);
      return matchKind && matchQuery;
    });
  }, [allOutcomes, activeFilter, searchQuery]);

  return (
    <div className="pu-outcomes-container">
      <header className="pu-workbench-header">
        <div className="pu-path-title-block">
          <h1 className="pu-path-main-title">Chứng nhận số</h1>
          <p className="pu-path-sub-title">Kết quả học tập đã được xác nhận. Mở một chứng nhận để xem và in.</p>
        </div>
      </header>

      {overview && overview.stats.pathCourses > 0 && <PositionProgress overview={overview} />}

      {(filters.length > 1 || allOutcomes.length >= SEARCH_FROM) && (
        <div className="pu-outcomes-toolbar">
          {filters.length > 1 ? (
            <div className="pu-outcomes-tabs" role="group" aria-label="Lọc theo loại kết quả">
              <button
                type="button"
                aria-pressed={activeFilter === 'ALL'}
                onClick={() => setActiveFilter('ALL')}
                className={`pu-outcomes-tab-btn${activeFilter === 'ALL' ? ' active' : ''}`}
              >
                <span>Tất cả</span>
                <span className="pu-outcomes-tab-badge">{allOutcomes.length}</span>
              </button>
              {filters.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={activeFilter === key}
                  onClick={() => setActiveFilter(key)}
                  className={`pu-outcomes-tab-btn${activeFilter === key ? ' active' : ''}`}
                >
                  {key === 'COURSE' ? <Award size={13} /> : key === 'PRE_ASSESSMENT' ? <Zap size={13} /> : null}
                  <span>{FILTER_LABELS[key]}</span>
                  <span className="pu-outcomes-tab-badge">{counts[key]}</span>
                </button>
              ))}
            </div>
          ) : <span />}

          {allOutcomes.length >= SEARCH_FROM && (
            <div className="pu-outcomes-search-wrap">
              <Search size={14} className="pu-outcomes-search-icon" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên khóa học hoặc mã chứng nhận..."
                className="pu-outcomes-search-input"
                aria-label="Tìm kiếm chứng nhận"
              />
            </div>
          )}
        </div>
      )}

      {/* ── 4. Danh Sách Thẻ Chứng Nhận Môn Học & Thao Tác 1-Click ─────────── */}
      <section className="pu-course-badges-section" aria-labelledby="sec-badges-title">
        <div className="pu-badges-sec-head">
          <div>
            <h2 id="sec-badges-title" className="pu-badges-title">
              {LIST_TITLES[activeFilter]} ({filteredOutcomes.length})
            </h2>
          </div>
        </div>

        {isLoading ? (
          <PageSkeleton blocks={[180]} />
        ) : error || !data ? (
          <LoadError message={pulseErrorMessage(error, 'Không tải được kết quả đã xác nhận.')} onRetry={() => refetch()} />
        ) : filteredOutcomes.length === 0 ? (
          <Empty
            icon={<Award size={24} />}
            title={searchQuery ? 'Không tìm thấy kết quả phù hợp' : EMPTY_STATES[activeFilter].title}
            action={
              searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="pu-table-btn ghost-btn text-blue-700"
                >
                  Xóa bộ lọc tìm kiếm
                </button>
              ) : (
                <PuLink to={PULSE_PATHS.path}>Xem lộ trình của tôi →</PuLink>
              )
            }
          >
            {searchQuery
              ? `Không có kết quả nào khớp với từ khóa "${searchQuery}". Hãy thử từ khóa khác.`
              : EMPTY_STATES[activeFilter].body}
          </Empty>
        ) : (
          <div className="pu-cert-grid">
            {filteredOutcomes.map((outcome) => (
              <div
                key={outcome.id}
                className={`pu-cert-card group${outcome.kind === 'PRE_ASSESSMENT' ? ' pre-kind' : ''}`}
              >
                <div className="pu-cert-accent-bar" />

                <div className="pu-cert-body">
                  <div className="pu-cert-top">
                    <span className={`pu-cert-badge${outcome.kind === 'PRE_ASSESSMENT' ? ' pre' : ''}`}>
                      {outcome.kind === 'PRE_ASSESSMENT' ? (
                        <Zap size={13} />
                      ) : (
                        <Award size={13} />
                      )}
                      {KIND_LABELS[outcome.kind]}
                    </span>
                    <span className="pu-cert-status">
                      <span className="pu-status-dot" />
                      Đã đạt
                    </span>
                  </div>

                  <h3 className="pu-cert-title">
                    <Link to={PULSE_PATHS.outcome(outcome.id)} className="hover:underline text-inherit">
                      {outcome.title}
                    </Link>
                  </h3>

                  {outcome.subtitle && (
                    <div className="pu-cert-domain">
                      {outcome.subtitle}
                    </div>
                  )}

                  <div className="pu-cert-meta-row">
                    <span className="pu-cert-date">
                      <Calendar size={13} className="text-slate-500" />
                      {formatDate(outcome.issuedAt)}
                    </span>
                    <span className="pu-cert-ref">
                      Mã: <code>{outcome.reference}</code>
                    </span>
                  </div>
                </div>

                <div className="pu-cert-footer">
                  <Link
                    to={PULSE_PATHS.outcome(outcome.id)}
                    className="pu-cert-cta"
                    title="Xem và in chứng nhận"
                  >
                    <span>Xem chứng nhận</span>
                    <ArrowRight size={13} className="transition-transform group-hover:translate-x-1" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** Tiến độ tới chuẩn vị trí: khóa bắt buộc đã đạt trên tổng số, còn bao nhiêu, và đường về lộ trình. */
function PositionProgress({ overview }: { overview: PulseOverview }) {
  const total = overview.stats.pathCourses;
  const done = Math.min(total, overview.stats.approvedPathCourses);
  const pct = Math.round((done / total) * 100);
  const complete = done >= total;
  const position = overview.person.positionName;

  return (
    <section className="pu-job-role-cert-card pu-position-progress" aria-labelledby="pu-position-progress-title">
      <div className="pu-job-cert-body">
        <span className="pu-job-cert-tag">
          <Target size={14} aria-hidden="true" />
          {position ? `Chuẩn vị trí ${position}` : 'Chuẩn vị trí của bạn'}
        </span>
        <h2 id="pu-position-progress-title" className="pu-job-cert-title">
          {complete ? 'Bạn đã đạt mọi khóa bắt buộc' : `Đã đạt ${done}/${total} khóa bắt buộc`}
        </h2>
        <div className="pu-job-cert-progress-row">
          <div className="pu-job-cert-bar-track" role="progressbar" aria-label="Khóa bắt buộc đã đạt" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="pu-job-cert-bar-fill" style={{ width: `${pct}%` }} />
          </div>
          <span className="pu-job-cert-pct">{pct}%</span>
        </div>
        <p className="pu-position-progress__note">
          {complete
            ? 'Các khóa học vượt vẫn mở trên lộ trình nếu bạn muốn học thêm.'
            : `Còn ${total - done} khóa. Mỗi khóa đạt sẽ có một chứng nhận ở đây.`}
        </p>
      </div>
      <PuLink to={PULSE_PATHS.path} kind="outline" small>
        {complete ? 'Xem lộ trình' : 'Xem khóa còn lại'} <ArrowRight size={14} aria-hidden="true" />
      </PuLink>
    </section>
  );
}

/**
 * Trang chi tiết Chứng nhận năng lực chuẩn A4 Landscape:
 * Khung viền trang trọng, mã chứng nhận, dấu "đã xác nhận" và người xác nhận thật (quản lý duyệt bài) khi có.
 * Không có tra cứu công khai hay chữ ký số (backend PulseOutcomeReader): không in QR, link tra cứu hay chữ ký mẫu.
 */
export function PulseOutcomeDetailPage() {
  const { outcomeId } = useParams<{ outcomeId: string }>();
  const { data, isLoading, error } = usePulseOutcome(outcomeId);
  const sheetRef = useRef<HTMLElement>(null);
  const [savingPdf, setSavingPdf] = useState(false);

  const savePdf = async () => {
    if (!sheetRef.current || !data || savingPdf) return;
    setSavingPdf(true);
    try {
      await downloadElementAsPdf(sheetRef.current, certificatePdfFileName(data.reference));
    } catch {
      toast.error('Không tạo được tệp PDF. Hãy thử lại hoặc dùng nút In chứng nhận.');
    } finally {
      setSavingPdf(false);
    }
  };

  if (isLoading) return <PageSkeleton blocks={[120, 480]} />;
  if (error || !data) {
    return (
      <Empty icon={<Award size={24} />} title="Không tìm thấy bản ghi" action={<PuLink to={PULSE_PATHS.outcomes} kind="outline">Tất cả kết quả</PuLink>}>
        {pulseErrorMessage(error, 'Bản ghi không tồn tại hoặc không thuộc về bạn.')}
      </Empty>
    );
  }

  return (
    <div className="pu-outcome-detail-container">
      {/* ── Top Bar (No Print) ──────────────────────────────────────────────── */}
      <div className="pu-detail-nav pu-no-print">
        <Link to={PULSE_PATHS.outcomes} className="pu-back-link">
          <ArrowLeft className="w-4 h-4" />
          <span>Danh sách chứng nhận</span>
        </Link>
        <div className="pu-detail-actions">
          <button type="button" className="pu-btn-print" onClick={savePdf} disabled={savingPdf}>
            <Download className="w-4 h-4" />
            <span>{savingPdf ? 'Đang tạo PDF…' : 'Tải PDF'}</span>
          </button>
          <button type="button" className="pu-btn-print pu-btn-print--ghost" onClick={() => window.print()}>
            <Printer className="w-4 h-4" />
            <span>In chứng nhận</span>
          </button>
          {data.courseId && (
            <Link to={PULSE_PATHS.course(data.courseId)} className="pu-btn-course">
              <BookOpen className="w-4 h-4" />
              <span>Xem khóa học</span>
            </Link>
          )}
        </div>
      </div>

      {/* ── Subtitle Header (No Print) ──────────────────────────────────────── */}
      <div className="pu-detail-header pu-no-print">
        <div className="pu-detail-badge">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>Bản ghi năng lực số chuẩn hóa</span>
        </div>
        <h1 className="pu-detail-h1">Chứng nhận hoàn thành năng lực</h1>
        <p className="pu-detail-desc">
          Bản ghi chính thức của doanh nghiệp, công nhận trình độ trong lộ trình phát triển nghề nghiệp trên hệ thống DigiTalent AI.
        </p>
      </div>

      {/* ── High-Fidelity A4 Landscape Certificate Sheet (Theo chuẩn personal/certificates) ── */}
      <div className="pu-cert-sheet-wrapper">
        <article
          ref={sheetRef}
          data-testid="certificate-document"
          className="certificate-print-sheet relative mx-auto w-full max-w-[880px] overflow-hidden rounded-xl bg-[#FDFBF7] text-[#1c1917] shadow-xl border border-[#b89758]/30 transition-all select-none print:shadow-none print:border-none print:rounded-none print:max-w-none print:w-full print:h-screen"
          style={{ aspectRatio: '1.414 / 1' }}
        >
          {/* Background Watermark & Pattern */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.03] flex items-center justify-center overflow-hidden"
          >
            <svg viewBox="0 0 500 500" className="w-[580px] h-[580px] text-[#b89758]">
              <circle cx="250" cy="250" r="230" fill="none" stroke="currentColor" strokeWidth="8" strokeDasharray="12 12" />
              <circle cx="250" cy="250" r="200" fill="none" stroke="currentColor" strokeWidth="3" />
              <polygon points="250,70 300,180 420,195 330,280 355,400 250,340 145,400 170,280 80,195 200,180" fill="currentColor" opacity="0.4" />
            </svg>
          </div>

          {/* Outer & Inner Ornamental Borders */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-3 sm:inset-4 rounded-lg border-2 border-[#b89758]/80" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-4 sm:inset-5 rounded-md border border-[#b89758]/40" />

          {/* 4 Classical Corner Ornaments */}
          <CornerOrnament className="top-3 left-3 sm:top-4 sm:left-4" />
          <CornerOrnament className="top-3 right-3 sm:top-4 sm:right-4 rotate-90" />
          <CornerOrnament className="bottom-3 right-3 sm:bottom-4 sm:right-4 rotate-180" />
          <CornerOrnament className="bottom-3 left-3 sm:bottom-4 sm:right-4 -rotate-90" />

          {/* Content Container */}
          <div className="relative z-10 flex h-full flex-col justify-between p-6 sm:p-10 text-center">
            {/* Top Header */}
            <header className="space-y-1">
              <div className="flex items-center justify-center gap-2">
                <span className="h-[1px] w-12 bg-[#b89758]/60" />
                <p className="text-[10px] sm:text-[11px] font-semibold tracking-[0.25em] uppercase text-[#8c6d32]">
                  {data.organizationName ?? 'DigiTalent AI'}
                </p>
                <span className="h-[1px] w-12 bg-[#b89758]/60" />
              </div>
              <p className="text-[9px] sm:text-[10px] tracking-wider text-[#666] font-medium">
                Hệ thống Phát triển Năng lực Số Doanh nghiệp · DigiTalent AI
              </p>

              <div className="pt-2 sm:pt-3">
                <h1 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-extrabold uppercase tracking-[0.08em] text-[#1c1917]">
                  CHỨNG NHẬN HOÀN THÀNH
                </h1>
                <p className="font-serif italic text-xs sm:text-sm text-[#8c6d32] tracking-widest mt-0.5">
                  CERTIFICATE OF DIGITAL COMPETENCE COMPLETION
                </p>
              </div>
            </header>

            {/* Recipient & Achievement */}
            <div className="space-y-2 sm:space-y-3 my-auto py-2">
              <p className="text-xs sm:text-sm text-[#57534e] tracking-wide">
                Chứng nhận được trao cho:
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[#1c1917]">
                {data.holderName}
              </h2>
              <p className="text-xs sm:text-sm text-[#57534e] max-w-lg mx-auto">
                {achievementLine(data)}
              </p>
              <div className="inline-block px-4 py-1.5 rounded bg-[#f5efe6] border border-[#b89758]/40">
                <strong className="text-sm sm:text-base font-bold text-[#8c6d32]">
                  {data.title}
                </strong>
                {data.subtitle && (
                  <span className="block text-[11px] sm:text-xs text-[#57534e] mt-0.5">
                    {data.subtitle}
                  </span>
                )}
              </div>
            </div>

            {/* Chân: mã chứng nhận, dấu đã xác nhận, ngày cấp */}
            <footer className="pt-2 sm:pt-4 border-t border-[#b89758]/30 grid grid-cols-3 items-end gap-2 text-left">
              {/* Col 1: Mã chứng nhận (báo cho bộ phận nhân sự khi cần) */}
              <div className="space-y-0.5 text-[10px] sm:text-[11px] text-[#57534e]">
                <p className="font-medium text-[#1c1917]">Mã chứng nhận</p>
                <p className="font-mono font-bold tracking-tight text-[#8c6d32] text-[10.5px] sm:text-xs">
                  {data.reference}
                </p>
              </div>

              {/* Col 2: Dấu đã xác nhận */}
              <div className="flex flex-col items-center justify-center">
                <div className="relative flex items-center justify-center">
                  <svg viewBox="0 0 100 100" className="size-14 sm:size-16 text-[#b89758]" aria-hidden="true">
                    <circle cx="50" cy="50" r="44" fill="#fefce8" stroke="#b89758" strokeWidth="2.5" strokeDasharray="3 1" />
                    <circle cx="50" cy="50" r="37" fill="#fffbeb" stroke="#d4af37" strokeWidth="1" />
                    <circle cx="50" cy="50" r="28" fill="none" stroke="#b89758" strokeWidth="0.8" />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <ShieldCheck className="size-5 sm:size-6 text-[#8c6d32]" aria-hidden="true" />
                  </div>
                </div>
                <p className="text-[8.5px] font-semibold text-[#8c6d32] uppercase tracking-wider text-center mt-1">
                  Đã xác nhận trên DigiTalent AI
                </p>
              </div>

              {/* Col 3: Ngày cấp & người xác nhận (quản lý duyệt bài), không chữ ký mẫu */}
              <div className="text-right space-y-0.5 text-[10px] sm:text-[11px] text-[#57534e]">
                <p>Ngày cấp: <strong className="text-[#1c1917]">{formatDate(data.issuedAt)}</strong></p>
                {data.reviewerName && (
                  <>
                    <p className="text-[9.5px] text-[#78716c] pt-1">Người xác nhận</p>
                    <p className="font-serif font-bold text-[#1c1917] text-xs">{data.reviewerName}</p>
                  </>
                )}
              </div>
            </footer>
          </div>
        </article>
      </div>
    </div>
  );
}

/** Câu trên chứng nhận theo loại kết quả: học xong khóa, được công nhận qua đánh giá đầu vào, hay nhiệm vụ thực tế. */
function achievementLine(outcome: Pick<PulseOutcome, 'kind'>): string {
  switch (outcome.kind) {
    case 'PRE_ASSESSMENT':
      return 'Đã chứng minh năng lực qua bài đánh giá đầu vào của khóa học:';
    case 'PRACTICAL_TASK':
      return 'Đã hoàn thành và được xác nhận nhiệm vụ thực tế:';
    default:
      return 'Đã hoàn thành yêu cầu đào tạo và đạt chuẩn năng lực của khóa học:';
  }
}

function CornerOrnament({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      className={`pointer-events-none absolute size-7 sm:size-9 text-[#b89758] ${className}`}
      fill="currentColor"
    >
      <path d="M0,0 L24,0 C18,3 12,8 9,14 C6,19 3,24 0,30 L0,0 Z" opacity="0.8" />
      <path d="M4,4 L18,4 C14,6 10,10 8,14 C6,18 4,20 4,24 L4,4 Z" fill="#FDFBF7" />
      <circle cx="8" cy="8" r="2.5" fill="#8c6d32" />
      <circle cx="18" cy="2" r="1.5" fill="#b89758" />
      <circle cx="2" cy="18" r="1.5" fill="#b89758" />
    </svg>
  );
}
