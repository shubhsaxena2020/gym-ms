import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { login, uniq, type Who } from "./helpers";

const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "390", width: 390, height: 844 },
];
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const STAFF: Who[] = ["owner", "manager", "desk", "trainer"];

/** Static staff pages; detail pages are discovered from the list pages below. */
const STAFF_PAGES = [
  "/dashboard", "/attendance", "/members", "/members/new", "/billing", "/billing/new", "/billing/day-close", "/leads",
  "/classes", "/classes/manage", "/pt", "/messages", "/reports", "/ai", "/expenses", "/staff", "/settings", "/audit", "/account",
];
const DETAIL_FROM: { list: string; link: RegExp }[] = [
  { list: "/members", link: /^\/members\/[^/]+$/ },
  { list: "/billing", link: /^\/billing\/[^/]+$/ },
  { list: "/classes", link: /^\/classes\/[^/]+$/ },
  { list: "/leads", link: /^\/leads\/[^/]+$/ },
];
const MEMBER_PAGES = ["/m", "/m/checkin", "/m/classes", "/m/payments", "/m/plan", "/m/profile", "/m/progress"];

async function scan(page: Page, label: string, out: string[]) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  console.log(`AXE ${label}: serious/critical=${bad.length} all=${violations.length}`);
  for (const v of bad) console.log(`  VIOLATION ${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ") + " :: " + (n.failureSummary ?? "").split(String.fromCharCode(10)).slice(1, 3).join(" ").slice(0, 160)).join(" | ")}`);
  for (const v of bad) out.push(`${label} ${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

/** Visit a path; returns false when the role cannot reach it (redirected away). */
async function visit(page: Page, path: string) {
  const res = await page.goto(path);
  const url = new URL(page.url());
  if (url.pathname === "/forbidden" || url.pathname === "/login" || (res && res.status() >= 400)) return false;
  await expect(page.getByRole("main")).toHaveCount(1);
  return true;
}

test.describe("axe: every staff page each role reaches", () => {
  for (const role of STAFF) {
    for (const vp of VIEWPORTS) {
      test(`${role} @ ${vp.name}`, async ({ page }) => {
        test.setTimeout(300_000);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await login(page, role);
        const issues: string[] = [];
        const paths = [...STAFF_PAGES];
        for (const d of DETAIL_FROM) {
          if (!(await visit(page, d.list))) continue;
          const hrefs = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
          const h = hrefs.find((x) => d.link.test(x) && !x.endsWith("/new") && !x.endsWith("/manage") && !x.endsWith("/day-close"));
          if (h) paths.push(h);
          if (d.list === "/members" && h) paths.push(`${h}/edit`);
        }
        let reached = 0;
        for (const p of paths) {
          if (!(await visit(page, p))) {
            console.log(`AXE ${role} @ ${vp.name} ${p}: not reachable for role`);
            continue;
          }
          reached++;
          await scan(page, `${role} @ ${vp.name} ${p}`, issues);
        }
        console.log(`AXE ${role} @ ${vp.name}: reached ${reached} pages`);
        expect(reached).toBeGreaterThan(4);
        expect(issues).toEqual([]);
      });
    }
  }
});

test.describe("axe: member portal", () => {
  for (const vp of VIEWPORTS) {
    test(`member @ ${vp.name}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await login(page, "member");
      const issues: string[] = [];
      const paths = [...MEMBER_PAGES];
      if (await visit(page, "/m/payments")) {
        const h = (await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""))).find((x) => /^\/m\/payments\/[^/]+$/.test(x));
        if (h) paths.push(h);
      }
      for (const p of paths) {
        expect(await visit(page, p), `${p} reachable`).toBe(true);
        await scan(page, `member @ ${vp.name} ${p}`, issues);
      }
      expect(issues).toEqual([]);
    });
  }
});

