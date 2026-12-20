import type { CSSProperties } from 'react';
import { STAGE_LABEL, STAGE_ORDER, STRIP_CELLS, stageSentence, type Stage } from '../../lib/relay';
import '../../post-assessment-relay.css';

interface Props {
  counts: Record<Stage, number>;
  /** The strip as one sentence for screen readers starts with this (e.g. the department's name). */
  subject: string;
}

const FEW = 8;

/**
 * The people of a task by stage (plan §5.3): one cell per person up to 40, colour by stage on the shared stage scale
 * (`--pas-stage-*`), people still without a paper as hollow cells; more than 40 are drawn as shares. A cell changing
 * stage changes colour in place. The numbers are said beside it, the drawing is one image for screen readers.
 */
export function StageStrip({ counts, subject }: Props) {
  const total = STAGE_ORDER.reduce((sum, s) => sum + counts[s], 0);
  if (total === 0) return <p className="pas-rl-strip__none">Chưa có ai để đánh giá</p>;
  const sentence = stageSentence(counts);
  const people = total <= STRIP_CELLS
    ? STAGE_ORDER.flatMap((s) => Array.from({ length: counts[s] }, () => s))
    : null;

  const stages = STAGE_ORDER.filter((s) => counts[s] > 0);
  // a handful of people: cells and words on one line; one stage only: the cells already show its colour, no key
  const few = people !== null && people.length <= FEW;
  return (
    <div className={`pas-rl-strip${few ? ' is-few' : ''}`}>
      <div className="pas-rl-strip__cells" role="img" aria-label={`${subject}: ${sentence}`}>
        {people
          ? people.map((stage, i) => <span key={i} className={`pas-rl-cell is-${stage}`} />)
          : STAGE_ORDER.filter((s) => counts[s] > 0).map((s) => (
            <span key={s} className={`pas-rl-cell pas-rl-cell--share is-${s}`} style={{ flexGrow: counts[s] } as CSSProperties} />
          ))}
      </div>
      <p className="pas-rl-strip__text" aria-hidden="true">
        {stages.map((s) => (
          <span key={s}>{stages.length > 1 && <i className={`pas-rl-key is-${s}`} />}{counts[s]} {STAGE_LABEL[s].toLowerCase()}</span>
        ))}
      </p>
    </div>
  );
}
