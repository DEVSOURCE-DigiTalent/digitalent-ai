import { translateUi, useUiLanguage } from '@/lib/i18n';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useLearningNeeds } from '@/hooks/use-skill-gaps';
import { EmployeeLearningPlan } from '../components/EmployeeLearningPlan';

/** OW-22: read only — a level is confirmed only by a Mentor's Passed on a course final (BR-18). */
export function SkillGapDetailPage() {
  useUiLanguage();
  const { employeeId } = useParams();
  const needs = useLearningNeeds({ employeeId, pageIndex: 1, pageSize: 1 });
  const employee = needs.data?.items[0];
  return <div className="employee-plan-page">
    {employee ? <EmployeeLearningPlan employee={employee} onRefresh={() => void needs.refetch()} refreshing={needs.isFetching} /> : <><nav className="employee-plan-breadcrumb"><Link to="/enterprise/skill-gap"><ArrowLeft size={15} />{translateUi(" Tổng quan năng lực")}</Link></nav>{needs.isLoading ? <p className="employee-plan-feedback" role="status">{translateUi("Đang đối chiếu năng lực…")}</p> : <p className="employee-plan-feedback" role="alert">{needs.isError ? 'Không tải được thông tin năng lực. Vui lòng thử làm mới.' : 'Không tìm thấy nhân viên.'}</p>}</>}
  </div>;
}
