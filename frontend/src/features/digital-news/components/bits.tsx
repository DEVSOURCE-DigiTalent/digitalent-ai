import type { CSSProperties, ReactNode } from 'react';
import { translateUi } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { NewsRegion } from '@/services/digital-news.service';
import { domainMeta, REGION_LABELS, safeUrl } from '../lib/news';

/** Vietnam / world split as a thin bar (no text: the figures stand beside it). A part at zero draws nothing. */
export function CoverageBar({ domestic, international, size = 'thin', label }: {
  domestic: number;
  international: number;
  size?: 'thin' | 'hair';
  label: string;
}) {
  const total = domestic + international;
  return (
    <span className="dn-split" data-size={size} role="img" aria-label={label}>
      {total === 0 ? <i className="dn-split__empty" /> : (
        <>
          {domestic > 0 && <i data-region="VN" style={{ flexGrow: domestic }} />}
          {international > 0 && <i data-region="INTL" style={{ flexGrow: international }} />}
        </>
      )}
    </span>
  );
}

/** The two-region legend: a swatch beside each name, the text in text colours. */
export function RegionLegend({ domestic, international, className }: { domestic?: number; international?: number; className?: string }) {
  return (
    <ul className={cn('dn-legend', className)}>
      <li><i data-region="VN" aria-hidden="true" />{translateUi('Trong nước')}{domestic != null && <b>{domestic}</b>}</li>
      <li><i data-region="INTL" aria-hidden="true" />{translateUi('Quốc tế')}{international != null && <b>{international}</b>}</li>
    </ul>
  );
}

export function RegionTag({ region }: { region: NewsRegion }) {
  return <span className="dn-region" data-region={region}>{translateUi(REGION_LABELS[region])}</span>;
}

/** A domain as a small gradient icon chip with its short name (or the icon alone). */
export function DomainChip({ number, iconOnly = false }: { number: number; iconOnly?: boolean }) {
  const meta = domainMeta(number);
  if (!meta) return null;
  const Icon = meta.icon;
  const style = { '--from': meta.from, '--to': meta.to } as CSSProperties;
  return (
    <span className={cn('dn-domain', iconOnly && 'dn-domain--icon')} style={style} title={iconOnly ? translateUi(meta.short) : undefined}>
      <span className="dn-domain__icon" aria-hidden="true"><Icon size={12} strokeWidth={2.4} /></span>
      {iconOnly ? <span className="sr-only">{translateUi(meta.short)}</span> : translateUi(meta.short)}
    </span>
  );
}

/** A link to a source's site: new tab, no referrer, only http(s). */
export function OutLink({ href, className, children, label }: { href: string; className?: string; children: ReactNode; label?: string }) {
  const url = safeUrl(href);
  if (!url) return <span className={className}>{children}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={className} aria-label={label}>
      {children}
      {!label && <span className="sr-only"> {translateUi('(mở trang của nguồn trong thẻ mới)')}</span>}
    </a>
  );
}
