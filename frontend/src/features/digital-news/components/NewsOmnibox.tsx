import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { ArrowUpRight, FileText, Flag, Globe2, History, Loader2, Newspaper, Search, Sparkles, X } from 'lucide-react';
import { useDigitalNewsSearch } from '@/hooks/use-digital-news';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import { cn, formatRelativeTime } from '@/lib/utils';
import type { NewsDay, NewsRegion, NewsSearchResult, NewsTopic } from '@/services/digital-news.service';
import { dayName, domainMeta, KIND_LABELS, REGION_LABELS, safeUrl } from '../lib/news';
import { highlightParts, loadRecent, pushRecent, recentKey } from '../lib/search';
import { CoverageBar } from './bits';

/** Fewer stories than this and the AI is not offered (the server would answer "not enough news"). */
const AI_MIN_STORIES = 5;

interface Props {
  days: number;
  /** The window's topics, for the suggestions before anything is typed. */
  topics: NewsTopic[];
  userId?: string;
  onSearch: (query: string) => void;
  onTopic: (code: string) => void;
  onDomain: (domain: number) => void;
  onSource: (source: { id: string; name: string }) => void;
  onRegion: (region: NewsRegion) => void;
  onPolicyOnly: () => void;
  /** null = the whole bulletin. */
  onAskAi: (query: string | null) => void;
}

interface Option {
  id: string;
  group: GroupKey;
  icon: ReactNode;
  label: ReactNode;
  hint?: ReactNode;
  meta?: ReactNode;
  tone?: 'go' | 'ai';
  run: () => void;
}

type GroupKey = 'go' | 'topics' | 'domains' | 'documents' | 'sources' | 'articles' | 'recent' | 'trending' | 'shortcuts';

const GROUP_LABELS: Record<GroupKey, string | null> = {
  go: null,
  topics: 'Chủ đề',
  domains: 'Lĩnh vực năng lực số',
  documents: 'Văn bản, chính sách',
  sources: 'Nguồn tin',
  articles: 'Tin khớp nhất',
  recent: 'Tìm gần đây',
  trending: 'Đang được nói nhiều',
  shortcuts: 'Lối tắt',
};

/**
 * The search box of the bulletin, in the masthead. As one types it says how much the window holds about the words
 * (articles, stories, policies, Vietnam / world, day by day, what they are mostly about), then offers where to go: the
 * whole list, the AI's reading of those articles, the topics, domains, documents and sources the words name, and the
 * best articles. Before typing: recent searches, the topics talked about most, and shortcuts. "/" focuses it; arrows,
 * Enter and Esc work as in a combobox.
 */
