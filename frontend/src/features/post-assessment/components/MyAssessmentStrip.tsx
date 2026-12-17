import { Link } from 'react-router-dom';
import { ArrowRight, ClipboardCheck } from 'lucide-react';
import { useMyAssessments } from '@/hooks/use-my-assessments';
import { campaignOf, isPending, paperDue } from '../lib/paper';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import { Pill } from './parts';
import '../post-assessment.css';
import '../post-assessment-paper.css';

/** On the employee's home (EM-01): the papers still to hand in, nothing when there is none. */
export function MyAssessmentStrip({ enabled = true }: { enabled?: boolean }) {
  const { data } = useMyAssessments(enabled);
  const papers = (data ?? []).filter((p) => isPending(p.status) && !p.overdue);
  if (papers.length === 0) return null;
  return (
    <section className="pas-page--me pas-mystrip" aria-label="Bài đánh giá cần làm">
      <ClipboardCheck size={20} aria-hidden="true" />
      <ul>
        {papers.slice(0, 3).map((paper) => {
          const due = paperDue(paper);
          return (
            <li key={paper.id}>
              <Link to={POST_ASSESSMENT_PATHS.myPaper(paper.id)}>
                <span><b>{paper.title}</b>{campaignOf(paper) && <small>{campaignOf(paper)}</small>}</span>
                <Pill tone={due.tone}>{due.text}</Pill>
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
