import { useId, useState } from 'react';
import { Film, HandMetal } from 'lucide-react';
import { toast } from 'sonner';
import type { BlockInput, CatalogBlock, CatalogCourseDetail, VideoVersion } from '@/services/platform-catalog.service';
import { errorMessage } from '../components/pulse-format';
import { chosenVersion } from './video-version';
import './video-version.css';

const OPTIONS: { value: VideoVersion; label: string; icon: typeof Film }[] = [
  { value: 'ORIGINAL', label: 'Video gốc', icon: Film },
  { value: 'SIGN_LANGUAGE', label: 'Video cho người khiếm thính', icon: HandMetal },
];

/**
 * Company version of a course (R&D or the owner): when the platform video of a block has a published sign-language
 * video, pick which one employees get first. They can still switch sign language on or off in the lesson.
 */
export function VideoVersionChoice({ block, save, disabled = false }: {
  block: CatalogBlock;
  save: (body: BlockInput) => Promise<CatalogCourseDetail>;
  disabled?: boolean;
}) {
  const name = useId();
  // The pick shows at once; it falls back to the saved choice if the save fails.
  const [pending, setPending] = useState<VideoVersion | null>(null);
  const saved = chosenVersion(block);
  const chosen = pending ?? saved;
  const saving = pending !== null;

  if (!block.signLanguage) {
    // Chosen once, then the sign-language video was taken down: employees get the original until it is back.
    return saved === 'SIGN_LANGUAGE'
      ? <p className="pa-vv-gone" role="status">Video cho người khiếm thính đã bị gỡ. Nhân viên đang xem video gốc.</p>
      : null;
  }

  const pick = async (value: VideoVersion) => {
    if (value === saved || saving) return;
    setPending(value);
    try {
      await save({ videoVersion: value === 'SIGN_LANGUAGE' ? value : null });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(null);
    }
  };

  return (
    <fieldset className="pa-vv" disabled={disabled || saving} aria-busy={saving}>
      <legend>Nhân viên xem</legend>
      <div className="pa-vv-options">
        {OPTIONS.map(({ value, label, icon: Icon }) => (
          <label key={value} className={`pa-vv-option${chosen === value ? ' is-chosen' : ''}`}>
            <input type="radio" name={name} value={value} checked={chosen === value} onChange={() => void pick(value)} />
            <span className="pa-vv-icon" aria-hidden="true"><Icon size={16} /></span>
            <span className="pa-vv-label">{label}</span>
          </label>
        ))}
      </div>
      <small className="pa-hint">Nhân viên vẫn bật, tắt được ngôn ngữ ký hiệu khi học.</small>
    </fieldset>
  );
}
