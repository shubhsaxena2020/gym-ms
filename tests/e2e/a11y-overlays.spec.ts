import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { login, uniq, type Who } from "./helpers";

/**
 * Every modal overlay in the staff app: for each one, axe (open state), focus moves in, Tab and Shift+Tab stay inside,
 * Esc closes and gives focus back to the trigger, a correct accessible name, and a destructive action is never the default focus.
 * Data-driven: add a row to OVERLAYS to cover a new dialog.
 */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "390", width: 390, height: 844 },
];

type Overlay = {
  name: string;
  roles: Who[];
  /** Go to the page that has the trigger and return the trigger. */
  trigger: (page: Page) => Promise<Locator>;
  /** Accessible name of the dialog. */
  title: string | RegExp;
  /** Button (inside the dialog) that performs the destructive action; it must not hold focus on open. */
  destructive?: RegExp;
  phoneOnly?: boolean;
};

/** A fresh member with a Half-Yearly plan (freezable and transferable); returns its detail path. Seed members rarely have one. */
async function memberWithMembership(page: Page, tab: "overview" | "plans" | "progress" = "plans") {
  const u = uniq();
  await page.goto("/members/new");
  await page.getByLabel("Full name").fill(u.name);
  await page.getByLabel("Mobile number").fill(u.phone);
  await page.getByRole("button", { name: "Save & continue to billing" }).click();
  await page.getByTestId("sell-plan").click();
  await page.getByTestId("add-plan").selectOption({ label: "Half-Yearly (6+1 free) — ₹7,500" });
  await page.getByTestId("checkout").click();
  await expect(page).toHaveURL(/\/billing\//, { timeout: 30_000 });
  await page.getByRole("link", { name: u.name }).first().click();
  await expect(page).toHaveURL(/\/members\/[^/?]+/);
  const path = new URL(page.url()).pathname;
  await page.goto(`${path}?tab=${tab}`);
  await expect(page.getByRole("main")).toHaveCount(1);
  return path;
}

const memberTrigger = (label: string | RegExp, tab: "overview" | "plans" | "progress" = "plans") => async (page: Page) => {
  await memberWithMembership(page, tab);
  return page.getByRole("button", { name: label, exact: typeof label === "string" });
};

const OVERLAYS: Overlay[] = [
  {
    name: "Add lead",
    roles: ["owner", "desk"],
    trigger: async (page) => {
      await page.goto("/leads");
      return page.getByRole("button", { name: /Add lead/ });
    },
    title: "New enquiry",
  },
  { name: "Freeze", roles: ["owner", "manager"], trigger: memberTrigger("Freeze"), title: "Freeze membership" },
  { name: "Transfer", roles: ["owner", "manager"], trigger: memberTrigger("Transfer"), title: "Transfer remaining days" },
  { name: "Cancel membership", roles: ["owner", "manager"], trigger: memberTrigger("Cancel"), title: "Cancel membership", destructive: /^Cancel membership$/ },
  { name: "Add measurement", roles: ["owner", "manager"], trigger: memberTrigger(/Add measurement/, "progress"), title: "Body measurements" },
  {
    name: "Delete member (confirm)",
    roles: ["owner"],
    trigger: async (page) => {
      await memberWithMembership(page, "overview");
      return page.getByRole("button", { name: "Delete member" });
    },
    title: "Please confirm",
    destructive: /^Delete member$/,
  },
  {
    name: "Cancel booking (member confirm)",
    roles: ["member"],
    trigger: async (page) => {
      await page.goto("/m/classes");
      // the last bookable class: never inside the 2 h cancel cut-off, and leaves the first slots to the booking flow test
      const card = page.getByTestId("member-class").filter({ has: page.getByRole("button", { name: /^Book$/ }) }).last();
      await card.getByRole("button", { name: "Book" }).click();
      await expect(page.getByText(/Booked! See you|added to the waitlist/)).toBeVisible();
      // a toast mid fade-in reads as low contrast to axe; scan the settled page
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 20_000 });
      return page.getByTestId("member-class").filter({ has: page.getByRole("button", { name: /^Cancel$/ }) }).last().getByRole("button", { name: "Cancel" });
    },
    title: "Please confirm",
    destructive: /^Cancel$/,
  },
  {
    name: "Command palette",
    roles: ["owner", "desk"],
    trigger: async (page) => {
      await page.goto("/dashboard");
      return page.getByRole("button", { name: /Open command palette/ });
    },
    title: "Command palette",
  },
  {
    name: "Mobile menu",
    roles: ["owner", "desk"],
    trigger: async (page) => {
      await page.goto("/dashboard");
      return page.getByRole("button", { name: "Open menu" });
    },
    title: "Menu",
    phoneOnly: true,
  },
];

