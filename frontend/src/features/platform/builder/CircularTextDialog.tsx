import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '@/components/shared/Modal';
import { canonicalCourseCode } from '@/features/courses/course-code';
import { courseCodeMetadata } from '@/features/courses/course-catalog';
import { COURSE_LEVELS, COURSE_LEVEL_NAMES, bacLabel, levelBacs } from '@/lib/circulars';
import { contentAiService } from '@/services/content-ai.service';
import { errorMessage, formatDate } from '../components/pulse-format';

interface CircularTextDialogProps {
  circularId: string;
  /** The course being edited: the dialog opens on its domain and level, the module's competency marked. */
  courseCode?: string;
  moduleIndex?: number;
  onClose: () => void;
}

/**
 * The whole text of the circular the AI scans with, read only, beside "AI quét theo": the bậc of each course level,
 * then a domain at a time — competencies and, for every bậc, the context and the requirements to meet.
 */
export function CircularTextDialog({ circularId, courseCode, moduleIndex, onClose }: CircularTextDialogProps) {
  const query = useQuery({
    queryKey: ['content-ai', 'circular', circularId],
    queryFn: () => contentAiService.circular(circularId),
    staleTime: 5 * 60_000,
  });
  const doc = query.data;
  const course = courseCodeMetadata(canonicalCourseCode(courseCode));
  const moduleCompetency = course && moduleIndex != null ? `${course.domain}.${moduleIndex + 1}` : null;
  const domains = useMemo(() => [...(doc?.content.domains ?? [])].sort((a, b) => a.number - b.number), [doc]);
  const [picked, setPicked] = useState<number | null>(course?.domain ?? null);
  // 0 = every bậc; else a course level and only the bậc it covers.
  const [level, setLevel] = useState<number>(course?.level ?? 0);
  const domain = domains.find((d) => d.number === picked) ?? domains[0];
  const shown = doc && level ? new Set(levelBacs(doc.content, level)) : null;

  // Opened from a module: bring its competency into view once the text is there.
  useEffect(() => {
    if (!doc || !moduleCompetency || domain?.number !== course?.domain) return;
    document.getElementById(`ai-cv-${moduleCompetency}`)?.scrollIntoView?.({ block: 'start' });
  }, [doc, moduleCompetency, domain?.number, course?.domain]);

  const meta = doc ? [
    doc.issuer,
    doc.issuedOn ? `ban hành ${formatDate(doc.issuedOn)}` : null,
    doc.effectiveOn ? `hiệu lực ${formatDate(doc.effectiveOn)}` : null,
    doc.status === 'DRAFT' ? 'đang soạn' : null,
  ].filter(Boolean).join(' · ') : '';

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={doc?.name ?? 'Thông tư AI quét theo'}
      description={doc ? <>{doc.title}{meta ? <><br />{meta}</> : null}<br />Chỉ để đọc: thông tư do DigiTalent quản lý.</> : undefined}
    >
      {query.isPending ? (
        <p role="status" className="ai-cv__state">Đang tải toàn văn thông tư…</p>
      ) : query.isError || !doc ? (
        <p role="alert" className="ai-cv__state">
          {errorMessage(query.error)}{' '}
          <button type="button" className="underline" onClick={() => void query.refetch()}>Thử lại</button>
        </p>
      ) : domains.length === 0 ? (
        <p className="ai-cv__state">Thông tư chưa có nội dung.</p>
      ) : (
        <div className="ai-cv">
          <div className="ai-cv__levels" role="group" aria-label="Xem theo mức khóa học">
            <button type="button" aria-pressed={level === 0} onClick={() => setLevel(0)}>Tất cả bậc</button>
            {COURSE_LEVELS.map((l) => {
              const bacs = levelBacs(doc.content, l);
              return (
                <button key={l} type="button" aria-pressed={level === l} onClick={() => setLevel(l)} disabled={bacs.length === 0}>
                  {COURSE_LEVEL_NAMES[l]}<span>{bacs.length ? `Bậc ${bacLabel(bacs)}` : 'chưa gắn bậc'}</span>
                </button>
              );
            })}
          </div>

          <div className="ai-cv__body">
            <nav className="ai-cv__domains" aria-label="Miền năng lực">
              {domains.map((d) => (
                <button key={d.number} type="button" aria-current={d.number === domain?.number ? 'true' : undefined} onClick={() => setPicked(d.number)}>
                  <b>Miền {d.number}</b>
                  <span>{d.name}</span>
                </button>
              ))}
            </nav>

            {domain && (
              <article className="ai-cv__text" aria-label={`Miền ${domain.number}. ${domain.name}`}>
                <h3>Miền {domain.number}. {domain.name}</h3>
                {domain.overview?.trim() && <p className="ai-cv__lead">{domain.overview}</p>}
                {domain.description?.trim() && <p className="ai-cv__lead">{domain.description}</p>}
                {domain.competencies.map((competency) => {
                  const levels = [...competency.levels]
                    .sort((a, b) => a.bac - b.bac)
                    .filter((l) => !shown || shown.has(l.bac));
                  const isModule = competency.code === moduleCompetency;
                  return (
                    <section key={competency.code} id={`ai-cv-${competency.code}`} className={`ai-cv__comp${isModule ? ' is-module' : ''}`}>
                      <h4>
                        {competency.code}. {competency.name}
                        {isModule && <span className="ai-cv__tag">Mô-đun đang sửa</span>}
                      </h4>
                      {competency.description.trim() && <p>{competency.description}</p>}
                      {levels.length === 0 ? (
                        <p className="ai-cv__empty">Không có yêu cầu ở các bậc của mức này.</p>
                      ) : levels.map((l) => (
                        <div key={l.bac} className="ai-cv__bac">
                          <h5>Bậc {l.bac}{l.tier.trim() ? ` · ${l.tier.trim()}` : ''}</h5>
                          {l.context.trim() && <p>{l.context}</p>}
                          {l.outcomes.some((o) => o.trim()) && (
                            <ul>{l.outcomes.filter((o) => o.trim()).map((o, i) => <li key={i}>{o}</li>)}</ul>
                          )}
                        </div>
                      ))}
                    </section>
                  );
                })}
              </article>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
