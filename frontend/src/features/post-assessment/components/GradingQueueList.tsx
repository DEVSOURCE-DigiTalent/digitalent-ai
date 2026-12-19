import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useGradingQueue } from '@/hooks/use-assessment-grading';
import type { GradingBucket, GradingQueueItem } from '@/services/assessment-grading.service';
import { LoadError, Pill } from './parts';
import { EVALUATION_STATUS, formatPercent, GRADING_BUCKETS } from '../lib/grading';
import { dueLabel, formatDay } from '../lib/post-assessment';
import { gradingPath, type Desk } from '../lib/paths';

const PAGE = 12;

/**
 * "Bài cần chấm": every paper the caller grades or approves, by bucket (Cần chấm / Cần duyệt / … / Đã công bố); a row opens
 * the grading page. `taskId` narrows it to one task (support desk "Bài cần chấm" of a request).
 */
export function GradingQueueList({ desk, taskId, onClearTask, showOrganization, initialBucket }: {
  desk: Desk; taskId?: string; onClearTask?: () => void; showOrganization?: boolean; initialBucket?: GradingBucket;
}) {
  const [bucket, setBucket] = useState<GradingBucket | undefined>(initialBucket);
  const [shown, setShown] = useState(PAGE);
  const all = useGradingQueue(undefined, taskId);
  const list = useGradingQueue(bucket, taskId, bucket !== undefined);
  const counts = all.data;
  const items = (bucket ? list.data?.items : all.data?.items) ?? [];
  const loading = bucket ? list.isLoading : all.isLoading;
  const error = bucket ? list.error : all.error;
  const chips = GRADING_BUCKETS.filter((b) => b.value === bucket || (counts?.[b.count] ?? 0) > 0);
  const taskTitle = taskId ? items[0]?.taskTitle ?? all.data?.items[0]?.taskTitle : undefined;

  return (
    <div className="pas-queue">
      <div className="pas-queue__filters" role="group" aria-label="Lọc bài">
        <button type="button" className="pas-chip" aria-pressed={bucket === undefined} onClick={() => { setBucket(undefined); setShown(PAGE); }}>
          Cần làm
        </button>
        {chips.map((b) => (
          <button key={b.value} type="button" className="pas-chip" aria-pressed={bucket === b.value} onClick={() => { setBucket(b.value); setShown(PAGE); }}>
            {b.label}<span className="pas-chip__count">{counts?.[b.count] ?? 0}</span>
          </button>
        ))}
        {taskId && onClearTask && (
          <button type="button" className="pas-chip pas-chip--removable" aria-pressed="true" onClick={onClearTask}>
            {taskTitle ? `Nhiệm vụ: ${taskTitle}` : 'Một nhiệm vụ'}<span aria-hidden="true">×</span><span className="sr-only">Bỏ lọc nhiệm vụ</span>
          </button>
        )}
      </div>
      {error && !items.length ? <LoadError error={error} fallback="Chưa tải được danh sách bài." />
        : loading ? <p className="pas-muted">Đang tải…</p>
          : items.length === 0 ? (
            <p className="pas-queue__empty">{bucket ? 'Không có bài nào ở mục này.' : 'Không còn bài cần chấm. Bài nộp mới sẽ hiện ở đây.'}</p>
          ) : (
            <>
              <ul className="pas-queue__list">
                {items.slice(0, shown).map((item) => <QueueRow key={item.assignmentId} item={item} desk={desk} showOrganization={showOrganization} />)}
              </ul>
              {items.length > shown && (
                <button type="button" className="pas-btn pas-btn--ghost pas-queue__more" onClick={() => setShown((n) => n + PAGE)}>Xem thêm · còn {items.length - shown}</button>
              )}
            </>
          )}
    </div>
  );
}

function QueueRow({ item, desk, showOrganization }: { item: GradingQueueItem; desk: Desk; showOrganization?: boolean }) {
  const bucket = GRADING_BUCKETS.find((b) => b.value === item.bucket);
  const graded = item.bucket === 'GRADED' || item.bucket === 'PUBLISHED';
  const tone = item.bucket === 'TO_APPROVE' || item.bucket === 'TO_GRADE' ? 'warn' : graded ? 'ok' : 'info';
  const label = graded && item.verdict
    ? `${item.verdict === 'PASSED' ? 'Đạt' : 'Chưa đạt'}${item.score != null ? ` · ${formatPercent(item.score)}` : ''}`
    : item.bucket === 'WITH_REVIEWER' && item.reviewerName ? `${item.reviewerName} đang chấm`
      : item.evaluationStatus === 'DRAFT' && item.bucket === 'TO_GRADE' ? EVALUATION_STATUS.DRAFT.label
        : bucket?.label ?? item.bucket;
  return (
    <li>
      <Link className="pas-gqrow" to={gradingPath(desk, item.taskId, item.assignmentId)}>
        <span className="pas-gqrow__who">
          <b>{item.fullName}</b>
          <small>{[showOrganization && item.organizationName, item.departmentName, item.taskTitle].filter(Boolean).join(' · ')}</small>
        </span>
        <span className="pas-gqrow__paper">
          <span>{item.paperTitle}</span>
          <small>{item.submittedAt ? `Nộp ${formatDay(item.submittedAt)}` : 'Chưa nộp'} · {item.campaignName}</small>
        </span>
        <span className="pas-gqrow__state">
          <Pill tone={tone}>{label}</Pill>
          {!graded && (
            <small className={item.reviewOverdue ? 'is-bad' : undefined}>Chấm trước {formatDay(item.reviewDueAt)} · {dueLabel(item.reviewDueAt)}</small>
          )}
        </span>
        <ChevronRight size={16} aria-hidden="true" className="pas-gqrow__go" />
      </Link>
    </li>
  );
}
