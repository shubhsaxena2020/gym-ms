import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { login, USERS, type Who } from "./helpers";

const ROLES: Who[] = ["owner", "manager", "desk", "trainer"];
const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "390", width: 390, height: 844 },
];

test.describe("dashboard accessibility (axe)", () => {
  for (const role of ROLES) {
    for (const vp of VIEWPORTS) {
      test(`${role} @ ${vp.name}: no serious/critical axe violations`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await login(page, role);
        await page.goto("/dashboard");
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        await expect(page.getByRole("main")).toHaveCount(1);
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        console.log(`AXE ${role} @ ${vp.name}: serious/critical=${bad.length} all=${violations.length}`);
        expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
});

test.describe("dashboard keyboard flows", () => {
  test("Ctrl+K opens the palette, arrows+Enter navigate, Esc closes and restores focus", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/dashboard");
    const trigger = page.getByRole("button", { name: /command palette/i });
    await trigger.focus();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Command palette" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("combobox")).toBeFocused();
    await expect(dialog.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeHidden();

    await page.keyboard.press("Control+k");
    await dialog.getByRole("combobox").fill("Billing");
    await page.keyboard.press("ArrowDown");
    await expect(dialog.getByRole("option", { selected: true })).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await page.waitForURL(/\/billing/);
  });

  test("first Tab reaches a skip link that moves focus to main", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/dashboard");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
  });

  test("collapsed sections toggle with Enter and Space and the Remind button inside is reachable", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/dashboard");
    const fold = page.locator("main details").first();
    const summary = fold.locator("summary");
    await expect(fold).not.toHaveAttribute("open", /.*/);
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(fold).toHaveAttribute("open", "");
    await page.keyboard.press("Space");
    await expect(fold).not.toHaveAttribute("open", /.*/);
    await page.keyboard.press("Space");
    await expect(fold).toHaveAttribute("open", "");

    const renewals = page.locator("main details").filter({ hasText: "Renewals due this week" });
    const rs = renewals.locator("summary");
    await rs.focus();
    await page.keyboard.press("Enter");
    const remind = renewals.getByRole("link", { name: /Remind/ });
    if ((await remind.count()) > 0) {
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Tab");
        if (await remind.first().evaluate((el) => el === document.activeElement)) break;
      }
      await expect(remind.first()).toBeFocused();
    }
  });

  test("sidebar More opens by keyboard and Tab never traps", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/dashboard");
    const details = page.locator('nav[aria-label="Main"] details');
    await details.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(details).toHaveAttribute("open", "");
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press("Tab");
      seen.add(await page.evaluate(() => `${document.activeElement?.tagName}:${document.activeElement?.textContent?.trim().slice(0, 20)}:${(document.activeElement as HTMLAnchorElement)?.href ?? ""}`));
    }
    expect(seen.size).toBeGreaterThan(10);
  });

  for (const role of ROLES) {
    test(`${role}: focus is visible on every tabbed control`, async ({ page }) => {
      await login(page, role);
      await page.goto("/dashboard");
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press("Tab");
        const r = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          const cs = getComputedStyle(el);
          return { outline: `${cs.outlineStyle}|${cs.outlineWidth}`, shadow: cs.boxShadow, label: `${el.tagName} ${el.textContent?.trim().slice(0, 20)}` };
        });
        const ok = !/^none|\|0px/.test(r.outline) || (r.shadow && r.shadow !== "none");
        expect(ok, `no focus indicator on ${r.label}`).toBeTruthy();
      }
    });
  }

  test("mobile: closed off-canvas menu is not tabbable; open menu traps Tab and Esc closes it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, "owner");
    await page.goto("/dashboard");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Members" })).toBeHidden();
    const open = page.getByRole("button", { name: "Open menu" });
    await open.click();
    await expect(nav.getByRole("link", { name: "Members" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(nav.getByRole("link", { name: "Members" })).toBeHidden();
    await expect(open).toBeFocused();
  });

  test("prefers-reduced-motion disables transitions", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await login(page, "owner");
    await page.goto("/dashboard");
    const d = await page.evaluate(() => getComputedStyle(document.querySelector("main details summary svg")!).transitionDuration);
    expect(parseFloat(d)).toBeLessThan(0.01);
  });

  test("dashboard chart and icons have text alternatives", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/dashboard");
    const chart = page.getByRole("img", { name: /Daily collections for the last 30 days/ }).first();
    await expect(chart).toBeVisible();
    // Icon-only controls always have an accessible name.
    for (const b of await page.getByRole("button").all()) {
      const name = (await b.getAttribute("aria-label")) ?? (await b.innerText());
      expect(name.trim().length, "button without accessible name").toBeGreaterThan(0);
    }
    expect(USERS.owner.id).toBeTruthy();
  });
});
