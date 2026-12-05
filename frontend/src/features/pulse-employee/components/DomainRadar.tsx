import { useId, type CSSProperties } from 'react';
import { Check } from 'lucide-react';
import type { PulseOverview } from '@/services/pulse.service';
import type { JourneyLane } from '../lib/domain-journey';
import { levelName } from '../lib/labels';
import { domainColors, domainShort } from './domain-identity';

/** Two series, two hues checked on the navy card (dataviz validator, dark): reached = teal filled, required = coral dashed. */
const W = 240;
const H = 222;
const CX = 120;
const CY = 111;
const MAX_R = 66;
const LEVELS = [1, 2, 3] as const;
const MAX_LEVEL = 3;

const clampLevel = (level: number) => Math.max(0, Math.min(MAX_LEVEL, level));

function point(axis: number, axes: number, level: number) {
  const angle = -Math.PI / 2 + (axis * 2 * Math.PI) / axes;
  const r = (level / MAX_LEVEL) * MAX_R;
  return { x: CX + r * Math.cos(angle), y: CY + r * Math.sin(angle), angle };
}

const polygon = (levels: number[]) =>
  levels.map((level, axis) => {
    const { x, y } = point(axis, levels.length, level);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');

/** At most two lines around the chart, the first as long as fits. */
function labelLines(name: string): string[] {
  if (name.length <= 9) return [name];
  const words = name.split(' ');
  for (let i = words.length - 1; i > 0; i--) {
    const first = words.slice(0, i).join(' ');
    if (first.length <= 9) return [first, words.slice(i).join(' ')];
  }
  return [name];
}

/**
 * Biểu đồ lục giác (radar 6 góc) trên thẻ "Chuẩn vị trí" ở Tổng quan: mỗi góc một lĩnh vực, ba vòng Cơ bản → Trung cấp →
 * Nâng cao từ tâm ra. Vùng tô = mức đã đạt (`verified`), đường đứt = mức vị trí cần đạt (`pathTop`); lĩnh vực đạt chuẩn có
 * dấu tích, chấm của lĩnh vực có việc tiếp theo nhấp nháy, lĩnh vực vị trí không yêu cầu hiện mờ.
 */
export function DomainRadar({
  overview,
  lanes,
  currentDomainId,
}: {
  overview: PulseOverview;
  lanes: JourneyLane[];
  currentDomainId: string | null;
}) {
  const uid = useId().replace(/:/g, '');
  const domains = [...overview.domains].sort((a, b) => a.number - b.number).slice(0, 6);
  const laneOf = new Map(lanes.map((lane) => [lane.domain.categoryId, lane]));
  const metCount = lanes.filter((lane) => lane.met).length;
  // A polygon needs three corners; with fewer domains only the count and the list remain.
  const chart = domains.length >= 3;

  const axes = domains.length;
  const points = domains.map((domain) => ({
    domain,
    required: domain.pathTop > 0,
    met: laneOf.get(domain.categoryId)?.met ?? false,
    actual: clampLevel(domain.verified),
    target: clampLevel(domain.pathTop),
  }));
  const describe = points
    .map((p) => `${p.domain.name}: đã đạt ${levelName(p.actual)}${p.required ? `, cần ${levelName(p.target)}` : ', không bắt buộc'}`)
    .join('. ');

  return (
    <div className="pu-jr-radar">
      <p className="pu-jr-radar-head">
        <span>Năng lực theo lĩnh vực</span>
        <strong>{metCount}/{lanes.length} <small>đạt chuẩn</small></strong>
      </p>

      {chart && (
        <svg
          className="pu-jr-radar-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="Biểu đồ năng lực số theo từng lĩnh vực"
          aria-describedby={`${uid}-desc`}
        >
          <desc id={`${uid}-desc`}>{`Từ tâm ra: Cơ bản, Trung cấp, Nâng cao. ${describe}.`}</desc>
          <defs>
            <linearGradient id={`${uid}-fill`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#10a99b" stopOpacity=".55" />
              <stop offset="1" stopColor="#3b82f6" stopOpacity=".4" />
            </linearGradient>
          </defs>

          {[...LEVELS].reverse().map((level) => (
            <polygon key={level} className="pu-jr-radar-ring" data-level={level} points={polygon(points.map(() => level))} />
          ))}
          {points.map((_, axis) => {
            const end = point(axis, axes, MAX_LEVEL);
            return <line key={axis} className="pu-jr-radar-spoke" x1={CX} y1={CY} x2={end.x} y2={end.y} />;
          })}

          <polygon className="pu-jr-radar-target" points={polygon(points.map((p) => p.target))} />
          <polygon className="pu-jr-radar-actual" points={polygon(points.map((p) => p.actual))} fill={`url(#${uid}-fill)`} />

          {points.map((p, axis) => {
            const at = point(axis, axes, p.actual);
            const [, c2] = domainColors(p.domain.number);
            const current = p.domain.categoryId === currentDomainId && !p.met;
            return (
              <g key={p.domain.categoryId} className="pu-jr-radar-dot" style={{ '--i': axis } as CSSProperties}>
                {current && <circle className="pu-jr-radar-halo" cx={at.x} cy={at.y} r={5} style={{ stroke: c2 }} />}
                <circle cx={at.x} cy={at.y} r={p.actual > 0 ? 4.4 : 3} fill={p.actual > 0 ? c2 : '#94a3b8'} />
              </g>
            );
          })}

          {points.map((p, axis) => {
            const at = point(axis, axes, MAX_LEVEL + 14 / MAX_R * MAX_LEVEL);
            const cos = Math.cos(at.angle);
            const sin = Math.sin(at.angle);
            const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
            const lines = labelLines(domainShort(p.domain.number, p.domain.name));
            // Top label sits above its point, bottom label under it, side labels centred on it.
            const firstY = sin < -0.8 ? at.y - (lines.length - 1) * 11 : sin > 0.8 ? at.y + 8 : at.y + 3.5 - (lines.length - 1) * 5.5;
            // The tick sits between the label and the chart on the sides, after the text above and under it.
            const longest = Math.max(...lines.map((line) => line.length));
            const tickX = anchor === 'end' ? at.x + 7 : anchor === 'start' ? at.x - 7 : at.x + longest * 2.9 + 7;
            const tickY = firstY - 3.5;
            return (
              <g
                key={p.domain.categoryId}
                className={`pu-jr-radar-label${p.met ? ' is-met' : ''}${p.required ? '' : ' is-faded'}`}
                style={{ '--i': axis } as CSSProperties}
              >
                <title>
                  {`${p.domain.name} · Đã đạt ${levelName(p.actual)}${p.required ? ` · Cần ${levelName(p.target)}` : ' · Không bắt buộc'}`}
                </title>
                <text x={at.x} y={firstY} textAnchor={anchor}>
                  {lines.map((line, k) => (
                    <tspan key={line} x={at.x} dy={k === 0 ? 0 : 11}>{line}</tspan>
                  ))}
                </text>
                {p.met && (
                  <g className="pu-jr-radar-tick">
                    <circle cx={tickX} cy={tickY} r={5} />
                    <Check x={tickX - 3} y={tickY - 3} width={6} height={6} strokeWidth={4.5} />
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      )}

      {chart && (
        <div className="pu-jr-radar-key" aria-hidden="true">
          <span><i className="is-actual" />Đã đạt</span>
          <span><i className="is-target" />Chuẩn vị trí</span>
          <span className="pu-jr-radar-rings">Từ tâm ra: Cơ bản → Nâng cao</span>
        </div>
      )}

      <ul className="sr-only" aria-label={`Lĩnh vực đạt chuẩn ${metCount}/${lanes.length}`}>
        {lanes.map((lane) => {
          const label = `${lane.domain.name}: ${lane.met ? 'đã đạt chuẩn' : 'chưa đạt'}`;
          return <li key={lane.domain.categoryId} aria-label={label}>{label}</li>;
        })}
      </ul>
    </div>
  );
}
