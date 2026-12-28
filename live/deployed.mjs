// Puts the deployed service together from its settings. Anything missing stops it here, before it can answer anybody.
import { fakeProvider } from './fake.mjs';
import { LIMITS, USD } from './limits.mjs';
import { openRouter } from './openrouter.mjs';
import { liveServer, vercelAddress } from './server.mjs';
import { PostgresLedger, address, pool } from './store.mjs';

const SITE = 'https://avatarspec.org';
const PROVIDERS = {
  'stand-in': () => fakeProvider(),
  openrouter: (need, log) => openRouter({ key: need('OPENROUTER_KEY'), log }),
};

export function deployed(env, { log = (l) => console.log(JSON.stringify(l)) } = {}) {
  const need = (name) => { if (!env[name]) throw new Error(`the live service needs ${name}`); return env[name]; };
  const live = env.VERCEL_ENV === 'production', name = need('LIVE_PROVIDER');
  if (!Object.hasOwn(PROVIDERS, name)) throw new Error('LIVE_PROVIDER names no voice service');
  if (live && name === 'stand-in') throw new Error('visitors must not get the stand-in voice');
  const origin = live ? SITE : env.LIVE_ORIGIN || SITE; // a preview may belong to a preview of the site
  const visits = env.TYPED_A_DAY === undefined ? LIMITS.perVisitor.text : Number(env.TYPED_A_DAY); // for one network
  if (!Number.isInteger(visits) || visits < 1 || visits > 50) throw new Error('TYPED_A_DAY is a whole number from 1 to 50');
  const dollars = need('DOLLARS_A_DAY'), day = /^\d{1,3}(\.\d{1,2})?$/.test(dollars) && Number(dollars) <= 100 ? Math.round(Number(dollars) * USD) : 0; // for the whole site
  if (!day) throw new Error('DOLLARS_A_DAY is a plain amount in dollars, like 12.34, and at most 100');
  const limits = { ...LIMITS, day, perVisitor: { ...LIMITS.perVisitor, text: visits } }, provider = PROVIDERS[name](need, log);
  // It can do what we offer, and each step of the day's money is enough for a talk, or we stop here.
  for (const mode of limits.modes) if (!(provider.worstCase(mode, limits) <= limits.day / limits.portions)) throw new Error('DOLLARS_A_DAY is too little for one talk');
  const store = need('DATABASE_URL'), sslmode = address(store).searchParams.get('sslmode');
  if (live && sslmode !== 'verify-full') throw new Error('DATABASE_URL needs sslmode=verify-full, so that nobody can pretend to be the store');
  return liveServer({ limits, ledger: new PostgresLedger(limits, pool(store, limits)), provider, origins: [origin], secret: need('VISITOR_SECRET'), address: vercelAddress, log });
}
