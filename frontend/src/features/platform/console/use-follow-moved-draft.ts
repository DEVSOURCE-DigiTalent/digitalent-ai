import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useCatalogVersions } from '@/hooks/use-platform-catalog';
import { useCourseHistoryStore } from '../builder/course-history';
import { versionNameOf } from './lib/version-name';

/**
 * Publishing a draft under the next number moves a draft holding that number to a new one (its name, "1.1", stays).
 * A page open on the moved draft would then show the version now at its old number — or nothing — so this follows the
 * draft by id: once the page at `versionNo` no longer is the draft it showed (another version, or not found), it reads
 * the version list again and opens the same page of the draft under its new number, undo steps included.
 *
 * @param shown id and status of the version the page shows now (undefined while loading or after an error)
 * @param failed the page could not be read (a course only that draft has is not found at the old number)
 */
export function useFollowMovedDraft(versionNo: number, shown: { versionId?: string; status?: string } | undefined, failed: boolean) {
  const navigate = useNavigate();
  const location = useLocation();
  const versions = useCatalogVersions();
  const seen = useRef<{ no: number; id: string } | null>(null);

  useEffect(() => {
    if (shown?.versionId && shown.status === 'DRAFT' && seen.current?.no !== versionNo) {
      seen.current = { no: versionNo, id: shown.versionId };
    }
  }, [shown?.versionId, shown?.status, versionNo]);

  const draft = seen.current?.no === versionNo ? seen.current : null;
  const lost = Boolean(draft) && (failed || (shown?.versionId != null && shown.versionId !== draft?.id));
  const { refetch } = versions;

  useEffect(() => {
    if (lost) void refetch();
  }, [lost, refetch]);

  useEffect(() => {
    if (!lost || !draft) return;
    const items = versions.data?.items;
    const moved = items?.find((v) => v.versionId === draft.id);
    if (!moved || moved.versionNo === versionNo || moved.status !== 'DRAFT') return;
    useCourseHistoryStore.getState().moveVersion(versionNo, moved.versionNo);
    toast.info(`Bản nháp ${versionNameOf(moved.versionNo, items)} vừa được đổi số vì có bản khác được công bố. Đã mở lại đúng bản nháp.`);
    const path = location.pathname.replace(new RegExp(`/versions/${versionNo}(?=/|$)`), `/versions/${moved.versionNo}`);
    navigate(`${path}${location.search}`, { replace: true });
  }, [lost, draft, versions.data, versionNo, location.pathname, location.search, navigate]);
}
