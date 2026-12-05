import { useId, useMemo, type CSSProperties } from 'react';
import { Building2 } from 'lucide-react';
import { translateUi } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useWidth } from '../hooks/use-width';
import {
  arcCell,
  domainMid,
  HORIZON_LABELS,
  HORIZON_SHORT,
  HORIZONS,
  HUB,
  IMPACT_LABELS,
  mapSummary,
  placeMarks,
  RING_BOUNDS,
  type MapMark,
} from '../lib/ai-map';
import { NEWS_DOMAINS } from '../lib/news';

interface Props {
  marks: MapMark[];
  /** The mark whose story is open beside the map, and the one under the pointer (or focused in the list). */
  selected: string | null;
  hovered: string | null;
  onHover: (key: string | null) => void;
  onSelect: (key: string) => void;
}

/** Room around the disc for the domain names, laid along the rim. */
const LABEL = 24;
/** How far the names sit outside the rim. */
const NAME_GAP = 9;

/**
 * "Bản đồ xu hướng": the company at the centre, the 6 domains as slices (where the course wheel has them) and three rings
 * outwards — act now, prepare, watch. A trend is a filled mark sized by its impact, an early signal a hollow one on the
 * watch ring. The marks answer the pointer; the list beside the map is the keyboard and screen-reader way to them.
 */
