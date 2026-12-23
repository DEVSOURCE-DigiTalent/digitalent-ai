import { useId, type CSSProperties } from 'react';
import { domainColors, domainShort } from '@/features/pulse-employee/components/domain-identity';
import { translateUi } from '@/lib/i18n';
import { levelName } from './course-tree';
import { slotCode } from '../lib/payment-history';

const CENTER = 226;
const INNER = 96;
const RING = 32;
const RING_WIDTH = 28;
const GAP = 3;
const DOMAINS = [1, 2, 3, 4, 5, 6];
const LEVELS = [1, 2, 3];
const HALF = Math.PI / 6;

const point = (r: number, angle: number) => `${(CENTER + r * Math.cos(angle)).toFixed(1)} ${(CENTER + r * Math.sin(angle)).toFixed(1)}`;
const middle = (domain: number) => -Math.PI / 2 + ((domain - 1) * Math.PI) / 3;

function sector(r0: number, r1: number, a0: number, a1: number) {
  return `M${point(r1, a0)}A${r1} ${r1} 0 0 1 ${point(r1, a1)}L${point(r0, a1)}A${r0} ${r0} 0 0 0 ${point(r0, a0)}Z`;
}

/** The arc a domain name follows; reversed in the lower half so the name is never upside down. */
function nameArc(domain: number) {
  const mid = middle(domain);
  return Math.sin(mid) > 0.1
    ? `M${point(215, mid + HALF)}A215 215 0 0 0 ${point(215, mid - HALF)}`
    : `M${point(204, mid - HALF)}A204 204 0 0 1 ${point(204, mid + HALF)}`;
}

/**
 * The course wheel of "Khóa học", coloured by what was paid: gradient = paid here, pale = already owned (Basic, or bought
 * before payOS), dashed = not bought. `lit` = the courses of the receipt or month pointed at; the others step back.
 */
export function PaymentWheel({ paidCodes, ownedCodes, lit }: { paidCodes: string[]; ownedCodes: ReadonlySet<string>; lit: string[] | null }) {
  const id = useId();
  const nameOf = (domain: number, level: number) => `${translateUi(domainShort(domain, ''))} · ${translateUi(levelName(level))}`;
  const paidNames = DOMAINS.flatMap((d) => LEVELS.filter((l) => paidCodes.includes(slotCode(d, l))).map((l) => nameOf(d, l)));
  return (
    <svg
      className="pay-wheel__svg"
      viewBox="0 0 452 452"
      role="img"
      data-focus={lit ? true : undefined}
      aria-label={paidNames.length > 0 ? `${translateUi('Khóa học đã thanh toán')}: ${paidNames.join(', ')}` : translateUi('Chưa thanh toán khóa học nào')}
    >
      <defs>
        {DOMAINS.map((domain) => {
          const [from, to] = domainColors(domain);
          return (
            <linearGradient key={domain} id={`${id}-g${domain}`} x1="0" y1="0" x2="1" y2="1">
              <stop stopColor={from} /><stop offset="1" stopColor={to} />
            </linearGradient>
          );
        })}
        {DOMAINS.map((domain) => <path key={domain} id={`${id}-n${domain}`} d={nameArc(domain)} />)}
      </defs>
      {DOMAINS.map((domain) => (
        <g key={domain}>
          {LEVELS.map((level) => {
            const code = slotCode(domain, level);
            const r0 = INNER + (level - 1) * RING;
            const r1 = r0 + RING_WIDTH;
            const pad = GAP / ((r0 + r1) / 2);
            const order = paidCodes.indexOf(code);
            const paid = order >= 0;
            const state = paid ? 'paid' : level === 1 || ownedCodes.has(code) ? 'owned' : 'none';
            return (
              <path
                key={code}
                className="pay-seg"
                data-code={code}
                data-state={state}
                data-on={lit?.includes(code) || undefined}
                d={sector(r0, r1, middle(domain) - HALF + pad, middle(domain) + HALF - pad)}
                fill={paid ? `url(#${id}-g${domain})` : undefined}
                style={{ '--a': domainColors(domain)[0], '--b': domainColors(domain)[1], '--order': order } as CSSProperties}
              >
                <title>{nameOf(domain, level)}</title>
              </path>
            );
          })}
          <text className="pay-wheel__name" aria-hidden="true" data-on={lit?.some((code) => code.startsWith(`M${domain}-`)) || undefined}>
            <textPath href={`#${id}-n${domain}`} startOffset="50%" textAnchor="middle">{translateUi(domainShort(domain, ''))}</textPath>
          </text>
        </g>
      ))}
    </svg>
  );
}
