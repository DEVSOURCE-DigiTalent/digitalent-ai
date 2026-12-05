import { forwardRef, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, ChevronDown, RotateCcw, Sparkles, TrendingDown, TrendingUp, X, type LucideIcon } from 'lucide-react';
import { useNewsAiInsight } from '@/hooks/use-digital-news';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import type { Role } from '@/lib/roles';
import { apiErrorMessage, cn, formatRelativeTime } from '@/lib/utils';
import type {
  NewsAiAction,
  NewsAiDirection,
  NewsAiEvidence,
  NewsAiHorizon,
  NewsAiInsight,
  NewsAiSignal,
  NewsAiTrend,
} from '@/services/digital-news.service';
import {
  actionLanes,
  horizonOf,
  HORIZON_HINTS,
  HORIZON_LABELS,
  HORIZONS,
  IMPACT_LABELS,
  impactOf,
  mapMarks,
  markRadius,
  ringCounts,
  signalKey,
  trendKey,
  WHEN_LABELS,
  whenOf,
  WHENS,
  type MapMark,
} from '../lib/ai-map';
import { clockTime, domainLink, domainMeta, KIND_LABELS, shortDate } from '../lib/news';
import { apiErrorCode, DIRECTION_LABELS, readText } from '../lib/search';
import { AiTrendMap } from './AiTrendMap';
import { CoverageBar, DomainChip, OutLink, RegionTag } from './bits';
import { AiMark } from './NewsOmnibox';

const DIRECTION_ICONS: Record<NewsAiDirection, LucideIcon> = {
  RISING: TrendingUp,
  NEW: Sparkles,
  ONGOING: Activity,
  FADING: TrendingDown,
};

interface Props {
  days: number;
  /** The words the reader asked about; null = the whole bulletin. */
  focus: string | null;
  onClearFocus: () => void;
  role: Role | undefined;
  onOpenTopic: (code: string) => void;
}

/**
 * "Xu hướng do AI phân tích": the AI's reading of the window (or of the articles about a search) as pictures — a
 * headline, then the trend map (where each trend falls among the 6 domains and how soon the company should react, sized
 * by its impact) beside the list that opens each one, then the action plan in three lanes. It is always said to be the
 * AI's, and each trend opens the articles it rests on: the server keeps only what cites real ones. The rule-based
 * analysis of the page stays the reference; with no AI key the panel says so and nothing else changes.
 */
export const AiTrendBrief = forwardRef<HTMLElement, Props>(function AiTrendBrief(
  { days, focus, onClearFocus, role, onOpenTopic },
  ref,
) {
  useUiLanguage();
  const query = useNewsAiInsight(days, focus);
  const data = query.data;
  const loading = query.isFetching && !data;

  return (
    <section id="dn-ai" ref={ref} className="dn-ai" aria-labelledby="dn-ai-title" aria-busy={loading} tabIndex={-1}>
      <header className="dn-ai__head">
        <div className="dn-ai__title">
          <AiMark size={16} />
          <div>
            <h2 id="dn-ai-title">{translateUi('Xu hướng do AI phân tích')}</h2>
            {data?.status === 'READY' && (
              <p className="dn-ai__sub">
                {translateUi(`${readText(data.articlesRead, data.articles)} của ${days} ngày qua`)}
                {' · '}
                <time dateTime={data.generatedAt}>{translateUi(`phân tích lúc ${clockTime(data.generatedAt)} ${shortDate(data.generatedAt)}`)}</time>
                {data.model && <>{' · '}<span className="dn-ai__model">{data.model}</span></>}
                {data.outdated && <span className="dn-ai__outdated">{translateUi(' · đã có tin mới sau lần này')}</span>}
              </p>
            )}
          </div>
        </div>
        {focus ? (
          <button type="button" className="dn-active__chip dn-ai__focus" onClick={onClearFocus}>
            {translateUi('Về')}: <b>{focus}</b>
            <X size={13} aria-hidden="true" />
            <span className="sr-only">{translateUi('Bỏ, xem phân tích cả bản tin')}</span>
          </button>
        ) : (
          <span className="dn-ai__badge">{translateUi('Do AI viết · cần kiểm chứng')}</span>
        )}
      </header>

      {loading ? (
        <Thinking days={days} focus={focus} />
      ) : query.isError ? (
        <Failure error={query.error} onRetry={() => query.refetch()} />
      ) : !data ? null : data.status === 'NOT_ENOUGH_NEWS' ? (
        <div className="dn-ai__state" role="status">
          <p>
            {translateUi(focus
              ? `Chưa đủ tin về “${focus}” trong ${days} ngày qua để AI tìm xu hướng (${data.articles} tin).`
              : `Chưa đủ tin trong ${days} ngày qua để AI tìm xu hướng.`)}
          </p>
          {focus && <button type="button" className="dn-btn dn-btn--sm" onClick={onClearFocus}>{translateUi('Xem phân tích cả bản tin')}</button>}
        </div>
      ) : (
        <Reading insight={data} role={role} onOpenTopic={onOpenTopic} stale={query.isFetching} />
      )}
    </section>
  );
});

