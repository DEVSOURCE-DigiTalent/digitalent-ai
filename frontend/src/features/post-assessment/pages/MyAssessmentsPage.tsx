import { Link } from 'react-router-dom';
import { ArrowRight, ClipboardCheck } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { useMyAssessments } from '@/hooks/use-my-assessments';
import type { MyPaper } from '@/services/assessment-paper.service';
import { BlockKinds } from '../components/blocks';
import { LoadError, Pill } from '../components/parts';
import { campaignOf, isPending, paperDue } from '../lib/paper';
import { formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import '../post-assessment.css';
import '../post-assessment-paper.css';

/** EM-17 "Bài đánh giá": what the employee has to do, then what they handed in (a withdrawn paper is not listed). */
export function MyAssessmentsPage() {
  const { data, isLoading, isError, error } = useMyAssessments();
  if (isLoading) return <PageLoading label="Đang tải bài đánh giá" variant="list" />;
  const papers = data ?? [];
  const todo = papers.filter((p) => isPending(p.status));
  const done = papers.filter((p) => !isPending(p.status));
  return (
    <div className="pas-page pas-page--me pas-page--narrow">
      <header className="pas-head"><div><h1>Bài đánh giá</h1></div></header>
      {isError ? <LoadError error={error} fallback="Không tải được bài đánh giá." /> : papers.length === 0 ? (
        <div className="pas-empty">
          <ClipboardCheck size={34} aria-hidden="true" />
          <h2>Chưa có bài đánh giá</h2>
          <p>Khi trưởng phòng giao bài sau khóa học, bài sẽ hiện ở đây và bạn nhận được thông báo.</p>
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
      <h2 id={id}>{title} · {papers.length}</h2>
      <ul className="pas-list">{papers.map((paper) => <MyPaperRow key={paper.id} paper={paper} />)}</ul>
    </section>
  );
}

export function MyPaperRow({ paper }: { paper: MyPaper }) {
  const due = paperDue(paper);
  const pending = isPending(paper.status);
  const to = POST_ASSESSMENT_PATHS.myPaper(paper.id);
  return (
    <li className="pas-row pas-row--mine">
      <div className="pas-row__main">
        <Link className="pas-row__name" to={to}>{paper.title}</Link>
        <div className="pas-row__meta">
          <Pill tone={due.tone}>{due.text}</Pill>
          <span>{[campaignOf(paper), pending ? `Hạn ${formatDay(paper.dueAt)}` : `Nộp ${formatDay(paper.submittedAt)}`].filter(Boolean).join(' · ')}</span>
        </div>
      </div>
      <BlockKinds kinds={paper.sectionKinds} />
      <Link className={`pas-btn ${pending && !paper.overdue ? 'pas-btn--primary' : 'pas-btn--ghost'}`} to={to} aria-label={`${actionOf(paper)}: ${paper.title}`}>
        {actionOf(paper)} <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </li>
  );
}

const actionOf = (paper: MyPaper) =>
  !isPending(paper.status) || paper.overdue ? 'Xem' : paper.status === 'IN_PROGRESS' ? 'Làm tiếp' : 'Làm bài';
