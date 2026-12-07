import type { SectionType } from './report-definition';

export function ReportBlockArtwork({ type }: { type: SectionType }) {
  return <span className="rs-block-artwork" data-artwork={type} aria-hidden="true">
    <i /><i /><i />
  </span>;
}
