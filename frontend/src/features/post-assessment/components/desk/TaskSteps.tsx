import { Check, ChevronRight } from 'lucide-react';
import type { TaskDetail } from '@/services/post-assessment.service';
import { stepCaptions, TASK_STEPS } from '../../lib/desk';
import { taskStepOf } from '../../lib/task-flow';
import '../../post-assessment.css';

/**
 * The four steps of a task across the task page (OW-52 / MG-17), drawn like the campaign wizard's bar (`pas-wsteps`):
 * a numbered dot per step (ticked once done), arrows between them — solid teal up to the current step, moving dashes
 * on to the next one, grey ahead — and under each name what is done and by when (`stepCaptions`). Not buttons: the
 * page below is the step.
 */
export function TaskSteps({ detail }: { detail: TaskDetail }) {
  const step = taskStepOf(detail);
  const captions = stepCaptions(detail);
  return (
    <ol className="pas-wsteps pas-wsteps--task" aria-label="Các bước giao bài">
      {TASK_STEPS.map((label, index) => {
        const done = index < step;
        const current = index === step;
        const line = done ? ' line-travelled' : current ? ' line-next' : '';
        return (
          <li key={label} aria-current={current ? 'step' : undefined} className={`pas-wstep is-${done ? 'done' : 'todo'}${current ? ' is-current' : ''}${line}`}>
            <span className="pas-wstep__body">
              <span className="pas-wstep__dot" aria-hidden="true">
                {index + 1}
                {done && <span className="pas-wstep__badge"><Check size={9} strokeWidth={4} /></span>}
              </span>
              <span className="pas-wstep__text">
                <span className="pas-wstep__label">{label}{done && <span className="sr-only"> (đã xong)</span>}</span>
                <span className="pas-wstep__caption">{captions[index]}</span>
              </span>
            </span>
            {index < TASK_STEPS.length - 1 && (
              <span className="pas-wstep__line" aria-hidden="true"><ChevronRight size={18} strokeWidth={2.5} /></span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