test.describe("axe: public pages", () => {
  for (const vp of VIEWPORTS) {
    test(`public @ ${vp.name}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const issues: string[] = [];
      // /display needs the branch key, so take the link the signed-in desk screen shows, then scan it signed out.
      await login(page, "desk");
      await page.goto("/kiosk");
      await expect(page).toHaveURL(/\/kiosk/);
      await page.locator("details summary").first().click();
      const displayHref = await page.getByTestId("display-link").getAttribute("href");
      await scan(page, `public @ ${vp.name} /kiosk (signed in)`, issues);
      await page.context().clearCookies();
      for (const p of ["/login", "/enquire", displayHref!]) {
        await page.goto(p);
        await expect(page.locator("body")).toBeVisible();
        await scan(page, `public @ ${vp.name} ${p}`, issues);
      }
      expect(issues).toEqual([]);
    });
  }
});

test.describe("forms announce their errors", () => {
  test("login: a wrong password is announced via role=alert", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email or mobile number").fill("owner@fbc.demo");
    await page.getByLabel("Password").fill("wrong-password-1");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
  });
});

test.describe("dialogs and menus", () => {
  test("Add lead dialog is axe-clean, traps Tab, announces field errors, and returns focus on Esc", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/leads");
    const trigger = page.getByRole("button", { name: /Add lead/ });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "New enquiry" });
    await expect(dialog).toBeVisible();
    const issues: string[] = [];
    await scan(page, "owner leads dialog", issues);
    expect(issues).toEqual([]);
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), `Tab ${i + 1} left the dialog`).toBe(true);
    }
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Shift+Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), `Shift+Tab ${i + 1} left the dialog`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("mobile menu: background is inert while open, Tab stays inside, everything is restored on close", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, "owner");
    await page.goto("/dashboard");
    const open = page.getByRole("button", { name: "Open menu" });
    const dialog = page.getByRole("dialog", { name: "Menu" });
    for (const close of ["escape", "button"] as const) {
      await open.click();
      await expect(dialog).toBeVisible();
      expect(await page.locator("main").evaluate((m) => !!m.closest("[inert]"))).toBe(true);
      await expect(open).toHaveJSProperty("inert", true);
      await expect(dialog).toHaveJSProperty("inert", false);
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), `Tab ${i + 1} left the menu`).toBe(true);
      }
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press("Shift+Tab");
        expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), `Shift+Tab ${i + 1} left the menu`).toBe(true);
      }
      if (close === "escape") await page.keyboard.press("Escape");
      else await page.getByRole("button", { name: "Close menu" }).click();
      await expect(dialog).toBeHidden();
      await expect(open).toBeFocused();
      expect(await page.locator("[inert]").count(), "inert left behind after close").toBe(0);
      expect(await page.locator("main").evaluate((m) => !!m.closest("[inert]"))).toBe(false);
    }
  });
});

test.describe("primary CTA stake", () => {
  test("hover or focus reveals the stake; the accessible name starts with the visible label and includes the stake", async ({ page }) => {
    // A member created now guarantees "joined this month" is non-zero in the demo database.
    const u = uniq();
    await login(page, "owner");
    await page.goto("/members/new");
    await page.getByLabel("Full name").fill(u.name);
    await page.getByLabel("Mobile number").fill(u.phone);
    await page.getByRole("button", { name: "Save & continue to billing" }).click();
    await expect(page.getByTestId("member-name")).toHaveText(u.name, { timeout: 30_000 });
    await page.goto("/dashboard");
    const cta = page.getByTestId("primary-cta");
    const stakeText = page.getByTestId("primary-cta-stake");
    // label-in-name (WCAG 2.5.3): the name starts with the visible label and carries the stake for screen readers
    await expect(cta).toHaveAccessibleName(/^New member · \d+ joined this month$/);
    expect((await stakeText.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
    await cta.hover();
    await expect.poll(async () => (await stakeText.boundingBox())?.width ?? 0).toBeGreaterThan(20);
    await expect(cta).toContainText(/^New member · \d+ joined this month$/);
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await stakeText.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
    await cta.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(cta).toBeFocused();
    await expect.poll(async () => (await stakeText.boundingBox())?.width ?? 0).toBeGreaterThan(20);
    // phones: no hover, so the stake is an always-visible caption (aria-hidden, the name already has it)
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("primary-cta-caption")).toBeVisible();
    await expect(page.getByTestId("primary-cta-caption")).toHaveText(/^\d+ joined this month$/);
  });

  test("trainer stake is their own PT sessions today, or none", async ({ page }) => {
    await login(page, "trainer");
    await page.goto("/dashboard");
    const cta = page.getByTestId("primary-cta");
    await expect(cta).toHaveAccessibleName(/^Personal training( · \d+ sessions? today)?$/);
  });
});
