import { ArrowRight, Landmark } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import type { NewsArticle } from '@/services/digital-news.service';
import { shortDate } from '../lib/news';
import { DomainChip, OutLink, RegionTag } from './bits';

/** Laws are rare: the list covers at least this many days, whatever the page's window (the server's rule). */
const POLICY_DAYS = 30;

/**
 * "Dòng chính sách": laws, resolutions, circulars, strategies and consultations on digital matters, in Vietnam and
 * abroad, newest first (one per story), with the document numbers the titles name. The list covers at least 30 days;
 * the button opens the window's own policy news (`total`), so both say their period.
 */
export function PolicyStream({ articles, total, days, onOpenAll }: {
  articles: NewsArticle[];
  total: number;
  days: number;
  onOpenAll: () => void;
}) {
  useUiLanguage();
  const span = Math.max(days, POLICY_DAYS);
  return (
    <section className="dn-card dn-policy" aria-labelledby="dn-policy-title">
      <div className="dn-card__head">
        <div>
          <h2 id="dn-policy-title"><Landmark size={16} aria-hidden="true" />{translateUi('Dòng chính sách')}</h2>
          <p className="dn-card__sub">
            {translateUi(`${span} ngày gần nhất`)}
          </p>
        </div>
        {total > 0 && (
          <button type="button" className="dn-linkbtn" onClick={onOpenAll}>
            {translateUi(span === days ? `Xem cả ${total} văn bản` : `Xem ${total} văn bản của ${days} ngày qua`)}
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        )}
      </div>
      {articles.length === 0 ? (
        <p className="dn-muted">{translateUi('Chưa có tin về văn bản, chính sách trong thời gian này.')}</p>
      ) : (
        <ol className="dn-policy__list">
          {articles.map((article) => (
            <li key={article.id} className="dn-policy__item">
              <time dateTime={article.publishedAt} className="dn-policy__date">{shortDate(article.publishedAt)}</time>
              <div className="dn-policy__body">
                <OutLink href={article.url} className="dn-policy__title">{article.title}</OutLink>
                <div className="dn-policy__meta">
                  <RegionTag region={article.source.region} />
                  <span>{article.source.name}</span>
                  {article.documentRefs.map((ref) => <code key={ref} className="dn-docref">{ref}</code>)}
                  {article.domains.map((domain) => <DomainChip key={domain} number={domain} iconOnly />)}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
