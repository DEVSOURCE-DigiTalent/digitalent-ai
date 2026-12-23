import type { CatalogBlock, VideoVersion } from '@/services/platform-catalog.service';

/** The version a block's video plays first for employees (company version of a course). */
export const chosenVersion = (block: CatalogBlock): VideoVersion =>
  block.videoVersion === 'SIGN_LANGUAGE' ? 'SIGN_LANGUAGE' : 'ORIGINAL';
