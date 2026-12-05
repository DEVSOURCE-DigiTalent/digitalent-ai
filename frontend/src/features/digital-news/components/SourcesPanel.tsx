import { AlertTriangle, CheckCircle2, Clock3, ExternalLink } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { formatRelativeTime } from '@/lib/utils';
import type { NewsRegion, NewsSource, NewsSourceHealth } from '@/services/digital-news.service';
import { HEALTH_LABELS, KIND_LABELS, REGION_LABELS } from '../lib/news';
import { OutLink } from './bits';

const HEALTH_ICON = { OK: CheckCircle2, FAILING: AlertTriangle, WAITING: Clock3 } as const;

/**
 * "Nguồn tin": where the bulletin reads — each source, its kind, whether it read well last time and how many articles of
 * the window come from it. Folded by default.
 */
export function SourcesPanel({ sources, days }: { sources: NewsSource[]; days: number }) {
  useUiLanguage();
  const ok = sources.filter((source) => source.health === 'OK').length;
  const groups: NewsRegion[] = ['VN', 'INTL'];

  return (
    <details id="dn-sources" className="dn-card dn-sources">
      <summary>
        <span className="dn-sources__title">{translateUi('Nguồn tin')}</span>
        <span className="dn-muted">{translateUi(`${sources.length} nguồn · ${ok} đang đọc tốt`)}</span>
      </summary>
      <div className="dn-sources__groups">
        {groups.map((region) => {
          const list = sources.filter((source) => source.region === region);
          if (list.length === 0) return null;
          return (
            <section key={region} aria-label={translateUi(REGION_LABELS[region])}>
              <h3>{translateUi(REGION_LABELS[region])} <span className="dn-muted">({list.length})</span></h3>
              <ul>
                {list.map((source) => <SourceRow key={source.id} source={source} days={days} />)}
              </ul>
            </section>
          );
        })}
      </div>
    </details>
  );
}

function SourceRow({ source, days }: { source: NewsSource; days: number }) {
  const health: NewsSourceHealth = source.health;
  const Icon = HEALTH_ICON[health];
  return (
    <li className="dn-source">
      <span className="dn-source__health" data-health={health}>
        <Icon size={14} aria-hidden="true" />
        <span>{translateUi(HEALTH_LABELS[health])}</span>
      </span>
      <span className="dn-source__name">
        <OutLink href={source.homeUrl}>
          {source.name}<ExternalLink size={12} aria-hidden="true" />
        </OutLink>
        <small>{source.publisher} · {translateUi(KIND_LABELS[source.kind])}</small>
      </span>
      <span className="dn-source__stats">
        <b>{source.articles}</b> {translateUi(`tin / ${days} ngày`)}
        <small>
          {source.latestArticleAt
            ? translateUi(`Tin mới nhất ${formatRelativeTime(source.latestArticleAt)}`)
            : translateUi('Chưa có tin phù hợp')}
        </small>
      </span>
    </li>
  );
}
