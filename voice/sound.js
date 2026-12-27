// A phone's silent switch. On an iPhone, sound made with Web Audio is muted while the phone is on silent, though a video is
// not. A page can say that it plays media, as a video does. It says so only while something plays, so that it does not keep
// the phone's sound to itself or somebody's music stopped.

const LINGER = 1000; // ms: a cut fades out first, and an answer straight after it changes nothing
const page = (globalThis[Symbol.for('avatarspec.sound')] ??= { players: new Set(), ours: false }); // shared, because two scripts on a page may each hold a copy of this file

/** `player` is about to make sound. Call it from the tap that starts it. */
export function sounding(player) {
  page.players.add(player);
  const session = globalThis.navigator?.audioSession;
  if (session?.type !== 'auto') return; // set already, or the page chose a type itself: 'play-and-record' keeps a microphone open
  session.type = 'playback';
  page.ours = true;
}

/** `player` has stopped, paused or been cut off. `now` is for a microphone, which the browser may close while a page only plays. */
export function quiet(player, now = false) {
  page.players.delete(player);
  const settle = () => {
    if (page.players.size || !page.ours) return;
    page.ours = false;
    if (navigator.audioSession?.type === 'playback') navigator.audioSession.type = 'auto';
  };
  if (now) settle(); else setTimeout(settle, LINGER);
}

/** What to tell the listener where a page cannot do this: an iPhone or iPad with an older system. Empty everywhere else. */
export const silentHint = () => (!navigator.audioSession && 'ongesturestart' in globalThis && navigator.maxTouchPoints > 0 ? 'No sound? Check your phone’s silent switch.' : '');
