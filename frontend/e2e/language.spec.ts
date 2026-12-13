import { expect, test } from "@playwright/test";
import { logIn, newPhone, watch } from "./people";

test("a page in Hindi stays in Hindi", async ({ page }) => {
  const problems: string[] = [];
  watch(page, problems);
  await page.goto("/privacy");
  await page.getByRole("button", { name: "हिंदी" }).click();
  await expect(page.getByRole("heading", { name: "आपकी प्राइवेसी" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await page.reload();
  await expect(page.getByRole("heading", { name: "आपकी प्राइवेसी" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("the app is in Hindi right after the notice", async ({ page }) => {
  await logIn(page, newPhone(), "/dashboard", "hi");
  await page.getByRole("heading", { name: "शुरू करने से पहले" }).waitFor();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "मंज़ूर है, आगे बढ़ें" }).click();
  await expect(page.getByRole("button", { name: "घर जोड़ें" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
});
