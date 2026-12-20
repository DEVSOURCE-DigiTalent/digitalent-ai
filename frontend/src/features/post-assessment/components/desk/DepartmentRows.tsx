import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronRight } from 'lucide-react';
import { backState } from '@/lib/back-target';
import { useSetTaskHandler } from '@/hooks/use-post-assessments';
import type { CampaignDepartment, CampaignDetail, TaskSummary } from '@/services/post-assessment.service';
import { MoreMenu } from '../relay/MoreMenu';
import { isEmptyTask, rowGroups, taskStateOf, type RowGroup } from '../../lib/desk';
import { errorText, headBlocked, noHeadLabel, todayInVietnam } from '../../lib/post-assessment';
import { laneState, stageCounts, STAGE_ORDER } from '../../lib/relay';
import { POST_ASSESSMENT_PATHS } from '../../lib/paths';
import { StageBar, StateTag, Who } from './DeskParts';

const MEMBERS_WITHOUT_HEAD = '/enterprise/members?tab=departments&manager=none';

function Columns() {
  return (
    <div className="pad-depts__cols" aria-hidden="true">
      <span>Bộ phận</span><span>Người làm bài</span><span>Tình trạng</span><span />
    </div>
  );
}

/**
 * OW-51 rows of an opened campaign, grouped by who has to act (`rowGroups`): the owner's own work, departments nobody can
 * take, the heads', and — folded — the departments where nobody can be assessed yet. A row = the department and who runs
 * it | its people on one bar | its state in words | the one action it needs ("Tôi làm thay" waits behind "⋯" unless the
 * head is missing or late).
 */
export function TaskRows({ campaign, tasks }: { campaign: CampaignDetail; tasks: TaskSummary[] }) {
  const setHandler = useSetTaskHandler();
  const running = campaign.status === 'OPEN' || campaign.status === 'SCHEDULED';
  const today = todayInVietnam();
  const departmentOf = (task: TaskSummary) => campaign.departments.find((d) => d.departmentId === task.departmentId);
  const hasHead = (task: TaskSummary) => departmentOf(task)?.hasActiveHead ?? false;

  const change = async (task: TaskSummary, byOwner: boolean) => {
    try {
      await setHandler.mutateAsync({ id: campaign.id, taskId: task.id, byOwner });
      toast.success(byOwner ? `Bạn làm thay nhiệm vụ của ${task.title}.` : `Đã trả nhiệm vụ của ${task.title} cho trưởng phòng.`);
    } catch (error) {
      toast.error(errorText(error, 'Không đổi được người phụ trách.'));
    }
  };

  if (tasks.length === 0) {
    return <p className="pas-muted" style={{ margin: 0 }}>{campaign.cancelledAt ? 'Nhiệm vụ đã được thu hồi khi hủy đợt.' : 'Chưa có nhiệm vụ.'}</p>;
  }

  const row = (task: TaskSummary, group: RowGroup) => {
    const changeable = campaign.canManage && running && task.kind === 'DEPARTMENT' && ['WAITING', 'OPEN', 'ASSIGNED'].includes(task.status);
    const visible = task.status !== 'CANCELLED';
    const to = POST_ASSESSMENT_PATHS.ownerTask(campaign.id, task.id);
    const department = departmentOf(task);
    const blocked = department !== undefined && headBlocked(department);
    const empty = isEmptyTask(task);
    // the owner's own work ("Các trưởng phòng", or a task taken over) waits for no head
    const ownerDoes = task.kind === 'MANAGERS' || task.handledByOwner;
    const lane = laneState(task, campaign.assignDueDate, { hasActiveHead: ownerDoes || hasHead(task), headBlocked: !ownerDoes && blocked }, today);
    // nobody to assess: taking the task over or warning about it changes nothing yet
    const warn = lane.tone === 'warn' && !empty;
    const inFront = lane.takeOverInFront && !empty;
    const canTake = changeable && !task.handledByOwner;
    const state = taskStateOf(task, campaign.assignDueDate, today);
    const counts = stageCounts(task);
    const people = STAGE_ORDER.reduce((sum, s) => sum + counts[s], 0);
    const opened = task.status !== 'WAITING' && task.status !== 'CANCELLED';
    const ownerHasWork = group === 'MINE' && (task.status === 'OPEN' ? counts.waiting > 0 : counts.submitted > 0);

    const actions = [
      group === 'MINE' && visible && (
        <Link key="open" className={`pas-btn pas-btn--small ${ownerHasWork ? 'pas-btn--primary' : 'pas-btn--ghost'}`} to={to}>Mở nhiệm vụ</Link>
      ),
      changeable && !hasHead(task) && !blocked && (
        <Link key="head" className="pas-btn pas-btn--ghost pas-btn--small" to={MEMBERS_WITHOUT_HEAD} state={backState(POST_ASSESSMENT_PATHS.campaign(campaign.id), campaign.name)}>
          Chọn trưởng phòng
        </Link>
      ),
      canTake && inFront && (
        <button key="take" type="button" className="pas-btn pas-btn--primary pas-btn--small" disabled={setHandler.isPending} onClick={() => change(task, true)}>
          Tôi làm thay
        </button>
      ),
      changeable && task.handledByOwner && hasHead(task) && (
        <button key="back" type="button" className="pas-btn pas-btn--ghost pas-btn--small" disabled={setHandler.isPending} onClick={() => change(task, false)}>
          Trả lại cho trưởng phòng
        </button>
      ),
      canTake && !inFront && (
        <MoreMenu key="more" label={`Thao tác khác cho ${task.title}`}>
          <button type="button" role="menuitem" disabled={setHandler.isPending} onClick={() => change(task, true)}>Tôi làm thay</button>
        </MoreMenu>
      ),
    ].filter(Boolean);

    return (
      <li key={task.id} id={`task-${task.id}`} className={`pad-row${warn ? ' is-warn' : ''}${group === 'MINE' ? ' is-mine' : ''}${group === 'EMPTY' ? ' is-muted' : ''}`}>
        <div className="pad-row__who">
          {visible
            ? <Link className="pad-row__name" to={to}>{task.title}<ChevronRight size={15} aria-hidden="true" /></Link>
            : <span className="pad-row__name">{task.title}</span>}
          {task.kind === 'MANAGERS' ? <Who me />
            : task.handledByOwner ? <Who me name="Bạn làm thay" />
            : task.handler.kind === 'MANAGER' ? <Who name={task.handler.name} role="Trưởng phòng" />
            : <Who missing={department ? noHeadLabel(department) : 'Chưa có trưởng phòng'} warn={!empty} />}
          {changeable && blocked && <p className="pad-row__note is-warn">Tài khoản của {department.headName} đang bị khóa.</p>}
        </div>
        <div className="pad-row__people">
          {opened && people > 0
            ? <><StageBar counts={counts} subject={task.title} /><span><b>{people}</b> người</span></>
            : <span>{task.eligibleCount > 0 ? <><b>{task.eligibleCount}</b> người đủ điều kiện</> : 'Chưa ai học xong đủ khóa'}</span>}
        </div>
        <StateTag {...state} />
        <div className="pad-row__actions">{actions}</div>
      </li>
    );
  };

  return (
    <div className="pad-groups">
      <Columns />
      {rowGroups(tasks).map(({ group, title, tasks: list }) => {
        const headId = `pad-group-${group.toLowerCase()}`;
        const content = <ul className="pad-rows" aria-labelledby={headId}>{list.map((task) => row(task, group))}</ul>;
        // nobody to assess asks nothing of anyone: folded, unless it is all there is
        return group === 'EMPTY' && list.length < tasks.length ? (
          <details key={group} className="pad-group">
            <summary className="pad-group__head"><span id={headId}>{title}</span><span>{list.length}</span></summary>
            {content}
          </details>
        ) : (
          <div key={group} className="pad-group">
            <h3 className="pad-group__head"><span id={headId}>{title}</span><span>{list.length}</span></h3>
            {content}
          </div>
        );
      })}
    </div>
  );
}

