import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { isAxiosError } from 'axios';
import { ArrowDown, ArrowLeft, ArrowUp, Check, CircleAlert, Columns2, Crosshair, FileSpreadsheet, PenTool,
  FileText, GripVertical, LayoutTemplate, LoaderCircle, Minus, Plus, Printer, Redo2, Save, Sparkles, Undo2, X } from 'lucide-react';
import { TT02_DOMAINS } from '@/lib/reference-positions';
import type { DepartmentListItem } from '@/services/department.service';
import type { ApiResponse } from '@/types/api';
import { COURSE_COLUMNS, METRICS, SECTION_TYPES, SECTIONS, SOURCE_LABELS, groupReportPages, section, type ReportDefinition, type SectionDefinition, type SectionType, type Source } from './report-definition';
import { buildDocument, getInsightFacts, getSources, type ReportData } from './report-document';
import { DocumentView, type ReportSectionTools } from './ReportDocumentView';
import { ReportBlockArtwork } from './ReportBlockArtwork';
import { ReportLayoutMenu } from './ReportLayoutMenu';
import { ReportSelect } from './ReportSelect';
import { ReportPlayback } from './ReportPlayback';
import { ReportFindingsPanel } from './ReportFindingsPanel';
import { getReportFindings, type ReportFinding } from './report-findings';
import { SlidingControl } from './SlidingControl';
import { sectionIcons } from './report-section-icons';
import { prefersReducedMotion, transitionReportView } from './report-motion';
import { exportReport, loadSource, requestInsight } from './report-studio.service';

type History = { past: ReportDefinition[]; current: ReportDefinition; future: ReportDefinition[] };
type Snapshot = { departmentId: string; weeks: number; data: ReportData; generatedAt: string };
type Job = { departmentId: string; tasks: Partial<Record<Source, 'pending' | 'done' | 'failed'>>; pending: boolean };
type FindingNavigation = { key: string; target: 'chart' | 'panel'; finding?: ReportFinding };
type WorkspacePane = 'canvas' | 'data' | 'properties';
type DropSide = 'top' | 'bottom' | 'left' | 'right';
type CanvasDrag = { pointerId: number; type: SectionType; x: number; y: number; active: boolean };

const reportThemes = [
  { value: 'forest', label: 'Xanh rừng' },
  { value: 'ink', label: 'Xanh mực' },
  { value: 'copper', label: 'Đồng ấm' },
] as const;

function Fieldset<K extends string>({ title, values, selected, onChange }: {
  title: string; values: Record<K, string>; selected: K[]; onChange: (next: K[]) => void;
}) {
  const keys = Object.keys(values) as K[];
  return (
    <fieldset className="rs-fieldset"><legend>{title}</legend>
      {[...selected, ...keys.filter((key) => !selected.includes(key))].map((key, index) =>
        <div className="rs-field-order" key={key}>
          <label><input type="checkbox" checked={selected.includes(key)}
            disabled={selected.length === 1 && selected[0] === key}
            onChange={(event) => onChange(event.target.checked ? [...selected, key] : selected.filter((item) => item !== key))} />{values[key]}</label>
          {index > 0 && index < selected.length && <button type="button" aria-label={`Đưa ${values[key]} lên`}
            onClick={() => {
              const order = [...selected];
              [order[index - 1], order[index]] = [order[index], order[index - 1]];
              onChange(order);
            }}><ArrowUp size={14} /></button>}
        </div>)}
    </fieldset>
  );
}

