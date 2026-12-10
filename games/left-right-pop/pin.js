// "Match player": whose hands play, when a parent or a therapist is in the picture too, holding or guarding the child.
// Once the child has been alone in the picture for a moment, this remembers where their shoulders are and how big
// they look, follows that one body from look to look, and lets through only the hands on the ends of its arms.
//
// It's all a handful of numbers in this object. Nothing is saved or sent, and clear(), or closing the page, forgets it.
// No screen or camera in this file, so it runs in the unit tests. Distances are in heights of the camera's picture, and
// a body's size is about its shoulders' width.

const ALONE_MS = 1000; // The child is alone in the picture, and fairly still, for this long to be matched.
const FRESH_MS = 600; // Where a body or a hand was this lately says where it is now.
const LOST_MS = 2000; // Not seen for this long, the player can't be seen, and someone else who's gone is forgotten.
const SURE = 0.5; // How sure the tracker is it can see a shoulder or a wrist.
// How different one body can be between two looks, in its own sizes, and still be the same one: how far it has moved,
// and how much bigger or smaller it looks. A little more when it has been out of sight.
const SAME_BODY = 0.5;
const SAME_BODY_BACK = 0.7;
const TWICE = 0.2; // Less than this, and it's one body the tracker has found twice.
const HAND_REACH = 0.6; // How far a hand can be from the player's wrist, in the player's sizes,
const HAND_MOVES = 0.3; // or from where their hand was a moment ago.
const NEARER = 0.1; // A hand is someone else's if it's nearer their wrist than the player's by this much.

const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** How different a body is from how another one was. */
const change = (body, was) => far(body.centre, was.centre) / was.size + Math.abs(Math.log(body.size / was.size));

/** A body from the pose tracker's points: the middle of its shoulders, its size and its wrists. Null if unsure. */
export function readBody(points, aspect) {
  if (points[11].visibility < SURE || points[12].visibility < SURE) return null;
  const at = (index) => ({ x: points[index].x * aspect, y: points[index].y });
  const [nose, left, right] = [0, 11, 12].map(at);
  const centre = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  return {
    centre,
    // The neck as well as the shoulders, so turning to the side doesn't make a body look much smaller.
    size: Math.hypot(far(left, right), far(nose, centre)),
    wrists: [15, 16].map((index) => ({ ...at(index), sure: points[index].visibility >= SURE })),
  };
}

export class PlayerPin {
  constructor() {
    this.clear();
  }

  /** Forgets the player. The next person alone in the picture is the one. */
  clear() {
    this.player = null;
    this.alone = null; // Who has been alone in the picture, and since when.
    this.others = []; // Everyone else, so that they're not taken for the player.
    this.hands = [null, null]; // Where each of the player's hands was last.
    this.crowded = false; // More than one person, when the player is to be matched.
  }

  /** 'matching' until the player is known, 'matched' while they can be seen, and 'lost' while they can't. */
  state(now) {
    if (!this.player) return 'matching';
    return now - this.player.seenAt < LOST_MS ? 'matched' : 'lost';
  }

  /** The pose tracker has looked: people is each body's points, in any order. */
  see(people, aspect, now) {
    const found = [];
    for (const points of people) {
      const body = readBody(points, aspect);
      if (body && found.every((other) => change(body, other) > TWICE)) found.push({ ...body, seenAt: now });
    }
    if (this.player) this.follow(found, now);
    else this.match(found, now);
  }

  match(found, now) {
    this.crowded = found.length > 1;
    const [only] = found;
    if (found.length !== 1) {
      this.alone = null;
      return;
    }
    const same = this.alone && change(only, this.alone) < SAME_BODY;
    this.alone = { ...only, since: same ? this.alone.since : now };
    if (now - this.alone.since >= ALONE_MS) this.player = only;
  }

  follow(found, now) {
    const { player } = this;
    const limit = now - player.seenAt < FRESH_MS ? SAME_BODY : SAME_BODY_BACK;
    // A body that's more like someone else's a moment ago isn't the player's, even if it's the only one in sight.
    const mine = found
      .filter((body) => change(body, player) <= limit && this.others.every((other) => change(body, other) >= change(body, player)))
      .sort((a, b) => change(a, player) - change(b, player))[0];
    if (mine) this.player = { ...mine, size: player.size * 0.8 + mine.size * 0.2 };
    const others = found.filter((body) => body !== mine);
    const unseen = this.others.filter((other) => now - other.seenAt < LOST_MS && others.every((body) => change(body, other) > SAME_BODY));
    this.others = [...others, ...unseen];
  }

  /** Only the player's hands, two at the most, of all those the hand tracker found. All of them until one is matched. */
  pick(hands, aspect, now) {
    const { player } = this;
    if (!player) return hands;
    const fresh = (seen) => seen && now - seen.seenAt < FRESH_MS;
    const rivals = this.others.filter(fresh).flatMap((other) => other.wrists.filter((wrist) => wrist.sure));
    const pairs = [];
    for (const hand of hands) {
      // The body tracker can put a wrist a little way up the hand, so it's the hand's wrist or its middle knuckle.
      const [spot, knuckle] = [0, 9].map((index) => ({ x: hand.image[index].x * aspect, y: hand.image[index].y }));
      const gapTo = (wrist) => Math.min(far(wrist, spot), far(wrist, knuckle));
      const wrists = fresh(player) ? player.wrists.map(gapTo) : [Infinity, Infinity];
      const rival = Math.min(Infinity, ...rivals.map(gapTo));
      if (rival <= HAND_REACH * player.size && rival + NEARER * player.size < Math.min(...wrists)) continue;
      this.hands.forEach((was, arm) => {
        const followed = fresh(was) && far(was, spot) <= HAND_MOVES * player.size;
        const gap = followed ? Math.min(far(was, spot), wrists[arm]) : wrists[arm];
        if (gap <= HAND_REACH * player.size) pairs.push({ hand, arm, spot, gap });
      });
    }
    // The nearest first: one hand to each arm.
    const picked = new Map();
    for (const { hand, arm, spot } of pairs.sort((a, b) => a.gap - b.gap)) {
      if (picked.has(hand) || [...picked.values()].includes(arm)) continue;
      picked.set(hand, arm);
      this.hands[arm] = { ...spot, seenAt: now };
    }
    return [...picked.keys()];
  }
}
