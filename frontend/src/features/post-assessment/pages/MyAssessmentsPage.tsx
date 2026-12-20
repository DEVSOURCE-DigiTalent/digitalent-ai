import { ClipboardCheck } from 'lucide-react';
import { useMyAssessments } from '@/hooks/use-my-assessments';
import type { MyPaper } from '@/services/assessment-paper.service';
import { LoadError } from '../components/parts';
import { PaperTicket } from '../components/PaperTicket';
import { isPending } from '../lib/paper';
import '../post-assessment.css';
import '../post-assessment-paper.css';
import '../post-assessment-me.css';

/** EM-17 "Bài đánh giá": the papers still to do as tickets, then the ones handed in (a withdrawn paper is not listed). */
export function MyAssessmentsPage() {
  const { data, isLoading, isError, error } = useMyAssessments();
  const papers = data ?? [];
  const todo = papers.filter((p) => isPending(p.status));
  const done = papers.filter((p) => !isPending(p.status));
  return (
    <div className="pas-page pas-page--me pas-page--narrow">
      <header className="pas-head"><div><h1>Bài đánh giá</h1></div></header>
      {isLoading ? <TicketSkeleton /> : isError ? <LoadError error={error} fallback="Không tải được bài đánh giá." /> : papers.length === 0 ? (
        <div className="pas-empty">
          <ClipboardCheck size={34} aria-hidden="true" />
          <h2>Bạn chưa có bài đánh giá nào</h2>
          <p>Khi trưởng phòng giao bài sau khóa học, bài sẽ hiện ở đây.</p>
        </div>
      ) : (
        <>
          {todo.length > 0 && <Group title="Cần làm" papers={todo} />}
          {done.length > 0 && <Group title="Đã nộp" papers={done} />}
        </>
      )}
    </div>
  );
}

function Group({ title, papers }: { title: string; papers: MyPaper[] }) {
  const id = `mine-${papers[0]!.id}`;
  return (
    <section className="pas-mine" aria-labelledby={id}>
      <h2 id={id}>{title}<span className="pas-count">{papers.length}</span></h2>
      <ul className="pas-tk-list">{papers.map((paper) => <PaperTicket key={paper.id} paper={paper} />)}</ul>
    </section>
  );
}

/** Drawn as the tickets themselves, so nothing moves when the data arrives. */
function TicketSkeleton() {
  return (
    <div className="pas-mine" role="status" aria-label="Đang tải bài đánh giá">
      <h2 className="pas-skel pas-skel--title">&nbsp;</h2>
      <ul className="pas-tk-list">
        {[0, 1].map((i) => (
          <li key={i} className="pas-tk pas-tk--skel" aria-hidden="true">
            <div className="pas-tk__link">
              <div className="pas-tk__stub"><span className="pas-skel pas-skel--ring" /><span className="pas-skel pas-skel--line" /></div>
              <div className="pas-tk__body"><span className="pas-skel pas-skel--name" /><span className="pas-skel pas-skel--line" /></div>
              <span className="pas-skel pas-skel--btn" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
