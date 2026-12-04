import { expect, test } from "@playwright/test";
import { login, uniq } from "./helpers";

test("front desk: register member → sell plan with part payment → collect balance → check in", async ({ page }) => {
  test.slow();
  const u = uniq();
  await login(page, "desk");
  await page.goto("/members/new");
  await page.getByLabel("Full name").fill(u.name);
  await page.getByLabel("Mobile number").fill(u.phone);
  await page.getByRole("button", { name: "Save & continue to billing" }).click();
  await expect(page.getByTestId("member-name")).toHaveText(u.name, { timeout: 30_000 });
  await page.getByTestId("sell-plan").click();
  await expect(page.getByTestId("picked-member")).toContainText(u.name);
  await page.getByTestId("add-plan").selectOption({ label: "Half-Yearly (6+1 free) — ₹7,500" });
  await expect(page.getByTestId("pos-total")).toHaveText("₹7,500");
  await page.getByTestId("pay-amount").fill("5000");
  await page.getByRole("radio", { name: "cash" }).click();
  await page.getByTestId("checkout").click();
  await expect(page).toHaveURL(/\/billing\/[0-9a-f-]{36}\?new=1/, { timeout: 30_000 });
  const doc = page.getByTestId("invoice-doc");
  await expect(doc).toContainText("Tax invoice");
  await expect(doc).toContainText("Balance due");
  await expect(doc).toContainText("₹2,500");
  await page.getByLabel(/Amount ₹/).fill("2500");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Payment recorded")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^paid$/i).first()).toBeVisible();
  // Check in at the desk by member mobile number; second attempt is a duplicate.
  await page.goto("/attendance");
  await page.getByTestId("scan-input").fill(u.phone);
  await page.getByRole("button", { name: "Check in" }).click();
  await expect(page.getByTestId("checkin-result")).toContainText("checked in at");
  await page.getByTestId("scan-input").fill(u.phone);
  await page.getByRole("button", { name: "Check in" }).click();
  await expect(page.getByTestId("checkin-result")).toContainText("already checked in");
});

test("blocked check-in for a member without a plan; manager override works", async ({ page }) => {
  const u = uniq();
  await login(page, "manager");
  await page.goto("/members/new");
  await page.getByLabel("Full name").fill(u.name);
  await page.getByLabel("Mobile number").fill(u.phone);
  await page.getByRole("button", { name: "Save & continue to billing" }).click();
  await expect(page.getByTestId("member-name")).toHaveText(u.name, { timeout: 30_000 });
  await page.goto("/attendance");
  await page.getByTestId("scan-input").fill(u.phone);
  await page.getByRole("button", { name: "Check in" }).click();
  await expect(page.getByTestId("checkin-result")).toContainText("blocked");
  await page.getByLabel("Override reason").fill("Paying at the counter now");
  await page.getByRole("button", { name: "Override & check in" }).click();
  await expect(page.getByTestId("checkin-result")).toContainText("Override");
});