const inDialog = (page: Page) => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));

for (const o of OVERLAYS) {
  for (const role of o.roles) {
    for (const vp of VIEWPORTS) {
      if (o.phoneOnly && vp.width > 600) continue;
      test(`${o.name}: ${role} @ ${vp.name}`, async ({ page }) => {
        test.setTimeout(180_000);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await login(page, role);
        const trigger = await o.trigger(page);
        await expect(trigger).toBeVisible();
        await trigger.click();

        // accessible name, modal semantics
        const dialog = page.getByRole("dialog", { name: o.title });
        await expect(dialog).toBeVisible();
        await expect(dialog).toHaveCount(1);

        // focus moves in on open
        await expect.poll(() => inDialog(page), { message: "focus did not move into the dialog" }).toBe(true);

        // the destructive action is never what Enter would hit first
        if (o.destructive) {
          const focusedName = await page.evaluate(() => (document.activeElement?.textContent ?? "").trim());
          expect(focusedName, "destructive action holds the default focus").not.toMatch(o.destructive);
        }

        // axe while open (serious/critical)
        await page.waitForTimeout(250); // let the open animation finish so contrast is computed on the settled state
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), "axe serious/critical").toEqual([]);

        // Tab / Shift+Tab never leave
        for (let i = 0; i < 25; i++) {
          await page.keyboard.press("Tab");
          expect(await inDialog(page), `Tab ${i + 1} left the dialog`).toBe(true);
        }
        for (let i = 0; i < 25; i++) {
          await page.keyboard.press("Shift+Tab");
          expect(await inDialog(page), `Shift+Tab ${i + 1} left the dialog`).toBe(true);
        }

        // Esc closes and focus returns to the trigger
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
        await expect(trigger).toBeFocused();
      });
    }
  }
}

test.describe("member portal has no dialogs, but its disclosure and the member picker popup are clean", () => {
  test("member @ 390: personal QR disclosure open is axe-clean", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, "member");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const toggle = page.locator("main button[aria-expanded]").first();
    if (await toggle.count()) {
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
    }
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });

  for (const vp of VIEWPORTS) {
    test(`member picker listbox (inside Transfer) @ ${vp.name} is axe-clean`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await login(page, "owner");
      await (await memberTrigger("Transfer")(page)).click();
      const dialog = page.getByRole("dialog", { name: "Transfer remaining days" });
      const input = dialog.getByRole("combobox", { name: "Search member" });
      await input.fill("FBC");
      await expect(dialog.getByRole("listbox")).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
});

/** Detail pages, scanned explicitly per role (the list-discovery scan in a11y-pages.spec.ts takes only the first link). */
const DETAIL_PAGES: { name: string; list: string; link: RegExp }[] = [
  { name: "member", list: "/members", link: /^\/members\/[^/]+$/ },
  { name: "billing", list: "/billing", link: /^\/billing\/[^/]+$/ },
  { name: "class", list: "/classes", link: /^\/classes\/[^/]+$/ },
  { name: "lead", list: "/leads", link: /^\/leads\/[^/]+$/ },
];
for (const role of ["manager", "desk"] as Who[]) {
  for (const vp of VIEWPORTS) {
    test(`detail pages axe-clean: ${role} @ ${vp.name}`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await login(page, role);
      const bad: string[] = [];
      let reached = 0;
      for (const d of DETAIL_PAGES) {
        await page.goto(d.list);
        const hrefs = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
        const href = [...new Set(hrefs)].find((h) => d.link.test(h) && !/\/(new|manage|day-close)$/.test(h));
        if (!href) {
          console.log(`DETAIL ${role} @ ${vp.name} ${d.name}: no ${d.list} link for this role`);
          continue;
        }
        await page.goto(href);
        await expect(page.getByRole("main")).toHaveCount(1);
        reached++;
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        for (const v of violations.filter((x) => x.impact === "serious" || x.impact === "critical")) bad.push(`${d.name} ${href} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
      }
      expect(reached, "detail pages reached").toBeGreaterThanOrEqual(3);
      expect(bad).toEqual([]);
    });
  }
}