export function ReportDesigner({ initial, department, departments, organization, allowedSources, canExport, canInsight = false, onDepartment, onExit, onSave }: {
  initial: ReportDefinition;
  department: DepartmentListItem;
  departments: DepartmentListItem[];
  organization: string;
  allowedSources: Source[];
  canExport: boolean;
  canInsight?: boolean;
  onDepartment: (id: string) => void;
  onExit: () => void;
  onSave: (definition: ReportDefinition, template: boolean) => void;
}) {
  const [history, setHistory] = useState<History>({ past: [], current: initial, future: [] });
  const definition = history.current;
  const [advanced, setAdvanced] = useState(false);
  const [view, setView] = useState<'design' | 'preview'>('design');
  const [compactPane, setCompactPane] = useState<WorkspacePane>('canvas');
  const compactProperties = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<SectionType>();
  const [dragged, setDragged] = useState<SectionType>();
  const [dropTarget, setDropTarget] = useState<{ type: SectionType; side: DropSide }>();
  const canvasDrag = useRef<CanvasDrag | undefined>(undefined);
  const consumedDrag = useRef(false);
  const [layoutMenu, setLayoutMenu] = useState<{ type: SectionType; anchor: HTMLButtonElement }>();
  const [layoutStatus, setLayoutStatus] = useState('');
  const [zoom, setZoom] = useState(100);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [requestJob, setJob] = useState<Job>();
  const [prepared, setPrepared] = useState<Snapshot>();
  const [previewArrival, setPreviewArrival] = useState(false);
  const [showConstruction, setShowConstruction] = useState(true);
  const [notice, setNotice] = useState('');
  const [exporting, setExporting] = useState<'pdf' | 'xlsx'>();
  const [readingInsight, setReadingInsight] = useState(false);
  const [insight, setInsight] = useState<{ key: string; text: string }>();
  const [insightError, setInsightError] = useState<{ key: string; text: string }>();
  const [panelKey, setPanelKey] = useState<string>();
  const [findingNavigation, setFindingNavigation] = useState<FindingNavigation>();
  const panelId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const reportCanvas = useRef<HTMLDivElement>(null);
  const insightTrigger = useRef<HTMLButtonElement>(null);
  const generation = useRef<AbortController | null>(null);
  const publication = useRef<AbortController | null>(null);
  const insightRequest = useRef<AbortController | null>(null);
  const previewHeading = useRef<HTMLDivElement>(null);
  const skipPlayback = useRef(false);

  useEffect(() => () => {
    generation.current?.abort();
    generation.current = null;
    publication.current?.abort();
    insightRequest.current?.abort();
  }, [department.id]);

  useEffect(() => {
    setJob(undefined);
    setPrepared(undefined);
    setSnapshot(undefined);
    setExporting(undefined);
    setReadingInsight(false);
    setNotice('');
  }, [department.id]);

  const sources = getSources(definition);
  const inaccessible = sources.some((source) => !allowedSources.includes(source));
  const valid = Boolean(definition.title.trim() && definition.blocks.length && !inaccessible);
  const job = requestJob?.departmentId === department.id ? requestJob : undefined;
  const playing = prepared?.departmentId === department.id && valid ? prepared : undefined;
  const presenting = Boolean(job?.pending || playing);
  const usableSnapshot = snapshot && snapshot.departmentId === department.id && !inaccessible
    && (!sources.includes('activity') || snapshot.weeks === definition.weeks)
    && sources.every((source) => snapshot.data[source] !== undefined);
  const document = usableSnapshot && snapshot ? buildDocument(definition, snapshot.data, {
    departmentId: department.id, department: department.name, organization, generatedAt: snapshot.generatedAt,
  }) : null;
  const selectedBlock = definition.blocks.find((block) => block.type === selected);
  const facts = canInsight && document && valid ? getInsightFacts(document, definition.metrics) : {};
  const hasFacts = Object.keys(facts).length > 0;
  const insightKey = document && JSON.stringify([document.departmentId, document.generatedAt, facts]);
  const reportKey = canInsight && document && valid ? JSON.stringify([
    document.departmentId, document.generatedAt, definition.domain, definition.courseSearch, definition.sortCoursesBy,
    definition.courseColumns, document.sections.map(({ type }) => type),
  ]) : undefined;
  const findings = reportKey && document ? getReportFindings(document) : [];
  const panelOpen = Boolean(view === 'preview' && reportKey && panelKey === reportKey);
  const targetFinding = findingNavigation?.key === reportKey ? findingNavigation?.finding : undefined;
  const activeFinding = targetFinding && findings.find(({ section, row }) =>
    section === targetFinding.section && row === targetFinding.row
  );
  const commentary = insight && insight.key === insightKey ? insight.text : undefined;
  const commentaryError = insightError && insightError.key === insightKey ? insightError.text : undefined;

  useEffect(() => {
    if (!findingNavigation || findingNavigation.key !== reportKey) return;
    const { finding, target } = findingNavigation;
    let element: HTMLElement | SVGElement | null | undefined;
    if (target === 'panel') {
      element = finding && panelRef.current?.querySelector<HTMLElement>(`[data-finding="${finding.section}"] button`);
      element ??= panelRef.current;
    } else if (view === 'preview' && finding) {
      const section = reportCanvas.current?.querySelector<HTMLElement>(`[data-kind="${finding.section}"]`);
      const evidence = section?.querySelector<HTMLElement | SVGElement>('[data-insight-evidence]');
      const details = evidence?.closest<HTMLDetailsElement>('details');
      if (details) details.open = true;
      element = evidence ?? section;
      if (!prefersReducedMotion()) section?.animate?.([
        { boxShadow: '0 0 0 2px #d9a16e69' },
        { boxShadow: '0 0 0 5px #d9a16e91, 0 0 32px #d9a16e65', offset: .58 },
        { boxShadow: '0 0 0 2px #d9a16e69' },
      ], { duration: 1250, easing: 'ease-in-out' });
    }
    element?.focus({ preventScroll: true });
    element?.scrollIntoView?.({ block: target === 'panel' ? 'nearest' : 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [findingNavigation, reportKey, view]);

  const showPreview = useCallback((result: Snapshot, animate = false) => {
    setPreviewArrival(animate);
    setSnapshot(result);
    setPrepared(undefined);
    setView('preview');
  }, []);

  const finishPlayback = useCallback(() => {
    if (playing) transitionReportView((native) => showPreview(playing, !native), 'report-reveal');
  }, [playing, showPreview]);

  useEffect(() => {
    if (snapshot && view === 'preview' && !panelRef.current) previewHeading.current?.focus({ preventScroll: true });
  }, [snapshot, view]);

  function update(patch: Partial<ReportDefinition>) {
    setHistory(({ past, current }) => ({ past: [...past.slice(-39), current], current: { ...current, ...patch }, future: [] }));
  }

  function undo() {
    setHistory(({ past, current, future }) => ({ past: past.slice(0, -1), current: past[past.length - 1], future: [current, ...future] }));
  }

  function redo() {
    setHistory(({ past, current, future }) => ({ past: [...past, current], current: future[0], future: future.slice(1) }));
  }

  function move(type: SectionType, to: number) {
    const blocks = [...definition.blocks];
    const from = blocks.findIndex((block) => block.type === type);
    if (from < 0 || from === to || to < 0 || to >= blocks.length) return;
    const [block] = blocks.splice(from, 1);
    blocks.splice(to, 0, block);
    update({ blocks });
    setLayoutStatus(`Đã chuyển ${block.title || SECTIONS[type].label} đến vị trí ${to + 1} trên ${blocks.length}.`);
  }

  function updateBlock(patch: Partial<Omit<SectionDefinition, 'type'>>, type = selected) {
    update({ blocks: definition.blocks.map((block) => block.type === type ? { ...block, ...patch } : block) });
  }

  async function generate() {
    if (!valid || playing || generation.current || publication.current || insightRequest.current) return;
    const controller = new AbortController();
    generation.current = controller;
    skipPlayback.current = prefersReducedMotion();
    setSnapshot(undefined);
    setNotice('');
    setShowConstruction(!skipPlayback.current);
    setJob({ departmentId: department.id, pending: true, tasks: Object.fromEntries(sources.map((source) => [source, 'pending'])) });
    try {
      const responses = await Promise.allSettled(sources.map(async (source) => {
        try {
          const data = await loadSource(source, definition, department.id, controller.signal);
          if (generation.current === controller)
            setJob((job) => job && ({ ...job, tasks: { ...job.tasks, [source]: 'done' } }));
          return data;
        } catch (error) {
          if (generation.current === controller)
            setJob((job) => job && ({ ...job, tasks: { ...job.tasks, [source]: 'failed' } }));
          throw error;
        }
      }));
      if (generation.current !== controller || controller.signal.aborted) return;
      if (responses.some((result) => result.status === 'rejected')) {
        setNotice('Không tải được tất cả nguồn dữ liệu. Kiểm tra quyền hoặc thử tạo lại báo cáo.');
        return;
      }
      const data = Object.assign({}, ...responses.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []));
      const result = { departmentId: department.id, weeks: definition.weeks, generatedAt: new Date().toISOString(), data };
      if (skipPlayback.current) showPreview(result);
      else setPrepared(result);
    } finally {
      if (generation.current === controller) {
        generation.current = null;
        if (!controller.signal.aborted) setJob((job) => job && ({ ...job, pending: false }));
      }
    }
  }

  function cancel() {
    generation.current?.abort();
    generation.current = null;
    setJob(undefined);
    setNotice('Đã hủy tạo báo cáo.');
  }

  async function publish(format: 'pdf' | 'xlsx') {
    if (!document || !valid || !canExport || generation.current || publication.current || insightRequest.current) return;
    const controller = new AbortController();
    publication.current = controller;
    setNotice('');
    setExporting(format);
    try {
      await exportReport(document, format, controller.signal);
      if (!controller.signal.aborted && format === 'xlsx') setNotice('Đã tải xuống Excel.');
    } catch {
      if (!controller.signal.aborted) setNotice('Không thể xuất báo cáo. Kiểm tra quyền hoặc thử lại.');
    } finally {
      publication.current = null;
      if (!controller.signal.aborted) setExporting(undefined);
    }
  }

  async function suggest() {
    if (!insightKey || !hasFacts || insightRequest.current || publication.current || generation.current) return;
    const controller = new AbortController();
    insightRequest.current = controller;
    setReadingInsight(true);
    setInsight(undefined);
    setInsightError(undefined);
    setNotice('');
    try {
      const text = await requestInsight(department.id, facts, controller.signal);
      if (!controller.signal.aborted) setInsight({ key: insightKey, text });
    } catch (error) {
      if (!controller.signal.aborted) {
        const response = isAxiosError<ApiResponse<unknown>>(error) ? error.response : undefined;
        const code = response?.data?.errors?.[0]?.message;
        let text = 'Không nhận được gợi ý AI. Bạn có thể thử lại.';
        if (code === 'REPORT_AI_NOT_CONFIGURED') text = 'Máy chủ chưa có khóa Gemini để tạo gợi ý.';
        else if (response?.status === 403) text = 'Tài khoản chưa có quyền yêu cầu gợi ý AI.';
        else if (code === 'REPORT_AI_UNAVAILABLE') text = 'Gemini chưa trả về nhận xét. Bạn có thể thử lại.';
        setInsightError({ key: insightKey, text });
      }
    } finally {
      insightRequest.current = null;
      if (!controller.signal.aborted) setReadingInsight(false);
    }
  }

  const busy = presenting || Boolean(exporting) || readingInsight;
  const showingStory = Boolean(playing || (job?.pending && showConstruction));
  const editingCanvas = view === 'design' && advanced && !presenting;
  const layoutBlock = definition.blocks.find((block) => block.type === layoutMenu?.type);

  const closeLayout = useCallback((restoreFocus = true) => {
    setLayoutMenu(undefined);
    if (restoreFocus && layoutMenu) {
      const id = layoutMenu.anchor.id;
      window.requestAnimationFrame(() => window.document.getElementById(id)?.focus({ preventScroll: true }));
    }
  }, [layoutMenu]);

  function startDrag(event: DragEvent<HTMLElement>, type: SectionType) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', type);
    setDragged(type);
    setSelected(type);
  }

  function endDrag() {
    setDragged(undefined);
    setDropTarget(undefined);
  }

  function dropSide(element: HTMLElement, x: number, y: number): DropSide {
    const rect = element.getBoundingClientRect();
    const beside = rect.width < (element.parentElement?.clientWidth ?? 0) * .75;
    if (beside) return x < rect.left + rect.width / 2 ? 'left' : 'right';
    return y < rect.top + rect.height / 2 ? 'top' : 'bottom';
  }

  function dropBlock(type: SectionType, target: SectionType, side: DropSide) {
    const from = definition.blocks.findIndex((block) => block.type === type);
    const to = definition.blocks.findIndex((block) => block.type === target);
    if (from < 0 || to < 0) return;
    const after = side === 'bottom' || side === 'right';
    move(type, to - Number(from < to) + Number(after));
  }

  function pointTarget(event: PointerEvent<HTMLButtonElement>, type: SectionType) {
    const target = window.document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-layout-block]');
    if (!target || !event.currentTarget.closest('.rs-canvas-scroll')?.contains(target)) return;
    const block = definition.blocks.find(({ type }) => type === target.dataset.layoutBlock);
    if (!block || block.type === type) return;
    return { type: block.type, side: dropSide(target, event.clientX, event.clientY) };
  }

  function beginCanvasDrag(event: PointerEvent<HTMLButtonElement>, type: SectionType) {
    if (event.button !== 0 || busy || canvasDrag.current) return;
    consumedDrag.current = false;
    canvasDrag.current = { pointerId: event.pointerId, type, x: event.clientX, y: event.clientY, active: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function trackCanvasDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = canvasDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      drag.active = true;
      closeLayout(false);
      setSelected(drag.type);
      setDragged(drag.type);
    }
    const target = pointTarget(event, drag.type);
    if (target?.type !== dropTarget?.type || target?.side !== dropTarget?.side) setDropTarget(target);
  }

  function finishCanvasDrag(event: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const drag = canvasDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    canvasDrag.current = undefined;
    if (!drag.active) return;
    consumedDrag.current = true;
    const target = commit && pointTarget(event, drag.type);
    if (target) dropBlock(drag.type, target.type, target.side);
    endDrag();
  }

  const sectionTools: ReportSectionTools = (type) => {
    const title = definition.blocks.find((block) => block.type === type)?.title || SECTIONS[type].label;
    const id = `${panelId}-${type}-layout`;
    const open = layoutMenu?.type === type;
    const dragProps = {
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => beginCanvasDrag(event, type),
      onPointerMove: trackCanvasDrag,
      onPointerUp: (event: PointerEvent<HTMLButtonElement>) => finishCanvasDrag(event, true),
      onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => finishCanvasDrag(event, false),
      onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => finishCanvasDrag(event, false),
    };
    const isDragClick = (event: MouseEvent<HTMLButtonElement>) => event.detail > 0 && consumedDrag.current;
    const selectProps = {
      ...dragProps,
      disabled: busy,
      'aria-pressed': selected === type,
      onClick: (event: MouseEvent<HTMLButtonElement>) => {
        if (!isDragClick(event)) inspectBlock(type);
      },
    };
    const dropProps = {
      'data-layout-block': type,
      'data-dragging': dragged === type,
      'data-drop-side': dropTarget?.type === type ? dropTarget.side : undefined,
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!dragged || dragged === type || busy) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const side = dropSide(event.currentTarget, event.clientX, event.clientY);
        if (dropTarget?.type !== type || dropTarget.side !== side) setDropTarget({ type, side });
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (dropTarget?.type === type && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)))
          setDropTarget(undefined);
      },
      onDrop(event: DragEvent<HTMLElement>) {
        if (!dragged || dragged === type || busy) return;
        event.preventDefault();
        dropBlock(dragged, type, dropSide(event.currentTarget, event.clientX, event.clientY));
        endDrag();
      },
    };
    return { dropProps, selectProps, grip: <button id={id} type="button" className="rs-layout-grip rs-icon-action"
      aria-label={`Bố cục ${title}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? `${id}-popup` : undefined}
      data-tooltip="Bố cục khối" disabled={busy} {...dragProps}
      onClick={(event) => {
        if (isDragClick(event)) return;
        if (open) closeLayout();
        else {
          setSelected(type);
          setLayoutMenu({ type, anchor: event.currentTarget });
        }
      }}><GripVertical size={17} aria-hidden="true" /></button> };
  };

  function skipStory() {
    if (playing) showPreview(playing);
    else {
      skipPlayback.current = true;
      setShowConstruction(false);
    }
  }

  function changeMode(mode: 'quick' | 'design' | 'preview') {
    if (mode === 'preview' ? view === 'preview' : view === 'design' && advanced === (mode === 'design')) return;
    transitionReportView(() => {
      if (mode !== 'preview') setAdvanced(mode === 'design');
      if (mode === 'quick' && compactPane === 'properties') setCompactPane('canvas');
      setView(mode === 'preview' ? 'preview' : 'design');
    });
  }
  function openFindings(finding?: ReportFinding) {
    if (!reportKey) return;
    setView('preview');
    setPanelKey(reportKey);
    setFindingNavigation({ key: reportKey, target: 'panel', finding });
  }

  function jumpToFinding(finding: ReportFinding) {
    if (!reportKey) return;
    setView('preview');
    setFindingNavigation({ key: reportKey, target: 'chart', finding });
  }

  function closeFindings() {
    setPanelKey(undefined);
    const nextFocus = insightTrigger.current?.disabled ? previewHeading.current : insightTrigger.current;
    nextFocus?.focus();
  }

  const courseConfig = definition.blocks.some(({ type }) => type === 'courses' || type === 'status');
  const domainConfig = sources.some((source) => source === 'courses' || source === 'competency');
  const blockChoices = SECTION_TYPES.filter((type) => {
    const source = SECTIONS[type].source;
    return (!source || allowedSources.includes(source)) && !definition.blocks.some((block) => block.type === type);
  });

  function inspectBlock(type: SectionType) {
    setSelected(type);
    const properties = compactProperties.current;
    if (properties?.offsetWidth) {
      setCompactPane('properties');
      properties.focus({ preventScroll: true });
    }
  }

  function listBlock(type: SectionType, index: number) {
    const Icon = sectionIcons[type];
    const block = definition.blocks[index];
    return <li key={type} data-selected={selected === type} draggable={advanced && !busy}
      onDragStart={(event) => startDrag(event, type)}
      onDragEnd={endDrag}
      onDragOver={(event) => { if (dragged) event.preventDefault(); }}
      onDrop={(event) => { event.preventDefault(); if (dragged) move(dragged, index); endDrag(); }}>
      {advanced && <GripVertical size={14} aria-hidden="true" />}
      <button type="button" onClick={() => inspectBlock(type)} aria-pressed={selected === type}>
        <Icon size={14} aria-hidden="true" />
        {block.title || SECTIONS[type].label}
      </button>
      {advanced && <button type="button" aria-label={`Đưa ${SECTIONS[type].label} lên`} disabled={index === 0}
        onClick={() => move(type, index - 1)}><ArrowUp size={14} /></button>}
      {advanced && <button type="button" aria-label={`Đưa ${SECTIONS[type].label} xuống`} disabled={index === definition.blocks.length - 1}
        onClick={() => move(type, index + 1)}><ArrowDown size={14} /></button>}
      <button type="button" aria-label={`Xóa khối ${SECTIONS[type].label}`} onClick={() => update({ blocks: definition.blocks.filter((item) => item.type !== type) })}><X size={14} /></button>
    </li>;
  }

  const reportedSources = sources.filter((source) => job?.tasks[source] === 'done' || job?.tasks[source] === 'failed').length;
  const sourceProgress = job && (job.pending || !document) && <div className="rs-job" aria-label="Tiến độ truy vấn" aria-live="polite">
    {sources.length > 0 && <div className="rs-job-track" role="progressbar" aria-label="Nguồn dữ liệu đã xử lý"
      aria-valuenow={reportedSources} aria-valuemin={0} aria-valuemax={sources.length}>
      <i style={{ transform: `scaleX(${reportedSources / sources.length})` }} />
    </div>}
    {sources.map((source) => {
      const state = job.tasks[source];
      return state && <span key={source} data-task={state}>
        <i aria-hidden="true">{state === 'done' ? <Check size={14} /> : state === 'failed' ? <CircleAlert size={14} /> : <LoaderCircle size={14} />}</i>
        <span><strong>{SOURCE_LABELS[source]}</strong><small>{state === 'done' ? 'Đã tải' : state === 'failed' ? 'Lỗi' : 'Đang tải'}</small></span>
      </span>;
    })}
    {job.pending && !showingStory && <button type="button" onClick={cancel}>Hủy</button>}
  </div>;

  const outlinePages = groupReportPages(definition.blocks);
  const reportTitle = definition.title || 'Báo cáo chưa đặt tên';
  let canvas: ReactNode = <div className="rs-outline-stack" style={{ width: `min(${zoom}%, ${570 * zoom / 100}px)` }}>
    {outlinePages.map((blocks, page) => <div key={page} className="rs-empty-paper" data-report-theme={definition.theme}>
      <header className="rs-outline-heading">
        <div className="rs-outline-scope"><span>{organization || 'DigiTalent AI'}</span><span>{department.name}</span></div>
        {page === 0 ? <><h2>{reportTitle}</h2>
          <p>{job?.pending ? 'Đang truy vấn nguồn dữ liệu đã chọn.' : 'Dựng báo cáo để xem số liệu của phòng ban.'}</p>
        </> : <p className="rs-outline-continuation"><strong>{reportTitle}</strong> <span>Trang {page + 1} / {outlinePages.length}</span></p>}
      </header>
      {blocks.length ? <ol aria-label={`Bố cục trang ${page + 1}`}>{blocks.map((block) => {
        const title = block.title || SECTIONS[block.type].label;
        const content = <><ReportBlockArtwork type={block.type} /><strong>{title}</strong></>;
        const tools = editingCanvas ? sectionTools(block.type) : undefined;
        return <li key={block.type} data-width={block.width} {...tools?.dropProps}>
          {tools ? <button type="button" className="rs-outline-select" {...tools.selectProps}>{content}</button> : <span>{content}</span>}
          {tools?.grip}
        </li>;
      })}</ol> : <div className="rs-outline-empty"><LayoutTemplate size={22} aria-hidden="true" />Thêm khối để bắt đầu bố cục.</div>}
    </div>)}
  </div>;
  if (document && valid) {
    canvas = <div ref={reportCanvas} className={previewArrival ? 'rs-report-arrival' : undefined} style={{ width: `${zoom}%`, minWidth: zoom > 100 ? 640 : undefined }}>
      <DocumentView report={document}
        sectionTools={editingCanvas ? sectionTools : undefined}
        findings={view === 'preview' ? findings : undefined}
        focusedFinding={view === 'preview' && findingNavigation?.target === 'chart' ? activeFinding : undefined}
        onInspect={view === 'preview' ? openFindings : undefined} />
    </div>;
  } else if (showingStory) {
    const ready = playing && buildDocument(definition, playing.data, { departmentId: department.id, department: department.name,
      organization, generatedAt: playing.generatedAt });
    canvas = <ReportPlayback report={ready} loadingDetails={sourceProgress}
      onFinish={finishPlayback} onSkip={skipStory} onCancel={cancel} />;
  }

  return <div className="rs-designer" data-report-theme={definition.theme}>
    <div className="sr-only" role="status">{layoutStatus}</div>
    <header className="rs-studio-bar">
      <button type="button" onClick={onExit}><ArrowLeft size={16} />Thư viện</button>
      <label className="rs-title-field">
        <FileText size={17} aria-hidden="true" />
        <input aria-label="Tên báo cáo" maxLength={120} value={definition.title} disabled={busy}
          onChange={(event) => update({ title: event.target.value })} />
      </label>
      <div className="rs-toolbar-actions">
        <button type="button" className="rs-icon-action" data-tooltip="Hoàn tác" disabled={!history.past.length || busy} onClick={undo} aria-label="Hoàn tác"><Undo2 size={16} /></button>
        <button type="button" className="rs-icon-action" data-tooltip="Làm lại" disabled={!history.future.length || busy} onClick={redo} aria-label="Làm lại"><Redo2 size={16} /></button>
        <button type="button" disabled={busy || !definition.title.trim()} onClick={() => onSave(definition, false)}><Save size={16} />Lưu nháp</button>
        <button type="button" disabled={!valid || busy} className="rs-primary" onClick={() => transitionReportView(() => void generate())}><PenTool size={17} />Dựng báo cáo</button>
      </div>
    </header>
    <div className="rs-viewbar">
      <div className="rs-view-options">
        <SlidingControl label="Chế độ xây dựng" value={view === 'preview' ? view : advanced ? 'advanced' : 'quick'}>
          <button type="button" aria-pressed={view === 'design' && !advanced} disabled={presenting} onClick={() => changeMode('quick')}>Tạo nhanh</button>
          <button type="button" aria-pressed={view === 'design' && advanced} disabled={presenting} onClick={() => changeMode('design')}><Columns2 size={15} />Thiết kế</button>
          <button type="button" aria-pressed={view === 'preview'} disabled={!document || !valid} onClick={() => changeMode('preview')}>Xem trước</button>
        </SlidingControl>
        {view === 'preview' && document && snapshot && valid && !prefersReducedMotion() && (
          <button className="rs-replay" type="button" disabled={busy} onClick={() => transitionReportView(() => {
            setPrepared(snapshot);
            setSnapshot(undefined);
            setNotice('');
          })}>Phát lại nét vẽ</button>
        )}
      </div>
      <div className="rs-toolbar-actions">
        <button type="button" disabled={!definition.title.trim() || busy} onClick={() => onSave(definition, true)}><LayoutTemplate size={16} />Lưu mẫu</button>
        {canInsight && <button ref={insightTrigger} type="button" className="rs-findings-trigger"
          disabled={(!hasFacts && !findings.length) || busy} aria-expanded={panelOpen} aria-controls={panelId}
          onClick={() => {
            if (panelOpen) { closeFindings(); return; }
            openFindings();
            if (hasFacts && !commentary) void suggest();
          }}>
          <Sparkles size={16} aria-hidden="true" />Gợi ý AI
          {findings.length > 0 && <span aria-hidden="true">{findings.length}</span>}
        </button>}
        {canExport && <><button type="button" disabled={!document || !valid || busy} onClick={() => void publish('pdf')}><Printer size={16} />In / PDF</button>
          <button type="button" disabled={!document || !valid || busy} onClick={() => void publish('xlsx')}><FileSpreadsheet size={16} />Excel</button></>}
      </div>
    </div>
    <div className="rs-feedback" tabIndex={-1} ref={previewHeading} aria-live="polite">
      {notice || (exporting ? 'Đang chuẩn bị xuất báo cáo…' : readingInsight ? 'AI đang phân tích số liệu tổng hợp…' : document && valid ? 'Bản xem trước đã cập nhật.' : '')}
    </div>
    {view === 'preview' && !panelOpen && findings.length > 0 && <aside className="rs-findings-notice" aria-label="Điểm cần xem">
      <Crosshair size={20} aria-hidden="true" />
      <div><strong>{findings[0].title}</strong><span>{findings[0].context}</span></div>
      <button className="rs-finding-jump" type="button" onClick={() => jumpToFinding(findings[0])}>Xem trên báo cáo</button>
      <button className="rs-finding-jump" type="button" onClick={() => openFindings()}>Xem {findings.length} điểm</button>
    </aside>}
    <div className="rs-review-layout" data-docked={panelOpen}>
      {panelOpen && <ReportFindingsPanel panelId={panelId} panelRef={panelRef} findings={findings}
        active={activeFinding} onJump={jumpToFinding} onClose={closeFindings}>
        {hasFacts && <section className="rs-insight">
          <h3>Nhận xét AI</h3>
          {commentary ? <>
            <p>{commentary}</p>
            <div className="rs-toolbar-actions">
              <button type="button" disabled={busy} onClick={() => {
                update({
                  notes: commentary,
                  blocks: definition.blocks.some((block) => block.type === 'notes') ? definition.blocks
                    : [...definition.blocks, { ...section('notes'), title: 'Nhận xét có hỗ trợ AI' }],
                });
                setInsight(undefined);
              }}>{definition.notes.trim() ? 'Thay nhận xét hiện tại' : 'Thêm vào báo cáo'}</button>
              <button type="button" onClick={() => setInsight(undefined)}>Bỏ qua</button>
            </div>
          </> : <>
            {commentaryError && <p role="status">{commentaryError}</p>}
            <button type="button" className="rs-finding-jump" disabled={busy} onClick={() => void suggest()}>
              {readingInsight ? 'Đang viết nhận xét…' : 'Viết nhận xét bằng AI'}
            </button>
          </>}
        </section>}
      </ReportFindingsPanel>}
      <div className="rs-workspace" data-preview={view === 'preview' || presenting} data-advanced={advanced} data-compact-pane={compactPane}>
        {view === 'design' && !presenting && <div className="rs-compact-controls">
          <SlidingControl label="Khu vực làm việc" value={compactPane}>
            <button type="button" aria-pressed={compactPane === 'canvas'} onClick={() => setCompactPane('canvas')}>
              <FileText size={15} aria-hidden="true" />Bố cục
            </button>
            <button type="button" aria-pressed={compactPane === 'data'} onClick={() => setCompactPane('data')}>
              <FileSpreadsheet size={15} aria-hidden="true" />Dữ liệu
            </button>
            {advanced && <button ref={compactProperties} type="button" aria-pressed={compactPane === 'properties'} onClick={() => setCompactPane('properties')}>
              <Columns2 size={15} aria-hidden="true" />Trình bày
            </button>}
          </SlidingControl>
        </div>}
        {view === 'design' && !presenting && <fieldset className="rs-config" data-pane="data" disabled={busy}>
          <legend className="sr-only">Cấu hình báo cáo</legend>
          <h2><FileSpreadsheet size={15} aria-hidden="true" />Dữ liệu</h2>
          <ReportSelect label="Phòng ban" value={department.id} options={departments.map((item) => ({ value: item.id, label: item.name }))}
            onChange={(id) => { if (id !== department.id) { setJob(undefined); setNotice(''); onDepartment(id); } }} />
          {sources.includes('activity') && <ReportSelect label="Số tuần gần nhất" value={String(definition.weeks)}
            options={Array.from({ length: 26 }, (_, index) => ({ value: String(index + 1), label: `${index + 1} tuần` }))}
            onChange={(weeks) => { if (Number(weeks) !== definition.weeks) update({ weeks: Number(weeks) }); }} />}
          {domainConfig && <ReportSelect label="Lĩnh vực" value={String(definition.domain)}
            options={[{ value: '0', label: 'Tất cả lĩnh vực' }, ...TT02_DOMAINS.map((domain) => ({ value: String(domain.number), label: domain.name }))]}
            onChange={(domain) => { if (Number(domain) !== definition.domain) update({ domain: Number(domain) }); }} />}
          {courseConfig && <label>Tên hoặc mã khóa học
            <input type="search" maxLength={80} value={definition.courseSearch} onChange={(event) => update({ courseSearch: event.target.value })} /></label>}
          <h2><LayoutTemplate size={15} aria-hidden="true" />Khối báo cáo</h2>
          <ol className="rs-block-list">{definition.blocks.map((block, index) => listBlock(block.type, index))}</ol>
          <ReportSelect label="Thêm khối" value="" placeholder={blockChoices.length ? 'Chọn loại khối' : 'Đã thêm mọi khối khả dụng'}
            options={blockChoices.map((type) => ({ value: type, label: SECTIONS[type].label }))} onChange={(value) => {
              const type = blockChoices.find((choice) => choice === value);
              if (!type) return;
              update({ blocks: [...definition.blocks, section(type)] });
              setSelected(type);
            }} />
          {inaccessible && <p role="alert">Bạn chưa có quyền đọc một nguồn trong mẫu. Bỏ các khối dùng nguồn đó để tiếp tục.</p>}
          {!advanced && definition.blocks.some(({ type }) => type === 'notes') && <label>Nhận xét quản lý
            <textarea rows={4} maxLength={1500} value={definition.notes} onChange={(event) => update({ notes: event.target.value })} />
          </label>}
        </fieldset>}
        <section className="rs-canvas" data-pane="canvas" data-scene={showingStory ? 'playback' : view} aria-label="Canvas báo cáo">
          {!showingStory && <div className="rs-canvas-tools"><span><FileText size={16} />Tài liệu A4</span>
            {editingCanvas && <span className="rs-layout-hint">Kéo khối để đổi vị trí</span>}
            {!presenting && <div className="rs-toggle" role="group" aria-label="Thu phóng tài liệu">
            <button type="button" className="rs-icon-action" data-tooltip="Thu nhỏ" aria-label="Thu nhỏ tài liệu" disabled={zoom <= 70} onClick={() => setZoom(zoom - 10)}><Minus size={15} /></button>
            <span>{zoom}%</span><button type="button" className="rs-icon-action" data-tooltip="Phóng to" aria-label="Phóng to tài liệu" disabled={zoom >= 130} onClick={() => setZoom(zoom + 10)}><Plus size={15} /></button>
          </div>}</div>}
          {!showingStory && sourceProgress}
          <div className="rs-canvas-scroll">{canvas}</div>
          {editingCanvas && !busy && layoutMenu && layoutBlock && <ReportLayoutMenu anchor={layoutMenu.anchor} block={layoutBlock}
            title={layoutBlock.title || SECTIONS[layoutBlock.type].label} index={definition.blocks.indexOf(layoutBlock)} count={definition.blocks.length}
            onClose={closeLayout} onMove={(index) => { move(layoutBlock.type, index); closeLayout(); }}
            onChange={(patch) => {
              if ((patch.width !== undefined && patch.width !== layoutBlock.width) ||
                  (patch.newPage !== undefined && patch.newPage !== layoutBlock.newPage)) updateBlock(patch, layoutBlock.type);
              closeLayout();
            }} />}
        </section>
        {view === 'design' && !presenting && advanced && <fieldset className="rs-config rs-properties" data-pane="properties" disabled={busy}>
          <legend className="sr-only">Thuộc tính báo cáo</legend>
          <h2><Columns2 size={15} aria-hidden="true" />Trình bày</h2>
          <fieldset className="rs-theme-picker">
            <legend>Bảng màu</legend>
            {reportThemes.map(({ value, label }) => <button type="button" key={value}
              data-report-theme={value} aria-pressed={definition.theme === value} onClick={() => {
                if (definition.theme !== value) transitionReportView(() => update({ theme: value }));
              }}>
              <span className="rs-theme-swatch" aria-hidden="true"><i /><i /><i /></span>
              <span>{label}</span>
              {definition.theme === value && <Check size={15} aria-hidden="true" />}
            </button>)}
          </fieldset>
          {selectedBlock ? <>
            <h2>Khối đang chọn</h2>
            <label>Tiêu đề khối<input maxLength={80} value={selectedBlock.title}
              placeholder={SECTIONS[selectedBlock.type].label} onChange={(event) => updateBlock({ title: event.target.value })} /></label>
            <ReportSelect label="Chiều rộng" value={selectedBlock.width}
              options={[{ value: 'full', label: 'Cả trang' }, { value: 'half', label: 'Nửa trang' }]}
              onChange={(width) => { if (width !== selectedBlock.width) updateBlock({ width: width === 'half' ? 'half' : 'full' }); }} />
            <label className="rs-check"><input type="checkbox" checked={selectedBlock.newPage}
              onChange={(event) => updateBlock({ newPage: event.target.checked })} />Bắt đầu trang mới</label>
            {selectedBlock.type === 'courses' && <>
              <ReportSelect label="Sắp xếp khóa học" value={definition.sortCoursesBy}
                options={[{ value: 'domain', label: 'Lĩnh vực' }, { value: 'required', label: 'Số lượt cần học' }, { value: 'completed', label: 'Số lượt hoàn thành' }]}
                onChange={(value) => { if (value !== definition.sortCoursesBy) update({ sortCoursesBy: value as ReportDefinition['sortCoursesBy'] }); }} />
              <Fieldset title="Cột hiển thị" values={COURSE_COLUMNS} selected={definition.courseColumns} onChange={(courseColumns) => update({ courseColumns })} />
            </>}
            {selectedBlock.type === 'kpi' && <Fieldset title="Chỉ số hiển thị" values={METRICS} selected={definition.metrics} onChange={(metrics) => update({ metrics })} />}
            {selectedBlock.type === 'notes' && <label>Nhận xét quản lý
              <textarea rows={6} maxLength={1500} value={definition.notes} onChange={(event) => update({ notes: event.target.value })} />
            </label>}
          </> : <p>Chọn một khối để chỉnh thuộc tính.</p>}
        </fieldset>}
      </div>
    </div>
  </div>;
}