test("manager: freeze and unfreeze a half-yearly membership", async ({ page }) => {
  test.slow();
  const u = uniq();
  await login(page, "manager");
  await page.goto("/members/new");
  await page.getByLabel("Full name").fill(u.name);
  await page.getByLabel("Mobile number").fill(u.phone);
  await page.getByRole("button", { name: "Save & continue to billing" }).click();
  await page.getByTestId("sell-plan").click();
  await page.getByTestId("add-plan").selectOption({ label: "Half-Yearly (6+1 free) — ₹7,500" });
  await page.getByTestId("checkout").click();
  await expect(page).toHaveURL(/\/billing\//, { timeout: 30_000 });
  await page.getByRole("link", { name: u.name }).first().click();
  await page.getByRole("link", { name: "Memberships" }).click();
  await page.getByRole("button", { name: "Freeze" }).click();
  await page.getByLabel("Days").fill("7");
  await page.getByLabel("Reason").fill("Travelling (E2E)");
  await page.getByRole("dialog").getByRole("button", { name: "Freeze" }).click();
  await expect(page.getByText(/Frozen for 7 day/)).toBeVisible();
  await expect(page.locator('[data-status="frozen"]').first()).toBeVisible();
  await page.getByRole("button", { name: "Unfreeze" }).click();
  await expect(page.getByText(/Unfrozen/)).toBeVisible();
});

test("leads: add → follow up → convert to member → POS", async ({ page }) => {
  test.slow();
  const u = uniq();
  await login(page, "desk");
  await page.goto("/leads?new=1");
  await page.getByRole("dialog").getByLabel("Name").fill(u.name);
  await page.getByRole("dialog").getByLabel("Mobile").fill(u.phone);
  await page.getByRole("dialog").getByLabel("Goal").fill("Lose 5 kg");
  await page.getByRole("dialog").getByRole("button", { name: "Save lead" }).click();
  await expect(page.getByText("Lead added")).toBeVisible();
  await page.goto("/leads");
  await page.getByTestId("followups").getByRole("link", { name: u.name }).click();
  await expect(page.getByTestId("nba")).toBeVisible();
  await page.getByLabel("What happened?").fill("Called, coming for trial tomorrow");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Follow-up logged")).toBeVisible();
  await page.getByRole("button", { name: "Convert to member & sell plan" }).click();
  await expect(page).toHaveURL(/\/billing\/new\?member=/, { timeout: 30_000 });
  await expect(page.getByTestId("picked-member")).toContainText(u.name);
});

test("member books a class from the portal; front desk sees the roster", async ({ page, browser }) => {
  test.slow();
  await login(page, "member");
  await page.goto("/m/classes");
  // the last bookable class: far enough ahead that the 2 h cancel cut-off never depends on the time of day.
  // Keep its position, not its title: a weekly timetable repeats "07:00 · Zumba" on several days.
  const cards = page.getByTestId("member-class");
  await expect(cards.first()).toBeVisible();
  let idx = (await cards.count()) - 1;
  while (idx >= 0 && (await cards.nth(idx).getByRole("button", { name: /^Book$/ }).count()) === 0) idx--;
  expect(idx, "no bookable class on the member timetable").toBeGreaterThanOrEqual(0);
  const booked = cards.nth(idx);
  await booked.getByRole("button", { name: "Book" }).click();
  await expect(page.getByText(/Booked! See you|added to the waitlist/)).toBeVisible();
  await expect(booked.getByRole("button", { name: "Cancel" })).toBeVisible();
  await booked.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog", { name: "Please confirm" }).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Booking cancelled")).toBeVisible();
  const ctx = await browser.newContext();
  const staff = await ctx.newPage();
  await login(staff, "desk");
  await staff.goto("/classes");
  await expect(staff.getByTestId("timetable")).toBeVisible();
  await ctx.close();
});

test("entrance QR → member phone check-in", async ({ page, browser }) => {
  test.slow();
  await login(page, "desk");
  const resP = page.waitForResponse((r) => r.url().includes("/api/kiosk/qr"));
  await page.goto("/kiosk");
  const { url } = (await (await resP).json()) as { url: string };
  await expect(page.getByTestId("kiosk-qr").locator("svg")).toBeVisible();
  const ctx = await browser.newContext();
  const phone = await ctx.newPage();
  await login(phone, "member");
  await phone.goto(new URL(url).pathname + new URL(url).search);
  await expect(phone.getByTestId("qr-result")).toContainText(/checked in/i, { timeout: 30_000 });
  // The login-free entrance display link shows the code; a wrong key is a 404.
  const displayHref = await page.getByTestId("display-link").getAttribute("href");
  const anon = await browser.newContext();
  const tv = await anon.newPage();
  await tv.goto(displayHref!);
  await expect(tv.getByTestId("kiosk-qr").locator("svg")).toBeVisible();
  const bad = await tv.goto(displayHref!.replace(/k=[^&]+/, "k=wrong"));
  expect(bad?.status()).toBe(404);
  await anon.close();
  // A tampered token is rejected.
  await phone.goto(new URL(url).pathname + new URL(url).search.replace(/t=[^&]+/, "t=AAAAAAAAAAAAAAAAAAAAAA"));
  await expect(phone.getByTestId("qr-result")).toContainText(/expired/);
  await ctx.close();
});

