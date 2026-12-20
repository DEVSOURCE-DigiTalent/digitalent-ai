import { useState } from 'react';
import { Copy, FilePlus2 } from 'lucide-react';
import { usePaperSources } from '@/hooks/use-assessment-paper';
import type { NewPaper } from '@/services/assessment-paper.service';
import { errorText, formatDay } from '../lib/post-assessment';
import { BlockKinds } from './blocks';

/** The first screen of a paper: a ready-made one, a copy of an earlier one, or an empty page. */
export function PaperStart({ taskId, busy, onStart }: { taskId: string; busy: boolean; onStart: (paper: NewPaper) => void }) {
  const { data, isLoading, isError, error } = usePaperSources(taskId, true);
  const [copying, setCopying] = useState(false);
  if (isLoading) return <p className="pas-muted" role="status">Đang tải bài dựng sẵn…</p>;
  const presets = data?.presets ?? [];
  const copies = data?.copies ?? [];
  return (
    <section className="pas-start" aria-labelledby="pas-start-title">
      <div className="pas-card__head">
        <h2 id="pas-start-title">Bắt đầu từ bài dựng sẵn</h2>
        <div className="pas-actions">
          {copies.length > 0 && (
            <button type="button" className="pas-btn pas-btn--ghost" aria-expanded={copying} onClick={() => setCopying((v) => !v)}><Copy size={15} aria-hidden="true" />Chép bài cũ</button>
          )}
        </div>
      </div>
      {isError && <p role="alert" className="pas-inline-error">{errorText(error, 'Không tải được bài dựng sẵn.')}</p>}
      {copying && (
        <ul className="pas-copies" aria-label="Bài đã soạn">
          {copies.map((copy) => (
            <li key={copy.id}>
              <button type="button" disabled={busy} onClick={() => onStart({ source: 'COPY', copyFromId: copy.id })}>
                <BlockKinds kinds={copy.sectionKinds} />
                <span><b>{copy.title}</b><small>{[copy.departmentName, copy.campaignName, formatDay(copy.updatedAt)].join(' · ')}</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ul className="pas-presetcards">
        {presets.map((preset) => (
          <li key={preset.code}>
            <button type="button" disabled={busy} onClick={() => onStart({ source: 'PRESET', presetCode: preset.code })}>
              <b>{preset.title}</b>
              <small>{preset.description}</small>
              <BlockKinds kinds={preset.sectionKinds} named />
            </button>
          </li>
        ))}
        <li>
          <button type="button" className="pas-presetcards__blank" disabled={busy} onClick={() => onStart({ source: 'BLANK' })}>
            <FilePlus2 size={20} aria-hidden="true" />
            <b>Bài trống</b>
            <small>Tự thêm từng khối theo ý bạn.</small>
          </button>
        </li>
      </ul>
    </section>
  );
}
