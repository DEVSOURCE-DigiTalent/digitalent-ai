import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Hourglass } from 'lucide-react';
import { useCurrentUser } from '@/hooks/use-current-user';
import type { TaskDetail } from '@/services/post-assessment.service';
import { deskOf, gradingPath, POST_ASSESSMENT_PATHS } from '../lib/paths';
import { formatDay, todayInVietnam } from '../lib/post-assessment';
import { roadStops, scheduleOf } from '../lib/relay';
import { nextStepOf } from '../lib/task-flow';
import { PublishButton } from './TaskResults';
import '../post-assessment-relay.css';

/** Moves the eye (and the keyboard) to the assign bar under "Chưa có bài". */
function goToAssign() {
  const flow = document.getElementById('pas-flow');
  flow?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  flow?.querySelector<HTMLButtonElement>('.pas-flow__switch button')?.click();
  window.setTimeout(() => document.getElementById('pas-due')?.focus({ preventScroll: true }), 0);
}

/**
 * "Việc tiếp theo" at the top of OW-52 / MG-17 (plan §5.4): one sentence and at most one button, from `nextStepOf`.
 * Nothing for someone who only reads the task.
 */
export function NextStepCard({ detail, onPublished }: { detail: TaskDetail; onPublished?: () => void }) {
  const desk = deskOf(useCurrentUser((s) => s.user?.roles));
  const step = nextStepOf(detail);
  if (!step) return null;
  const { task } = detail;
  const icon = step.tone === 'done' ? <Check size={18} aria-hidden="true" /> : step.tone === 'wait' ? <Hourglass size={18} aria-hidden="true" /> : <ArrowRight size={18} aria-hidden="true" />;
  let action = null;
  if (step.action === 'COMPOSE') {
    action = <Link className="pas-btn pas-btn--primary" to={POST_ASSESSMENT_PATHS.paper(task.id)}>{step.label}</Link>;
  } else if (step.action === 'ASSIGN') {
    action = <button type="button" className="pas-btn pas-btn--primary" onClick={goToAssign}>{step.label}</button>;
  } else if ((step.action === 'GRADE' || step.action === 'APPROVE') && step.assignmentId) {
    action = <Link className="pas-btn pas-btn--primary" to={gradingPath(desk, task.id, step.assignmentId)}>{step.label}</Link>;
  } else if (step.action === 'PUBLISH') {
    action = <PublishButton detail={detail} onPublished={onPublished} />;
  }
  // grading done while somebody could still get a paper: the publication stays one click away beside the main step
  const publishToo = detail.canPublish && step.action !== 'PUBLISH' && task.status !== 'PUBLISHED';
  return (
    <section className={`pas-card pas-next pas-next--${step.tone}`} aria-labelledby="pas-next-title">
      <span className="pas-next__icon" aria-hidden="true">{icon}</span>
      <div className="pas-next__body">
        <h2 id="pas-next-title">{step.tone === 'done' ? 'Đã xong' : 'Việc tiếp theo'}</h2>
        <p>{step.text}</p>
      </div>
      {(action || publishToo) && (
        <div className="pas-next__actions">
          {publishToo && <PublishButton detail={detail} onPublished={onPublished} quiet />}
          {action}
        </div>
      )}
    </section>
  );
}

/** The campaign's four dates down a line for the side column, each phase filled up to today. */
export function RoadSteps({ campaign }: { campaign: TaskDetail['campaign'] }) {
  const stops = roadStops(scheduleOf(campaign), todayInVietnam());
  const live = campaign.status === 'OPEN';
  return (
    <section className="pas-card pas-roadsteps" aria-labelledby="pas-roadsteps-title">
      <h2 id="pas-roadsteps-title">Các mốc</h2>
      <ol>
        {stops.map((stop) => (
          <li
            key={stop.key}
            className={`${stop.reached ? 'is-reached' : ''}${live && stop.next ? ' is-next' : ''}`}
            style={stop.fill === null ? undefined : { '--fill': live ? stop.fill : stop.reached ? 1 : 0 } as CSSProperties}
            aria-current={live && stop.next ? 'step' : undefined}
          >
            <span className="pas-roadsteps__dot" aria-hidden="true" />
            <span className="pas-roadsteps__label">{stop.label}</span>
            <strong>{formatDay(stop.day)}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}
