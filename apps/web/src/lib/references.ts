import type { Project } from "./api";

/** Mirrors the domain: a reference can be removed only once no Character sheet or Location plate lists it. */
export function referenceUsers(
  referenceId: string,
  project: Pick<Project, "characters" | "locations">,
): string[] {
  const sheets = (project.characters ?? []).flatMap((c) =>
    c.looks.filter((l) => l.sheetReferenceIds.includes(referenceId)).map((l) => `${c.name}'s ${l.name} sheet`),
  );
  const plates = (project.locations ?? [])
    .filter((l) => l.plateReferenceIds.includes(referenceId))
    .map((l) => `the ${l.name} plate`);
  return [...sheets, ...plates];
}
