import { expect, type Page } from "@playwright/test";

export const USERS = {
  owner: { id: "owner@fbc.demo", pw: "Owner@2026", home: /\/dashboard/ },
  manager: { id: "manager@fbc.demo", pw: "Manager@2026", home: /\/dashboard/ },
  desk: { id: "desk@fbc.demo", pw: "Desk@2026", home: /\/dashboard/ },
  trainer: { id: "trainer@fbc.demo", pw: "Trainer@2026", home: /\/dashboard/ },
  member: { id: "9000010001", pw: "Member@2026", home: /\/m$/ },
} as const;
export type Who = keyof typeof USERS;

export async function login(page: Page, who: Who) {
  const u = USERS[who];
  await page.goto("/login");
  await page.getByLabel("Email or mobile number").fill(u.id);
  await page.getByLabel("Password").fill(u.pw);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(u.home, { timeout: 45_000 });
}

/** Unique, clearly fake test data (phones 95xxxxxxxx are not used by the demo seed). */
export function uniq() {
  const n = Math.floor(10_000_000 + Math.random() * 89_999_999);
  return { phone: `95${n}`, name: `E2E Test ${n}` };
}
