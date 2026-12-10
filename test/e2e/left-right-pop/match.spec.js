// Left, Right, Pop!: "Match player". The child is matched when they're alone in the picture, the game waits for that, and
// after it only their hands play, though a helper's are in the picture too, until they're unmatched.
import { expect, openGame, test, waitForScreen } from '../helpers.js';

const note = (page) => page.locator('#match-note');

test('one person alone is matched, two aren\'t, and they stay matched as a second comes in', async ({ page }) => {
  // The real body tracker, looking at footage of people.
  test.setTimeout(180_000);
  await openGame(page, {}, 'left-right-pop');
  const people = (clips) => page.evaluate((list) => window.__camera.showPeople(list), clips);
  await people([{ name: 'lifts' }, { name: 'claps' }]);
  await page.locator('#match-pin').click();
  await page.locator('#start').click();
  await expect(note(page)).toContainText('more than one person', { timeout: 60_000 });
  await people([{ name: 'lifts' }, null]);
  await expect(note(page)).toHaveText('✓ Player matched');
  const at = () => page.evaluate(() => window.__game.game.match.pin.player.centre.x / (16 / 9));
  expect(await at()).toBeGreaterThan(0.5); // On the left of the mirror, so the right of the picture.

  await people([{ name: 'lifts' }, { name: 'claps' }]);
  await expect.poll(() => page.evaluate(() => window.__game.game.match.pin.others.length), { timeout: 20_000 }).toBe(1);
  await page.waitForTimeout(3000);
  await expect(note(page)).toHaveText('✓ Player matched');
  expect(await at()).toBeGreaterThan(0.5);

  // The player goes out of the picture, and the one who's left isn't taken for them.
  await people([null, { name: 'claps' }]);
  await expect(note(page)).toHaveText('I can’t see the player');
});

// Two people's hands, real photos read by the real hand tracker, and where their bodies would be: x across the mirror.
const hand = (side, x) => ({ name: 'open', side, x, y: 0.5, scale: 0.75 });
const PLAYER = { hands: [hand('left', 0.62), hand('right', 0.88)], body: { x: 0.75, y: 0.55, wide: 0.12 } };
const HELPER = { hands: [hand('left', 0.12), hand('right', 0.38)], body: { x: 0.25, y: 0.42, wide: 0.15 } };

async function stage(page) {
  await page.evaluate(() => {
    const { match } = window.__game.game;
    const pointsOf = ({ body, hands }) => {
      const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }));
      const put = (index, x, y) => Object.assign(points[index], { x: 1 - x, y });
      put(0, body.x, body.y - 0.16);
      put(11, body.x - body.wide / 2, body.y);
      put(12, body.x + body.wide / 2, body.y);
      hands.forEach(({ x }, arm) => put(15 + arm, x, 0.6));
      return points;
    };
    window.__people = [];
    const see = match.pin.see.bind(match.pin);
    match.pin.see = (_, aspect, now) => see(window.__people.map(pointsOf), aspect, now);
    // What the hand tracker finds, and what plays: where each hand's wrist is across the mirror.
    const pick = match.pick.bind(match);
    match.pick = (hands, aspect) => {
      const own = pick(hands, aspect);
      window.__hands = { found: hands.map(({ image }) => 1 - image[0].x), own: own.map(({ image }) => 1 - image[0].x) };
      return own;
    };
  });
}
/** Who's in the picture, and whose hands are up. */
const picture = (page, people, hands) => page.evaluate(([who, up]) => {
  window.__people = who;
  window.__camera.showHands(up, { sameHand: true });
}, [people, hands]);
const hands = (page) => page.evaluate(() => window.__hands);
const helpers = (x) => x < 0.5;

test('matched, only the player\'s hands play, not a helper\'s, until they are unmatched', async ({ page }) => {
  test.setTimeout(180_000);
  const away = [];
  page.on('request', (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (protocol.startsWith('http') && hostname !== 'localhost' && !/google/.test(hostname)) away.push(request.url());
  });
  await openGame(page, { popClock: 'gentle' }, 'left-right-pop');
  await stage(page);
  const saved = await page.evaluate(() => JSON.stringify(localStorage));

  // Two people at first: the hand check goes on, but the game waits for the player to be alone.
  await picture(page, [PLAYER, HELPER], PLAYER.hands);
  await page.locator('#match-pin').click();
  await page.locator('#start').click();
  await waitForScreen(page, 'waiting');
  await expect(note(page)).toContainText('more than one person');
  await picture(page, [PLAYER], PLAYER.hands);
  await expect(note(page)).toHaveText('✓ Player matched');
  await waitForScreen(page, 'playing');
  await expect.poll(async () => (await hands(page)).own.length).toBe(2);

  // A helper beside them, with both hands up and open: they're found, and they don't play.
  await picture(page, [HELPER, PLAYER], [...HELPER.hands, ...PLAYER.hands]);
  await expect.poll(async () => (await hands(page)).found.length).toBe(4);
  for (let look = 0; look < 20; look += 1) {
    expect((await hands(page)).own.some(helpers), 'no hand of the helper\'s').toBe(false);
    await page.waitForTimeout(100);
  }
  expect((await hands(page)).own.length).toBe(2);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

  // The player's hands go down, and the helper's still don't play: as far as the game goes, no hand is there.
  await picture(page, [HELPER, PLAYER], HELPER.hands);
  await expect.poll(async () => (await hands(page)).found.length).toBe(2);
  await page.waitForTimeout(1500);
  expect((await hands(page)).own).toEqual([]);
  expect(await page.evaluate(() => { const { left, right } = window.__game.monitor.snapshot; return [left.status, right.status]; })).toEqual(['missing', 'missing']);

  // Unmatched, anyone's hands play again.
  await page.locator('#match-unpin').click();
  await expect(page.locator('#match-pin')).toHaveText('📌 Match player');
  await expect.poll(async () => (await hands(page)).own.some(helpers)).toBe(true);

  // And nothing has been saved or sent.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(saved);
  expect(away).toEqual([]);
});

test('matching can be cancelled, or done in the middle of a game, and done again', async ({ page }) => {
  test.setTimeout(120_000);
  await openGame(page, { popClock: 'gentle' }, 'left-right-pop');
  await stage(page);
  await picture(page, [PLAYER, HELPER], PLAYER.hands);
  await page.locator('#match-pin').click();
  await page.locator('#start').click();
  await waitForScreen(page, 'waiting');
  await page.locator('#match-unpin').click();
  await waitForScreen(page, 'playing');
  await picture(page, [PLAYER], PLAYER.hands);
  await page.locator('#match-pin').click();
  await expect(note(page)).toHaveText('✓ Player matched');
  expect(await page.evaluate(() => window.__game.screen)).toBe('playing');
  // Another player steps in.
  await picture(page, [HELPER], HELPER.hands);
  await expect(note(page)).toHaveText('I can’t see the player');
  await page.locator('#match-pin').click();
  await expect(note(page)).toHaveText('✓ Player matched');
  await expect.poll(async () => (await hands(page)).own.filter(helpers).length).toBe(2);
});

test('the button is in Georgian with the voice in Georgian', async ({ page }) => {
  await openGame(page, { language: 'ka' }, 'left-right-pop');
  await expect(page.locator('#match-pin')).toHaveText('📌 მონიშნე მოთამაშე');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-ka.png') });
  await page.locator('#match-pin').click();
  await expect(page.locator('#match-unpin')).toHaveText('გაუქმება');
});