/** The first reading of a window takes a while: say what is happening and how long it has been. */
function Thinking({ days, focus }: { days: number; focus: string | null }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="dn-ai__thinking">
      <p className="dn-ai__progress" role="status">
        <span className="dn-ai__dots" aria-hidden="true"><i /><i /><i /></span>
        {translateUi(focus ? `AI đang đọc các tin về “${focus}” của ${days} ngày qua…` : `AI đang đọc các tin của ${days} ngày qua…`)}
        <span className="dn-ai__elapsed">{seconds >= 3 ? translateUi(`${seconds} giây`) : ''}</span>
      </p>
      {seconds >= 20 && (
        <p className="dn-muted">{translateUi('Lần đầu đọc một kỳ mất đến một phút; sau đó bản phân tích dùng chung cho mọi người.')}</p>
      )}
      {/* The shape of what is coming: the headline, the map beside its list, the plan. */}
      <div className="dn-ai__skeleton" aria-hidden="true">
        <span className="dn-skeleton dn-skeleton--line" />
        <span className="dn-skeleton dn-skeleton--line short" />
        <div className="dn-ai__skeleton-board">
          <span className="dn-skeleton dn-ai__skeleton-map" />
          <div className="dn-ai__skeleton-rows"><span className="dn-skeleton" /><span className="dn-skeleton" /><span className="dn-skeleton" /><span className="dn-skeleton" /></div>
        </div>
      </div>
    </div>
  );
}

