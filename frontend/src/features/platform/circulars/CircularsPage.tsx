import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, FileText, Plus, ScrollText, Star } from 'lucide-react';
import { useCirculars } from '@/hooks/use-platform-circulars';
import { usePermission, PERMISSIONS } from '@/hooks/use-permission';
import type { CircularDetail, CircularSummary } from '@/services/platform-circulars.service';
import { Footer, LoadError } from '../components/pulse-ui';
import { CIRCULAR_STATUS, countsLabel, formatDay } from './circular-labels';
import { CircularCreateDialog, type CreateMode } from './CircularCreateDialog';
import { CircularEditor } from './CircularEditor';
import './circulars.css';

const LEAVE = 'Thông tư đang mở có thay đổi chưa lưu. Bỏ các thay đổi đó?';

/**
 * PA-19 Thông tư cho AI (schema v3.14, docs/specs/2026-12-01-ai-circular-versions.md): the circulars the course
 * builder's AI suggests and checks module content against. Platform Admin adds one (copy of the circular it amends, a
 * JSON file, or empty), edits it — a published one too —, publishes it and picks the default; companies choose among the
 * published ones. The open circular is in the address (?circular=).
 */
export function CircularsPage() {
  const { can } = usePermission();
  const canManage = can(PERMISSIONS.PLATFORM_CATALOG_MANAGE);
  const list = useCirculars();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('circular');
  const [creating, setCreating] = useState<{ mode: CreateMode; basedOnId?: string | null } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const onDirtyChange = useCallback((value: boolean) => setDirty(value), []);

  const circulars = useMemo(() => list.data ?? [], [list.data]);
  const live = circulars.filter((c) => c.status !== 'ARCHIVED');
  const archived = circulars.filter((c) => c.status === 'ARCHIVED');

  // Nothing open: the default circular (else the first one) opens, so the page never starts empty.
  useEffect(() => {
    if (!selectedId && circulars.length > 0) {
      setParams((p) => { const next = new URLSearchParams(p); next.set('circular', (circulars.find((c) => c.isDefault) ?? circulars[0]).id); return next; }, { replace: true });
    }
  }, [selectedId, circulars, setParams]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const open = (id: string) => {
    if (id === selectedId) return;
    if (dirty && !window.confirm(LEAVE)) return;
    setParams((p) => { const next = new URLSearchParams(p); next.set('circular', id); return next; }, { replace: true });
  };
  const startCreate = (mode: CreateMode, basedOnId?: string | null) => {
    if (dirty && !window.confirm(LEAVE)) return;
    setCreating({ mode, basedOnId });
  };
  const created = (circular: CircularDetail) => {
    setCreating(null);
    setDirty(false);
    setParams((p) => { const next = new URLSearchParams(p); next.set('circular', circular.id); return next; }, { replace: true });
  };

  const row = (c: CircularSummary) => {
    const status = CIRCULAR_STATUS[c.status];
    const current = c.id === selectedId;
    return (
      <li key={c.id}>
        <button type="button" className={`pa-ci-row${current ? ' is-selected' : ''}`} aria-current={current ? 'true' : undefined} onClick={() => open(c.id)}>
          <span className="pa-ci-row-top">
            <span className="pa-ci-row-name">{c.name}</span>
            {c.isDefault && <Star size={14} className="pa-ci-row-star" aria-label="Mặc định" />}
          </span>
          <span className="pa-ci-row-title">{c.title}</span>
          <span className="pa-ci-row-meta">
            <span className={`pa-ci-status is-${status.tone}`}>{status.label}</span>
            {c.effectiveOn && <span>hiệu lực {formatDay(c.effectiveOn)}</span>}
            {c.companiesChoosing > 0 && <span>{c.companiesChoosing} công ty chọn</span>}
            {c.gaps > 0 && c.status !== 'ARCHIVED' && <span className="pa-ci-row-gaps">{c.gaps} chỗ thiếu</span>}
          </span>
          <span className="pa-ci-row-counts">{countsLabel(c)}</span>
        </button>
      </li>
    );
  };

  return (
    <div className={`pa-ov-stage pa-ci${list.isFetching ? ' is-refreshing' : ''}`}>
      <header className="pa-ci-pagehead">
        <div>
          <h1>Thông tư cho AI</h1>
          <p>Khung năng lực số mà Trợ lý soạn nội dung dùng để gợi ý và kiểm tra khóa học. Mỗi công ty chọn thông tư AI quét theo.</p>
        </div>
        {canManage && (
          <div className="pa-ci-pagehead-actions">
            <button type="button" className="btn btn-outline btn-small" onClick={() => startCreate('word')}>
              <FileText size={15} aria-hidden="true" /> Nhập file Word
            </button>
            <button type="button" className="btn btn-primary btn-small" onClick={() => startCreate(circulars.length ? 'copy' : 'empty')}>
              <Plus size={15} aria-hidden="true" /> Thêm thông tư
            </button>
          </div>
        )}
      </header>

      {list.error && <LoadError error={list.error} />}

      <div className="pa-ci-layout">
        <section className="pa-ci-list" aria-label="Danh sách thông tư">
          {list.isLoading && <p className="pa-ci-none" role="status">Đang tải…</p>}
          {list.data && circulars.length === 0 && (
            <div className="pa-ci-none">
              <ScrollText size={22} aria-hidden="true" />
              <p>Chưa có thông tư nào. AI chưa gợi ý, kiểm tra được khóa học cho tới khi một thông tư được xuất bản.</p>
            </div>
          )}
          {live.length > 0 && <ul className="pa-ci-rows">{live.map(row)}</ul>}
          {archived.length > 0 && (
            <div className="pa-ci-archived">
              <button type="button" className="pa-ci-archived-toggle" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>
                <ChevronDown size={15} aria-hidden="true" className={showArchived ? 'is-open' : undefined} /> Đã ngừng dùng ({archived.length})
              </button>
              {showArchived && <ul className="pa-ci-rows">{archived.map(row)}</ul>}
            </div>
          )}
        </section>

        <section className="pa-ci-panel" aria-label="Chi tiết thông tư">
          {selectedId ? (
            <CircularEditor
              key={selectedId}
              id={selectedId}
              canManage={canManage}
              onCopy={(c) => startCreate('copy', c.id)}
              onDirtyChange={onDirtyChange}
            />
          ) : (
            !list.isLoading && <div className="pa-ci-pane-empty"><p>Chọn một thông tư bên trái.</p></div>
          )}
        </section>
      </div>

      {creating && (
        <CircularCreateDialog
          circulars={circulars}
          initialMode={creating.mode}
          basedOnId={creating.basedOnId}
          onClose={() => setCreating(null)}
          onCreated={created}
        />
      )}
      <Footer />
    </div>
  );
}
