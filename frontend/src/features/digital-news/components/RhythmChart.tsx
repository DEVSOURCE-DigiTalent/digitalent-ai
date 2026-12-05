import { useState, type KeyboardEvent } from 'react';
import { translateUi, useUiLanguage } from '@/lib/i18n';
import type { NewsDay } from '@/services/digital-news.service';
import { useWidth } from '../hooks/use-width';
import { dayName, dayTick, niceMax } from '../lib/news';
import { RegionLegend } from './bits';

const CHART = { height: 196, left: 30, right: 6, top: 12, bottom: 28, gap: 2 };

/** A column with its top corners rounded (4 px) and a square foot on the baseline. */
const topRounded = (x: number, y: number, width: number, height: number) => {
  const r = Math.min(4, height / 2, width / 2);
  return `M${x},${y + height} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} Z`;
};

/** News per day, Vietnam at the base and the world on top: how loud the field is, and who is talking. */
export function RhythmChart({ daily, totals }: { daily: NewsDay[]; totals: { domestic: number; international: number } }) {
  useUiLanguage();
  const [active, setActive] = useState<number | null>(null);
  const [chartRef, width] = useWidth(560);
  const days = daily.length;
  const max = niceMax(Math.max(0, ...daily.map((day) => day.domestic + day.international)));
  const plotW = width - CHART.left - CHART.right;
  const plotH = CHART.height - CHART.top - CHART.bottom;
  const slot = days ? plotW / days : plotW;
  const bar = Math.max(4, Math.min(24, slot * 0.6));
  const base = CHART.top + plotH;
  const h = (value: number) => (value / max) * plotH;
  const peak = daily.reduce<NewsDay | null>(
    (best, day) => (!best || day.domestic + day.international > best.domestic + best.international ? day : best), null);
  const peakTotal = peak ? peak.domestic + peak.international : 0;
  const showTick = (index: number) => days <= 7 || (days - 1 - index) % 5 === 0;
  const hovered = active == null ? null : daily[active];

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setActive((current) => {
      const from = current ?? days - 1;
      return Math.min(days - 1, Math.max(0, from + (event.key === 'ArrowRight' ? 1 : -1)));
    });
  };

  return (
    <section className="dn-card dn-rhythm" aria-labelledby="dn-rhythm-title">
      <div className="dn-card__head">
        <h2 id="dn-rhythm-title">{translateUi('Nhịp tin')}</h2>
        <RegionLegend domestic={totals.domestic} international={totals.international} />
      </div>
      <div
        className="dn-chart"
        ref={chartRef}
        tabIndex={0}
        role="group"
        aria-label={translateUi(`Số tin mỗi ngày trong ${days} ngày, trong nước và quốc tế. Dùng phím mũi tên để xem từng ngày.`)}
        onKeyDown={onKey}
        onFocus={() => setActive((current) => current ?? days - 1)}
        onBlur={() => setActive(null)}
      >
        <svg viewBox={`0 0 ${width} ${CHART.height}`} width={width} height={CHART.height} aria-hidden="true">
          {[0, max / 2, max].map((tick) => (
            <g key={tick}>
              <line x1={CHART.left} x2={width - CHART.right} y1={base - h(tick)} y2={base - h(tick)}
                className={tick === 0 ? 'dn-chart__base' : 'dn-chart__grid'} />
              <text x={CHART.left - 8} y={base - h(tick) + 4} textAnchor="end" className="dn-chart__tick">{tick}</text>
            </g>
          ))}
          {daily.map((day, index) => {
            const cx = CHART.left + slot * index + slot / 2;
            const x = cx - bar / 2;
            const vn = h(day.domestic);
            const intl = h(day.international);
            const intlBottom = base - vn - (day.domestic > 0 ? CHART.gap : 0);
            const today = index === days - 1;
            return (
              <g key={day.date} data-active={active === index || undefined}>
                {active === index && <rect x={cx - slot / 2 + 1} y={CHART.top - 4} width={Math.max(2, slot - 2)} height={plotH + 4} rx={6} className="dn-chart__hover" />}
                {day.domestic > 0 && (day.international > 0
                  ? <rect x={x} y={base - vn} width={bar} height={vn} className="dn-chart__bar" data-region="VN" />
                  : <path d={topRounded(x, base - vn, bar, vn)} className="dn-chart__bar" data-region="VN" />)}
                {day.international > 0 && (
                  <path d={topRounded(x, intlBottom - intl, bar, intl)} className="dn-chart__bar" data-region="INTL" />
                )}
                {showTick(index) && (
                  <text x={cx} y={CHART.height - 9} textAnchor="middle" className="dn-chart__x" data-current={today || undefined}>
                    {today ? translateUi(slot >= 34 ? 'Hôm nay' : 'Nay') : dayTick(day.date, days)}
                  </text>
                )}
                <rect x={cx - slot / 2} y={0} width={slot} height={CHART.height} fill="transparent"
                  onMouseEnter={() => setActive(index)} onMouseLeave={() => setActive(null)} />
              </g>
            );
          })}
        </svg>
        {hovered && (
          <p className="dn-chart__tip" aria-hidden="true"
            style={{ left: Math.min(width - 84, Math.max(84, CHART.left + slot * active! + slot / 2)) }}>
            <b>{dayName(hovered.date)}</b>
            <span><i data-region="VN" />{translateUi(`${hovered.domestic} tin trong nước`)}</span>
            <span><i data-region="INTL" />{translateUi(`${hovered.international} tin quốc tế`)}</span>
          </p>
        )}
      </div>
      {peak && peakTotal > 0 && (
        <p className="dn-rhythm__note">
          {translateUi('Ngày nhiều tin nhất')}: <b>{dayName(peak.date)}</b> · {translateUi(`${peakTotal} tin`)}
        </p>
      )}
      {/* A table keeps its content width whatever its own size: the wrapper hides it without widening the page. */}
      <div className="sr-only">
        <table>
          <caption>{translateUi('Số tin mỗi ngày')}</caption>
          <thead><tr><th>{translateUi('Ngày')}</th><th>{translateUi('Trong nước')}</th><th>{translateUi('Quốc tế')}</th></tr></thead>
          <tbody>
            {daily.map((day) => <tr key={day.date}><td>{dayName(day.date)}</td><td>{day.domestic}</td><td>{day.international}</td></tr>)}
          </tbody>
        </table>
      </div>
    </section>
  );
}
