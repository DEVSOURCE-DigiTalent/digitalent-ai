import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { personInitials } from '@/lib/utils';
import { useMoment } from './use-moment';
import '../../post-assessment-relay.css';

export interface MomentDepartment {
  id: string;
  name: string;
  headName?: string | null;
}

interface Props {
  name: string;
  departments: MomentDepartment[];
  onDone: () => void;
}

/** Departments drawn at most; the rest are counted. */
const SHOWN = 6;

/**
 * "Mở đợt" (plan §5.2): the baton runs along the road to the start, then one branch per department, each head's initials
 * lighting up in turn 60 ms apart. Under 700 ms; a click or a key skips it; under reduced motion it is not shown.
 */
export function OpenMoment({ name, departments, onDone }: Props) {
  useMoment(true, onDone);
  const shown = departments.slice(0, SHOWN);
  const more = departments.length - shown.length;
  return createPortal(
    <div className="pas-moment" role="status" aria-live="polite">
      <div className="pas-moment__card">
        <svg className="pas-moment__road" viewBox="0 0 240 8" preserveAspectRatio="none" aria-hidden="true">
          <line x1="4" y1="4" x2="236" y2="4" pathLength={1} />
        </svg>
        <p className="pas-moment__title">Đã mở đợt <b>{name}</b></p>
        <ul className="pas-moment__heads" aria-label="Trưởng phòng nhận nhiệm vụ">
          {shown.map((d, i) => (
            <li key={d.id} style={{ '--i': i } as CSSProperties}>
              <span className={`pas-moment__dot${d.headName ? '' : ' is-empty'}`} aria-hidden="true">{d.headName ? personInitials(d.headName) : '?'}</span>
              <span>{d.name}</span>
            </li>
          ))}
          {more > 0 && <li className="pas-moment__more" style={{ '--i': shown.length } as CSSProperties}>+{more} bộ phận</li>}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
