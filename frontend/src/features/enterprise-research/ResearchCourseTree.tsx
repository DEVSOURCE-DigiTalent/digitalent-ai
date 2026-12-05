import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { BrainCircuit, ChevronDown, ChevronRight, Clock, Database, Lightbulb, Lock, MessagesSquare, PenTool, ShieldCheck, Sparkles } from 'lucide-react';
import { LEVEL_NAMES } from '@/features/platform/components/pulse-format';
import { hasUnappliedDraft, type ResearchCourse } from './research-api';
import { domainName, domainOf } from './research-domains';
import './research-course-tree.css';

/** Same icons and colours as the course wheel (OW-23), so a domain looks the same everywhere. */
const DOMAIN_ICONS = [Database, MessagesSquare, PenTool, ShieldCheck, Lightbulb, BrainCircuit];
const DOMAIN_GRADIENTS: [string, string][] = [
  ['#5fd8cb', '#1f97c4'], ['#8fb6fb', '#4766e0'], ['#ee9cf7', '#8d5cf6'],
  ['#6fdea4', '#11a07a'], ['#fdb27a', '#e5603f'], ['#b6a6fb', '#6552e6'],
];
const LEVELS = [1, 2, 3] as const;


function DomainIcon({ domain }: { domain: number }) {
  const Icon = DOMAIN_ICONS[domain - 1] ?? Database;
  const [from, to] = DOMAIN_GRADIENTS[domain - 1] ?? ['#94a3b8', '#475569'];
  return (
    <span className="rd-tree-icon" style={{ '--from': from, '--to': to } as CSSProperties} aria-hidden="true">
      <Icon size={14} />
    </span>
  );
}

/**
 * The course R&D works on, picked from a tree: the 6 domains, each opening on its three levels (Cơ bản → Nâng cao).
 * A level the company has not bought is shown locked; no course codes, the domain and level say which course it is.
 */
export function ResearchCourseTree({ courses, selected, onSelect }: {
  courses: ResearchCourse[];
  selected: ResearchCourse;
  onSelect: (course: ResearchCourse) => void;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const selectedDomain = domainOf(selected);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set([selectedDomain]));
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  const byDomain = new Map<number, ResearchCourse[]>();
  for (const course of courses) {
    const domain = domainOf(course);
    byDomain.set(domain, [...(byDomain.get(domain) ?? []), course]);
  }
  const domains = [1, 2, 3, 4, 5, 6];
  const others = byDomain.get(0) ?? [];
  const waiting = courses.filter((course) => course.reviewPendingSince).length;

  const close = (focusTrigger = false) => {
    setOpen(false);
    if (focusTrigger) trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(true);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    // Keyboard users land on the course being edited.
    root.current?.querySelector<HTMLButtonElement>('[aria-current="true"], .rd-tree-domain')?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (domain: number) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(domain)) next.delete(domain); else next.add(domain);
    return next;
  });

  const pick = (course: ResearchCourse) => {
    onSelect(course);
    close(true);
  };

  const courseButton = (course: ResearchCourse, label: string) => (
    <button type="button" className="rd-tree-course" aria-current={course.code === selected.code ? 'true' : undefined} onClick={() => pick(course)}>
      <span className="rd-tree-level" data-level={course.tier}>{label}</span>
      <span className="rd-tree-title">{course.title}</span>
      {course.reviewPendingSince && <span className="rd-tree-chip is-wait"><Clock size={11} aria-hidden="true" />Chờ duyệt</span>}
      {hasUnappliedDraft(course) && <span className="rd-tree-chip is-draft"><Sparkles size={11} aria-hidden="true" />Bản nháp</span>}
    </button>
  );

  return (
    <div className="rd-tree-root" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="rd-tree-trigger"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <DomainIcon domain={selectedDomain} />
        <span className="rd-tree-trigger-text">
          <small>Khóa đang sửa</small>
          <b>{domainName(selectedDomain)} · {LEVEL_NAMES[selected.tier] ?? ''}</b>
        </span>
        {waiting > 0 && <span className="rd-tree-chip is-wait">{waiting} chờ duyệt</span>}
        <ChevronDown size={15} aria-hidden="true" className={open ? 'rd-tree-caret is-open' : 'rd-tree-caret'} />
      </button>

      {open && (
        <div id={panelId} className="rd-tree" role="group" aria-label="Chọn khóa học theo lĩnh vực và mức">
          <p className="rd-tree-head">
            Chọn khóa học
            <span>{courses.length}/18 khóa đã có</span>
          </p>
          <ul className="rd-tree-domains">
            {domains.map((domain) => {
              const list = byDomain.get(domain) ?? [];
              const isOpen = expanded.has(domain);
              const pending = list.filter((course) => course.reviewPendingSince).length;
              const drafts = list.filter(hasUnappliedDraft).length;
              return (
                <li key={domain}>
                  <button type="button" className="rd-tree-domain" aria-expanded={isOpen} onClick={() => toggle(domain)}>
                    <ChevronRight size={14} aria-hidden="true" className={isOpen ? 'rd-tree-arrow is-open' : 'rd-tree-arrow'} />
                    <DomainIcon domain={domain} />
                    <span className="rd-tree-name">{domainName(domain)}</span>
                    {pending > 0 && <span className="rd-tree-chip is-wait">{pending} chờ duyệt</span>}
                    {drafts > 0 && <span className="rd-tree-chip is-draft">{drafts} bản nháp</span>}
                  </button>
                  {isOpen && (
                    <ul className="rd-tree-levels">
                      {LEVELS.map((level) => {
                        const course = list.find((item) => item.tier === level);
                        return (
                          <li key={level}>
                            {course ? courseButton(course, LEVEL_NAMES[level]) : (
                              <span className="rd-tree-course is-locked">
                                <span className="rd-tree-level" data-level={level}>{LEVEL_NAMES[level]}</span>
                                <span className="rd-tree-title">Chưa mua</span>
                                <Lock size={13} aria-hidden="true" />
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
            {others.length > 0 && (
              <li>
                <ul className="rd-tree-levels is-flat">
                  {others.map((course) => <li key={course.code}>{courseButton(course, LEVEL_NAMES[course.tier] ?? 'Khóa')}</li>)}
                </ul>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