function Failure({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const code = apiErrorCode(error);
  if (code === 'AI_NOT_CONFIGURED') {
    return (
      <div className="dn-ai__state" role="status">
        <p>{translateUi('AI chưa được bật cho bản tin: máy chủ chưa có khóa Gemini. Các phân tích theo luật trên trang vẫn đầy đủ.')}</p>
      </div>
    );
  }
  const message = code === 'AI_RATE_LIMITED'
    ? apiErrorMessage(error, translateUi('Bạn đã hỏi AI nhiều lần trong một giờ qua. Thử lại sau ít phút.'))
    : translateUi('AI chưa trả lời được. Thử lại sau ít phút.');
  return (
    <div className="dn-ai__state" role="alert">
      <p>{message}</p>
      <button type="button" className="dn-btn dn-btn--sm" onClick={onRetry}>
        <RotateCcw size={14} aria-hidden="true" />{translateUi('Thử lại')}
      </button>
    </div>
  );
}

function Reading({ insight, role, onOpenTopic, stale }: {
  insight: NewsAiInsight;
  role: Role | undefined;
  onOpenTopic: (code: string) => void;
  stale: boolean;
}) {
  const marks = useMemo(() => mapMarks(insight), [insight]);
  const first = insight.trends.length > 0 ? trendKey(1) : null;
  const [selected, setSelected] = useState<string | null>(first);
  const [hovered, setHovered] = useState<string | null>(null);
  // A new reading (another window, another question) opens on its first trend.
  useEffect(() => setSelected(first), [insight, first]);

  /** From the plan or the map: open the mark's story in the list and bring it into view. */
  const show = (key: string) => {
    setSelected(key);
    requestAnimationFrame(() => document.getElementById(`dn-ai-row-${key}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  return (
    <div className={cn('dn-ai__body', stale && 'is-stale')}>
      <div className="dn-ai__lead">
        {insight.headline && <p className="dn-ai__headline">{insight.headline}</p>}
        {insight.summary && <p className="dn-ai__summary">{insight.summary}</p>}
      </div>

      <div className="dn-ai__board">
        <figure className="dn-ai__mapcard">
          <AiTrendMap marks={marks} selected={selected} hovered={hovered} onHover={setHovered} onSelect={show} />
          <MapLegend marks={marks} />
        </figure>
        <TrendList
          insight={insight}
          selected={selected}
          hovered={hovered}
          onHover={setHovered}
          onToggle={(key) => setSelected((current) => (current === key ? null : key))}
          onOpenTopic={onOpenTopic}
        />
      </div>

      {insight.actions.length > 0 && <ActionPlan insight={insight} role={role} onShowTrend={(n) => show(trendKey(n))} />}
    </div>
  );
}

/** What the rings, the sizes and the hollow marks mean, with how many marks sit on each ring. */
function MapLegend({ marks }: { marks: MapMark[] }) {
  const counts = ringCounts(marks);
  const signals = marks.some((mark) => mark.kind === 'signal');
  return (
    <figcaption className="dn-maplegend">
      <ul className="dn-maplegend__rings">
        {HORIZONS.map((ring) => (
          <li key={ring}>
            <i className="dn-ringkey" data-horizon={ring} aria-hidden="true" />
            <span><b>{translateUi(HORIZON_LABELS[ring])}</b> {translateUi(HORIZON_HINTS[ring])}</span>
            <em>{counts[ring]}</em>
          </li>
        ))}
      </ul>
      <ul className="dn-maplegend__sizes">
        {([1, 2, 3] as const).map((impact) => (
          <li key={impact}>
            <i className="dn-sizekey" style={{ '--d': `${2 * markRadius({ kind: 'trend', impact })}px` } as CSSProperties} aria-hidden="true" />
            {translateUi(IMPACT_LABELS[impact])}
          </li>
        ))}
        {signals && <li><i className="dn-sizekey dn-sizekey--signal" aria-hidden="true" />{translateUi('Tín hiệu sớm')}</li>}
      </ul>
    </figcaption>
  );
}

interface Row {
  key: string;
  kind: 'trend' | 'signal';
  label: string;
  number: number;
  horizon: NewsAiHorizon;
  domain?: number;
  trend?: NewsAiTrend;
  signal?: NewsAiSignal;
}

/**
 * The marks of the map as a list grouped by ring — the way to them with a keyboard or a screen reader. A row opens on
 * what the AI read and why it matters; hovering or focusing it lights its mark on the map.
 */
function TrendList({ insight, selected, hovered, onHover, onToggle, onOpenTopic }: {
  insight: NewsAiInsight;
  selected: string | null;
  hovered: string | null;
  onHover: (key: string | null) => void;
  onToggle: (key: string) => void;
  onOpenTopic: (code: string) => void;
}) {
  const rows: Row[] = [
    ...insight.trends.map((trend, index): Row => ({
      key: trendKey(index + 1), kind: 'trend', label: String(index + 1), number: index + 1, horizon: horizonOf(trend),
      domain: trend.domains[0], trend,
    })),
    ...insight.signals.map((signal, index): Row => ({
      key: signalKey(index + 1), kind: 'signal', label: `S${index + 1}`, number: index + 1, horizon: 'WATCH',
      domain: signal.domains?.[0], signal,
    })),
  ];
  return (
    <div className="dn-ai__list">
      {HORIZONS.map((ring) => {
        const items = rows.filter((row) => row.horizon === ring);
        if (items.length === 0) return null;
        return (
          <section key={ring} className="dn-ringgroup" aria-labelledby={`dn-ai-ring-${ring}`}>
            <h3 id={`dn-ai-ring-${ring}`}>
              <i className="dn-ringkey" data-horizon={ring} aria-hidden="true" />
              {translateUi(HORIZON_LABELS[ring])}
              <span>{translateUi(HORIZON_HINTS[ring])}</span>
            </h3>
            <ul>
              {items.map((row) => (
                <ListRow key={row.key} row={row} open={selected === row.key} lit={hovered === row.key}
                  actions={row.kind === 'trend' ? insight.actions.filter((a) => a.trends.includes(row.number)) : []}
                  trends={insight.trends} onHover={onHover} onToggle={onToggle} onOpenTopic={onOpenTopic} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function ListRow({ row, open, lit, actions, trends, onHover, onToggle, onOpenTopic }: {
  row: Row;
  open: boolean;
  lit: boolean;
  actions: NewsAiAction[];
  trends: NewsAiTrend[];
  onHover: (key: string | null) => void;
  onToggle: (key: string) => void;
  onOpenTopic: (code: string) => void;
}) {
  const panelId = `dn-ai-panel-${row.key}`;
  const meta = row.domain ? domainMeta(row.domain) : undefined;
  const title = row.trend?.title ?? row.signal?.title ?? '';
  return (
    <li id={`dn-ai-row-${row.key}`} className={cn('dn-row', open && 'is-open', lit && 'is-lit')} data-kind={row.kind}
      onMouseEnter={() => onHover(row.key)} onMouseLeave={() => onHover(null)}>
      <button type="button" className="dn-row__head" aria-expanded={open} aria-controls={panelId}
        onClick={() => onToggle(row.key)} onFocus={() => onHover(row.key)} onBlur={() => onHover(null)}>
        <span className="dn-row__mark" data-kind={row.kind} style={{ '--to': meta?.to ?? 'var(--dn-ai-to)' } as CSSProperties}
          aria-hidden="true">
          {row.label}
        </span>
        <span className="dn-row__main">
          <span className="dn-row__title">{title}</span>
          <span className="dn-row__meta">
            {row.trend ? (
              <>
                <Direction direction={row.trend.direction} />
                <ImpactMeter impact={impactOf(row.trend)} />
              </>
            ) : <span className="dn-row__kind">{translateUi('Tín hiệu sớm')}</span>}
          </span>
        </span>
        <ChevronDown size={15} aria-hidden="true" className={cn('dn-caret', open && 'is-open')} />
      </button>
      {open && (
        <div id={panelId} className="dn-row__panel">
          {row.trend ? <TrendDetail trend={row.trend} actions={actions} trends={trends} onOpenTopic={onOpenTopic} />
            : row.signal && <SignalDetail signal={row.signal} />}
        </div>
      )}
    </li>
  );
}

function TrendDetail({ trend, actions, trends, onOpenTopic }: {
  trend: NewsAiTrend;
  actions: NewsAiAction[];
  trends: NewsAiTrend[];
  onOpenTopic: (code: string) => void;
}) {
  return (
    <>
      <p className="dn-row__domains">{trend.domains.map((domain) => <DomainChip key={domain} number={domain} />)}</p>
      {trend.explanation && <p className="dn-row__text">{trend.explanation}</p>}
      {trend.implication && <p className="dn-row__impl"><b>{translateUi('Với doanh nghiệp')}</b>{trend.implication}</p>}
      {actions.length > 0 && (
        <ul className="dn-row__todo" aria-label={translateUi('Việc nên làm từ xu hướng này')}>
          {actions.map((action) => (
            <li key={action.title}>
              <span className="dn-when" data-when={whenOf(action, trends)}>{translateUi(WHEN_LABELS[whenOf(action, trends)])}</span>
              {action.title}
            </li>
          ))}
        </ul>
      )}
      <div className="dn-row__proof">
        <CoverageBar size="hair" domestic={trend.domestic} international={trend.international}
          label={translateUi(`Căn cứ: ${trend.domestic} tin trong nước, ${trend.international} tin quốc tế`)} />
        <span>{translateUi(`${trend.evidence.length} tin · ${trend.sources} nguồn`)}</span>
      </div>
      <div className="dn-row__foot">
        <Evidence items={trend.evidence} label={translateUi(`Xem ${trend.evidence.length} tin làm căn cứ`)} />
        {trend.topics[0] && (
          <button type="button" className="dn-linkbtn" onClick={() => onOpenTopic(trend.topics[0])}>
            {translateUi('Lọc tin cùng chủ đề')}<ArrowRight size={13} aria-hidden="true" />
          </button>
        )}
      </div>
    </>
  );
}

function SignalDetail({ signal }: { signal: NewsAiSignal }) {
  return (
    <>
      {(signal.domains?.length ?? 0) > 0 && (
        <p className="dn-row__domains">{signal.domains!.map((domain) => <DomainChip key={domain} number={domain} />)}</p>
      )}
      {signal.explanation && <p className="dn-row__text">{signal.explanation}</p>}
      <div className="dn-row__foot">
        <Evidence items={signal.evidence} label={translateUi(`Căn cứ: ${signal.evidence.length} tin`)} />
      </div>
    </>
  );
}

function Direction({ direction }: { direction: NewsAiDirection }) {
  const Icon = DIRECTION_ICONS[direction] ?? Activity;
  return (
    <span className="dn-dir" data-direction={direction}>
      <Icon size={13} strokeWidth={2.4} aria-hidden="true" />{translateUi(DIRECTION_LABELS[direction] ?? DIRECTION_LABELS.ONGOING)}
    </span>
  );
}

/** Three steps, as many filled as the impact, then its name. */
function ImpactMeter({ impact }: { impact: 1 | 2 | 3 }) {
  return (
    <span className="dn-impact" data-impact={impact}>
      <span className="dn-impact__bars" aria-hidden="true"><i /><i /><i /></span>
      {translateUi(IMPACT_LABELS[impact])}
    </span>
  );
}

/**
 * "Doanh nghiệp nên làm gì" as a plan in three lanes — within 30 days, 3 months, the year — each action with its domain,
 * the trends it comes from (they open on the map) and where to act (the courses, the R&D customising, one's path).
 */
function ActionPlan({ insight, role, onShowTrend }: {
  insight: NewsAiInsight;
  role: Role | undefined;
  onShowTrend: (number: number) => void;
}) {
  const lanes = actionLanes(insight);
  return (
    <section className="dn-plan" aria-labelledby="dn-plan-title">
      <h3 id="dn-plan-title" className="dn-plan__title">{translateUi('Doanh nghiệp nên làm gì')}</h3>
      <ol className="dn-plan__lanes">
        {WHENS.map((when) => (
          <li key={when} className="dn-lane" data-when={when} data-empty={lanes[when].length === 0 || undefined}>
            <p className="dn-lane__head">
              <i className="dn-lane__dot" aria-hidden="true" />
              {translateUi(WHEN_LABELS[when])}
              <span className="dn-lane__count">{lanes[when].length}</span>
            </p>
            {lanes[when].length === 0 ? (
              <p className="dn-lane__empty">{translateUi('Chưa có việc')}</p>
            ) : (
              <ul>
                {lanes[when].map((action) => (
                  <ActionCard key={action.title} action={action} trends={insight.trends} role={role} onShowTrend={onShowTrend} />
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function ActionCard({ action, trends, role, onShowTrend }: {
  action: NewsAiAction;
  trends: NewsAiTrend[];
  role: Role | undefined;
  onShowTrend: (number: number) => void;
}) {
  const link = action.domain ? domainLink(role, action.domain) : null;
  const meta = action.domain ? domainMeta(action.domain) : undefined;
  return (
    <li className="dn-act" style={meta ? ({ '--from': meta.from, '--to': meta.to } as CSSProperties) : undefined}>
      {action.domain && <DomainChip number={action.domain} />}
      <p className="dn-act__title">{action.title}</p>
      {action.detail && <p className="dn-act__text">{action.detail}</p>}
      <div className="dn-act__foot">
        {action.trends.length > 0 && (
          <span className="dn-act__from">
            {translateUi('Từ xu hướng')}
            {action.trends.map((number) => {
              const trendDomain = trends[number - 1]?.domains[0];
              return (
                <button key={number} type="button" className="dn-row__mark dn-act__trend"
                  style={{ '--to': (trendDomain && domainMeta(trendDomain)?.to) || 'var(--dn-ai-to)' } as CSSProperties}
                  onClick={() => onShowTrend(number)} aria-label={translateUi(`Xem xu hướng ${number}`)}>
                  {number}
                </button>
              );
            })}
          </span>
        )}
        {link && (
          <Link to={link.to} className="dn-ai__go">
            {translateUi(link.label)}<ArrowRight size={13} aria-hidden="true" />
          </Link>
        )}
      </div>
    </li>
  );
}

/** The articles a statement rests on, folded: each opens on its source's site. */
function Evidence({ items, label }: { items: NewsAiEvidence[]; label: string }) {
  if (items.length === 0) return null;
  return (
    <details className="dn-evidence">
      <summary>{label}</summary>
      <ol>
        {items.map((item) => (
          <li key={item.articleId}>
            <OutLink href={item.url} className="dn-evidence__title">{item.title}</OutLink>
            <span className="dn-evidence__meta">
              <RegionTag region={item.region} />
              <b>{item.sourceName}</b>
              <span>{translateUi(KIND_LABELS[item.kind])}</span>
              <time dateTime={item.publishedAt}>{formatRelativeTime(item.publishedAt)}</time>
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}
