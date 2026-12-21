import { useId, useState } from 'react';
import { ArrowRight, Loader2, Plus } from 'lucide-react';
import { usePaperSources } from '@/hooks/use-assessment-paper';
import type { NewPaper } from '@/services/assessment-paper.service';
import { blockInfo, sameCampaignFirst } from '../lib/paper';
import { errorText, formatDay } from '../lib/post-assessment';
import { BlockIcon, BlockKinds } from './blocks';

/** Earlier papers shown before "Xem thêm". */
const COPY_PREVIEW = 4;

/**
 * The first screen of a paper: a ready-made one (each card shows the blocks it brings), an empty page, or a copy of an
 * earlier paper — the other departments of the same campaign first, as they are the likeliest to fit.
 */
export function PaperStart({ taskId, busy, onStart, campaignName }: {
  taskId: string;
  busy: boolean;
  onStart: (paper: NewPaper) => void;
  /** The campaign of this task: its other papers are marked "Cùng đợt" and listed first. */
  campaignName?: string;
}) {
  const id = useId();
  const { data, isLoading, isError, error } = usePaperSources(taskId, true);
  /** The card pressed last, so the spinner shows on it while the paper is made. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [allCopies, setAllCopies] = useState(false);
  if (isLoading) return <p className="pas-muted" role="status">Đang tải bài dựng sẵn…</p>;
  const presets = data?.presets ?? [];
  const copies = sameCampaignFirst(data?.copies ?? [], campaignName);
  const shownCopies = allCopies ? copies : copies.slice(0, COPY_PREVIEW);
  const pick = (key: string, paper: NewPaper) => { setChosen(key); onStart(paper); };
  const waiting = (key: string) => busy && chosen === key;

  return (
    <section className="pas-start" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Chọn cách bắt đầu</h2>
      {isError && <p role="alert" className="pas-inline-error">{errorText(error, 'Không tải được bài dựng sẵn.')}</p>}
      <ul className="pas-presetcards">
        {presets.map((preset) => (
          <li key={preset.code}>
            <button
              type="button" disabled={busy} aria-busy={waiting(preset.code)}
              aria-labelledby={`${id}-${preset.code}`} aria-describedby={`${id}-${preset.code}-d ${id}-${preset.code}-b`}
              onClick={() => pick(preset.code, { source: 'PRESET', presetCode: preset.code })}
            >
              <ol className="pas-pthumb" id={`${id}-${preset.code}-b`} aria-label="Các khối">
                {preset.sectionKinds.map((kind, i) => (
                  <li key={`${kind}-${i}`}><i aria-hidden="true">{i + 1}</i><BlockIcon kind={kind} size="sm" />{blockInfo(kind).label}</li>
                ))}
              </ol>
              <span className="pas-presetcards__title">
                <b id={`${id}-${preset.code}`}>{preset.title}</b>
                <Go waiting={waiting(preset.code)} />
              </span>
              <small id={`${id}-${preset.code}-d`}>{preset.description}</small>
            </button>
          </li>
        ))}
        <li>
          <button
            type="button" className="pas-presetcards__blank" disabled={busy} aria-busy={waiting('BLANK')}
            aria-labelledby={`${id}-blank`} aria-describedby={`${id}-blank-d`}
            onClick={() => pick('BLANK', { source: 'BLANK' })}
          >
            <span className="pas-pthumb pas-pthumb--blank" aria-hidden="true"><span><Plus size={15} />Khối</span></span>
            <span className="pas-presetcards__title">
              <b id={`${id}-blank`}>Bài trống</b>
              <Go waiting={waiting('BLANK')} />
            </span>
            <small id={`${id}-blank-d`}>Tự thêm từng khối theo ý bạn.</small>
          </button>
        </li>
      </ul>

      {copies.length > 0 && (
        <section className="pas-copysec" aria-labelledby={`${id}-copies`}>
          <h3 id={`${id}-copies`}>Chép bài đã soạn <span className="pas-count">{copies.length}</span></h3>
          <ul className="pas-copies" id={`${id}-copylist`}>
            {shownCopies.map((copy) => {
              const same = Boolean(campaignName) && copy.campaignName === campaignName;
              return (
                <li key={copy.id}>
                  <button type="button" disabled={busy} aria-busy={waiting(copy.id)} onClick={() => pick(copy.id, { source: 'COPY', copyFromId: copy.id })}>
                    <BlockKinds kinds={copy.sectionKinds} />
                    <span>
                      <b>{copy.title}</b>
                      <small>{[copy.departmentName, same ? null : copy.campaignName, formatDay(copy.updatedAt)].filter(Boolean).join(' · ')}</small>
                    </span>
                    {same && <em className="pas-copies__same">Cùng đợt</em>}
                    <Go waiting={waiting(copy.id)} />
                  </button>
                </li>
              );
            })}
          </ul>
          {copies.length > COPY_PREVIEW && (
            <button type="button" className="pas-linkbtn" aria-expanded={allCopies} aria-controls={`${id}-copylist`} onClick={() => setAllCopies((v) => !v)}>
              {allCopies ? 'Thu gọn' : `Xem thêm ${copies.length - COPY_PREVIEW} bài`}
            </button>
          )}
        </section>
      )}
    </section>
  );
}

/** The arrow a card shows on hover, or the spinner while its paper is made. */
function Go({ waiting }: { waiting: boolean }) {
  return waiting
    ? <Loader2 className="pas-go pas-spin" size={16} aria-hidden="true" />
    : <ArrowRight className="pas-go" size={16} aria-hidden="true" />;
}
