# The live service

Lets a visitor ask an avatar something and hear the answer. **Not deployed, and not connected to any real voice service.** The page is `demo/live/`, which the site doesn't publish yet.

```
page  <- WebSocket ->  this service (key, limits, clock)  <- ... ->  a voice service
```

- `limits.mjs`: every limit, in one place.
- `ledger.mjs`: who may start, and what the day has cost, in memory.
- `store.mjs` and `store.sql`: the same rules in Postgres, for a service that runs on many servers.
- `openrouter.mjs`: a real voice through OpenRouter, for typed questions. One model writes the answer, a second judges it by the rules in `check.txt` (and the question by `danger.txt`: might somebody need help?), and a voice reads it. To save time the voice is asked for while the judge decides, but no text and no sound leaves the service before a clear yes. An answer that fails, or can't be judged, is replaced by a fixed line that always says where to get help. Swear words, notes to a reviewer, long runs of the visitor's own words and phone numbers that not everybody knows (`phones.mjs`) are caught here first. When somebody may be in danger, where to get help is also sent as text, so it arrives when the voice is down. Each request names the only companies that may answer it; the page lists them. Tried privately with the real service on one computer, **never by visitors**.
- `deployed.mjs`, `api/index.mjs` and `vercel.json`: how it would be put on a host. Not used yet.
- `session.mjs`: one conversation. The list of messages is at the top.
- `server.mjs`: HTTP and WebSocket in front of it.
- `fake.mjs`: a stand-in voice that costs nothing and can fail in the ways real ones do.

## Try it

Node 22 or later.

```sh
npm ci --prefix live
npm start --prefix live                      # prints an address
node live/dev.mjs --fault=money-runs-out     # or any other fault in fake.mjs
node live/dev.mjs --timing=off               # a voice without mouth times
```

The 3D character needs `node tools/3d/copy-vendor.mjs` first. Without it, it stays a picture.

## Compare voice services

`npm run compare --prefix live` prints the address of a private page: the same conversation with each service, side by side numbers, and your marks. It runs on this computer only. Today both choices are stand-ins.

## Check it

```sh
npm test --prefix live          # tries to break the limits, through real sockets. Needs Postgres' programs: POSTGRES_BIN=/path/to/bin
node live/test/mutants.mjs      # takes each protection out, and expects those tests to notice
PLAYWRIGHT=/path/to/playwright-core node live/test/page.mjs chromium    # the page, or webkit
PLAYWRIGHT=/path/to/playwright-core node live/test/film.mjs <folder>    # a short film of it, with sound
```

`ws` and `pg` are the only dependencies: a WebSocket server, and Postgres.

## The shared store

```sh
DATABASE_URL=... node live/store.mjs setup     # makes the tables; safe to run again. The service starts switched off
DATABASE_URL=... node live/store.mjs on        # or off: running talks end within about two seconds. `on` also ends a rest
DATABASE_URL=... node live/store.mjs days      # money and refusals, day by day
```

The deployed service needs `DATABASE_URL`, `VISITOR_SECRET` (32 random bytes, used for nothing else), `LIVE_PROVIDER` and `DOLLARS_A_DAY` (the most the whole site may spend in a day: a plain amount, at most 100). With `openrouter` it also needs `OPENROUTER_KEY`. `TYPED_A_DAY` (1 to 50) changes how many typed talks one network gets in a day. It stops at once if something is missing or makes no sense. The daily amount in `limits.mjs` is made up, for tests and this computer, and the deployed service never uses it. Please don't write the real one in this repository. For real visitors, `DATABASE_URL` must say `sslmode=verify-full`.

When the voice service says the day's budget is spent, the live service rests until the moment it gives, and the page says so. After any other refusal over money or the key, it is shut for ten minutes.

A hosted store may count the hours it is awake, and refuse everybody once they are used up. Then the service is closed, and the page offers the recording. So `/status` and the count of refusals reach the store at most about twice an hour from each running server. After you switch the service on, the page can go on saying "closed" for up to ten minutes, and a server that has just refused somebody may refuse others for as long. After you switch it off, the page can go on looking open for up to half an hour, but no talk starts.
