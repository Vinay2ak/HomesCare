/**
 * Android often closes the browser while the camera is open. What was already
 * done is kept for this tab, so the technician continues instead of starting over.
 */
export interface ProofDraft {
  before: string[];
  after: string[];
  parts: string[];
  bill: string[];
  amount: string;
  name: string;
  phone: string;
}

const EMPTY: ProofDraft = {
  before: [],
  after: [],
  parts: [],
  bill: [],
  amount: "",
  name: "",
  phone: "",
};
const keyOf = (token: string) => `homecare.proof.${token}`;

export function readDraft(token: string): ProofDraft {
  try {
    return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(keyOf(token)) ?? "{}") };
  } catch {
    return EMPTY;
  }
}

export const saveDraft = (token: string, draft: ProofDraft) =>
  sessionStorage.setItem(keyOf(token), JSON.stringify(draft));

export const clearDraft = (token: string) => sessionStorage.removeItem(keyOf(token));

/** The latest job's link, for the page that opens from the home screen. */
const LAST_JOB = "homecare.last-job";
export const rememberJob = (token: string) => localStorage.setItem(LAST_JOB, token);
export const lastJob = () => localStorage.getItem(LAST_JOB);
export function forgetJob(token: string) {
  if (lastJob() === token) localStorage.removeItem(LAST_JOB);
}
