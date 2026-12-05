import { forwardRef, useEffect, useState } from 'react';
import { Bookmark, BookmarkCheck, ChevronDown, FileText, Search, X } from 'lucide-react';
import { useDigitalNewsArticles } from '@/hooks/use-digital-news';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { cn, formatRelativeTime } from '@/lib/utils';
import type { NewsArticle, NewsKind } from '@/services/digital-news.service';
import { EMPTY_FILTER, KIND_LABELS, KIND_ORDER, NEWS_DOMAINS, safeUrl, type FeedFilter, type SavedNews } from '../lib/news';
import { DomainChip, OutLink, RegionTag } from './bits';

const PAGE_SIZE = 12;

interface Props {
  filter: FeedFilter;
  onChange: (filter: FeedFilter) => void;
  days: number;
  topicLabel: ReadonlyMap<string, string>;
  saved: SavedNews[];
  isSaved: (id: string) => boolean;
  onToggleSave: (article: NewsArticle) => void;
  onRemoveSaved: (id: string) => void;
}

/** "Dòng tin": every article of the window, one card per story, with filters the other sections can set. */
export const NewsFeed = forwardRef<HTMLElement, Props>(function NewsFeed(
  { filter, onChange, days, topicLabel, saved, isSaved, onToggleSave, onRemoveSaved },
  ref,
) {
  useUiLanguage();
  const [search, setSearch] = useState(filter.search);
  useEffect(() => setSearch(filter.search), [filter.search]);
  useEffect(() => {
    if (search === filter.search) return undefined;
    const timer = window.setTimeout(() => onChange({ ...filter, search: search.trim() }), 350);
    return () => window.clearTimeout(timer);
  }, [search, filter, onChange]);

  const query = useDigitalNewsArticles({
    pageSize: PAGE_SIZE,
    days,
    domain: filter.domain,
    topic: filter.topic,
    region: filter.region,
    kind: filter.kind,
    sourceId: filter.source?.id,
    storyId: filter.story?.id,
    policyOnly: filter.policyOnly,
    search: filter.search || undefined,
    collapse: !filter.story,
  }, !filter.saved);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const total = query.data?.pages[0]?.totalItems ?? 0;
  const narrowed = Boolean(filter.domain || filter.topic || filter.region || filter.kind || filter.source || filter.story || filter.policyOnly || filter.search);
  const set = (patch: Partial<FeedFilter>) => onChange({ ...filter, ...patch });

  return (
    <section className="dn-section dn-feed" ref={ref} aria-labelledby="dn-feed-title" tabIndex={-1}>
      <div className="dn-section__head">
        <h2 id="dn-feed-title">{translateUi('Dòng tin')}</h2>
        <button type="button" className={cn('dn-chip-toggle', filter.saved && 'is-on')} aria-pressed={filter.saved}
          onClick={() => set({ saved: !filter.saved })}>
          {filter.saved ? <BookmarkCheck size={15} aria-hidden="true" /> : <Bookmark size={15} aria-hidden="true" />}
          {translateUi(`Đọc sau (${saved.length})`)}
        </button>
      </div>

      {!filter.saved && (
        <>
          <div className="dn-filters" role="search">
            <label className="dn-search">
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">{translateUi('Tìm tin')}</span>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} maxLength={120}
                placeholder={translateUi('Lọc theo từ trong tiêu đề, tóm tắt, nguồn (có dấu hay không đều được)')} />
            </label>
            <label className="dn-select">
              <span className="sr-only">{translateUi('Lĩnh vực')}</span>
              <select value={filter.domain ?? ''} onChange={(event) => set({ domain: event.target.value ? Number(event.target.value) : undefined })}>
                <option value="">{translateUi('Mọi lĩnh vực')}</option>
                {NEWS_DOMAINS.map((domain) => <option key={domain.number} value={domain.number}>{`${domain.number}. ${translateUi(domain.short)}`}</option>)}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
            <div className="dn-seg" role="group" aria-label={translateUi('Nguồn')}>
              {([undefined, 'VN', 'INTL'] as const).map((region) => (
                <button key={region ?? 'ALL'} type="button" aria-pressed={filter.region === region} onClick={() => set({ region })}>
                  {translateUi(region === 'VN' ? 'Trong nước' : region === 'INTL' ? 'Quốc tế' : 'Tất cả')}
                </button>
              ))}
            </div>
            <label className="dn-select">
              <span className="sr-only">{translateUi('Loại nguồn')}</span>
              <select value={filter.kind ?? ''} onChange={(event) => set({ kind: (event.target.value || undefined) as NewsKind | undefined })}>
                <option value="">{translateUi('Mọi loại nguồn')}</option>
                {KIND_ORDER.map((kind) => <option key={kind} value={kind}>{translateUi(KIND_LABELS[kind])}</option>)}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
            <button type="button" className={cn('dn-chip-toggle', filter.policyOnly && 'is-on')} aria-pressed={filter.policyOnly}
              onClick={() => set({ policyOnly: !filter.policyOnly })}>
              <FileText size={15} aria-hidden="true" />{translateUi('Chỉ văn bản, chính sách')}
            </button>
          </div>

          {(filter.story || filter.topic || narrowed) && (
            <div className="dn-active">
              {filter.story && (
                <button type="button" className="dn-active__chip" onClick={() => set({ story: undefined })}>
                  {translateUi('Sự kiện')}: <b>{filter.story.title}</b><X size={13} aria-label={translateUi('Bỏ lọc')} />
                </button>
              )}
              {filter.source && (
                <button type="button" className="dn-active__chip" onClick={() => set({ source: undefined })}>
                  {translateUi('Nguồn')}: <b>{filter.source.name}</b><X size={13} aria-label={translateUi('Bỏ lọc')} />
                </button>
              )}
              {filter.topic && (
                <button type="button" className="dn-active__chip" onClick={() => set({ topic: undefined })}>
                  {translateUi('Chủ đề')}: <b>{topicLabel.get(filter.topic) ?? filter.topic}</b><X size={13} aria-label={translateUi('Bỏ lọc')} />
                </button>
              )}
              {narrowed && (
                <button type="button" className="dn-linkbtn" onClick={() => { setSearch(''); onChange({ ...EMPTY_FILTER }); }}>
                  {translateUi('Xóa bộ lọc')}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {filter.saved ? (
        <SavedList saved={saved} onRemove={onRemoveSaved} />
      ) : query.isLoading ? (
        <ul className="dn-grid" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => <li key={index} className="dn-news dn-news--skeleton" />)}
        </ul>
      ) : query.isError ? (
        <p className="dn-error" role="alert">
          {translateUi('Không tải được tin.')}{' '}
          <button type="button" className="dn-linkbtn" onClick={() => query.refetch()}>{translateUi('Thử lại')}</button>
        </p>
      ) : items.length === 0 ? (
        <p className="dn-empty">{translateUi(narrowed ? 'Không có tin nào khớp bộ lọc.' : `Chưa có tin trong ${days} ngày qua.`)}</p>
      ) : (
        <>
          <p className="dn-count" aria-live="polite">{translateUi(`${total} ${filter.story ? 'bài' : 'tin'} · đang xem ${items.length}`)}</p>
          <ul className={cn('dn-grid', query.isPlaceholderData && 'is-stale')}>
            {items.map((article) => (
              <li key={article.id}>
                <NewsCard article={article} topicLabel={topicLabel} saved={isSaved(article.id)} onToggleSave={onToggleSave} />
              </li>
            ))}
          </ul>
          {query.hasNextPage && (
            <div className="dn-more-row">
              <button type="button" className="dn-btn" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                {translateUi(query.isFetchingNextPage ? 'Đang tải…' : `Xem thêm tin (còn ${total - items.length})`)}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
});

function NewsCard({ article, topicLabel, saved, onToggleSave }: {
  article: NewsArticle;
  topicLabel: ReadonlyMap<string, string>;
  saved: boolean;
  onToggleSave: (article: NewsArticle) => void;
}) {
  const [open, setOpen] = useState(false);
  const [imageBroken, setImageBroken] = useState(false);
  const image = imageBroken ? undefined : safeUrl(article.imageUrl);
  const others = article.storySourceCount - 1;
  const topics = article.topics.map((code) => topicLabel.get(code)).filter(Boolean).slice(0, 2) as string[];

  return (
    <article className="dn-news" data-image={Boolean(image) || undefined}>
      {image && (
        <img className="dn-news__img" src={image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
          onError={() => setImageBroken(true)} />
      )}
      <div className="dn-news__body">
        <p className="dn-news__src">
          <RegionTag region={article.source.region} />
          <b>{article.source.name}</b>
          <span>{translateUi(KIND_LABELS[article.source.kind])}</span>
        </p>
        <h3 className="dn-news__title"><OutLink href={article.url}>{article.title}</OutLink></h3>
        {article.summary && <p className="dn-news__sum">{article.summary}</p>}
        <div className="dn-news__tags">
          {article.isPolicy && (
            <span className="dn-badge"><FileText size={12} aria-hidden="true" />
              {article.documentRefs[0] ?? translateUi('Văn bản, chính sách')}
            </span>
          )}
          {article.domains.map((domain) => <DomainChip key={domain} number={domain} iconOnly />)}
          {topics.length > 0 && <span className="dn-news__topics">{topics.join(' · ')}</span>}
        </div>
        <div className="dn-news__foot">
          <time dateTime={article.publishedAt}>{formatRelativeTime(article.publishedAt)}</time>
          {others > 0 && (
            <button type="button" className="dn-linkbtn" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              {translateUi(`+${others} nguồn cùng đưa tin`)}
              <ChevronDown size={13} aria-hidden="true" className={cn('dn-caret', open && 'is-open')} />
            </button>
          )}
          <button type="button" className={cn('dn-save', saved && 'is-on')} aria-pressed={saved} onClick={() => onToggleSave(article)}>
            {saved ? <BookmarkCheck size={15} aria-hidden="true" /> : <Bookmark size={15} aria-hidden="true" />}
            <span>{translateUi(saved ? 'Đã lưu' : 'Đọc sau')}</span>
          </button>
        </div>
        {open && article.alsoReportedBy.length > 0 && (
          <ul className="dn-news__also">
            {article.alsoReportedBy.map((item) => (
              <li key={item.articleId}>
                <OutLink href={item.url}>
                  <RegionTag region={item.region} />
                  <b>{item.sourceName}</b>
                  <span>{translateUi(KIND_LABELS[item.kind])}</span>
                  <time dateTime={item.publishedAt}>{formatRelativeTime(item.publishedAt)}</time>
                </OutLink>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

function SavedList({ saved, onRemove }: { saved: SavedNews[]; onRemove: (id: string) => void }) {
  if (saved.length === 0) {
    return <p className="dn-empty">{translateUi('Chưa lưu tin nào. Bấm “Đọc sau” trên một tin để giữ lại ở đây (chỉ trên trình duyệt này).')}</p>;
  }
  return (
    <ol className="dn-saved">
      {saved.map((item) => (
        <li key={item.id}>
          <OutLink href={item.url} className="dn-saved__title">{item.title}</OutLink>
          <span className="dn-saved__meta">
            <RegionTag region={item.region} />
            <span>{item.sourceName}</span>
            <time dateTime={item.publishedAt}>{formatRelativeTime(item.publishedAt)}</time>
          </span>
          <button type="button" className="dn-icon-btn" onClick={() => onRemove(item.id)} aria-label={translateUi(`Bỏ lưu: ${item.title}`)}>
            <X size={15} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ol>
  );
}
