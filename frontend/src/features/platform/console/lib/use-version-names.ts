import { useCatalogVersions } from '@/hooks/use-platform-catalog';
import { versionNameOf } from './version-name';

/** Names a version by its number from the cached version list: "3", or "1.2" for a draft copied from version 1. */
export function useVersionNames(): (versionNo: number | null | undefined) => string {
  const items = useCatalogVersions().data?.items;
  return (versionNo) => versionNameOf(versionNo, items);
}
