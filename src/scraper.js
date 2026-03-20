'use strict';

const { chromium } = require('playwright');

const PLAYWRIGHT_TIMEOUT_MS = parseInt(process.env.PLAYWRIGHT_TIMEOUT_MS || '20000', 10);

/**
 * Scrape a college page URL.
 * Returns { html, images, url, scrapedAt } or throws on failure.
 */
async function scrape(url) {
  let browser = null;
  let page = null;

  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });
    page = await context.newPage();

    await page.goto(url, {
      waitUntil: 'networkidle',
      timeout: PLAYWRIGHT_TIMEOUT_MS,
    });

    const html = await page.content();

    const images = await page.evaluate(() =>
      [...document.querySelectorAll('img')].map(i => ({
        src: i.src,
        naturalWidth: i.naturalWidth,
        naturalHeight: i.naturalHeight,
        alt: i.alt,
      }))
    );

    return {
      html,
      images,
      url,
      scrapedAt: new Date().toISOString(),
    };
  } finally {
    if (page) await page.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
  }
}

/**
 * Scrape with error handling — returns a failure result instead of throwing.
 */
async function scrapeWithFallback(url) {
  try {
    return await scrape(url);
  } catch (err) {
    return {
      html: '',
      images: [],
      url,
      scrapedAt: new Date().toISOString(),
      error: err.message,
    };
  }
}

module.exports = { scrape, scrapeWithFallback };