export function AiTrendMap({ marks, selected, hovered, onHover, onSelect }: Props) {
  const [ref, width] = useWidth(520, 280);
  const id = useId().replace(/:/g, '');
  const radius = Math.max(110, Math.min(210, width / 2 - LABEL));
  const scale = Math.max(0.8, Math.min(1.1, radius / 180));
  const height = Math.round(2 * (radius + LABEL));
  const cx = width / 2;
  const cy = radius + LABEL;
  const placed = useMemo(() => placeMarks(marks, radius, scale), [marks, radius, scale]);
  const perDomain = useMemo(() => {
    const counts = new Map<number, number>();
    for (const mark of marks) counts.set(mark.domain, (counts.get(mark.domain) ?? 0) + 1);
    return counts;
  }, [marks]);
  const tip = placed.find((item) => item.mark.key === hovered);
  // Only the pointer (or the list row in focus) dims the others: the open one keeps its ring and the map stays readable.
  const lit = hovered;

  return (
    <div className="dn-map" ref={ref}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={translateUi(mapSummary(marks))}>
        <defs>
          {NEWS_DOMAINS.map((domain) => (
            <linearGradient key={domain.number} id={`${id}-g${domain.number}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={domain.from} />
              <stop offset="1" stopColor={domain.to} />
            </linearGradient>
          ))}
        </defs>
        <g transform={`translate(${cx},${cy})`}>
          {/* The rings, painted from the outside in: each one keeps its own shade. */}
          {[...HORIZONS].reverse().map((ring) => (
            <circle key={ring} r={RING_BOUNDS[ring][1] * radius} className="dn-map__ring" data-horizon={ring} />
          ))}
          {/* A slice where the AI put something is tinted with its domain. */}
          {NEWS_DOMAINS.map((domain) => perDomain.has(domain.number) && (
            <path key={domain.number} d={arcCell(HUB * radius, radius, domainMid(domain.number) - 30, domainMid(domain.number) + 30)}
              className="dn-map__slice" style={{ '--to': domain.to } as CSSProperties} />
          ))}
          {NEWS_DOMAINS.map((domain) => {
            const angle = ((domainMid(domain.number) - 30) * Math.PI) / 180;
            return (
              <line key={domain.number} className="dn-map__divider"
                x1={HUB * radius * Math.cos(angle)} y1={HUB * radius * Math.sin(angle)}
                x2={radius * Math.cos(angle)} y2={radius * Math.sin(angle)} />
            );
          })}
          {/* The rim in each domain's colours, as on the course wheel. */}
          {NEWS_DOMAINS.map((domain) => (
            <path key={domain.number} d={arcCell(radius - 4, radius, domainMid(domain.number) - 29.4, domainMid(domain.number) + 29.4)}
              fill={`url(#${id}-g${domain.number})`} className="dn-map__rim" data-empty={!perDomain.has(domain.number) || undefined} />
          ))}
          {/* The ring names on the level dividers (marks keep away from dividers): "Chuẩn bị" on the left one, so no two
              names sit end to end on a ring narrower than they are. */}
          {radius >= 140 && HORIZONS.map((ring) => (
            <text key={ring} className="dn-map__ringname" y={0} textAnchor="middle" dominantBaseline="central"
              x={(ring === 'NEXT' ? -1 : 1) * ((RING_BOUNDS[ring][0] + RING_BOUNDS[ring][1]) / 2) * radius}>
              {translateUi(HORIZON_SHORT[ring])}
            </text>
          ))}
          <circle r={HUB * radius} className="dn-map__hub" />
          <Building2 x={-9} y={-9} size={18} className="dn-map__hub-icon" aria-hidden="true" />

          {NEWS_DOMAINS.map((domain) => (
            <DomainName key={domain.number} id={`${id}-n${domain.number}`} domain={domain} radius={radius}
              size={radius < 160 ? 10.5 : 12} count={perDomain.get(domain.number) ?? 0} />
          ))}

          {placed.map(({ mark, x, y, r }, index) => {
            const meta = NEWS_DOMAINS[mark.domain - 1];
            const state = lit === mark.key ? 'lit' : lit ? 'dim' : undefined;
            return (
              <g key={mark.key} className={cn('dn-map__mark', selected === mark.key && 'is-selected')} data-kind={mark.kind}
                data-state={state} transform={`translate(${x},${y})`}
                style={{ '--to': meta.to } as CSSProperties}
                onMouseEnter={() => onHover(mark.key)} onMouseLeave={() => onHover(null)} onClick={() => onSelect(mark.key)}>
                {/* The translate stays on the outer group; the entrance scales this one about the mark's centre. */}
                <g className="dn-map__pop" style={{ animationDelay: `${120 + index * 70}ms` }}>
                  <circle r={Math.max(r + 3, 13)} className="dn-map__hit" />
                  <circle r={r + 4.5} className="dn-map__halo" />
                  <circle r={r} className="dn-map__dot" />
                  <text className="dn-map__no" textAnchor="middle" dominantBaseline="central"
                    style={{ fontSize: `${(mark.kind === 'signal' ? 9.5 : 10.5 + mark.impact * 0.8) * scale}px` }}>
                    {mark.label}
                  </text>
                </g>
              </g>
            );
          })}
        </g>
      </svg>

      {tip && (
        <p className="dn-map__tip" aria-hidden="true"
          style={{ left: Math.min(width - 110, Math.max(110, cx + tip.x)), top: cy + tip.y - tip.r - 10 }}>
          <b>{tip.mark.kind === 'signal' ? tip.mark.label : `${tip.mark.label}.`} {tip.mark.title}</b>
          <span>
            {translateUi(NEWS_DOMAINS[tip.mark.domain - 1].short)}
            {' · '}
            {translateUi(tip.mark.kind === 'signal' ? 'Tín hiệu sớm' : HORIZON_LABELS[tip.mark.horizon])}
            {tip.mark.kind === 'trend' && <>{' · '}{translateUi(IMPACT_LABELS[tip.mark.impact])}</>}
          </span>
        </p>
      )}
    </div>
  );
}

/**
 * A domain's name and how many marks it holds, laid along the rim outside its slice (as on the course wheel): the names
 * of the lower half run the other way so they stay upright.
 */
function DomainName({ id, domain, radius, size, count }: {
  id: string;
  domain: (typeof NEWS_DOMAINS)[number];
  radius: number;
  /** Smaller on a small map, so the longest names of two neighbouring slices never meet. */
  size: number;
  count: number;
}) {
  const mid = domainMid(domain.number);
  const lower = Math.sin((mid * Math.PI) / 180) > 0.01;
  // Upper half: the baseline on the arc, letters outwards. Lower half: the path runs back, letters point inwards, so
  // the baseline moves out by a letter's height to keep the name off the rim.
  const r = radius + NAME_GAP + (lower ? size * 0.78 : 0);
  const point = (deg: number) => `${(r * Math.cos((deg * Math.PI) / 180)).toFixed(2)},${(r * Math.sin((deg * Math.PI) / 180)).toFixed(2)}`;
  // Longer than the slice: a textPath drops the letters past its end, and the name is centred on the slice anyway.
  const [from, to] = lower ? [mid + 44, mid - 44] : [mid - 44, mid + 44];
  return (
    <g className="dn-map__domain" data-empty={count === 0 || undefined}>
      <path id={id} d={`M${point(from)} A${r.toFixed(2)},${r.toFixed(2)} 0 0 ${lower ? 0 : 1} ${point(to)}`} fill="none" />
      <text className="dn-map__dname" style={{ fontSize: size }}>
        <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">
          {translateUi(domain.short)}
          {count > 0 && <tspan className="dn-map__dcount">{` · ${count}`}</tspan>}
        </textPath>
      </text>
    </g>
  );
}
