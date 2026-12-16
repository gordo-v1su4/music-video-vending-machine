import type { components } from "./generated/api";
import type { Project } from "./api";

export type Location = components["schemas"]["Location"];

/** Mirrors the domain: a Location is approvable once described and its plate has an exact reference. */
export function locationReadiness(location: Location, references: Project["references"]): string | null {
  if (!location.description.trim()) return "Describe its layout, materials and light first.";
  if (!location.plateReferenceIds.some((id) => references.some((r) => r.id === id && r.role === "exact")))
    return "Add an exact-constraint reference to its Location plate.";
  return null;
}

/** Production approval needs every Location plate approved; explain what is missing. */
export function locationPlanProblems(project: Pick<Project, "locations">): string[] {
  const pending = (project.locations ?? []).filter((l) => !l.approved).length;
  return pending ? [`${pending} Location ${pending === 1 ? "plate needs" : "plates need"} approval.`] : [];
}

/** A changed Location loses approval in the domain, so the UI drops it before saving. */
export function withEdit(location: Location, edit: Partial<Omit<Location, "id" | "approved">>): Location {
  const next = { ...location, ...edit };
  return JSON.stringify(next) === JSON.stringify(location) ? location : { ...next, approved: false };
}
