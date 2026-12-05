import type { CSSProperties } from 'react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import type { NewsTopic } from '@/services/digital-news.service';
import { domainMeta, mirrorRows, mirrorSignals, percent, risingTopics, topTopics } from '../lib/news';
import { RegionLegend } from './bits';

const SIGNAL_TEXT = { EARLY_SIGNAL: 'Thế giới đi trước', LOCAL_FOCUS: 'Đặc thù trong nước' } as const;

/**
 * "Trong nước ↔ Quốc tế": for each topic, the share of Vietnam's news and the share of the world's news about it, face to
 * face. A topic the world talks about clearly more is an early signal of what will reach Vietnam (and the courses).
 */
export function TopicMirror({ topics, onOpenTopic }: { topics: NewsTopic[]; onOpenTopic: (code: string) => void }) {
  useUiLanguage();
  const { rows, scale } = mirrorRows(topics);
  const { early, local } = mirrorSignals(topics);
  const width = (share: number) => ({ '--w': Math.min(1, share / scale) }) as CSSProperties;

  return (
    <section className="dn-card dn-mirror" aria-labelledby="dn-mirror-title">
      <div className="dn-card__head">
        <h2 id="dn-mirror-title">{translateUi('Trong nước ↔ Quốc tế')}</h2>
        <RegionLegend />
      </div>

      {(early.length > 0 || local.length > 0) && (
        <div className="dn-callouts">
          {early.length > 0 && (
            <div className="dn-callout" data-side="INTL">
              <b>{translateUi(SIGNAL_TEXT.EARLY_SIGNAL)}</b>
              {early.map((topic) => (
                <p key={topic.code}>
                  {translateUi(`Quốc tế dành ${percent(topic.internationalShare)} tin cho “${topic.label}”, trong nước ${percent(topic.domesticShare)}.`)}
                </p>
              ))}
            </div>
          )}
          {local.length > 0 && (
            <div className="dn-callout" data-side="VN">
              <b>{translateUi(SIGNAL_TEXT.LOCAL_FOCUS)}</b>
              {local.map((topic) => (
                <p key={topic.code}>
                  {translateUi(`Trong nước dành ${percent(topic.domesticShare)} tin cho “${topic.label}”, quốc tế ${percent(topic.internationalShare)}.`)}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="dn-muted">{translateUi('Chưa đủ tin để so sánh.')}</p>
      ) : (
        <>
          <div className="dn-mirror__axis" aria-hidden="true">
            <span>{translateUi('← Trong nước')}</span>
            <span>{translateUi('Chủ đề')}</span>
            <span>{translateUi('Quốc tế →')}</span>
          </div>
          <ol className="dn-mirror__rows">
            {rows.map((topic) => {
              const signal = topic.signal === 'EARLY_SIGNAL' || topic.signal === 'LOCAL_FOCUS' ? topic.signal : null;
              return (
                <li key={topic.code}>
                  <button
                    type="button"
                    className="dn-mirror__row"
                    onClick={() => onOpenTopic(topic.code)}
                    aria-label={translateUi(`${topic.label}: trong nước ${percent(topic.domesticShare)} (${topic.domestic} tin), quốc tế ${percent(topic.internationalShare)} (${topic.international} tin). Xem các tin.`)}
                  >
                    <span className="dn-mirror__side" data-region="VN">
                      <span className="dn-mirror__val">{percent(topic.domesticShare)}</span>
                      {topic.domestic > 0 && <i style={width(topic.domesticShare)} />}
                    </span>
                    <span className="dn-mirror__label">
                      {topic.label}
                      {signal && <small data-signal={signal}>{translateUi(SIGNAL_TEXT[signal])}</small>}
                    </span>
                    <span className="dn-mirror__side" data-region="INTL">
                      {topic.international > 0 && <i style={width(topic.internationalShare)} />}
                      <span className="dn-mirror__val">{percent(topic.internationalShare)}</span>
                    </span>
                    <span className="dn-mirror__tip" aria-hidden="true">
                      {translateUi(`${topic.domestic} tin trong nước · ${topic.international} tin quốc tế`)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="sr-only">
            <table>
              <caption>{translateUi('Tỷ lệ tin theo chủ đề, trong nước và quốc tế')}</caption>
              <thead><tr><th>{translateUi('Chủ đề')}</th><th>{translateUi('Trong nước')}</th><th>{translateUi('Quốc tế')}</th></tr></thead>
              <tbody>
                {rows.map((topic) => (
                  <tr key={topic.code}>
                    <td>{topic.label}</td>
                    <td>{`${percent(topic.domesticShare)} (${topic.domestic})`}</td>
                    <td>{`${percent(topic.internationalShare)} (${topic.international})`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * "Chủ đề đang lên": the window before (hollow) → this window (filled), on one scale; then what is calming down.
 * Until the window before was read (`compareFrom` = the day it will be), it shows the topics of the window instead.
 */
export function RisingTopics({ topics, days, compareFrom, onOpenTopic }: {
  topics: NewsTopic[];
  days: number;
  compareFrom: string | null;
  onOpenTopic: (code: string) => void;
}) {
  useUiLanguage();
  if (compareFrom) return <TopTopicsNow topics={topics} days={days} onOpenTopic={onOpenTopic} />;
  const { rows, scale } = risingTopics(topics);
  const fading = topics.filter((topic) => topic.trend === 'FADING').sort((a, b) => b.previous - a.previous).slice(0, 3);
  const at = (value: number) => `${(value / scale) * 100}%`;

  return (
    <section className="dn-card dn-rising" aria-labelledby="dn-rising-title">
      <div className="dn-card__head">
        <div>
          <h2 id="dn-rising-title">{translateUi('Chủ đề đang lên')}</h2>
          <p className="dn-card__sub">{translateUi(`So với ${days} ngày trước đó`)}</p>
        </div>
        <ul className="dn-legend">
          <li><i className="dn-key-was" aria-hidden="true" />{translateUi('Trước')}</li>
          <li><i className="dn-key-now" aria-hidden="true" />{translateUi('Nay')}</li>
        </ul>
      </div>
      {rows.length === 0 ? (
        <p className="dn-muted">{translateUi(`Không có chủ đề nào tăng rõ so với ${days} ngày trước đó.`)}</p>
      ) : (
        <ol className="dn-rising__rows">
          {rows.map((topic) => (
            <li key={topic.code}>
              <button type="button" className="dn-rising__row" onClick={() => onOpenTopic(topic.code)}
                aria-label={translateUi(`${topic.label}: ${topic.previous} tin trước đó, ${topic.count} tin nay. Xem các tin.`)}>
                <span className="dn-rising__label">
                  {topic.label}
                  <small>{translateUi(domainMeta(topic.domain)?.short ?? '')}</small>
                </span>
                <span className="dn-dumbbell" aria-hidden="true">
                  <i className="dn-dumbbell__line" style={{ left: at(topic.previous), width: `calc(${at(topic.count)} - ${at(topic.previous)})` }} />
                  {topic.previous > 0 && <i className="dn-dumbbell__was" style={{ left: at(topic.previous) }} />}
                  <i className="dn-dumbbell__now" style={{ left: at(topic.count) }} />
                </span>
                <span className="dn-rising__num">
                  {topic.trend === 'NEW' ? <em>{translateUi('Mới')}</em> : <>{topic.previous} → </>}
                  <b>{topic.count}</b>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {fading.length > 0 && (
        <p className="dn-rising__fading">
          <span>{translateUi('Đang lắng xuống')}:</span> {fading.map((topic) => topic.label).join(' · ')}
        </p>
      )}
    </section>
  );
}

/** The topics of the window, most first, while there is no window before to compare with (one series: no legend). */
function TopTopicsNow({ topics, days, onOpenTopic }: {
  topics: NewsTopic[];
  days: number;
  onOpenTopic: (code: string) => void;
}) {
  const { rows, scale } = topTopics(topics);
  return (
    <section className="dn-card dn-rising" aria-labelledby="dn-rising-title">
      <div className="dn-card__head">
        <div>
          <h2 id="dn-rising-title">{translateUi('Chủ đề nhiều tin nhất')}</h2>
          <p className="dn-card__sub">{translateUi(`Trong ${days} ngày qua`)}</p>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="dn-muted">{translateUi('Chưa có tin nào thuộc một chủ đề.')}</p>
      ) : (
        <ol className="dn-rising__rows">
          {rows.map((topic) => (
            <li key={topic.code}>
              <button type="button" className="dn-rising__row" onClick={() => onOpenTopic(topic.code)}
                aria-label={translateUi(`${topic.label}: ${topic.count} tin. Xem các tin.`)}>
                <span className="dn-rising__label">
                  {topic.label}
                  <small>{translateUi(domainMeta(topic.domain)?.short ?? '')}</small>
                </span>
                <span className="dn-topbar" aria-hidden="true">
                  <i style={{ width: `${(topic.count / scale) * 100}%` }} />
                </span>
                <span className="dn-rising__num"><b>{topic.count}</b></span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
