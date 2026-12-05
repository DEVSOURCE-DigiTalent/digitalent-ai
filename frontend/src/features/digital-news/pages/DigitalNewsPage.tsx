import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { RefreshCw } from 'lucide-react';
import { PageContainer } from '@/components/shared/PageContainer';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useDigitalNewsOverview, useRefreshDigitalNews } from '@/hooks/use-digital-news';
import { PERMISSIONS, usePermission } from '@/hooks/use-permission';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { primaryRole } from '@/lib/roles';
import { apiErrorMessage, cn } from '@/lib/utils';
import type { DigitalNewsOverview, NewsArticle, NewsStory } from '@/services/digital-news.service';
import { AiTrendBrief } from '../components/AiTrendBrief';
import { DomainLens } from '../components/DomainLens';
import { NewsFeed } from '../components/NewsFeed';
import { AiMark, NewsOmnibox } from '../components/NewsOmnibox';
import { PolicyStream } from '../components/PolicyStream';
import { RhythmChart } from '../components/RhythmChart';
import { SourcesPanel } from '../components/SourcesPanel';
import { RisingTopics, TopicMirror } from '../components/TopicAnalysis';
import { TopStory } from '../components/TopStory';
import { useSavedNews } from '../hooks/use-saved-news';
import { clockTime, comparisonFrom, EMPTY_FILTER, editionDate, shortDate, type FeedFilter } from '../lib/news';
import '../digital-news.css';

const WINDOWS = [7, 30] as const;

/** At most this many policies beside the topic mirror; the rest are one click away in the news list. */
const POLICIES_SHOWN = 6;

/**
 * SHR-06 / EM-16 "Bản tin năng lực số & AI": official news on digital competency and AI from Vietnam and abroad, read
 * through the 6 domains of Circular 02/2025 — the story most sources tell, the rhythm of the field, the trends as the AI
 * reads them, each domain, what the world talks about before Vietnam, the policies, then every article. The search box
 * of the masthead and every section can narrow the news list; the search box can also ask the AI about its words.
 */
