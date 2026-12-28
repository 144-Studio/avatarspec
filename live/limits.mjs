// Every limit of the live service, in one place. Money is in millionths of a dollar, so sums are exact.

export const USD = 1_000_000;

export const LIMITS = {
  modes: ['text'],        // text: typed questions. Adding 'voice' allows held-button questions too. Both are answered aloud
  day: 12.34 * USD,       // the whole site, each day. Made up, for tests and this computer: the deployed service must be told its own (DOLLARS_A_DAY), which is never written here
  portions: 6,            // the day's money comes free in this many steps, so one bad hour can't use up the day
  atOnce: { voice: 3, text: 10 },         // the whole site, now
  together: { voice: 1, text: 3 },        // sessions at once from one network: an office or a phone network shares an address
  perVisitor: { voice: 2, text: 5 },      // sessions one visitor may open in a day
  sessionMs: { voice: 180_000, text: 600_000 },
  quietMs: { voice: 45_000, text: 120_000 }, // nobody has said anything for this long
  firstMs: { voice: 20_000, text: 5_000 }, // the first question must begin this soon, or the session only keeps others out
  openMs: 10_000,       // a provider must answer the phone this soon
  storeMs: 2_000,       // a ledger that takes longer counts as gone
  statusMs: { open: 1_800_000, closed: 600_000, unavailable: 5_000 }, // how old an answer to "is it open?" may be. Each look wakes the store, which has only so many hours awake in a month. A start always asks the store itself
  noMs: 600_000,        // how long a server remembers that nobody may start now, before it asks the store again
  refusedMs: 1_800_000, // how often the door's count of refusals goes to the store, for the same reason
  startMs: 5_000,       // a connection must ask for a session this soon
  answers: { voice: 20, text: 12 }, // in one session. A provider bills each one, however little of it is heard
  answerCharacters: 200, // what a provider is told to stop at, and what we reserve for
  answerMs: 20_000,      // the longest answer in sound, whatever a provider does
  typedCharacters: 300,
  holdMs: 30_000,        // the longest question asked aloud
  tapMs: 250,            // a shorter press only stops the answer
  windDownMs: 10_000,    // no new question this close to the end
  message: 16 * 1024,   // bytes in one message from a browser
  soundRate: 24_000,    // 16-bit mono samples a second, both ways
  soundAhead: 2,        // seconds of microphone a browser may be ahead of the clock
  sounds: 100,          // messages of sound a browser may send in any second
  controls: 20,         // messages other than sound a browser may send in any second
  backlog: 4 * 2 ** 20, // bytes waiting for a browser that doesn't read
  checkMs: 2_000,       // how often a running session looks at the off switch
  closedMs: 600_000,    // how long the service stays shut after a provider ran out of money or refused the key
};
