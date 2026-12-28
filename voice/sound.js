// A phone's silent switch. On an iPhone, sound made with Web Audio is muted while the phone is on silent, though a video is
// not. A page can say that it plays media, as a video does. It says so only while something plays, so that it does not keep
// the phone's sound to itself or somebody's music stopped.

const LINGER = 1000; // ms: a cut fades out first, and an answer straight after it changes nothing
const page = (globalThis[Symbol.for('avatarspec.sound')] ??= { players: new Set(), ours: false }); // shared, because two scripts on a page may each hold a copy of this file
page.listeners ??= new Set(); // the first copy may be an older one, which kept only players

/** Sets the page's type to match what is going on. It only ever changes 'auto', and what it set itself. */
function settle() {
  const session = globalThis.navigator?.audioSession, media = page.players.size > 0 && !page.listeners.size;
  if (media && session?.type === 'auto') { // else it is set already, or the page chose a type itself: 'play-and-record' keeps a microphone open
    session.type = 'playback';
    page.ours = true;
  } else if (!media && page.ours) {
    page.ours = false;
    if (session?.type === 'playback') session.type = 'auto';
  }
}

/** `player` is about to make sound. Call it from the tap that starts it. */
export function sounding(player) {
  page.players.add(player);
  settle();
}

/** `player` is about to take a live voice. That may be a microphone, which the browser may close while a page only plays, so this comes before anything that plays. */
export function listening(player) {
  page.players.delete(player);
  page.listeners.add(player);
  settle();
}

/** `player` has stopped, paused, been cut off or heard the last of a live voice. `now` skips the wait. */
export function quiet(player, now = false) {
  page.players.delete(player);
  page.listeners.delete(player);
  if (now) settle(); else setTimeout(settle, LINGER);
}

/** What to tell the listener where a page cannot do this: an iPhone or iPad with an older system. Empty everywhere else. */
export const silentHint = () => (!navigator.audioSession && 'ongesturestart' in globalThis && navigator.maxTouchPoints > 0 ? 'No sound? Check the silent switch.' : '');
