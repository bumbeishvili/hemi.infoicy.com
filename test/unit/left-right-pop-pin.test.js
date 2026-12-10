// Left, Right, Pop!'s "Match player": the child is matched when they're alone in the picture, and after that only their
// hands play, whoever stands behind or beside them. Everything here runs without a camera, with pretend people.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PlayerPin, readBody } from '../../games/left-right-pop/pin.js';

const ASPECT = 16 / 9;
const LOOK = 150; // Milliseconds between looks.

/** Someone in the picture: the middle of their shoulders, how wide those are, and their wrists, all in picture heights. */
function person({ x, y, wide, wrists = [[x + wide * 0.7, y + wide], [x - wide * 0.7, y + wide]], sure = 1 }) {
  const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  const put = (index, px, py, visibility = 1) => {
    points[index] = { x: px / ASPECT, y: py, z: 0, visibility };
  };
  put(0, x, y - wide * 0.65);
  put(11, x + wide / 2, y);
  put(12, x - wide / 2, y);
  wrists.forEach(([wx, wy], arm) => put(15 + arm, wx, wy, sure));
  return points;
}
/** Someone's hand, held up: its wrist there, and the rest of it a little above. */
const handAt = (name, x, y) => ({ name, image: Array.from({ length: 21 }, (_, index) => ({ x: x / ASPECT, y: index ? y - 0.06 : y, z: 0 })) });
const names = (hands) => hands.map((hand) => hand.name).sort();

const CHILD = { x: 0.9, y: 0.6, wide: 0.3, wrists: [[1.15, 0.5], [0.65, 0.5]] };
const CHILDS = [handAt('child left', 1.16, 0.51), handAt('child right', 0.64, 0.49)];

/** A pin with the child matched, at 1.5 seconds. */
function matched() {
  const pin = new PlayerPin();
  for (let now = 0; now <= 1500; now += LOOK) pin.see([person(CHILD)], ASPECT, now);
  assert.equal(pin.state(1500), 'matched');
  return pin;
}

test('until a player is matched, every hand plays, as ever', () => {
  const hands = [...CHILDS, handAt('someone', 0.2, 0.2)];
  assert.equal(new PlayerPin().pick(hands, ASPECT, 0), hands);
});

test('the player is matched once they have been alone in the picture for a moment, and not before', () => {
  const pin = new PlayerPin();
  pin.see([person(CHILD)], ASPECT, 0);
  pin.see([person(CHILD)], ASPECT, 900);
  assert.equal(pin.state(900), 'matching');
  // Someone else comes in: it starts again.
  pin.see([person(CHILD), person({ x: 1.5, y: 0.4, wide: 0.45 })], ASPECT, 1000);
  assert.ok(pin.crowded);
  pin.see([person(CHILD)], ASPECT, 1100);
  assert.ok(!pin.crowded);
  assert.equal(pin.state(1100), 'matching');
  pin.see([person(CHILD)], ASPECT, 2100);
  assert.equal(pin.state(2100), 'matched');
});

test('a body found twice is one person, and one whose shoulders can\'t be seen is nobody', () => {
  const pin = new PlayerPin();
  pin.see([person(CHILD), person({ ...CHILD, x: 0.92 })], ASPECT, 0);
  assert.ok(!pin.crowded);
  const hidden = person(CHILD);
  hidden[11].visibility = 0.2;
  assert.equal(readBody(hidden, ASPECT), null);
});

for (const [where, adult] of [
  ['behind', { x: 0.95, y: 0.38, wide: 0.42, wrists: [[1.4, 0.75], [0.35, 0.75]] }],
  ['beside', { x: 1.45, y: 0.45, wide: 0.42, wrists: [[1.65, 0.8], [1.35, 0.3]] }],
]) {
  test(`with someone ${where} the child, only the child's hands play`, () => {
    const pin = matched();
    const theirs = adult.wrists.map(([x, y], arm) => handAt(`adult ${arm}`, x, y));
    for (let now = 1650; now < 8000; now += LOOK) {
      // In either order, as the tracker's order changes.
      const both = [person(CHILD), person(adult)];
      pin.see(now % 300 ? both : both.reverse(), ASPECT, now);
      assert.deepEqual(names(pin.pick([...theirs, ...CHILDS], ASPECT, now)), ['child left', 'child right']);
      assert.deepEqual(pin.pick(theirs, ASPECT, now), [], 'the adult\'s hands alone play nothing');
    }
  });
}

