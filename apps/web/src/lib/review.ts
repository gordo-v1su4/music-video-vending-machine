import type { Project, Reference } from "./api";

type Character = NonNullable<Project["characters"]>[number];
type Location = NonNullable<Project["locations"]>[number];
type ReviewProject = {
  references: Reference[];
  characters?: Character[];
  locations?: Location[];
  reviewedReferenceIds?: string[];
};

/** The house character sheet is 2688×1520; its right 38% is the headshot. */
export const SHEET = { width: 2688, height: 1520, headshotShare: 0.38 } as const;

/**
 * References in the three sections the References screen shows. A reference is a Character sheet
 * or a Location plate because a Look or Location lists it; everything else (keyframes, mood) is other.
 */
export function referenceSections(project: ReviewProject) {
  const byId = new Map(project.references.map((r) => [r.id, r]));
  const pick = (ids: string[]) => [...new Set(ids)].map((id) => byId.get(id)).filter((r): r is Reference => !!r);
  const sheets = pick((project.characters ?? []).flatMap((c) => c.looks.flatMap((l) => l.sheetReferenceIds)));
  const plates = pick((project.locations ?? []).flatMap((l) => l.plateReferenceIds)).filter((r) => !sheets.includes(r));
  const rest = project.references.filter((r) => !sheets.includes(r) && !plates.includes(r));
  // Inspiration pictures (the owner's original art) are look-only: shown small, never reviewed.
  const originals = rest.filter((r) => r.role === "inspiration");
  const other = rest.filter((r) => r.role !== "inspiration");
  return { sheets, plates, other, originals };
}

/** A group (faction) sheet is a line-up with no headshot panel. */
export function isGroupSheet(reference: Pick<Reference, "name">): boolean {
  return /\b(faction|group|crew|line-?up)\b/i.test(reference.name);
}

/** One card per Character: its first sheet and whether every Look is approved. */
/** Character cards: headshots first, then group sheets, each in story order. */
export function characterCards(project: ReviewProject) {
  const byId = new Map(project.references.map((r) => [r.id, r]));
  const cards = (project.characters ?? []).map((character) => {
    const sheet = character.looks.flatMap((l) => l.sheetReferenceIds).map((id) => byId.get(id)).find((r) => !!r) ?? null;
    return {
      character,
      sheet,
      approved: character.looks.length > 0 && character.looks.every((l) => l.approved),
      group: !!sheet && isGroupSheet(sheet),
    };
  });
  return [...cards.filter((c) => !c.group), ...cards.filter((c) => c.group)];
}

/** CSS background sizing that shows a house sheet's headshot, or a group sheet whole. */
export function headshotView(group: boolean) {
  if (group) return { crop: false, sizePercent: 100, position: "50% 50%", aspect: `${SHEET.width} / ${SHEET.height}` };
  const panel = Math.round(SHEET.width * SHEET.headshotShare);
  return {
    crop: true,
    sizePercent: Math.round((10000 / SHEET.headshotShare)) / 100,
    position: "100% 50%",
    aspect: `${panel} / ${SHEET.height}`,
  };
}

export function sheetSizeProblem(width: number, height: number): string | null {
  if (width === SHEET.width && height === SHEET.height) return null;
  return `This sheet is ${width}×${height}, not the house ${SHEET.width}×${SHEET.height}, so the headshot crop may be off.`;
}

export type PendingReview = {
  kind: "sheet" | "plate" | "keyframe";
  referenceId: string;
  label: string;
  reviewed: boolean;
  /** What approving this item approves, when it has an approval. */
  approve: { type: "approveLook"; lookId: string } | { type: "approveLocation"; locationId: string } | null;
};

/**
 * What waits for the owner's eyes: each sheet of an unapproved Look, each plate of an unapproved
 * Location, and each other reference (keyframes) not yet opened at full size.
 */
export function pendingReviews(project: ReviewProject): PendingReview[] {
  const reviewed = new Set(project.reviewedReferenceIds ?? []);
  const known = new Set(project.references.map((r) => r.id));
  const items: PendingReview[] = [];
  for (const c of project.characters ?? [])
    for (const l of c.looks)
      if (!l.approved)
        for (const id of l.sheetReferenceIds.filter((id) => known.has(id)))
          items.push({ kind: "sheet", referenceId: id, label: `${c.name}: ${l.name}`, reviewed: reviewed.has(id), approve: { type: "approveLook", lookId: l.id } });
  for (const l of project.locations ?? [])
    if (!l.approved)
      for (const id of l.plateReferenceIds.filter((id) => known.has(id)))
        items.push({ kind: "plate", referenceId: id, label: l.name, reviewed: reviewed.has(id), approve: { type: "approveLocation", locationId: l.id } });
  for (const r of referenceSections(project).other)
    if (!reviewed.has(r.id)) items.push({ kind: "keyframe", referenceId: r.id, label: r.name, reviewed: false, approve: null });
  return items;
}
