import { type Browser, expect, type Page, test } from "@playwright/test";
import { DEMO_REVIEWER, logIn, newPhone, watch } from "./people";

const PHOTOS = "../backend/scripts/demo_media";
const PHONE = { viewport: { width: 375, height: 760 }, isMobile: true, hasTouch: true };

test("a family checks, approves and finishes a quote", async ({ browser, page: family }) => {
  const problems: string[] = [];
  watch(family, problems);

  await test.step("the family agrees to the notice and adds the parent's home", async () => {
    await logIn(family, newPhone(), "/dashboard");
    await family.getByRole("heading", { name: "Before you start" }).waitFor();
    await family.getByRole("checkbox").check();
    await family.getByRole("button", { name: "Agree and continue" }).click();
    await family.getByRole("button", { name: "Add your home" }).click();
    const form = family.getByRole("dialog");
    await form.getByLabel("What do you call it?").fill("Amma's flat");
    await form.getByLabel("Street and area").fill("4th Cross, Jayanagar");
    await form.getByLabel("City").fill("Bengaluru");
    await form.getByRole("button", { name: "Add home" }).click();
    await expect(family.getByRole("heading", { name: "Amma's flat" })).toBeVisible();
  });

  await test.step("the family starts a check", async () => {
    await family.goto("/quotes");
    await family.getByRole("button", { name: "Start a Quote Check" }).click();
    const form = family.getByRole("dialog");
    await form.getByLabel("Brand").fill("Voltas");
    await form.getByLabel("Type", { exact: true }).selectOption("SPLIT");
    await form.getByLabel("Size").selectOption("1.5");
    await form.getByLabel("Inverter AC").selectOption("yes");
    await form.getByLabel("Bought around").selectOption({ index: 4 });
    await expect(form.getByText(/A Quote Check costs ₹149/)).toBeVisible();
    await form.getByLabel(/I allow photos/).check();
    await form.getByRole("button", { name: "Get the technician's link" }).click();
    await family.waitForURL(/\/quotes\/[0-9a-f-]{36}$/);
  });
  const link = await family.locator("p", { hasText: "/q/" }).last().innerText();
  const quoteId = family.url().split("/").pop();

  await test.step("the technician sends the quote", () => sendQuote(browser, link, problems));
  await test.step("a reviewer finds it overpriced", () => judge(browser, quoteId!, problems));

  await test.step("the family sees the verdict and approves", async () => {
    await expect(family.getByRole("heading", { name: "Overpriced" })).toBeVisible();
    await family.getByRole("button", { name: /^Approve/ }).click();
    const dialog = family.getByRole("dialog");
    await expect(dialog.getByText("HomeCare's fee of ₹149 is due")).toBeVisible();
    await dialog.getByRole("button", { name: /^Approve/ }).click();
  });

  await test.step("the family pays HomeCare's fee", async () => {
    await family.getByRole("button", { name: "Pay ₹149 to HomeCare" }).click();
    await family.getByRole("button", { name: "Pretend to pay ₹149" }).click();
    await expect(family.getByRole("heading", { name: "Fee paid" })).toBeVisible();
    await family.getByRole("link", { name: "Back to the quote" }).click();
  });

  await test.step("the family says how it went", async () => {
    await family.getByText("Yes, fixed", { exact: true }).click();
    await family.getByLabel("Paid to the technician so far").fill("5000");
    await family.getByRole("button", { name: "Finish the check" }).click();
    await expect(family.getByRole("heading", { name: /Fixed, for .* less/ })).toBeVisible();
  });

  await test.step("the family deletes the account", async () => {
    await family.goto("/account");
    await family.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = family.getByRole("dialog");
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Delete my account" }).click();
    await family.waitForURL("/");
  });

  expect(problems).toEqual([]);
});

async function openPage(browser: Browser, problems: string[], options = {}): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  watch(page, problems);
  return page;
}

async function sendQuote(browser: Browser, link: string, problems: string[]) {
  const phone = await openPage(browser, problems, PHONE);
  await phone.goto(link);
  await phone.getByRole("button", { name: "Start", exact: true }).click();
  // The parent's own yes comes before any photo.
  await phone.getByLabel(/I live here/).check();
  await phone.getByRole("button", { name: "I agree, continue" }).click();
  for (const [index, [field, file]] of [
    ["Photo of the quote", "quote_first.jpg"],
    ["Photo of the gauge", "gauge.jpg"],
  ].entries()) {
    const input = phone.getByLabel(`${field}: Choose from gallery`).first();
    await input.setInputFiles(`${PHOTOS}/${file}`);
    await expect(phone.getByText("From the gallery, not live")).toHaveCount(index + 1);
  }
  for (const [index, [item, amount]] of [
    ["leak_fix_brazing", "1500"],
    ["gas_refill_R32", "5500"],
  ].entries()) {
    const add = index === 0 ? "Type the items" : "Add another item";
    await phone.getByRole("button", { name: add }).click();
    await phone.getByLabel("Item", { exact: true }).nth(index).selectOption(item);
    await phone.getByLabel("Amount").nth(index).fill(amount);
  }
  await phone.getByRole("button", { name: "Send to the family" }).click();
  await expect(phone.getByRole("heading", { name: "Sent to the family" })).toBeVisible();
  await phone.context().close();
}

async function judge(browser: Browser, quoteId: string, problems: string[]) {
  const reviewer = await openPage(browser, problems);
  await logIn(reviewer, DEMO_REVIEWER, "/reviews");
  await reviewer.goto(`/reviews/${quoteId}`);
  await reviewer.getByRole("button", { name: "Start checking" }).click();
  const item = (index: number) => reviewer.locator("form > ul > li").nth(index);
  await item(0).getByText("Fair", { exact: true }).last().click();
  await item(1).getByText("Overpriced", { exact: true }).last().click();
  await item(1).getByLabel("Fair from").fill("2500");
  await item(1).getByLabel("Fair up to").fill("3500");
  await item(1).getByLabel("Reason").fill("This job usually costs less in this city.");
  await reviewer.getByLabel("Why, in plain words").fill("The gas costs more than it usually does.");
  await reviewer
    .getByLabel("What to ask the technician")
    .fill("Can you bring the price into the fair range?");
  await reviewer.getByRole("button", { name: "Send the verdict" }).click();
  await reviewer.getByRole("button", { name: "Send to the family" }).click();
  await expect(reviewer.getByRole("heading", { name: "Verdict sent" })).toBeVisible();
  await reviewer.context().close();
}
