import { useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Inbox, UserCheck, X } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { useAssignSupportMentor, useDeclinePlatformSupport, usePlatformSupport } from '@/hooks/use-assessment-grading';
import type { SupportRequest, SupportStatus } from '@/services/assessment-grading.service';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import { LoadError } from '../components/parts';
import { NoteDialog, SupportCard } from '../components/support';
import { SUPPORT_STATUS } from '../lib/grading';
import { errorText } from '../lib/post-assessment';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-grading.css';

type Filter = 'WAITING' | SupportStatus | 'ALL';

const FILTERS: { value: Filter; label: string; match: (s: SupportStatus) => boolean }[] = [
  { value: 'WAITING', label: 'Cần xử lý', match: (s) => s === 'OPEN' || s === 'ASSIGNED' },
  { value: 'IN_PROGRESS', label: SUPPORT_STATUS.IN_PROGRESS.label, match: (s) => s === 'IN_PROGRESS' },
  { value: 'DONE', label: SUPPORT_STATUS.DONE.label, match: (s) => s === 'DONE' },
  { value: 'DECLINED', label: SUPPORT_STATUS.DECLINED.label, match: (s) => s === 'DECLINED' },
  { value: 'CANCELLED', label: SUPPORT_STATUS.CANCELLED.label, match: (s) => s === 'CANCELLED' },
  { value: 'ALL', label: 'Tất cả', match: () => true },
];

/**
 * PA-20 "Hỗ trợ đánh giá" (spec §6.5, Q26): the companies' requests to a DigiTalent mentor — pick the mentor who takes one
 * (changeable until the mentor accepts), or decline it with a reason the company reads. The request only: no employee data.
 */
export function PlatformAssessmentSupportPage() {
  const { data, isLoading, isError, error } = usePlatformSupport();
  const [filter, setFilter] = useState<Filter>('WAITING');
  const items = useMemo(() => data?.items ?? [], [data]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.value, items.filter((r) => f.match(r.status)).length])) as Record<Filter, number>, [items]);
  if (isLoading) return <PageLoading label="Đang tải yêu cầu hỗ trợ" variant="list" />;
  const shown = items.filter((r) => FILTERS.find((f) => f.value === filter)!.match(r.status));
  const mentors = data?.mentors ?? [];

  return (
    <div className="po-owner pas-page" style={PULSE_TOKENS}>
      <header className="pas-head">
        <div>
          <h1>Hỗ trợ đánh giá</h1>
          <p>Doanh nghiệp nhờ mentor DigiTalent soạn hoặc chấm bài đánh giá sau học. Chọn mentor nhận việc, hoặc từ chối kèm lý do.</p>
        </div>
      </header>
      {isError ? <LoadError error={error} fallback="Chưa tải được yêu cầu hỗ trợ." /> : (
        <>
          <div className="pas-queue__filters" role="group" aria-label="Lọc theo trạng thái">
            {FILTERS.filter((f) => f.value === filter || f.value === 'WAITING' || f.value === 'ALL' || counts[f.value] > 0).map((f) => (
              <button key={f.value} type="button" className="pas-chip" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
                {f.label}<span className="pas-chip__count">{counts[f.value]}</span>
              </button>
            ))}
          </div>
          {mentors.length === 0 && counts.WAITING > 0 && (
            <p className="pas-note pas-note--warn" role="status">Chưa có tài khoản mentor nào đang hoạt động. Tạo mentor ở trang Dùng thử doanh nghiệp trước khi phân công.</p>
          )}
          {shown.length === 0 ? (
            <div className="pas-empty">
              <Inbox size={34} aria-hidden="true" />
              <h2>{filter === 'WAITING' ? 'Không có yêu cầu cần xử lý' : 'Không có yêu cầu nào'}</h2>
            </div>
          ) : (
            <div className="pas-support-grid">
              {shown.map((r) => (
                <SupportCard key={r.id} request={r} showOrganization>
                  {r.actions.length > 0 && <PlatformActions request={r} mentors={mentors} />}
                </SupportCard>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function PlatformActions({ request, mentors }: { request: SupportRequest; mentors: { userId: string; name: string; openRequests: number }[] }) {
  const selectId = useId();
  const [mentorId, setMentorId] = useState(request.handlerUserId ?? '');
  const [declining, setDeclining] = useState(false);
  const assign = useAssignSupportMentor();
  const decline = useDeclinePlatformSupport();
  const busy = assign.isPending || decline.isPending;
  const unchanged = mentorId === (request.handlerUserId ?? '');
  return (
    <>
      {request.actions.includes('ASSIGN_MENTOR') && (
        <div className="pas-assignmentor">
          <label htmlFor={selectId} className="sr-only">Mentor nhận việc</label>
          <select id={selectId} className="pas-select" value={mentorId} disabled={busy || mentors.length === 0} onChange={(e) => setMentorId(e.target.value)}>
            <option value="">Chọn mentor…</option>
            {mentors.map((m) => (
              <option key={m.userId} value={m.userId}>{m.name}{m.openRequests > 0 ? ` · đang giữ ${m.openRequests}` : ' · đang rảnh'}</option>
            ))}
          </select>
          <button
            type="button"
            className="pas-btn pas-btn--primary pas-btn--small"
            disabled={busy || !mentorId || unchanged}
            onClick={async () => {
              try {
                await assign.mutateAsync({ id: request.id, mentorUserId: mentorId });
                toast.success(request.handlerUserId ? 'Đã đổi mentor.' : 'Đã giao cho mentor.');
              } catch (error) {
                toast.error(errorText(error, 'Chưa giao được.'));
              }
            }}
          >
            <UserCheck size={14} aria-hidden="true" />{request.handlerUserId ? 'Đổi mentor' : 'Giao'}
          </button>
        </div>
      )}
      {request.actions.includes('DECLINE') && (
        <button type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={busy} onClick={() => setDeclining(true)}><X size={14} aria-hidden="true" />Từ chối</button>
      )}
      {declining && (
        <NoteDialog
          title="Từ chối yêu cầu?"
          description={`${request.organizationName} nhận được lý do này.`}
          label="Lý do từ chối"
          confirmLabel="Từ chối"
          required
          danger
          busy={decline.isPending}
          onConfirm={async (note) => {
            try {
              await decline.mutateAsync({ id: request.id, note });
              toast.success('Đã từ chối yêu cầu.');
              setDeclining(false);
            } catch (error) {
              toast.error(errorText(error, 'Chưa từ chối được.'));
            }
          }}
          onClose={() => setDeclining(false)}
        />
      )}
    </>
  );
}