export function DigitalNewsPage() {
  useUiLanguage();
  const user = useCurrentUser((s) => s.user);
  const role = primaryRole(user);
  const { can } = usePermission();
  const [params, setParams] = useSearchParams();
  const days = params.get('days') === '30' ? 30 : 7;
  const overview = useDigitalNewsOverview(days);
  const refresh = useRefreshDigitalNews();
  const [filter, setFilter] = useState<FeedFilter>(EMPTY_FILTER);
  const feedRef = useRef<HTMLElement>(null);
  const aiRef = useRef<HTMLElement>(null);
  /** The words the AI panel reads about (null = the whole bulletin). */
  const [aiFocus, setAiFocus] = useState<string | null>(null);
  const { saved, toggle, remove, isSaved } = useSavedNews(user?.id);
  const data = overview.data;

  const compareFrom = data ? comparisonFrom(data) : null;
  const byId = useMemo(() => new Map((data?.articles ?? []).map((article) => [article.id, article])), [data]);
  const topicLabel = useMemo(() => new Map((data?.topics ?? []).map((topic) => [topic.code, topic.label])), [data]);

  const setDays = (value: number) => {
    const next = new URLSearchParams(params);
    if (value === 7) next.delete('days'); else next.set('days', String(value));
    setParams(next, { replace: true });
  };

  /** A section narrows the news list, then the page moves to it. */
  const openFeed = useCallback((patch: Partial<FeedFilter>) => {
    setFilter({ ...EMPTY_FILTER, ...patch });
    requestAnimationFrame(() => moveTo(feedRef.current));
  }, []);

  /** The AI panel reads the articles about these words (null = the whole bulletin), then the page moves to it. */
  const askAi = useCallback((query: string | null) => {
    setAiFocus(query?.trim() || null);
    requestAnimationFrame(() => moveTo(aiRef.current));
  }, []);

  const onRefresh = () => {
    refresh.mutate(undefined, {
      onSuccess: (result) => {
        if (result.refreshed) {
          const failed = result.failed > 0 ? translateUi(`, ${result.failed} nguồn chưa đọc được`) : '';
          toast.success(translateUi(`Đã đọc ${result.succeeded}/${result.sources} nguồn: ${result.newArticles} tin mới`) + failed);
        } else if (result.reason === 'COOLDOWN' && result.nextAllowedAt) {
          toast.info(translateUi(`Vừa cập nhật xong. Có thể cập nhật lại lúc ${clockTime(result.nextAllowedAt)}.`));
        } else if (result.reason === 'RUNNING') {
          toast.info(translateUi('Hệ thống đang đọc các nguồn, tin mới sẽ hiện sau ít phút.'));
        } else {
          toast.info(translateUi('Chế độ demo không đọc được nguồn tin thật.'));
        }
      },
      onError: (error) => toast.error(apiErrorMessage(error, translateUi('Không cập nhật được bản tin.'))),
    });
  };

  return (
    <PageContainer width="wide" className="dn-scope dn-page">
      <Masthead
        data={data}
        days={days}
        onDays={setDays}
        canRefresh={can(PERMISSIONS.DIGITAL_NEWS_REFRESH)}
        refreshing={refresh.isPending}
        onRefresh={onRefresh}
        finder={data && data.totals.articles > 0 && (
          <div className="dn-find">
            <NewsOmnibox
              days={days}
              topics={data.topics}
              userId={user?.id}
              onSearch={(search) => openFeed({ search })}
              onTopic={(topic) => openFeed({ topic })}
              onDomain={(domain) => openFeed({ domain })}
              onSource={(source) => openFeed({ source })}
              onRegion={(region) => openFeed({ region })}
              onPolicyOnly={() => openFeed({ policyOnly: true })}
              onAskAi={askAi}
            />
            <button type="button" className="dn-find__ai" onClick={() => askAi(null)}>
              <AiMark />
              <span>{translateUi('AI phân tích xu hướng')}</span>
            </button>
          </div>
        )}
      />

      {overview.isLoading ? (
        <div className="dn-loading" aria-busy="true" aria-label={translateUi('Đang tải bản tin')}>
          <div className="dn-skeleton dn-skeleton--lead" />
          <div className="dn-skeleton" />
          <div className="dn-skeleton dn-skeleton--wide" />
        </div>
      ) : overview.isError || !data ? (
        <div className="dn-card dn-error" role="alert">
          <p>{translateUi('Không tải được bản tin.')}</p>
          <button type="button" className="dn-btn" onClick={() => overview.refetch()}>{translateUi('Thử lại')}</button>
        </div>
      ) : data.totals.articles === 0 ? (
        <>
          <EmptyBulletin data={data} />
          {data.sources.length > 0 && <SourcesPanel sources={data.sources} days={days} />}
        </>
      ) : (
        <div className={cn('dn-body', overview.isPlaceholderData && 'is-stale')}>
          <div className="dn-bento">
            <TopStory
              stories={data.stories}
              byId={byId}
              fallback={data.articles}
              days={days}
              onOpenStory={(story: NewsStory) => openFeed({ story: { id: story.id, title: story.title } })}
            />
            <div className="dn-stack">
              <RhythmChart daily={data.daily} totals={data.totals} />
              <RisingTopics topics={data.topics} days={days} compareFrom={compareFrom}
                onOpenTopic={(topic) => openFeed({ topic })} />
            </div>
          </div>

          <AiTrendBrief
            ref={aiRef}
            days={days}
            focus={aiFocus}
            onClearFocus={() => setAiFocus(null)}
            role={role}
            onOpenTopic={(topic) => openFeed({ topic })}
          />

          <DomainLens
            domains={data.domains}
            byId={byId}
            topicLabel={topicLabel}
            days={days}
            compare={!compareFrom}
            role={role}
            onOpenDomain={(domain) => openFeed({ domain })}
          />

          <div className="dn-duo">
            <TopicMirror topics={data.topics} onOpenTopic={(topic) => openFeed({ topic })} />
            <PolicyStream
              articles={data.policyArticleIds
                .map((id) => byId.get(id))
                .filter((a): a is NewsArticle => Boolean(a))
                .slice(0, POLICIES_SHOWN)}
              total={data.totals.policies}
              days={days}
              onOpenAll={() => openFeed({ policyOnly: true })}
            />
          </div>

          <NewsFeed
            ref={feedRef}
            filter={filter}
            onChange={setFilter}
            days={days}
            topicLabel={topicLabel}
            saved={saved}
            isSaved={isSaved}
            onToggleSave={toggle}
            onRemoveSaved={remove}
          />

          <SourcesPanel sources={data.sources} days={days} />
        </div>
      )}
    </PageContainer>
  );
}