test('a helper holding the child\'s wrist doesn\'t play, and the child\'s hand still does', () => {
  const pin = matched();
  const helper = { x: 1.5, y: 0.4, wide: 0.42, wrists: [[1.8, 0.7], [1.15, 0.62]] };
  pin.see([person(CHILD), person(helper)], ASPECT, 1650);
  const holding = handAt('helper', 1.15, 0.63);
  assert.deepEqual(names(pin.pick([holding, ...CHILDS], ASPECT, 1650)), ['child left', 'child right']);
  assert.deepEqual(pin.pick([holding], ASPECT, 1660), []);
});

test('when the child can\'t be seen for a moment, the person helping isn\'t taken for them', () => {
  const pin = matched();
  const adult = { x: 0.95, y: 0.38, wide: 0.42, wrists: [[1.4, 0.75], [0.35, 0.75]] };
  pin.see([person(CHILD), person(adult)], ASPECT, 1650);
  for (let now = 1800; now < 6000; now += LOOK) pin.see([person(adult)], ASPECT, now);
  assert.equal(pin.state(6000), 'lost');
  assert.deepEqual(pin.pick(adult.wrists.map(([x, y]) => handAt('adult', x, y)), ASPECT, 6000), []);
  // And the child is the player again as soon as they can be seen.
  pin.see([person(adult), person(CHILD)], ASPECT, 6150);
  assert.equal(pin.state(6150), 'matched');
  assert.equal(pin.pick(CHILDS, ASPECT, 6150).length, 2);
});

test('the player is followed as they move and lean, and their hands between looks at the body', () => {
  const pin = matched();
  for (let step = 0; step <= 40; step += 1) {
    const now = 1650 + step * LOOK;
    const shift = -0.01 * step;
    pin.see([person({ ...CHILD, x: CHILD.x + shift, wrists: CHILD.wrists.map(([x, y]) => [x + shift, y]) })], ASPECT, now);
    assert.equal(pin.pick([handAt('child left', 1.16 + shift, 0.51)], ASPECT, now).length, 1, `step ${step}`);
  }
  // The hand goes on past where the wrist was last seen, a little at a time.
  const now = 1650 + 40 * LOOK;
  for (let step = 1; step <= 5; step += 1) {
    assert.equal(pin.pick([handAt('child left', 0.76 + step * 0.06, 0.51 - step * 0.05)], ASPECT, now + step * 33).length, 1, `hand ${step}`);
  }
});

test('never more than two hands, one for each arm', () => {
  const pin = matched();
  const extra = handAt('someone', 1.2, 0.55);
  assert.deepEqual(names(pin.pick([extra, ...CHILDS], ASPECT, 1500)), ['child left', 'child right']);
});

test('unmatched, the player is forgotten, and someone else can be matched', () => {
  const pin = matched();
  pin.clear();
  assert.equal(pin.state(1600), 'matching');
  assert.equal(pin.pick(CHILDS, ASPECT, 1600), CHILDS);
  const other = { x: 0.4, y: 0.4, wide: 0.45 };
  for (let now = 1650; now < 3000; now += LOOK) pin.see([person(other)], ASPECT, now);
  assert.equal(pin.state(3000), 'matched');
  assert.deepEqual(pin.pick(CHILDS.slice(0, 1), ASPECT, 3000), []);
});

test('nothing about the player is saved or sent', () => {
  for (const file of ['pin.js', 'match.js']) {
    const source = readFileSync(new URL(`../../games/left-right-pop/${file}`, import.meta.url), 'utf8');
    for (const way of ['localStorage', 'sessionStorage', 'indexedDB', 'saveSettings', 'fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'cookie', 'gtag']) {
      assert.ok(!source.includes(way), `${file} has no ${way}`);
    }
  }
});
