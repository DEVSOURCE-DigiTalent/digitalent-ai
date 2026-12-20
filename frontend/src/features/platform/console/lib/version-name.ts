// How the console names a catalog version: never "v3" (mirrors the backend's PlatformCatalogVersionName).
// A published (or retired) version goes by its number: "Phiên bản 3", the number companies see too. Publishing always
// gives the next number (1, 2, 3… with no gap).
// A draft goes by the version it was copied from and its place, by creation time, among the versions copied from it:
// the first draft copied from version 1 is "1.1", the next "1.2"; one of them published keeps its place, so the others
// keep their names, and the first draft copied from a newly published version 2 is "2.1" whatever older drafts exist.
// A draft's internal number may move when another one is published; its name does not. Deleting a draft closes the
// gap: the ones copied after it from the same version move up one place.

export interface NamedVersion {
  versionNo: number;
  status?: string;
  basedOnVersionNo?: number | null;
  createdAt?: string | null;
}

const createdTime = (v: NamedVersion) => (v.createdAt ? Date.parse(v.createdAt) : Number.NaN);

/** True when `a` was created before `b` (same time: lower number first). */
function createdBefore(a: NamedVersion, b: NamedVersion): boolean {
  const ta = createdTime(a);
  const tb = createdTime(b);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta < tb;
  return a.versionNo < b.versionNo;
}

/** "3" for a published version, "1.2" for the second version copied from version 1 (`all` = every version known). */
export function versionName(version: NamedVersion, all: readonly NamedVersion[] = []): string {
  const base = version.basedOnVersionNo;
  if (version.status !== 'DRAFT' || base == null) return String(version.versionNo);
  const before = all.filter((v) => v.versionNo !== version.versionNo && v.basedOnVersionNo === base && createdBefore(v, version)).length;
  return `${base}.${before + 1}`;
}

/** The name of version `versionNo` looked up in the list (a draft needs its place among the list). */
export function versionNameOf(versionNo: number | null | undefined, versions: readonly NamedVersion[] | undefined): string {
  if (versionNo == null) return '—';
  const found = versions?.find((v) => v.versionNo === versionNo);
  return found ? versionName(found, versions) : String(versionNo);
}

/** The name the next draft will get: a copy of the version in use, after every version already copied from it. */
export function nextDraftName(versions: readonly NamedVersion[], currentVersionNo: number | null | undefined): string {
  if (currentVersionNo == null) return String(Math.max(0, ...versions.map((v) => v.versionNo)) + 1);
  return `${currentVersionNo}.${versions.filter((v) => v.basedOnVersionNo === currentVersionNo).length + 1}`;
}
