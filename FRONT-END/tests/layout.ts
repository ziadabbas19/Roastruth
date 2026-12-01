import { expect, type Page } from '@playwright/test';

export const widths = [320, 360, 768, 1440];

/**
 * At every width: nothing scrolls sideways, and the bars span exactly the screen. The app header
 * spans the screen only while the sidebar is hidden. The page keeps the width it started with.
 */
export async function fitsEveryWidth(page: Page, label: string) {
    const start = page.viewportSize()!;
    for (const width of widths) {
        await page.setViewportSize({ width, height: start.height });
        const sizes = await page.evaluate(() => {
            const shown = (element: Element | null) => Boolean(element?.getClientRects().length);
            const sidebar = shown(document.querySelector('.app-sidebar'));
            return {
                page: document.documentElement.scrollWidth,
                bars: [...document.querySelectorAll('.app-header, .public-header, .mobile-nav')]
                    .filter((bar) => shown(bar) && !(sidebar && bar.matches('.app-header')))
                    .map((bar) => Math.round(bar.getBoundingClientRect().width))
            };
        });
        expect.soft(sizes.page, `${label} at ${width}px`).toBeLessThanOrEqual(width);
        for (const bar of sizes.bars) expect.soft(bar, `${label} bar at ${width}px`).toBe(width);
    }
    await page.setViewportSize(start);
}