function every(minutes: number) {
  return minutes % 60 === 0 ? `mỗi ${minutes / 60} giờ` : `mỗi ${minutes} phút`;
}

/** Scroll to a section (no animation when the reader asked for less motion) and give it the focus. */
function moveTo(target: HTMLElement | null) {
  if (!target) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  target.focus({ preventScroll: true });
}

/**
 * The front page head, kept short so the lead story shows on the first screen: a thin edition bar (date, where the news
 * comes from, how fresh it is), then the title with the window switch, then the search box. No figures: each of them
 * (articles, shared stories, policies, sources) is already told by the section below that shows it.
 */
function Masthead({ data, days, onDays, canRefresh, refreshing, onRefresh, finder }: {
  data?: DigitalNewsOverview;
  days: number;
  onDays: (days: number) => void;
  canRefresh: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  /** The search box and the AI button, under the title. */
  finder?: ReactNode;
}) {
  const totals = data?.totals;
  const refreshEvery = every(data?.refreshMinutes ?? 120);
  const last = data?.lastRefreshAt;
  const lastText = last
    ? (shortDate(last) === shortDate(new Date().toISOString()) ? clockTime(last) : `${clockTime(last)} ${shortDate(last)}`)
    : null;

  return (
    <header className="dn-mast">
      <div className="dn-mast__bar">
        <p className="dn-mast__edition">
          <span>{editionDate(new Date())}</span>
          {totals && totals.activeSources > 0 && (
            <span className="dn-mast__sources">
              {translateUi(`${totals.domesticSources} nguồn trong nước · ${totals.internationalSources} nguồn quốc tế`)}
            </span>
          )}
        </p>
        <div className="dn-mast__tools">
          <p className="dn-mast__fresh">
            <span className="dn-pulse" aria-hidden="true" />
            {lastText ? (
              <span>
                {translateUi(`Cập nhật ${lastText}`)}
                <span className="dn-mast__every">{translateUi(` · tự động ${refreshEvery}`)}</span>
              </span>
            ) : <span>{translateUi(`Tự động cập nhật ${refreshEvery}`)}</span>}
          </p>
          {canRefresh && (
            <button type="button" className="dn-btn dn-btn--sm" onClick={onRefresh} disabled={refreshing}>
              <RefreshCw size={14} aria-hidden="true" className={cn(refreshing && 'dn-spin')} />
              {translateUi(refreshing ? 'Đang đọc các nguồn…' : 'Cập nhật ngay')}
            </button>
          )}
        </div>
      </div>

      <div className="dn-mast__plate">
        <div className="dn-mast__head">
          <h1 className="dn-mast__title">{translateUi('Bản tin năng lực số & AI')}</h1>
          <div className="dn-seg" role="group" aria-label={translateUi('Khoảng thời gian')}>
            {WINDOWS.map((window) => (
              <button key={window} type="button" aria-pressed={days === window} onClick={() => onDays(window)}>
                {translateUi(`${window} ngày`)}
              </button>
            ))}
          </div>
        </div>
        {finder}
      </div>
    </header>
  );
}

function EmptyBulletin({ data }: { data: DigitalNewsOverview }) {
  const waiting = data.sources.length > 0 && data.sources.every((source) => source.health === 'WAITING');
  return (
    <div className="dn-card dn-empty-state">
      <strong>
        {translateUi(data.sources.length === 0
          ? 'Chưa kết nối được nguồn tin'
          : waiting ? 'Đang đọc các nguồn lần đầu' : `Chưa có tin trong ${data.days} ngày qua`)}
      </strong>
      <p>
        {translateUi(data.sources.length === 0
          ? 'Bản tin do máy chủ DigiTalent đọc từ các nguồn chính thống; ở chế độ demo (không có máy chủ) trang chưa có tin.'
          : waiting
            ? 'Máy chủ đọc các nguồn ít phút sau khi khởi động; tin sẽ hiện ở đây.'
            : 'Thử chọn 30 ngày, hoặc quay lại sau lần cập nhật tới.')}
      </p>
    </div>
  );
}
