import type { AssetCategory, Diagnosis, HomeDetail } from "@/types/api";

/** What the homeowner has told us about a problem. */
export interface Issue {
  category: AssetCategory | null;
  /** "asset:<id>", "room:<id>" or empty. */
  place: string;
  description: string;
}

export const EMPTY_ISSUE: Issue = { category: null, place: "", description: "" };

/** Everything a repair needs, whether or not the AI looked at the problem. */
export interface IssueSummary {
  category: AssetCategory;
  assetId: string | null;
  description: string;
  diagnosis: Diagnosis | null;
}

export const assetIdOf = (issue: Issue) =>
  issue.place.startsWith("asset:") ? issue.place.slice("asset:".length) : null;

/** Repairs belong to a home or an appliance, so a bare room is written into the text. */
export function describe(issue: Issue, home: HomeDetail): string {
  const room = home.rooms.find(({ id }) => issue.place === `room:${id}`);
  const text = issue.description.trim();
  return room ? `${text}\nRoom: ${room.name}` : text;
}

export const isComplete = (issue: Issue): issue is Issue & { category: AssetCategory } =>
  issue.category !== null && issue.description.trim().length >= 3;

/** The first sentence or line, short enough for a list. */
export function titleFrom(description: string): string {
  const first = description.trim().split(/\n|(?<=[.!?])\s/)[0];
  return first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first;
}
