import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useMyAssessments } from '@/hooks/use-my-assessments';
import { campaignOf, isPending, paperDue, ticketRing } from '../lib/paper';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { TicketRing } from './PaperTicket';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-me.css';

/** On the employee's home (EM-01): the papers still to hand in as small one-line tickets, nothing when there is none. */
export function MyAssessmentStrip({ enabled = true }: { enabled?: boolean }) {
  const { data } = useMyAssessments(enabled);
  const papers = (data ?? []).filter((p) => isPending(p.status) && !p.overdue);
  if (papers.length === 0) return null;
  return (
    <section className="pas-page--me pas-mystrip" aria-label="Bài đánh giá cần làm">
      <ul>
        {papers.slice(0, 3).map((paper) => {
          const due = paperDue(paper);
          return (
            <li key={paper.id} className="pas-mini">
              <Link to={POST_ASSESSMENT_PATHS.myPaper(paper.id)}>
                <TicketRing {...ticketRing(paper)} size={34} />
                <span className="pas-mini__text"><b>{paper.title}</b>{campaignOf(paper) && <small>{campaignOf(paper)}</small>}</span>
                <span className={`pas-mini__due${due.tone === 'warn' ? ' is-soon' : ''}`}>{due.text}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
      {papers.length > 3 && <Link className="pas-link" to={POST_ASSESSMENT_PATHS.mine}>Xem cả {papers.length} bài</Link>}
    </section>
  );
}
