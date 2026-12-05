import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import type { Role } from '@/lib/roles';
import type { NewsArticle, NewsDomain } from '@/services/digital-news.service';
import { changeOf, changeText, domainLink, domainMeta } from '../lib/news';
import { CoverageBar, OutLink, RegionLegend } from './bits';

interface Props {
  domains: NewsDomain[];
  byId: ReadonlyMap<string, NewsArticle>;
  topicLabel: ReadonlyMap<string, string>;
  days: number;
  /** False while the window before was not read: no change is shown. */
  compare: boolean;
  role: Role | undefined;
  onOpenDomain: (domain: number) => void;
}

/**
 * "Lăng kính 6 lĩnh vực": the news read through the 6 domains of Circular 02/2025 — how much, the change, Vietnam /
 * world, what it is mostly about, the article most sources told, and where it leads for the reader (course, path).
 */
export function DomainLens({ domains, byId, topicLabel, days, compare, role, onOpenDomain }: Props) {
  useUiLanguage();
  return (
    <section className="dn-section" aria-labelledby="dn-lens-title">
      <div className="dn-section__head">
        <h2 id="dn-lens-title">{translateUi('Lăng kính 6 lĩnh vực năng lực số')}</h2>
        <RegionLegend />
      </div>
      <ul className="dn-lens">
        {domains.map((domain) => {
          const meta = domainMeta(domain.number);
          if (!meta) return null;
          const Icon = meta.icon;
          const lead = domain.leadArticleId ? byId.get(domain.leadArticleId) : undefined;
          const change = changeOf(domain.count, domain.previous);
          const link = domainLink(role, domain.number);
          const topics = domain.topTopics.map((code) => topicLabel.get(code)).filter(Boolean) as string[];
          return (
            <li key={domain.number} className="dn-lens__tile" data-empty={domain.count === 0 || undefined}
              style={{ '--from': meta.from, '--to': meta.to } as CSSProperties}>
              <div className="dn-lens__top">
                <span className="dn-lens__icon" aria-hidden="true"><Icon size={18} strokeWidth={2.2} /></span>
                <span className="dn-lens__no">{translateUi(`Lĩnh vực ${domain.number}`)}</span>
              </div>
              <h3>{translateUi(domain.name)}</h3>
              {domain.count === 0 ? (
                <p className="dn-muted">{translateUi(`Chưa có tin trong ${days} ngày qua`)}</p>
              ) : (
                <>
                  <p className="dn-lens__count">
                    <b>{domain.count}</b> {translateUi('tin')}
                    {compare && <span className="dn-change" data-kind={change.kind}>{translateUi(changeText(change, days))}</span>}
                  </p>
                  <CoverageBar
                    size="hair"
                    domestic={domain.domestic}
                    international={domain.international}
                    label={translateUi(`${domain.domestic} tin trong nước, ${domain.international} tin quốc tế`)}
                  />
                  {topics.length > 0 && (
                    <p className="dn-lens__topics"><span>{translateUi('Nói nhiều về')}</span> {topics.join(' · ')}</p>
                  )}
                  {lead && (
                    <p className="dn-lens__lead">
                      <OutLink href={lead.url}>{lead.title}</OutLink>
                      <small>{lead.source.name}</small>
                    </p>
                  )}
                </>
              )}
              <div className="dn-lens__foot">
                {domain.count > 0 && (
                  <button type="button" className="dn-linkbtn" onClick={() => onOpenDomain(domain.number)}>
                    {translateUi(`Xem ${domain.count} tin`)}
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                )}
                {link && <Link to={link.to} className="dn-lens__course">{translateUi(link.label)}</Link>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
