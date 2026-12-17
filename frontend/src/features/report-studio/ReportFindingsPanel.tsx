import { ArrowUpRight, Crosshair, Sparkles, X } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import type { ReportFinding } from './report-findings';

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

export function ReportFindingsPanel({ panelId, panelRef, findings, active, onJump, onClose, children }: {
  panelId: string;
  panelRef: RefObject<HTMLElement | null>;
  findings: ReportFinding[];
  active?: ReportFinding;
  onJump: (finding: ReportFinding) => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  return <section className="rs-findings-panel" id={panelId} ref={panelRef} tabIndex={-1} aria-labelledby={`${panelId}-title`}>
    <header className="rs-findings-header">
      <Crosshair size={20} aria-hidden="true" />
      <h2 id={`${panelId}-title`}>Điểm cần xem</h2>
      <button type="button" className="rs-findings-close" aria-label="Đóng điểm cần xem" onClick={onClose}><X size={17} aria-hidden="true" /></button>
    </header>
    {findings.length > 0 ? <div className="rs-findings-grid">
      {findings.map((finding) => {
        const max = Math.max(1, ...finding.metrics.map(({ value }) => value));
        return <article className="rs-finding-card" key={finding.section} data-finding={finding.section} data-active={active === finding}>
          <div className="rs-finding-context">{finding.context}</div>
          <h3>{finding.title}</h3>
          <dl className="rs-finding-metrics">
            {finding.metrics.map(({ label, value }) => <div key={label}>
              <dt>{label}</dt><dd>{number.format(value)}</dd>
              <i aria-hidden="true"><span style={{ width: `${100 * value / max}%` }} /></i>
            </div>)}
          </dl>
          <p>{finding.action}</p>
          <button type="button" className="rs-finding-jump" onClick={() => onJump(finding)}>
            Xem trên báo cáo <ArrowUpRight size={15} aria-hidden="true" />
          </button>
        </article>;
      })}
    </div> : <p className="rs-finding-empty">Chưa có điểm nổi bật từ các khối và số liệu hiện tại.</p>}
    {children && <div className="rs-finding-ai"><Sparkles size={17} aria-hidden="true" /><div>{children}</div></div>}
  </section>;
}