test("trainer logs a PT session and sees commission", async ({ page }) => {
  await login(page, "trainer");
  await page.goto("/pt");
  await expect(page.getByTestId("commission-total")).toBeVisible();
  const pkg = page.getByTestId("pt-packages");
  if (await pkg.getByRole("button", { name: "Log session now" }).count()) {
    await pkg.getByRole("button", { name: "Log session now" }).first().click();
    await expect(page.getByText(/Session completed|All sessions/)).toBeVisible();
  }
});

test("trainer drafts a workout plan (AI or template fallback)", async ({ page }) => {
  await login(page, "trainer");
  await page.goto("/members?q=FBC-0001&mine=0");
  await page.getByTestId("members-table").getByRole("link").first().click();
  await page.getByRole("link", { name: "Workout & diet" }).click();
  await page.getByRole("button", { name: "Generate draft" }).click();
  await expect(page.getByText(/draft created/)).toBeVisible({ timeout: 60_000 });
});

test("owner: reports, CSV export, AI assistant, WhatsApp, audit", async ({ page }) => {
  test.slow();
  await login(page, "owner");
  await page.goto("/reports");
  await expect(page.getByTestId("gst-table")).toBeVisible();
  await expect(page.getByTestId("churn-table")).toBeVisible();
  const csv = await page.request.get("/api/reports/csv?kind=gst&from=2026-01-01&to=2026-12-31");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  await page.goto("/ai");
  await page.getByRole("button", { name: "How much did we collect this month?" }).click();
  await expect(page.getByTestId("ask-answer")).toContainText(/₹|collect/i, { timeout: 60_000 });
  await page.goto("/messages?list=renewal");
  const wa = page.getByTestId("wa-list").getByTestId("wa-link").first();
  if (await wa.count()) {
    const href = await wa.getAttribute("href");
    const r = await page.request.get(href!, { maxRedirects: 0 });
    expect(r.status()).toBe(307);
    expect(r.headers()["location"]).toMatch(/^https:\/\/wa\.me\/91\d{10}\?text=/);
  }
  await page.goto("/audit");
  await expect(page.getByTestId("audit-table")).toContainText("auth.login");
});

test("owner: settings change is reflected in the app", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/settings?tab=gym");
  const tagline = page.getByLabel("Tagline");
  const original = await tagline.inputValue();
  await tagline.fill("E2E tagline check");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText("E2E tagline check").first()).toBeVisible();
  await page.goto("/settings?tab=gym");
  await page.getByLabel("Tagline").fill(original);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
});

test("invalid input is rejected with field errors", async ({ page }) => {
  await login(page, "desk");
  await page.goto("/members/new");
  await page.getByLabel("Full name").fill("A");
  await page.getByLabel("Mobile number").fill("12345");
  await page.getByRole("button", { name: "Save & continue to billing" }).click();
  await expect(page.getByText("Enter a valid 10-digit Indian mobile number")).toBeVisible();
  await expect(page.getByText("Enter the full name")).toBeVisible();
});

test("public enquiry form creates a lead", async ({ page }) => {
  const u = uniq();
  await page.goto("/enquire");
  await page.getByLabel("Your name").fill(u.name);
  await page.getByLabel("Mobile number").fill(u.phone);
  await page.waitForTimeout(3000); // time trap
  await page.getByRole("button", { name: "Request a call back" }).click();
  await expect(page.getByText(/Thanks! Our team/)).toBeVisible();
});
