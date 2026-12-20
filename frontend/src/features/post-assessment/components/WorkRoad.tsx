import { Check, Flag } from 'lucide-react';
import type { PaperSection } from '@/services/assessment-paper.service';

/**
 * The way through the paper: each block a stop on a line (like the learning roadmap), done stops filled, the one in view ringed,
 * a stop still missing marked after the first try to hand in; the flag at the end is "Nộp bài". On a phone it lies flat.
 */
export function WorkRoad({ sections, missing, tried, active, onGo }: {
  sections: PaperSection[];
  missing: Map<string, string | null>;
  tried: boolean;
  active: string | null;
  onGo: (section: PaperSection) => void;
}) {
  const left = sections.filter((s) => missing.get(s.id)).length;
  return (
    <ol className="pas-road" aria-label="Các phần của bài">
      {sections.map((section, index) => {
        const problem = missing.get(section.id);
        const state = !problem ? 'done' : tried ? 'missing' : 'todo';
        return (
          <li key={section.id} className={`pas-road__stop is-${state}${active === section.id ? ' is-current' : ''}`}>
            <button type="button" onClick={() => onGo(section)} aria-current={active === section.id ? 'step' : undefined} aria-label={`Phần ${index + 1}: ${section.title}. ${problem ?? 'Đã xong'}`}>
              <span className="pas-road__dot" aria-hidden="true">{state === 'done' ? <Check size={13} strokeWidth={3} /> : state === 'missing' ? '!' : index + 1}</span>
              <span className="pas-road__label"><b>{section.title}</b>{problem && tried && <small>{problem}</small>}</span>
            </button>
          </li>
        );
      })}
      <li className={`pas-road__stop pas-road__flag${left === 0 ? ' is-done' : ''}`} aria-hidden="true">
        <span className="pas-road__dot"><Flag size={13} /></span>
        <span className="pas-road__label"><b>Nộp bài</b></span>
      </li>
    </ol>
  );
}
