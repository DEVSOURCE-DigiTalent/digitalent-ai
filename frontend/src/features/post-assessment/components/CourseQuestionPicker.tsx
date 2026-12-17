import { useMemo, useState } from 'react';
import { Lock, Search } from 'lucide-react';
import { Modal } from '@/components/shared';
import { useCourseQuestions } from '@/hooks/use-assessment-paper';
import type { PaperQuestion } from '@/services/assessment-paper.service';
import type { CampaignCriterion } from '@/services/post-assessment.service';
import { newId, PAPER_LIMITS } from '../lib/paper';
import { errorText } from '../lib/post-assessment';

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/**
 * Review questions of the campaign's courses, copied into the block (they stay the author's own from then on). A course the
 * author has not finished keeps its questions closed: they come with their answers.
 */
export function CourseQuestionPicker({ taskId, taken, criteria, onClose, onAdd }: {
  taskId: string;
  /** Texts already in the block, not offered twice. */
  taken: string[];
  criteria: CampaignCriterion[];
  onClose: () => void;
  onAdd: (questions: PaperQuestion[]) => void;
}) {
  const { data, isLoading, isError, error } = useCourseQuestions(taskId, true);
  const [course, setCourse] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [competencyId, setCompetencyId] = useState(criteria[0]?.competencyId ?? '');

  const courses = data ?? [];
  const current = courses.find((c) => c.courseCode === course) ?? courses.find((c) => !c.locked && c.questions.length > 0) ?? courses[0];
  const already = useMemo(() => new Set(taken.map((t) => fold(t.trim()))), [taken]);
  const questions = (current?.questions ?? []).filter((q) => !already.has(fold(q.text.trim())) && fold(q.text).includes(fold(search.trim())));
  const room = PAPER_LIMITS.questions - taken.length;
  const allPicked = questions.length > 0 && questions.every((q) => picked.includes(q.id));

  const toggle = (id: string) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const toggleAll = () => {
    const ids = questions.map((q) => q.id);
    setPicked((list) => (allPicked ? list.filter((id) => !ids.includes(id)) : [...new Set([...list, ...ids])]));
  };
  const add = () => {
    const all = courses.flatMap((c) => c.questions);
    onAdd(picked.flatMap((id) => {
      const question = all.find((q) => q.id === id);
      return question ? [{
        id: newId(),
        competencyId: competencyId || null,
        text: question.text,
        points: 1,
        options: question.options.map((o) => ({ ...o, id: newId() })),
      }] : [];
    }));
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Lấy câu hỏi từ khóa học"
      footer={(
        <>
          <button type="button" className="pas-btn pas-btn--ghost" onClick={onClose}>Đóng</button>
          <button type="button" className="pas-btn pas-btn--primary" disabled={picked.length === 0 || picked.length > room} onClick={add}>
            {picked.length > room ? `Chỉ còn chỗ cho ${room} câu` : picked.length > 0 ? `Thêm ${picked.length} câu` : 'Thêm câu hỏi'}
          </button>
        </>
      )}
    >
      {isLoading ? <p className="pas-muted" role="status">Đang tải câu hỏi…</p> : isError ? (
        <p role="alert" className="pas-inline-error">{errorText(error, 'Không tải được câu hỏi.')}</p>
      ) : (
        <div className="pas-picker">
          <div className="pas-picker__bar">
            <select className="pas-select" aria-label="Khóa học" value={current?.courseCode ?? ''} onChange={(e) => setCourse(e.target.value)}>
              {courses.map((c) => <option key={c.courseCode} value={c.courseCode}>{c.courseTitle}{c.locked ? ' (chưa học xong)' : ` · ${c.questions.length} câu`}</option>)}
            </select>
            <label className="pas-picker__search">
              <Search size={15} aria-hidden="true" />
              <input className="pas-input" type="search" aria-label="Tìm câu hỏi" placeholder="Tìm câu hỏi" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
          </div>
          {current?.locked ? (
            <p className="pas-lock"><Lock size={15} aria-hidden="true" />Bạn cần học xong khóa này mới xem được câu hỏi và đáp án.</p>
          ) : questions.length === 0 ? (
            <p className="pas-muted">{search ? 'Không có câu nào khớp.' : 'Không còn câu hỏi nào để lấy.'}</p>
          ) : (
            <>
              <button type="button" className="pas-linkbtn" onClick={toggleAll}>{allPicked ? 'Bỏ chọn tất cả' : `Chọn cả ${questions.length} câu`}</button>
              <ul className="pas-picker__list">
                {questions.map((q) => (
                  <li key={q.id}>
                    <label>
                      <input type="checkbox" checked={picked.includes(q.id)} onChange={() => toggle(q.id)} />
                      <span>
                        {q.text}
                        <small>{q.moduleTitle} · Đáp án: {q.options.find((o) => o.isCorrect)?.text ?? 'chưa có'}</small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          <label className="pas-field">
            <span className="pas-label">Các câu này đo tiêu chí</span>
            <select className="pas-select" value={competencyId} onChange={(e) => setCompetencyId(e.target.value)}>
              {criteria.map((c) => <option key={c.competencyId} value={c.competencyId}>{c.competencyName}</option>)}
            </select>
          </label>
        </div>
      )}
    </Modal>
  );
}
