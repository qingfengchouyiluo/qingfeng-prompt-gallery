import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
const targetUrl = process.env.SMOKE_URL ?? "http://127.0.0.1:5174";

await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
await page.locator(".galleryCard").first().waitFor({ timeout: 15000 });

const brandTitle = await page.locator(".brandCluster h1").innerText();
const initialCards = await page.locator(".galleryCard").count();

await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
await page.waitForFunction(() => document.querySelectorAll(".galleryCard").length > 60, null, { timeout: 8000 });
const scrolledCards = await page.locator(".galleryCard").count();
const densityAnchorTitle = await page.evaluate(() => {
  const filterBottom = document.querySelector(".filterDeck")?.getBoundingClientRect().bottom ?? 0;
  const topEdge = Math.max(12, filterBottom + 12);
  const card = [...document.querySelectorAll(".galleryCard")].find(
    (item) => item.getBoundingClientRect().bottom > topEdge,
  );
  return card?.querySelector("h3")?.textContent?.trim() ?? "";
});

await page.locator(".densityButton").last().click();
await page.waitForTimeout(600);
const densityPreservedAnchor = await page.evaluate((title) => {
  const cards = [...document.querySelectorAll(".galleryCard")];
  return cards.some((item) => {
    const rect = item.getBoundingClientRect();
    const itemTitle = item.querySelector("h3")?.textContent?.trim();
    return itemTitle === title && rect.bottom > 0 && rect.top < window.innerHeight;
  });
}, densityAnchorTitle);

if (!densityPreservedAnchor) {
  throw new Error("Density switch did not preserve the visible gallery position.");
}

await page.locator(".densityButton").nth(1).click();
await page.waitForTimeout(300);

await page.locator("input[type='search']").fill("AP Calculus");
await page.waitForTimeout(300);
const filteredCards = await page.locator(".galleryCard").count();

await page.locator(".galleryCard").first().click();
await page.locator(".lightboxPanel").waitFor({ timeout: 5000 });
const modalTitle = await page.locator(".modalTitleRow h2").innerText();

await page.locator(".copyMain").click();
await page.locator(".copyMain", { hasText: "已复制" }).waitFor({ timeout: 5000 });
const copyState = await page.locator(".copyMain").innerText();

await page.keyboard.press("Escape");
await page.locator(".lightboxPanel").waitFor({ state: "detached", timeout: 5000 });

await page.locator("input[type='search']").fill("");
await page.waitForTimeout(200);
const sourceButtons = await page.locator(".sourceToggle").allTextContents();
const nonAllSource = sourceButtons.find((label) => label.trim() && label.trim() !== "全部");
let sourceFilteredSummary = "source filter skipped";
if (nonAllSource) {
  await page.locator(".sourceToggle").filter({ hasText: nonAllSource.trim() }).click();
  await page.waitForTimeout(300);
  sourceFilteredSummary = await page.locator(".resultSummary p").innerText();
}

await page.locator(".densityButton").first().click();
await page.waitForTimeout(300);
const compactCards = await page.locator(".galleryCard").count();

await page.locator(".densityButton").last().click();
await page.waitForTimeout(300);
const showcaseCards = await page.locator(".galleryCard").count();

await browser.close();

console.log(
  JSON.stringify(
    {
      brandTitle,
      initialCards,
      scrolledCards,
      densityAnchorTitle,
      densityPreservedAnchor,
      filteredCards,
      modalTitle,
      copyState,
      sourceFilteredSummary,
      compactCards,
      showcaseCards,
    },
    null,
    2,
  ),
);