export function NewsOmnibox({ days, topics, userId, onSearch, onTopic, onDomain, onSource, onRegion, onPolicyOnly, onAskAi }: Props) {
  useUiLanguage();
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState<string[]>(() => loadRecent(userId));
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const optionId = (index: number) => `${baseId}-opt-${index}`;

  const typed = text.trim();
  const searching = typed.length >= 2;
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(typed), 220);
    return () => window.clearTimeout(timer);
  }, [typed]);
  useEffect(() => setRecent(loadRecent(userId)), [userId]);

  const search = useDigitalNewsSearch(debounced, days);
  const result = searching && debounced.length >= 2 ? search.data : undefined;
  const pending = searching && (debounced !== typed || search.isFetching);

  const saveRecent = useCallback((query: string) => {
    setRecent((current) => {
      const next = pushRecent(current, query);
      try {
        localStorage.setItem(recentKey(userId), JSON.stringify(next));
      } catch {
        // A full or blocked storage keeps the list for this visit only.
      }
      return next;
    });
  }, [userId]);

  const clearRecent = () => {
    setRecent([]);
    try {
      localStorage.removeItem(recentKey(userId));
    } catch {
      // ignore
    }
    inputRef.current?.focus();
  };

  const close = useCallback(() => {
    setOpen(false);
    setActive(-1);
  }, []);

  /** Runs a choice and closes the box; a choice that applies the words keeps them in the recent searches. */
  const choose = useCallback((action: () => void, remember?: string) => {
    if (remember) saveRecent(remember);
    close();
    action();
  }, [close, saveRecent]);

  const options = useMemo<Option[]>(() => {
    const list: Option[] = [];
    if (!searching) {
      recent.forEach((query, index) => list.push({
        id: `recent-${index}`,
        group: 'recent',
        icon: <History size={15} aria-hidden="true" />,
        label: query,
        run: () => {
          setText(query);
          setActive(-1);
          inputRef.current?.focus();
        },
      }));
      [...topics]
        .filter((topic) => topic.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 5)
        .forEach((topic) => list.push({
          id: `trending-${topic.code}`,
          group: 'trending',
          icon: <DomainIcon domain={topic.domain} />,
          label: topic.label,
          meta: translateUi(`${topic.count} tin`),
          run: () => choose(() => onTopic(topic.code)),
        }));
      list.push(
        {
          id: 'shortcut-ai',
          group: 'shortcuts',
          icon: <AiMark />,
          label: translateUi(`AI phân tích xu hướng ${days} ngày qua`),
          tone: 'ai',
          run: () => choose(() => onAskAi(null)),
        },
        {
          id: 'shortcut-policy',
          group: 'shortcuts',
          icon: <FileText size={15} aria-hidden="true" />,
          label: translateUi('Chỉ văn bản, chính sách'),
          run: () => choose(onPolicyOnly),
        },
        {
          id: 'shortcut-intl',
          group: 'shortcuts',
          icon: <Globe2 size={15} aria-hidden="true" />,
          label: translateUi('Tin quốc tế'),
          run: () => choose(() => onRegion('INTL')),
        },
        {
          id: 'shortcut-vn',
          group: 'shortcuts',
          icon: <Flag size={15} aria-hidden="true" />,
          label: translateUi('Tin trong nước'),
          run: () => choose(() => onRegion('VN')),
        },
      );
      return list;
    }

    const words = typed;
    if (!result || result.total > 0) {
      list.push({
        id: 'go-all',
        group: 'go',
        icon: <Search size={15} aria-hidden="true" />,
        label: <>{translateUi(result ? `Xem cả ${result.total} tin về` : 'Tìm tin về')} <q>{words}</q></>,
        hint: translateUi('Trong Dòng tin bên dưới'),
        meta: <kbd className="dn-kbd">Enter</kbd>,
        tone: 'go',
        run: () => choose(() => onSearch(words), words),
      });
    }
    if (result && result.stories >= AI_MIN_STORIES) {
      list.push({
        id: 'go-ai',
        group: 'go',
        icon: <AiMark />,
        label: <>{translateUi('Hỏi AI: xu hướng quanh')} <q>{words}</q></>,
        hint: translateUi(`AI đọc ${result.total} tin này và chỉ ra điều đáng chú ý`),
        tone: 'ai',
        run: () => choose(() => onAskAi(words), words),
      });
    }
    if (!result) return list;

    result.topics.forEach((topic) => list.push({
      id: `topic-${topic.code}`,
      group: 'topics',
      icon: <DomainIcon domain={topic.domain} />,
      label: <Highlight text={topic.label} query={words} />,
      hint: translateUi(domainMeta(topic.domain)?.short ?? ''),
      meta: translateUi(`${topic.count} tin`),
      run: () => choose(() => onTopic(topic.code), words),
    }));
    result.domains.forEach((domain) => list.push({
      id: `domain-${domain.number}`,
      group: 'domains',
      icon: <DomainIcon domain={domain.number} />,
      label: <Highlight text={translateUi(domain.name)} query={words} />,
      hint: translateUi(`Lĩnh vực ${domain.number} · Thông tư 02/2025`),
      meta: translateUi(`${domain.count} tin`),
      run: () => choose(() => onDomain(domain.number), words),
    }));
    result.documents.forEach((document) => list.push({
      id: `document-${document.articleId}-${document.reference}`,
      group: 'documents',
      icon: <FileText size={15} aria-hidden="true" />,
      label: <Highlight text={document.reference} query={words} />,
      hint: <span className="dn-omni__clip">{document.title}</span>,
      meta: translateUi(`${document.count} tin`),
      run: () => choose(() => onSearch(document.reference), document.reference),
    }));
    result.sources.forEach((source) => list.push({
      id: `source-${source.id}`,
      group: 'sources',
      icon: <Newspaper size={15} aria-hidden="true" />,
      label: <Highlight text={source.name} query={words} />,
      hint: translateUi(`${REGION_LABELS[source.region]} · ${KIND_LABELS[source.kind]}`),
      meta: translateUi(`${source.count} tin`),
      run: () => choose(() => onSource({ id: source.id, name: source.name }), words),
    }));
    result.articles.forEach((article) => {
      const url = safeUrl(article.url);
      list.push({
        id: `article-${article.id}`,
        group: 'articles',
        icon: <ArrowUpRight size={15} aria-hidden="true" />,
        label: <span className="dn-omni__clip"><Highlight text={article.title} query={words} /></span>,
        hint: (
          <>
            <span className="dn-region" data-region={article.source.region}>{article.source.name}</span>
            <span>{formatRelativeTime(article.publishedAt)}</span>
            {article.storySourceCount > 1 && <span>{translateUi(`${article.storySourceCount} nguồn`)}</span>}
            <span className="sr-only">{translateUi('(mở trang của nguồn trong thẻ mới)')}</span>
          </>
        ),
        run: () => choose(() => {
          if (url) window.open(url, '_blank', 'noopener,noreferrer');
        }, words),
      });
    });
    return list;
  }, [searching, recent, topics, days, typed, result, choose, onTopic, onAskAi, onPolicyOnly, onRegion, onSearch, onDomain, onSource]);

  // A new list starts with nothing chosen.
  useEffect(() => setActive(-1), [typed, result]);
  useEffect(() => {
    if (active >= 0) document.getElementById(`${baseId}-opt-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, baseId]);

  // Click or focus outside closes the box.
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, close]);

  // "/" anywhere on the page (not while typing elsewhere) goes to the search.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      event.preventDefault();
      inputRef.current?.focus();
      setOpen(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (options.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => (current < 0 && step < 0 ? options.length - 1 : (current + step + options.length) % options.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (open && active >= 0 && options[active]) options[active].run();
      else if (searching) choose(() => onSearch(typed), typed);
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        close();
      } else if (text) {
        event.preventDefault();
        setText('');
      }
    } else if (event.key === 'Tab') {
      close();
    }
  };

  const groups = groupOptions(options);
  const showPanel = open;

  return (
    <div className={cn('dn-omni', showPanel && 'is-open')} ref={rootRef}>
      <div className="dn-omni__field">
        {pending ? <Loader2 size={18} aria-hidden="true" className="dn-spin dn-omni__lead" /> : <Search size={18} aria-hidden="true" className="dn-omni__lead" />}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={translateUi('Tìm trong bản tin')}
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showPanel && active >= 0 ? optionId(active) : undefined}
          value={text}
          maxLength={120}
          autoComplete="off"
          spellCheck={false}
          placeholder={translateUi('Tìm tin, chủ đề, văn bản, nguồn… hoặc hỏi AI')}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {text ? (
          <button type="button" className="dn-omni__clear" aria-label={translateUi('Xóa chữ đã gõ')}
            onClick={() => {
              setText('');
              inputRef.current?.focus();
            }}>
            <X size={15} aria-hidden="true" />
          </button>
        ) : (
          <kbd className="dn-kbd dn-omni__slash" aria-hidden="true">/</kbd>
        )}
      </div>

      {showPanel && (
        <div className="dn-omni__panel">
          {result && <SearchPicture result={result} stale={pending} />}
          {searching && !result && (
            <p className="dn-omni__status" role="status">{translateUi('Đang tìm trong bản tin…')}</p>
          )}
          {result && result.total === 0 && (
            <p className="dn-omni__status" role="status">
              {translateUi(`Không có tin nào khớp “${typed}” trong ${days} ngày qua.`)}
              {days === 7 && <span>{translateUi(' Thử chọn 30 ngày, hoặc gõ từ khác.')}</span>}
            </p>
          )}

          <div id={listId} role="listbox" aria-label={translateUi('Gợi ý tìm kiếm')} className={cn('dn-omni__list', pending && 'is-stale')}>
            {groups.map(({ key, items }) => {
              const label = GROUP_LABELS[key];
              const headingId = `${baseId}-g-${key}`;
              return (
                <div key={key} role="group" aria-labelledby={label ? headingId : undefined} aria-label={label ? undefined : translateUi('Tìm kiếm')}
                  className="dn-omni__group" data-group={key}>
                  {label && (
                    <div className="dn-omni__heading" id={headingId} role="presentation">
                      <span>{translateUi(label)}</span>
                      {key === 'recent' && (
                        <button type="button" className="dn-omni__forget" onClick={clearRecent}>{translateUi('Xóa lịch sử')}</button>
                      )}
                    </div>
                  )}
                  {items.map(({ option, index }) => (
                    <div
                      key={option.id}
                      id={optionId(index)}
                      role="option"
                      aria-selected={active === index}
                      className="dn-omni__opt"
                      data-tone={option.tone}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseMove={() => active !== index && setActive(index)}
                      onClick={option.run}
                    >
                      <span className="dn-omni__icon">{option.icon}</span>
                      <span className="dn-omni__text">
                        <span className="dn-omni__label">{option.label}</span>
                        {option.hint && <span className="dn-omni__hint">{option.hint}</span>}
                      </span>
                      {option.meta && <span className="dn-omni__meta">{option.meta}</span>}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>

          <p className="dn-omni__keys" aria-hidden="true">
            <span><kbd className="dn-kbd">↑</kbd><kbd className="dn-kbd">↓</kbd> {translateUi('chọn')}</span>
            <span><kbd className="dn-kbd">Enter</kbd> {translateUi('mở')}</span>
            <span><kbd className="dn-kbd">Esc</kbd> {translateUi('đóng')}</span>
            <span className="dn-omni__keys-note">{translateUi('Gõ có dấu hay không đều được, các từ theo thứ tự nào cũng được')}</span>
          </p>
        </div>
      )}
    </div>
  );
}

function groupOptions(options: Option[]) {
  const groups: { key: GroupKey; items: { option: Option; index: number }[] }[] = [];
  options.forEach((option, index) => {
    const last = groups[groups.length - 1];
    if (last && last.key === option.group) last.items.push({ option, index });
    else groups.push({ key: option.group, items: [{ option, index }] });
  });
  return groups;
}

/**
 * What the window holds about the words, before any list: how many articles, stories and policies, Vietnam / world,
 * day by day, and what they are mostly about.
 */
function SearchPicture({ result, stale }: { result: NewsSearchResult; stale: boolean }) {
  if (result.total === 0) return null;
  const about = result.topTopics.slice(0, 3).map((topic) => topic.label);
  return (
    <div className={cn('dn-omni__picture', stale && 'is-stale')} aria-live="polite">
      <div className="dn-omni__figures">
        <p className="dn-omni__count">
          <b>{result.total}</b> {translateUi('tin khớp')}
          <span>{translateUi(` trong ${result.days} ngày`)}</span>
        </p>
        <p className="dn-omni__facts">
          {translateUi(`${result.stories} sự kiện`)}
          {result.policies > 0 && <> · {translateUi(`${result.policies} văn bản`)}</>}
          {' · '}
          <span className="dn-omni__side"><i data-region="VN" aria-hidden="true" />{translateUi(`Trong nước ${result.domestic}`)}</span>
          {' · '}
          <span className="dn-omni__side"><i data-region="INTL" aria-hidden="true" />{translateUi(`Quốc tế ${result.international}`)}</span>
        </p>
        <CoverageBar size="hair" domestic={result.domestic} international={result.international}
          label={translateUi(`${result.domestic} tin trong nước, ${result.international} tin quốc tế`)} />
        {about.length > 0 && (
          <p className="dn-omni__about"><span>{translateUi('Chủ yếu về')}</span> {about.join(' · ')}</p>
        )}
      </div>
      <Sparkline daily={result.daily} />
    </div>
  );
}

/** Matching articles per day: one quiet bar a day, today in the accent; each bar names its day on hover. */
export function Sparkline({ daily }: { daily: NewsDay[] }) {
  const width = 132;
  const height = 38;
  const gap = daily.length > 14 ? 1.5 : 3;
  const bar = Math.max(1.5, (width - gap * (daily.length - 1)) / Math.max(1, daily.length));
  const totals = daily.map((day) => day.domestic + day.international);
  const max = Math.max(1, ...totals);
  const peak = totals.indexOf(Math.max(...totals));
  const summary = totals[peak] > 0
    ? translateUi(`Số tin theo ngày; nhiều nhất ${dayName(daily[peak].date)}: ${totals[peak]} tin`)
    : translateUi('Số tin theo ngày');
  return (
    <figure className="dn-spark">
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={summary}>
        {daily.map((day, index) => {
          const value = totals[index];
          const h = value === 0 ? 2 : Math.max(3, (value / max) * (height - 2));
          return (
            <rect
              key={day.date}
              x={index * (bar + gap)}
              y={height - h}
              width={bar}
              height={h}
              rx={Math.min(1.5, bar / 2)}
              className="dn-spark__bar"
              data-empty={value === 0 || undefined}
              data-current={index === daily.length - 1 || undefined}
            >
              <title>{`${dayName(day.date)}: ${value} ${translateUi('tin')}`}</title>
            </rect>
          );
        })}
      </svg>
      <figcaption>{translateUi(`${daily.length} ngày`)}</figcaption>
    </figure>
  );
}

/** A domain's gradient icon, without its name (the row says it). */
function DomainIcon({ domain }: { domain: number }) {
  const meta = domainMeta(domain);
  if (!meta) return null;
  const Icon = meta.icon;
  return (
    <span className="dn-omni__domain" aria-hidden="true" style={{ '--from': meta.from, '--to': meta.to } as CSSProperties}>
      <Icon size={12} strokeWidth={2.4} />
    </span>
  );
}

/** The AI's mark: the same gradient everywhere the AI speaks on this page. */
export function AiMark({ size = 13 }: { size?: number }) {
  return (
    <span className="dn-ai-mark" aria-hidden="true">
      <Sparkles size={size} strokeWidth={2.4} />
    </span>
  );
}

/** The text with the searched words marked (accents optional). */
export function Highlight({ text, query }: { text: string; query: string }) {
  const parts = highlightParts(text, query);
  return (
    <>
      {parts.map((part, index) => (part.hit ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>))}
    </>
  );
}
