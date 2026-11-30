import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("member portal works on a phone @phone", async ({ page }) => {
  await login(page, "member");
  await expect(page.getByTestId("membership-card")).toBeVisible();
  await page.getByRole("button", { name: "Show my member code" }).click();
  await expect(page.getByTestId("personal-qr").locator("svg")).toBeVisible();
  for (const [label, testId] of [
    ["Classes", "member-class"],
    ["My plan", "member-workout"],
    ["Progress", "member-progress"],
    ["Payments", "member-invoices"],
  ] as const) {
    await page.getByRole("navigation", { name: "Member" }).getByRole("link", { name: label }).click();
    await expect(page.getByTestId(testId).first()).toBeVisible();
  }
  await page.getByTestId("member-invoices").getByRole("link").first().click();
  await expect(page.getByTestId("invoice-doc")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("staff app is usable on a phone @phone", async ({ page }) => {
  await login(page, "desk");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: "Members" }).click();
  await expect(page.getByTestId("members-table")).toBeVisible();
  await page.goto("/attendance");
  await expect(page.getByTestId("scan-input")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

/** Navigation timing: click through the sidebar and measure until the page heading is visible. */
test("navigation is fast @mobile", async ({ page }, info) => {
  test.slow();
  await login(page, "owner");
  const isMobile = info.project.name === "mobile";
  const routes = [
    ["Members", "/members"],
    ["Billing", "/billing"],
    ["Check-in desk", "/attendance"],
    ["Leads", "/leads"],
    ["Classes", "/classes"],
    ["Dashboard", "/dashboard"],
  ] as const;
  // Warm-up pass (first compile/cold start is not navigation speed).
  for (const [, path] of routes) await page.goto(path);
  const times: Record<string, number> = {};
  for (const [label, path] of routes) {
    if (isMobile) await page.getByRole("button", { name: "Open menu" }).click();
    const nav = isMobile ? page.getByRole("dialog", { name: "Menu" }) : page.getByRole("navigation", { name: "Main" }).first();
    const t = Date.now();
    await nav.getByRole("link", { name: label, exact: true }).click();
    await page.waitForURL((u) => u.pathname === path);
    await expect(page.locator("h1").first()).toBeVisible();
    times[path] = Date.now() - t;
  }
  console.log(`nav timings (${info.project.name}):`, JSON.stringify(times));
  info.annotations.push({ type: "nav-ms", description: JSON.stringify(times) });
  const budget = Number(process.env.NAV_BUDGET_MS ?? 2500);
  for (const [p, ms] of Object.entries(times)) expect(ms, `${p} took ${ms} ms`).toBeLessThan(budget);
});
