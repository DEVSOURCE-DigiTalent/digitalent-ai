import { ArrowDown, ArrowUp, Check, Columns2, FileText, PanelTop, X } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { SectionDefinition } from './report-definition';

// Lucian UX/UI Prompt #475 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#475
export function ReportLayoutMenu({ anchor, title, block, index, count, onMove, onChange, onClose }: {
  anchor: HTMLButtonElement;
  title: string;
  block: SectionDefinition;
  index: number;
  count: number;
  onMove: (index: number) => void;
  onChange: (patch: Partial<Pick<SectionDefinition, 'width' | 'newPage'>>) => void;
  onClose: (restoreFocus?: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const id = `${anchor.id}-popup`;

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;

    function position() {
      if (!element) return;
      const rect = anchor.getBoundingClientRect();
      const margin = 8;
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const width = Math.min(284, viewportWidth - 2 * margin);
      element.style.width = `${width}px`;
      const height = element.offsetHeight;
      const placeAbove = rect.bottom + height + margin > window.innerHeight && rect.top > window.innerHeight - rect.bottom;
      const top = placeAbove ? rect.top - height - margin : rect.bottom + margin;
      element.style.left = `${Math.max(margin, Math.min(rect.right - width, viewportWidth - width - margin))}px`;
      element.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - height - margin))}px`;
      element.dataset.placement = placeAbove ? 'above' : 'below';
    }

    function dismissOutside(event: Event) {
      const target = event.target;
      if (target instanceof Node && !element?.contains(target) && !anchor.contains(target)) onClose(false);
    }

    position();
    element.focus({ preventScroll: true });
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
    };
  }, [anchor, onClose]);

  return createPortal(<div className="rs-layout-menu" ref={menu} id={id} tabIndex={-1}
    role="dialog" aria-labelledby={`${id}-title`} onKeyDown={(event) => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
    }}>
    <header><div><h3 id={`${id}-title`}>Bố cục khối</h3><span>{title}</span></div>
      <button type="button" className="rs-layout-close" aria-label="Đóng bố cục khối" onClick={() => onClose()}><X size={16} /></button>
    </header>
    <div className="rs-layout-options" role="group" aria-label="Thứ tự khối">
      <button type="button" disabled={index === 0} onClick={() => onMove(index - 1)}><ArrowUp size={15} />Đưa lên</button>
      <button type="button" disabled={index === count - 1} onClick={() => onMove(index + 1)}><ArrowDown size={15} />Đưa xuống</button>
    </div>
    <div className="rs-layout-options" role="group" aria-label="Chiều rộng khối">
      <button type="button" aria-pressed={block.width === 'full'} onClick={() => onChange({ width: 'full' })}><PanelTop size={15} />Cả trang</button>
      <button type="button" aria-pressed={block.width === 'half'} onClick={() => onChange({ width: 'half' })}><Columns2 size={15} />Nửa trang</button>
    </div>
    <button type="button" className="rs-layout-page" aria-pressed={block.newPage} disabled={index === 0 && !block.newPage}
      onClick={() => onChange({ newPage: !block.newPage })}>
      <FileText size={15} />Bắt đầu trang mới{block.newPage && <Check size={15} className="rs-layout-check" />}
    </button>
  </div>, document.body);
}
