import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { useSubmission } from '@/hooks/use-assessment-paper';
import { usePostAssessmentTask } from '@/hooks/use-post-assessments';
import { useCurrentUser } from '@/hooks/use-current-user';
import { ROLES } from '@/lib/roles';
import type { Submission } from '@/services/assessment-paper.service';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import { AnswerContent, BlockCard, QuestionKey } from '../components/blocks';
import { LoadError, Pill } from '../components/parts';
import { formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import '../post-assessment.css';
import '../post-assessment-paper.css';

/** "Bài nộp" (G3, read only): what one person handed in, block by block, with the next and previous person. SHR-09 now opens GradingPage. */
export function SubmissionPage() {
  const { taskId, assignmentId } = useParams();
  const owner = useCurrentUser((s) => Boolean(s.user?.roles.includes(ROLES.OWNER)));
  const { data, isLoading, isError, error } = useSubmission(taskId, assignmentId);
  // Only for the way back; the page reads without it.
  const { data: task } = usePostAssessmentTask(taskId);
  const back = owner && task ? POST_ASSESSMENT_PATHS.ownerTask(task.campaign.id, taskId!) : owner ? POST_ASSESSMENT_PATHS.list : POST_ASSESSMENT_PATHS.managerTask(taskId!);
  if (isLoading) return <PageLoading label="Đang tải bài nộp" variant="detail" />;
  return (
    <div className="po-owner pas-page pas-page--narrow" style={PULSE_TOKENS}>
      <Link className="pas-back" to={back}><ArrowLeft size={15} aria-hidden="true" />{task?.task.title ?? 'Nhiệm vụ đánh giá'}</Link>
      {isError || !data ? <LoadError error={error} fallback="Không tìm thấy bài nộp." /> : <View key={assignmentId} taskId={taskId!} data={data} />}
    </div>
  );
}

function View({ taskId, data }: { taskId: string; data: Submission }) {
  const { assignment, sections, answers } = data;
  return (
    <>
      <header className="pas-head">
        <div>
          <h1>{assignment.fullName}</h1>
          <p>{[assignment.positionName, assignment.departmentName, `Nộp ${formatDay(assignment.submittedAt)}`].filter(Boolean).join(' · ')}</p>
          <p>{data.paperTitle}</p>
        </div>
        <nav className="pas-actions" aria-label="Bài nộp khác">
          {data.previousId && <Link className="pas-btn pas-btn--ghost" to={POST_ASSESSMENT_PATHS.submission(taskId, data.previousId)}><ArrowLeft size={15} aria-hidden="true" />Người trước</Link>}
          {data.nextId && <Link className="pas-btn pas-btn--ghost" to={POST_ASSESSMENT_PATHS.submission(taskId, data.nextId)}>Người sau<ArrowRight size={15} aria-hidden="true" /></Link>}
        </nav>
      </header>
      {sections.map((section, index) => {
        const answer = answers.find((a) => a.sectionId === section.id);
        const counted = answer?.correctCount !== null && answer?.correctCount !== undefined;
        return (
          <BlockCard
            key={section.id}
            section={section}
            number={index + 1}
            badge={counted ? <Pill tone="info">{answer!.correctCount}/{answer!.questionCount} câu đúng</Pill> : undefined}
          >
            {section.kind === 'MULTIPLE_CHOICE' ? <QuestionKey section={section} answer={answer} /> : (
              <div className="pas-handin">
                <h3>Bài làm</h3>
                <AnswerContent section={section} text={answer?.text} files={answer?.files ?? []} />
              </div>
            )}
          </BlockCard>
        );
      })}
    </>
  );
}
