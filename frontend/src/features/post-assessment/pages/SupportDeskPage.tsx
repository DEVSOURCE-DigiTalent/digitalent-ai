import { useSearchParams } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useGradingQueue, useSupportRequests } from '@/hooks/use-assessment-grading';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import { GradingQueueList } from '../components/GradingQueueList';
import { LoadError } from '../components/parts';
import { SupportActions, SupportCard } from '../components/support';
import { isLiveSupport } from '../lib/grading';
import { deskOf } from '../lib/paths';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-grading.css';

type Tab = 'requests' | 'grading';

/**
 * RD-02 (R&D of the company) / MT-08 (DigiTalent mentor) "Hỗ trợ đánh giá" (spec §6.5, G5): the requests sent to the caller —
 * take one, write the paper, grade the papers given to them, say it is done or send it back — and every paper they grade.
 * Mentors see the company's name on each request (they work for several).
 */
export function SupportDeskPage() {
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'grading' ? 'grading' : 'requests';
  const taskId = params.get('task') ?? undefined;
  const requests = useSupportRequests();
  const queue = useGradingQueue();
  const mentor = desk === 'MENTOR';

  const go = (next: Tab, task?: string) => {
    const search = new URLSearchParams();
    if (next === 'grading') search.set('tab', 'grading');
    if (task) search.set('task', task);
    setParams(search, { replace: false });
  };

  if (requests.isLoading) return <PageLoading label="Đang tải yêu cầu hỗ trợ" variant="list" />;
  const list = requests.data ?? [];
  const live = list.filter((r) => isLiveSupport(r.status));
  const closed = list.filter((r) => !isLiveSupport(r.status));
  const waiting = live.filter((r) => r.actions.includes('ACCEPT')).length;
  const toDo = (queue.data?.toGrade ?? 0);

  return (
    <div className="po-owner pas-page" style={PULSE_TOKENS}>
      <header className="pas-head">
        <div>
          <h1>Hỗ trợ đánh giá</h1>
          <p>{mentor ? 'Yêu cầu soạn bài và chấm bài từ các doanh nghiệp được giao cho bạn.' : 'Yêu cầu soạn bài và chấm bài sau học từ các phòng ban.'}</p>
        </div>
      </header>

      <div className="pas-tabs" role="tablist" aria-label="Hỗ trợ đánh giá">
        <button type="button" role="tab" id="pas-tab-req" aria-controls="pas-panel-req" aria-selected={tab === 'requests'} onClick={() => go('requests')}>
          Yêu cầu{waiting > 0 && <span>{waiting}</span>}
        </button>
        <button type="button" role="tab" id="pas-tab-grade" aria-controls="pas-panel-grade" aria-selected={tab === 'grading'} onClick={() => go('grading')}>
          Bài cần chấm{toDo > 0 && <span>{toDo}</span>}
        </button>
      </div>

      {tab === 'requests' ? (
        <section id="pas-panel-req" role="tabpanel" aria-labelledby="pas-tab-req" className="pas-desk">
          {requests.isError ? <LoadError error={requests.error} fallback="Chưa tải được yêu cầu hỗ trợ." />
            : list.length === 0 ? (
              <div className="pas-empty">
                <Inbox size={34} aria-hidden="true" />
                <h2>Chưa có yêu cầu nào</h2>
                <p>{mentor ? 'Khi DigiTalent giao cho bạn một yêu cầu hỗ trợ, yêu cầu sẽ hiện ở đây và bạn nhận được thông báo.' : 'Khi trưởng phòng hoặc chủ doanh nghiệp nhờ R&D soạn hay chấm bài, yêu cầu sẽ hiện ở đây.'}</p>
              </div>
            ) : (
              <>
                {live.length > 0 && (
                  <div className="pas-desk__group">
                    <h2>Đang mở <span className="pas-muted">{live.length}</span></h2>
                    <div className="pas-support-grid">
                      {live.map((r) => (
                        <SupportCard key={r.id} request={r} showOrganization={mentor}>
                          <SupportActions request={r} desk={desk} onGrade={(task) => go('grading', task)} />
                        </SupportCard>
                      ))}
                    </div>
                  </div>
                )}
                {closed.length > 0 && (
                  <details className="pas-desk__closed">
                    <summary>Đã kết thúc ({closed.length})</summary>
                    <div className="pas-support-grid">
                      {closed.map((r) => <SupportCard key={r.id} request={r} showOrganization={mentor} />)}
                    </div>
                  </details>
                )}
              </>
            )}
        </section>
      ) : (
        <section id="pas-panel-grade" role="tabpanel" aria-labelledby="pas-tab-grade">
          <GradingQueueList desk={desk} taskId={taskId} onClearTask={() => go('grading')} showOrganization={mentor} />
        </section>
      )}
    </div>
  );
}
