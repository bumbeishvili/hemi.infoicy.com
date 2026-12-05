// Left, Right, Pop!: what the voice says. Only the hand, the same short words at every level: "Open left hand!",
// "Open right hand!", and "Open both hands!" for a big balloon; and for a hand that's asked for and hard to see, "Move
// the hand closer to the camera". None of the longer lines it used to say are said any more.
import { expect, openGame, show, test, waitForScreen } from '../helpers.js';

const CLOSER = 'Move the hand closer to the camera';
const OLD = ['Left hand!', 'Right hand!', 'Left!', 'Right!', 'Show me both hands!', 'Open your left hand to pop it!', 'Open your right hand to pop it!', 'Show your left hand!', 'Show your right hand!', 'Move your left hand into the picture', 'Move your right hand into the picture', 'Come a little closer', 'Hold your hand up closer to the camera'];

test('a circle is asked for with "Open left hand!" or "Open right hand!", and a hand it can\'t see is asked closer', async ({ page }) => {
  test.setTimeout(120_000);
  await openGame(page, {}, 'left-right-pop');
  // Every line the game would say, in place of the voice.
  await page.evaluate(() => {
    window.__said = [];
    window.__game.game.session.sound.say = (text) => {
      window.__said.push(text);
      return true;
    };
  });
  await show(page, 'open', 'open');
  await page.locator('#start').click();
  await waitForScreen(page, 'playing');
  await show(page, 'fist', 'fist');
  const said = () => page.evaluate(() => window.__said);
  await expect.poll(async () => (await said()).some((text) => /^Open (left|right) hand!$/.test(text)), { timeout: 20_000 }).toBe(true);

  // Both hands out of the picture: the hand asked for can't be seen.
  await show(page, null, null);
  await expect(page.locator('#prompt-text')).toHaveText(CLOSER, { timeout: 10_000 });
  await expect.poll(async () => (await said()).includes(CLOSER), { timeout: 10_000 }).toBe(true);

  for (const old of OLD) expect(await said(), `"${old}" isn't said`).not.toContain(old);
});
