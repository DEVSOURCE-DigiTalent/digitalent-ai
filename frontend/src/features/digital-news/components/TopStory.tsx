import { useState } from 'react';
import { ArrowRight, Layers } from 'lucide-react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { formatRelativeTime } from '@/lib/utils';
import type { NewsArticle, NewsStory } from '@/services/digital-news.service';
import { coverageKinds, KIND_LABELS, safeUrl, shortDate, storyArticles } from '../lib/news';
import { CoverageBar, DomainChip, OutLink, RegionLegend, RegionTag } from './bits';

interface Props {
  stories: NewsStory[];
  byId: ReadonlyMap<string, NewsArticle>;
  /** Articles to fall back on when no story was told by two sources. */
  fallback: NewsArticle[];
  days: number;
  onOpenStory: (story: NewsStory) => void;
}

/**
 * "Tâm điểm": the story the most sources told (a story told in Vietnam and abroad, or by an official body, first), who
 * told it — Vietnam / world, and which kind of source — and the next stories several sources told.
 */
export function TopStory({ stories, byId, fallback, days, onOpenStory }: Props) {
  useUiLanguage();
  const [lead, ...others] = stories;
  if (!lead) return <LatestInstead articles={fallback} days={days} />;

  const coverage = storyArticles(lead, byId);
  const article = byId.get(lead.leadArticleId) ?? coverage[0];
  const kinds = coverageKinds(lead);
  const span = shortDate(lead.firstSeen) === shortDate(lead.lastSeen)
    ? shortDate(lead.lastSeen)
    : `${shortDate(lead.firstSeen)} – ${shortDate(lead.lastSeen)}`;

  return (
    <section id="dn-lead" className="dn-card dn-lead" aria-labelledby="dn-lead-title" tabIndex={-1}>
      <p className="dn-kicker">
        <span>{translateUi('Tâm điểm')}</span>
        <span aria-hidden="true">·</span>
        <span>{translateUi(`${lead.sourceCount} nguồn cùng đưa tin`)}</span>
      </p>
      <div className="dn-lead__body">
        <div className="dn-lead__text">
          <h2 id="dn-lead-title" className="dn-lead__title">
            {article ? <OutLink href={article.url}>{lead.title}</OutLink> : lead.title}
          </h2>
          {article?.summary && <p className="dn-lead__summary">{article.summary}</p>}
          <div className="dn-lead__meta">
            {lead.domains.map((domain) => <DomainChip key={domain} number={domain} />)}
            <span className="dn-muted">{span}</span>
          </div>
        </div>
        {article && <LeadImage article={article} />}
      </div>

      <div className="dn-coverage">
        <div className="dn-coverage__head">
          <h3>{translateUi('Ai đang đưa tin')}</h3>
          <RegionLegend domestic={lead.domesticSources} international={lead.internationalSources} />
        </div>
        <CoverageBar
          domestic={lead.domesticSources}
          international={lead.internationalSources}
          label={translateUi(`${lead.domesticSources} nguồn trong nước, ${lead.internationalSources} nguồn quốc tế`)}
        />
        <p className="dn-coverage__kinds">
          {kinds.map(({ kind, count }) => `${count} ${translateUi(KIND_LABELS[kind]).toLocaleLowerCase('vi')}`).join(' · ')}
        </p>
        <ul className="dn-coverage__list">
          {coverage.map((item) => (
            <li key={item.id}>
              <OutLink href={item.url} className="dn-coverage__item">
                <RegionTag region={item.source.region} />
                <b>{item.source.name}</b>
                <span className="dn-coverage__title">{item.title}</span>
                <time dateTime={item.publishedAt}>{formatRelativeTime(item.publishedAt)}</time>
              </OutLink>
            </li>
          ))}
        </ul>
      </div>

      {others.length > 0 && (
        <div className="dn-more">
          <h3>{translateUi('Sự kiện khác nhiều nguồn cùng đưa')}</h3>
          <ol>
            {others.map((story) => {
              const first = byId.get(story.leadArticleId);
              return (
                <li key={story.id}>
                  <span className="dn-more__title">
                    {first ? <OutLink href={first.url}>{story.title}</OutLink> : story.title}
                  </span>
                  <span className="dn-more__meta">
                    <CoverageBar
                      size="hair"
                      domestic={story.domesticSources}
                      international={story.internationalSources}
                      label={translateUi(`${story.domesticSources} nguồn trong nước, ${story.internationalSources} nguồn quốc tế`)}
                    />
                    <button type="button" className="dn-linkbtn" onClick={() => onOpenStory(story)}>
                      <Layers size={13} aria-hidden="true" />
                      {translateUi(`${story.sourceCount} nguồn`)}
                    </button>
                    <time dateTime={story.lastSeen}>{formatRelativeTime(story.lastSeen)}</time>
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <button type="button" className="dn-linkbtn dn-lead__all" onClick={() => onOpenStory(lead)}>
        {translateUi(`Đọc cả ${lead.articleIds.length} bài về sự kiện này`)}
        <ArrowRight size={14} aria-hidden="true" />
      </button>
    </section>
  );
}

function LeadImage({ article }: { article: NewsArticle }) {
  const [broken, setBroken] = useState(false);
  const src = safeUrl(article.imageUrl);
  if (!src || broken) return null;
  return (
    <img className="dn-lead__img" src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
      onError={() => setBroken(true)} />
  );
}

/** No story was told by two sources in the window: the newest notable articles instead. */
function LatestInstead({ articles, days }: { articles: NewsArticle[]; days: number }) {
  const list = articles.slice(0, 5);
  return (
    <section id="dn-lead" className="dn-card dn-lead" aria-labelledby="dn-lead-title" tabIndex={-1}>
      <p className="dn-kicker"><span>{translateUi('Tin nổi bật')}</span></p>
      <h2 id="dn-lead-title" className="sr-only">{translateUi('Tin nổi bật')}</h2>
      <p className="dn-muted">
        {translateUi(`Chưa có sự kiện nào được từ hai nguồn trở lên cùng đưa trong ${days} ngày qua.`)}
      </p>
      {list.length > 0 && (
        <ol className="dn-latest">
          {list.map((article) => (
            <li key={article.id}>
              <OutLink href={article.url} className="dn-latest__link">{article.title}</OutLink>
              <span className="dn-more__meta">
                <RegionTag region={article.source.region} />
                <span>{article.source.name}</span>
                <time dateTime={article.publishedAt}>{formatRelativeTime(article.publishedAt)}</time>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
