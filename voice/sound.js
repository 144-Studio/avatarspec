// A phone's silent switch. On an iPhone, sound made with Web Audio is muted while the phone is on silent, though a video is
// not. A page can say that it plays media, as a video does. It says so only while something plays, so that it does not keep
// the phone's sound to itself or somebody's music stopped.

const LINGER = 1000; // ms: a cut fades out first, and an answer straight after it changes nothing
const page = (globalThis[Symbol.for('avatarspec.sound')] ??= { players: new Set(), ours: false }); // shared, because two scripts on a page may each hold a copy of this file
page.listeners ??= new Set(); // players that listen, and the streams they were given; the first copy may be an older one, which kept only players

/** A stream may be a microphone, and only the page can close that. No event says when it does, so its tracks are looked at each time. */
const closed = (x) => typeof x.getAudioTracks === 'function' && x.getAudioTracks().every((track) => track.readyState !== 'live');

/** Sets the page's type to match what is going on. It only ever changes 'auto', and what it set itself. */
function settle() {
  for (const x of page.listeners) if (closed(x)) page.listeners.delete(x);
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

/** `player` is about to take a live voice. That may be a microphone, which the browser may close while a page only plays, so this comes before anything that plays. Its `stream` counts until its last track has ended, even once the player is quiet. */
export function listening(player, stream) {
  page.players.delete(player);
  page.listeners.add(player);
  if (stream) page.listeners.add(stream);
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

/**
 * How late the speakers are, in seconds. It can change while a sound plays, for one when headphones connect. Firefox on Linux
 * is not asked before version 164: the first question can freeze the page there for good (Mozilla bug 2087988, fixed in 164).
 * It gets a usual value. Two limits there. Bluetooth headphones are later than that, by an estimated 0.1 to 0.2 seconds, so
 * mouths come early with them. And a Firefox that hides which system it runs on is asked like any other browser.
 */
export function outputDelay(context) {
  if (/Linux.*Firefox\/(\d+)/.exec(navigator.userAgent)?.[1] < 164) return 0.04;
  return context.outputLatency || context.baseLatency || 0;
}
