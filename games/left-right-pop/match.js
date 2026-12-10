// The "Match player" button, in the bottom right corner, and the body tracker behind it. Pressed, it waits for the child
// to be alone in the camera's picture, and from then on only their hands play: see pin.js. "Re-match" does it again, for
// a child who has moved or another player, and "Unmatch" lets everyone's hands play again, as they do if it's never
// pressed. The body tracker is the one the games played with the whole body use (core/body/pose.worker.js), on this
// computer. It's only loaded once the button is pressed, and nothing about the player is saved or sent anywhere.
import { PlayerPin } from './pin.js';

const LOOK_EVERY_MS = 120; // The hands are followed at full speed, so the body needs looking at less often.
const LOOK_WIDTH = 640;
const MOST_PEOPLE = 3; // The child, and up to two people helping.

const WORDS = {
  en: {
    pin: 'Match player', again: 'Re-match', unpin: 'Unmatch', cancel: 'Cancel',
    waiting: 'The player will be matched when the camera is on. Only the child should be in the picture.',
    matching: 'Looking for the player: only the child in the picture, head and shoulders showing',
    crowded: 'I can see more than one person: only the child, please',
    matched: '✓ Player matched', lost: 'I can’t see the player', failed: 'That didn’t work. Please try again.',
  },
  ka: {
    pin: 'მონიშნე მოთამაშე', again: 'ხელახლა მონიშნე', unpin: 'მოხსენი მონიშვნა', cancel: 'გაუქმება',
    waiting: 'მოთამაშე მოინიშნება კამერის ჩართვისას. კადრში მხოლოდ ბავშვი უნდა იყოს.',
    matching: 'ვეძებ მოთამაშეს: კადრში მხოლოდ ბავშვი უნდა იყოს, თავი და მხრები უნდა ჩანდეს',
    crowded: 'კადრში რამდენიმე ადამიანია: დატოვეთ მხოლოდ ბავშვი',
    matched: '✓ მოთამაშე მონიშნულია', lost: 'მოთამაშე არ ჩანს', failed: 'ვერ მოხერხდა. სცადეთ თავიდან.',
  },
};

export class MatchPlayer {
  constructor(session) {
    this.session = session;
    this.pin = new PlayerPin();
    this.worker = null; // The body tracker, while there's a player matched or being matched.
    this.failed = false;
    this.go = null; // Starts the game, if it's waiting for the player to be matched.
    document.body.insertAdjacentHTML('beforeend', `
      <div id="match" class="match">
        <span id="match-note" class="match-note" role="status"></span>
        <button id="match-pin" class="soft-button" type="button"></button>
        <button id="match-unpin" class="soft-button" type="button"></button>
      </div>`);
    [this.note, this.pinButton, this.unpinButton] = ['match-note', 'match-pin', 'match-unpin'].map((id) => document.getElementById(id));
    this.pinButton.addEventListener('click', () => this.start());
    this.unpinButton.addEventListener('click', () => this.stop());
    this.show();
  }

  get state() {
    return this.worker ? this.pin.state(performance.now()) : 'off';
  }

  /** Match player, or Re-match: whoever is alone in the picture next. */
  start() {
    this.pin.clear();
    this.failed = false;
    if (!this.worker) {
      this.ready = false;
      this.worker = new Worker(new URL('../../core/body/pose.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => this.hear(data);
      this.worker.onerror = () => this.stop(true);
      this.worker.postMessage({ type: 'init', people: MOST_PEOPLE });
      this.timer = setInterval(() => this.look(), LOOK_EVERY_MS);
    }
    this.show();
  }

  /** Unmatch: the player is forgotten, and everyone's hands play. */
  stop(failed = false) {
    clearInterval(this.timer);
    this.worker?.terminate();
    this.worker = null;
    this.pin.clear();
    this.failed = failed;
    this.session.camera.setPeople(1);
    this.show();
    this.carryOn();
  }

  hear(data) {
    if (data.type === 'ready') this.ready = true;
    else if (data.type === 'result') this.pin.see(data.bodies.map(({ image }) => image), data.aspect, performance.now());
    else if (data.type === 'error' && !this.ready) this.stop(true);
    if (data.type !== 'progress') this.busy = false;
    // With a player matched, the hand tracker looks for a helper's two hands as well, or it could find those and miss
    // the child's.
    this.session.camera.setPeople(this.pin.player ? 2 : 1);
    if (this.pin.player) this.carryOn();
  }

  async look() {
    this.show();
    const { camera } = this.session;
    const { video } = camera;
    if (!this.ready || this.busy || !camera.running || video.readyState < 2) return;
    this.busy = true;
    try {
      const [width, height] = [LOOK_WIDTH, Math.round((LOOK_WIDTH * video.videoHeight) / video.videoWidth)];
      const bitmap = await createImageBitmap(video, { resizeWidth: width, resizeHeight: height });
      if (this.worker) this.worker.postMessage({ type: 'frame', bitmap, timestamp: performance.now(), width, height }, [bitmap]);
      else bitmap.close();
    } catch {
      this.busy = false; // The video can briefly have no picture as it starts or stops.
    }
  }

  /** Whose hands play, of all the hand tracker found: only the player's, once there is one. */
  pick(hands, aspect) {
    return this.pin.pick(hands, aspect, performance.now());
  }

  /** Whether the game has to wait for the player to be matched before it starts. go starts it. */
  hold(go) {
    if (this.state !== 'matching') return false;
    this.go = go;
    return true;
  }

  carryOn() {
    const { go } = this;
    this.go = null;
    go?.();
  }

  /** The button and the note beside it, as things are now. */
  show() {
    const { running } = this.session.camera;
    // With the camera off, as at the end of a game, the player isn't lost.
    const state = this.state === 'lost' && !running ? 'matched' : this.state;
    const words = WORDS[this.session.settings.language] ?? WORDS.en;
    const matching = !running ? 'waiting' : this.pin.crowded ? 'crowded' : 'matching';
    const note = state === 'off' ? (this.failed ? words.failed : '') : words[state === 'matching' ? matching : state];
    const key = `${note}${state}${words.pin}`;
    if (key === this.shown) return;
    this.shown = key;
    document.getElementById('match').dataset.state = state;
    this.note.textContent = note;
    this.pinButton.hidden = state === 'matching';
    this.pinButton.textContent = state === 'off' ? `📌 ${words.pin}` : words.again;
    this.unpinButton.hidden = state === 'off';
    this.unpinButton.textContent = state === 'matching' ? words.cancel : words.unpin;
  }
}
