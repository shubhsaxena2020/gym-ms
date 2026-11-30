import { expect, test } from "@playwright/test";
import { login, USERS } from "./helpers";

test("health endpoint", async ({ request }) => {
  const r = await request.get("/api/health");
  expect(r.ok()).toBeTruthy();
  expect((await r.json()).ok).toBe(true);
});

test("signed-out users are sent to login", async ({ page }) => {
  await page.goto("/members");
  await expect(page).toHaveURL(/\/login\?next=%2Fmembers/);
});

test("wrong password shows an error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email or mobile number").fill("owner@fbc.demo");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /Wrong|locked/ })).toBeVisible();
});

for (const who of ["owner", "manager", "desk", "trainer"] as const) {
  test(`${who} can sign in and sees the right role`, async ({ page }) => {
    await login(page, who);
    await expect(page.getByTestId("current-role")).toHaveText({ owner: "Owner", manager: "Manager", desk: "Front desk", trainer: "Trainer" }[who]);
  });
}

test("member signs in to the portal, not the staff app", async ({ page }) => {
  await login(page, "member");
  await expect(page.getByTestId("membership-card")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/m$/);
});

const FORBIDDEN: Record<"desk" | "trainer" | "manager", string[]> = {
  desk: ["/reports", "/settings", "/audit", "/staff", "/ai"],
  trainer: ["/billing", "/leads", "/reports", "/settings", "/messages", "/expenses"],
  manager: ["/audit"],
};
for (const [who, paths] of Object.entries(FORBIDDEN) as [keyof typeof FORBIDDEN, string[]][]) {
  test(`${who} is blocked from ${paths.join(", ")}`, async ({ page }) => {
    await login(page, who);
    for (const p of paths) {
      await page.goto(p);
      await expect(page.getByTestId("forbidden"), `${who} → ${p}`).toBeVisible();
    }
  });
}

test("front desk never sees medical notes or revenue", async ({ page }) => {
  await login(page, "desk");
  await expect(page.getByTestId("kpi-collected")).toHaveCount(0);
  await page.goto("/members?q=FBC-0001");
  await page.getByTestId("members-table").getByRole("link").first().click();
  await expect(page.getByTestId("member-name")).toBeVisible();
  await expect(page.getByText(/^Medical:/)).toHaveCount(0);
});

test("staff cannot open the member portal; members cannot call staff APIs", async ({ page, browser }) => {
  await login(page, "owner");
  await page.goto("/m");
  await expect(page).toHaveURL(/\/dashboard/);
  const ctx = await browser.newContext();
  const m = await ctx.newPage();
  await login(m, "member");
  const r = await m.request.get("/api/members/search?q=sh");
  expect(r.status()).toBe(403);
  const csv = await m.request.get("/api/reports/csv?kind=payments");
  expect(csv.status()).toBe(403);
  // IDOR: another member's invoice id from the staff side must 404 in the portal.
  await page.goto("/members?q=FBC-0002");
  await page.getByTestId("members-table").getByRole("link").first().click();
  await page.getByRole("link", { name: "Billing" }).last().click();
  const href = await page.locator('a[href^="/billing/"]').filter({ hasText: /FBC\// }).first().getAttribute("href");
  const other = await m.goto(`/m/payments/${href!.split("/").pop()}`);
  expect(other?.status()).toBe(404);
  await ctx.close();
  expect(USERS.member.id).toBeTruthy();
});
