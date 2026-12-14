import { expect, type Page } from "@playwright/test";
import { demoCodes } from "../src/lib/demo-code";

/** Made by the backend's scripts/seed_demo.py. Without +91, as it is typed in the form. */
export const DEMO_REVIEWER = "0000000106";

/** A number that can't belong to anyone, so each run starts with a new family. */
export const newPhone = () => `00000${Math.floor(10_000 + Math.random() * 90_000)}`;

/** Logs in through the form. A development backend returns the code it would have sent. */
export async function logIn(page: Page, phone: string, landsOn: string, language = "en") {
  await page.goto("/login");
  const isHindi = language === "hi";
  if (isHindi) await page.getByRole("button", { name: "हिंदी" }).click();
  await page.getByLabel(isHindi ? "मोबाइल नंबर" : "Mobile number").fill(phone);
  const sent = page.waitForResponse((response) => response.url().endsWith("/auth/request-otp"));
  await page.getByRole("button", { name: isHindi ? "आगे बढ़ें" : "Continue" }).click();
  const { dev_otp } = await (await sent).json();
  if (!dev_otp) throw new Error("The backend is not in development mode");
  // Without SMS, the screen is the only place where a person can read it.
  await expect(page.getByText(dev_otp)).toBeVisible();
  await page.getByLabel(isHindi ? "6 अंकों का कोड" : "6-digit code").fill(dev_otp);
  if (phone === DEMO_REVIEWER) await secondStep(page);
  await page.waitForURL(`**${landsOn}`);
}

async function secondStep(page: Page) {
  // The code of half a minute ago may have been used by an earlier run, and works only once.
  for (const code of await demoCodes()) {
    const field = page.getByLabel("Code from the app");
    await expect(field).toBeEditable();
    const answer = page.waitForResponse((response) => response.url().endsWith("/auth/two-step"));
    await field.fill(code);
    if ((await answer).ok()) return;
  }
  throw new Error("No authenticator code worked. Was the demo data made?");
}

/** Collects what must never happen on a page: crashes, and anything the security rules blocked. */
export function watch(page: Page, problems: string[]) {
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) problems.push(message.text());
  });
}
