import { expect, test } from "@playwright/test";

test("open water sends you back with a reason", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox").fill("30.0, -40.0");
  await page.locator(".matches button").first().click();
  await expect(page.getByRole("alert")).toContainText("open water", { timeout: 60000 });
});

test("a failed search keeps the words and offers Retry", async ({ page }) => {
  let broken = true;
  await page.route("**/api/geocode**", (route) => (broken ? route.fulfill({ status: 502, json: { error: "down", results: [] } }) : route.continue()));
  await page.goto("/");
  await page.getByRole("combobox").fill("Kyoto");
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveValue("Kyoto");
  broken = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator(".matches button").first()).toBeVisible({ timeout: 20000 });
});

test("nonsense and shared names are handled plainly", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox").fill("zzqxv plomfrit 99182");
  await expect(page.getByRole("status")).toContainText("Nothing by that name", { timeout: 20000 });
  await page.getByRole("combobox").fill("Springfield");
  await page.locator(".matches button").first().waitFor({ timeout: 20000 });
  await page.keyboard.press("Enter");
  await expect(page.getByText("Which one do you mean?")).toBeVisible();
});

test("a closed room says so", async ({ page }) => {
  await page.goto("/#join=22222");
  await page.getByRole("button", { name: "Join them" }).click();
  await expect(page.getByRole("alert")).toContainText("isn’t open");
});

test("a steep street refuses furniture and says why", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("combobox").fill("Alfama, Lisbon");
  await page.locator(".matches button").first().click();
  await expect(page.locator(".play")).toHaveAttribute("data-ready", "true", { timeout: 60000 });
  await page.keyboard.press("b");
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await page.mouse.move(760, 300);
  await expect(page.locator(".tip")).toContainText("Too steep");
  await expect(page.getByRole("button", { name: "Place", exact: true })).toBeDisabled();
});