/** A draft has no task yet: the departments chosen, who would run each, and how many people it would cover today. */
export function DraftRows({ campaign }: { campaign: CampaignDetail }) {
  if (campaign.departments.length === 0) return <p className="pas-muted" style={{ margin: 0 }}>Chưa chọn bộ phận.</p>;
  const draftState = (d: CampaignDepartment) => {
    if (d.archived) return { label: 'Cần bỏ khỏi đợt', tone: 'warn' as const };
    if (!d.hasActiveHead) return { label: noHeadLabel(d), tone: 'warn' as const };
    if (d.eligibleCount === 0) return { label: 'Chưa ai đủ điều kiện', tone: 'neutral' as const };
    return { label: 'Sẵn sàng', tone: 'ok' as const };
  };
  const people = (eligible: number, notCompleted: number) => (
    <div className="pad-row__people">
      <span>{eligible > 0 ? <><b>{eligible}</b> người đủ điều kiện</> : 'Chưa ai học xong đủ khóa'}{notCompleted > 0 && <> · {notCompleted} chưa học xong</>}</span>
    </div>
  );
  return (
    <div className="pad-groups">
      <Columns />
      <ul className="pad-rows" aria-label="Bộ phận tham gia">
        <li className="pad-row is-mine">
          <div className="pad-row__who"><span className="pad-row__name">Các trưởng phòng</span><Who me /></div>
          {people(campaign.managersEligibleCount, campaign.managersNotCompletedCount)}
          <StateTag label={campaign.managersEligibleCount > 0 ? 'Sẵn sàng' : 'Chưa ai đủ điều kiện'} tone={campaign.managersEligibleCount > 0 ? 'ok' : 'neutral'} />
          <div className="pad-row__actions" />
        </li>
        {campaign.departments.map((d) => (
          <li key={d.departmentId} className={`pad-row${d.archived || !d.hasActiveHead ? ' is-warn' : ''}`}>
            <div className="pad-row__who">
              <span className="pad-row__name">{d.name}{d.archived && ' (đã lưu trữ)'}</span>
              <Who name={d.hasActiveHead ? d.headName : null} role="Trưởng phòng" missing={noHeadLabel(d)} warn />
            </div>
            {people(d.eligibleCount, d.notCompletedCount)}
            <StateTag {...draftState(d)} />
            <div className="pad-row__actions" />
          </li>
        ))}
      </ul>
    </div>
  );
}
