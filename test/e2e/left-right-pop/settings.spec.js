// Left, Right, Pop!: the instruction repeat interval in the grown-ups' panel. A slider from 3 to 10 seconds, 5 unless
// a grown-up chooses, with the number shown next to it, kept after the page is loaded again; and in play, what's asked
// for is said once more after that long if it hasn't been done, and the same words are never said again sooner.
import { expect, openGame, show, test, waitForScreen } from '../helpers.js';

const legend = (page) => page.locator('.pop-say-again legend');
const slider = (page) => page.locator('input[name="popSayAgain"]');

test('the instruction repeat interval is 5 seconds unless chosen, and what is chosen is kept after a reload', async ({ page }) => {
  await openGame(page, {}, 'left-right-pop');
  await page.locator('#open-panel').click();
  await expect(slider(page)).toHaveValue('5');
  await expect(slider(page)).toHaveAttribute('min', '3');
  await expect(slider(page)).toHaveAttribute('max', '10');
  await expect(slider(page)).toHaveAttribute('step', '1');
  await expect(legend(page)).toHaveText('Instruction repeat interval: 5 sec');

  await slider(page).fill('8');
  await expect(legend(page)).toHaveText('Instruction repeat interval: 8 sec');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('camera-games-settings')).popSayAgain)).toBe(8);
  expect(await page.evaluate(() => window.__game.game.sayAgainAfter)).toBe(8);

  await page.reload();
  await expect(page.locator('#start')).toBeVisible();
  await page.locator('#open-panel').click();
  await expect(slider(page)).toHaveValue('8');
  await expect(legend(page)).toHaveText('Instruction repeat interval: 8 sec');
});

test('what is asked for is said once more after the chosen interval, and not sooner', async ({ page }) => {
  test.setTimeout(120_000);
  await openGame(page, { popSayAgain: 4 }, 'left-right-pop');
  // Every line the game would say, with the game's clock when it was said, in place of the voice.
  await page.evaluate(() => {
    window.__said = [];
    window.__game.game.session.sound.say = (text) => {
      window.__said.push({ text, at: window.__game.game.clock });
      return true;
    };
  });
  // Both hands in the picture, and made into fists, so nothing is popped and the first thing asked for waits.
  await show(page, 'open', 'open');
  await page.locator('#start').click();
  await waitForScreen(page, 'playing');
  await show(page, 'fist', 'fist');
  // At level 1 what's asked for is "Open left hand!" or "Open right hand!", and never the big balloon first.
  const firstAsk = () => page.evaluate(() => window.__said.find((line) => /^Open (left|right) hand!$/.test(line.text)) ?? null);
  await expect.poll(firstAsk, { timeout: 20_000 }).not.toBeNull();
  const first = await firstAsk();
  // Said again once, 4 seconds on, and not in between.
  await expect.poll(() => page.evaluate((text) => window.__said.filter((line) => line.text === text).length, first.text), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  const again = await page.evaluate((text) => window.__said.filter((line) => line.text === text), first.text);
  const gap = again[1].at - again[0].at;
  expect(gap).toBeGreaterThanOrEqual(4);
  expect(gap).toBeLessThan(4.3);
});
