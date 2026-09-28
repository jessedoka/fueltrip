import { chromium } from "playwright-core";
// Captures the design screenshots. Needs the dev server running on :3100.
const OUT = new URL("./screenshots", import.meta.url).pathname;
const URL = "http://localhost:3100";
const browser = await chromium.launch({ channel: "chrome" });

async function plan(page) {
  const pick = async (placeholder, text) => {
    const input = page.getByPlaceholder(placeholder);
    await input.fill(text);
    await page.getByRole("option").first().waitFor({ timeout: 15000 });
    await input.press("Enter");
  };
  await pick("Start: postcode or place", "NE16 5PU");
  await pick("Destination: postcode or place", "SM1 2SY Tate Road");
  await page.getByRole("button", { name: "Plan trip" }).click();
  await page.getByText("Route breakdown").waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500); // map fly-to + tiles
}

for (const [name, viewport, mobile] of [["desktop", { width: 1440, height: 900 }, false], ["mobile", { width: 390, height: 844 }, true]]) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${OUT}/${name}-1-trip-form.png` });
  await plan(page);
  await page.screenshot({ path: `${OUT}/${name}-2-plan-overview.png` });
  const panel = page.locator("aside .overflow-y-auto");
  await panel.evaluate((el) => el.scrollTo(0, el.scrollHeight * 0.45));
  await page.waitForTimeout(500);
  if (mobile) {
    await page.screenshot({ path: `${OUT}/${name}-3-stop-details.png` });
    await panel.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${name}-4-arrival-and-fuel-chart.png` });
  } else {
    // The desktop panel is tall enough to show the stop, arrival and chart together.
    await page.screenshot({ path: `${OUT}/${name}-3-stop-arrival-and-fuel-chart.png` });
  }
  await ctx.close();
}
await browser.close();
