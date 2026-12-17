import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Info } from 'lucide-react';
import { PageLoading } from '@/components/shared/LoadingState';
import { useSubmission } from '@/hooks/use-assessment-paper';
import { usePostAssessmentTask } from '@/hooks/use-post-assessments';
import { useCurrentUser } from '@/hooks/use-current-user';
import { ROLES } from '@/lib/roles';
import type { Submission } from '@/services/assessment-paper.service';
import { PULSE_TOKENS } from '@/features/organization/owner-theme';
import { AnswerContent, BlockCard, QuestionKey, RubricList } from '../components/blocks';
import { LoadError, Pill } from '../components/parts';
import { formatPoints } from '../lib/paper';
import { formatDay } from '../lib/post-assessment';
import { POST_ASSESSMENT_PATHS } from '../lib/paths';
import '../post-assessment.css';
import '../post-assessment-paper.css';

/** SHR-09 "Bài nộp": what one person handed in, block by block, with the next and previous person. Scoring comes with G4. */
export function SubmissionPage() {
  const { taskId, assignmentId } = useParams();
  const owner = useCurrentUser((s) => Boolean(s.user?.roles.includes(ROLES.OWNER)));
  const { data, isLoading, isError, error } = useSubmission(taskId, assignmentId);
  // Only for the way back and the names of the criteria; the page reads without it.
  const { data: task } = usePostAssessmentTask(taskId);
  const back = owner && task ? POST_ASSESSMENT_PATHS.ownerTask(task.campaign.id, taskId!) : owner ? POST_ASSESSMENT_PATHS.list : POST_ASSESSMENT_PATHS.managerTask(taskId!);
  const names = new Map((task?.campaign.criteria ?? []).map((c) => [c.competencyId, c.competencyName]));
  if (isLoading) return <PageLoading label="Đang tải bài nộp" variant="detail" />;
  return (
    <div className="po-owner pas-page pas-page--narrow" style={PULSE_TOKENS}>
      <Link className="pas-back" to={back}><ArrowLeft size={15} aria-hidden="true" />{task?.task.title ?? 'Nhiệm vụ đánh giá'}</Link>
      {isError || !data ? <LoadError error={error} fallback="Không tìm thấy bài nộp." /> : <View key={assignmentId} taskId={taskId!} data={data} names={names} />}
    </div>
  );
}

function View({ taskId, data, names }: { taskId: string; data: Submission; names: Map<string, string> }) {
  const { assignment, sections, answers } = data;
  const auto = answers.filter((a) => a.autoPoints !== null && a.autoPoints !== undefined);
  const autoPoints = auto.reduce((sum, a) => sum + a.autoPoints!, 0);
  const autoMax = auto.reduce((sum, a) => sum + a.maxPoints, 0);
  const byHand = sections.reduce((sum, s) => sum + (s.kind === 'MULTIPLE_CHOICE' ? 0 : s.points), 0);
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
      <div className="pas-scorebar">
        {autoMax > 0 && <span>Trắc nghiệm <strong>{formatPoints(autoPoints)}/{formatPoints(autoMax)}</strong> điểm</span>}
        {byHand > 0 && <span><Info size={14} aria-hidden="true" />{autoMax > 0 ? `${formatPoints(byHand)} điểm còn lại do người chấm.` : `${formatPoints(byHand)} điểm do người chấm.`} Chấm điểm sẽ mở trong bản cập nhật tới.</span>}
      </div>
      {sections.map((section, index) => {
        const answer = answers.find((a) => a.sectionId === section.id);
        const scored = answer?.autoPoints !== null && answer?.autoPoints !== undefined;
        return (
          <BlockCard
            key={section.id}
            section={section}
            number={index + 1}
            badge={scored ? <Pill tone="info">{formatPoints(answer!.autoPoints!)}/{formatPoints(answer!.maxPoints)} điểm</Pill> : undefined}
          >
            {section.kind === 'MULTIPLE_CHOICE' ? <QuestionKey section={section} answer={answer} /> : (
              <>
                <div className="pas-handin">
                  <h3>Bài làm</h3>
                  <AnswerContent section={section} text={answer?.text} files={answer?.files ?? []} />
                </div>
                <RubricList section={section} names={names} />
              </>
            )}
          </BlockCard>
        );
      })}
    </>
  );
}
