# CNC part checker: keeping it running

For a mentor who did not build it. Plain words, no secrets. If something below says "ask whoever
runs the server", that is the person who has the Coolify login.

## What the parts are

| Part | What it does | If it is down |
|---|---|---|
| **Kickoff server** (the Bun app) | The /cnc page, uploads, the line of waiting parts, the rules check, the G-code and the spec sheet PDF. | /cnc and the whole kickoff site are down. |
| **Geometry worker** (a separate container, Python) | Opens the student's STEP file and measures it. It has **no network at all**: it only talks to the server through a shared folder. | Uploads are refused with "the analyzer isn't running". Everything else works. |
| **Queue folder** (`/data/frc-kickoff-cnc/queue`) | The shared folder. The server drops a file in, the worker answers in the same folder. Also holds a small `.heartbeat.json` the worker rewrites every 5 seconds. | Same as the worker being down. |
| **Data folder** (`/data/frc-kickoff-cnc`, files under `jobs/<id>/`) | Every uploaded STEP, picture, G-code file and PDF. | Old results stop opening. |
| **Database** (Postgres, the kickoff database) | One row per part (`cnc_jobs`) and one row of machine settings (`cnc_settings`). | /cnc cannot show or save anything. |

The G-code and the PDF are built inside the server in a separate worker thread with a 60 second limit, so
one hard part cannot freeze the whole site.

## Settings that change how it behaves (environment variables)

Set them in Coolify on the kickoff app (not in git). The ones without a default are optional.

| Variable | Default | What it does |
|---|---|---|
| `DATABASE_URL` | none (required) | The Postgres connection. |
| `GEOMETRY_QUEUE_DIR` | `/data/cnc/queue` | The shared queue folder. Must be the same folder the worker container mounts. |
| `CNC_DATA_DIR` | `/data/cnc` | Where uploaded files and results are stored. |
| `CNC_MAX_UPLOAD_MB` | `25` | Biggest STEP file accepted. The biggest real part so far is 5.5 MB. |
| `CNC_MAX_TOTAL_GB` | `5` | Most space all stored parts may use. Over it, the oldest parts are deleted (failed and can't-machine first, then passed). Parts marked "keep forever" are never deleted. |
| `CNC_DISK_MAX_PCT` | `85` | If the disk is fuller than this, uploads are refused (HTTP 507) and a mentor is alerted. |
| `CNC_PROXY_HOPS` | `1` | How many proxies sit in front of the server (Traefik alone = 1). Used to find the real visitor address for the upload limits. The server logs the address chain once after every start, so you can check it. |
| `CNC_SETTINGS_PIN_HASH` | unset | The mentor PIN, stored as a hash. **Unset = the machine settings and "keep forever" cannot be changed by anyone.** See "Change the PIN". |
| `CNC_SELFTEST_TOKEN` | unset | A secret (16+ characters) the monitor sends to run the daily self-test. **Unset = the self-test address is switched off.** |
| `GLITCHTIP_DSN` | unset | Where errors are reported (GlitchTip, which alerts Discord). Unset = no error reports. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`. |

Limits that are built in (change them in `apps/server/src/cnc/upload.ts` if you must): 30 uploads per
10 minutes per visitor, 60 per hour for the whole site, 2 unfinished parts per visitor, 2 uploads being
received at once, and the line is refused at 20 waiting parts.

## How to see that it is healthy

Two monitors in Uptime Kuma, plus error alerts:

1. **`/health`** (Coolify's own container check uses this): "ok" when the server and database answer within 2 seconds.
   Keep Coolify's check on this one. Restarting the server does not fix a dead worker, so the container check must not
   look at the worker.
2. **`/health/cnc`** (Uptime Kuma, every minute): shows `{"ok":true,...}` with one short word per part:
   `db`, `dataDir` ("ok", "disk full", "problem"), `geometry` ("ok" or "down"), and `jobs` ("stuck" if the
   oldest waiting part has been waiting more than 10 minutes), plus how many parts are in line. It answers 503 when anything is wrong.
   The reason is only in the server log, never on the page.
3. **The daily self-test** (Uptime Kuma, once a day): `GET /api/cnc/selftest` with the header
   `x-cnc-selftest-token: <the CNC_SELFTEST_TOKEN value>`. It runs a known-good part all the way through and checks the
   numbers. 200 `{"ok":true}` = the whole chain still works. A wrong or missing token gets 404.
4. **GlitchTip -> Discord**: every server error, a refused-because-disk-is-full alert (at most once an hour), a failed
   self-test, and **every change to the machine settings** (who, from where, old and new numbers).
   The settings-change alert is sent as an error-level event so the default "alert on new issue" rule picks it up.

## What breaks, how it shows, how to fix it

**"The part checker's analyzer isn't running right now" on /cnc, `/health/cnc` says `geometry: "down"`.**
The worker container stopped or hung. In Coolify open the geometry app and click **Restart**. Wait 30 seconds
(the worker has to write a fresh heartbeat). If it keeps stopping, read its log: a very large or odd STEP can crash it;
the worker answers "can't read this file" for those and carries on, so repeated stops mean something else, such as the
memory limit. Do not remove the memory limit.

**Parts sit in "Waiting in line" for ages, `/health/cnc` says `jobs: "stuck"`.**
First restart the **kickoff server** (Coolify, restart): waiting parts are picked up again at boot, and every 2 minutes the
server also re-queues anything that got stuck. A part that has already crashed the server 3 times is marked failed
("This part stopped the checker three times"), so a bad file cannot make a restart loop. If it is still stuck after a
restart, restart the geometry worker too.

**Uploads say "out of storage space" (507), `dataDir: "disk full"`.**
The disk the data folder lives on is fuller than `CNC_DISK_MAX_PCT`. The 5 GB quota normally prevents this from this app,
so check what else is using the disk first. To free space from this app, lower `CNC_MAX_TOTAL_GB` and restart: the cleanup
runs at start and deletes the oldest unkept parts until it fits. Never delete files under `jobs/` by hand while the
server runs; if you must, delete the whole folder `jobs/<id>/` of a part and the page will say "can't find that part".

**A student says "the line is full" or "a lot of uploads this hour".**
That is the protection working: 20 parts waiting, or 60 uploads in an hour for the whole site. Wait a few minutes. If it
happens in normal use, raise the numbers in `upload.ts`.

**"The server had a problem. Try again in a minute."** The real error is in the server log and in GlitchTip. Most often the database is
restarting; it clears itself.

**Nobody can change settings, or the PIN is lost.** See below.

**The self-test fails (GlitchTip alert, Kuma red).** The server log has the line `self-test failed` with the exact numbers that
drifted. It usually means the geometry worker or the CAM changed behaviour after an update. Do not use the G-code from
that version for real parts until a mentor has looked.

## Change the PIN (or set it for the first time)

The PIN guards the machine settings (fit offsets, speed scales) and "keep this part forever". Five wrong tries from one
address in 10 minutes locks that address out for the rest of the 10 minutes.

1. On any machine with this repo and Bun, run: `bun run apps/server/src/cnc/hash-pin.ts <the new PIN>` (at least 6 characters).
   It prints a long line starting with `$argon2id$`. The PIN itself is not stored or logged.
2. In Coolify set `CNC_SETTINGS_PIN_HASH` to that whole line and redeploy or restart the kickoff server.
   If Coolify shows the `$` signs oddly, put the value in single quotes.
3. Tell the mentors the PIN in person. Do not put it in chat or in the repo.

To lock settings completely (for example the season is over), remove `CNC_SETTINGS_PIN_HASH` and restart.

## Privacy and how long things are kept

- A part is reachable by anyone who has its link. There is no public list of parts: each browser remembers only the
  parts it uploaded itself.
- Failed and can't-machine parts are deleted after 60 days, checked parts (pass / warnings) after 1 year. A failed or
  unreadable part's STEP file is deleted after 7 days. "Keep forever" parts stay until someone un-keeps them (at most 200).
- Uploading the same file again with the same material and the same settings gives back the first result and stores nothing new.
- A cleanup runs at start, then every hour, and also right after an upload pushes the storage over its quota. It also removes
  stray folders that have no database row.

## Backups

- The database and the data folder `/data/frc-kickoff-cnc` are meant to be inside the work server's nightly backup (this was the
  plan; **confirm with whoever runs the server that the folder is in the backup**, it has not been checked from here).
- Nothing here is needed to rebuild the app itself: it is all in git. Parts can always be uploaded again, so the only data that
  matters is the machine settings row (`cnc_settings`) and any "keep forever" parts.

## Deploying an update

The kickoff app's start command runs the database migrations first (`bun run migrate`), then starts the server.
A new version may add database columns; this happens by itself on start. The geometry container is a second Coolify app
and is updated separately (see `apps/geometry/README.md`). Update the geometry worker and the server together when the
report format changes.

## Lightening and tube jobs (phase 6)

Two new kinds of job come from the browser instead of an upload: a lightened plate (`cnc.lighten.submit`, made from a
finished plate job) and a generated tube (`cnc.tube.submit`). The server re-runs the generator itself, writes
`build.json` into the job folder, and the geometry worker builds the STEP (and a DXF for plates). The result then goes
through the same rules, G-code and spec sheet as an upload.

- Same limits as uploads, same counters: per visitor 30 / 10 min, site-wide 60 / hour, 2 unfinished jobs per visitor,
  20 in the line, disk guard. A visitor who is refused sees the same plain words. (tRPC has no 507: "storage full" shows
  as a 503 with words.)
- "The original file is gone, upload it again": the plate's `input.step` was removed by retention (failed / unreadable
  jobs keep it 7 days) or by hand. Nothing to fix on the server; the student uploads the plate again.
- A lightened job keeps a private copy of its source plate (`base.step`) only while it builds; it is deleted when the job
  finishes or fails. Deleting the source job later does not touch the derived job.
- Re-use: same spec, same job name, same settings and same deployed version (`SOURCE_COMMIT` / `GIT_SHA`) returns the
  finished job. The name is part of the key, so nobody gets another visitor's job or name back.
- "The part builder could not make this part": the worker refused the cuts (output could not be made into one valid
  solid). Look at the GlitchTip entry (detail has the worker's words). The student can change the pattern.
- The self-test (`/api/cnc/selftest`) also lightens the bundled plate and builds a fixed tube. A failure names the
  sub-test (`plate:`, `lighten:`, `tube:`) in the log; timings are logged as `self-test finished`. The expected numbers
  are in `apps/geometry/selftest/selftest-lighten.expected.json` and `selftest-tube.expected.json`.
- Outputs from the worker are untrusted: a symlinked, non-regular or oversized `output.step` (50 MB) / `output.dxf`
  (20 MB) is refused.

## Phase 8: tube vendor, plug holes, fonts

- **Tube vendor** is a mentor setting (CNC settings drawer, behind the PIN): `WCP punched grid` (default) or `SWYFT Grid + Bearing`.
  Stored in `cnc_settings.tube_vendor` (migration `0007_cnc_tube_vendor`, additive, default `wcp_punched`). A tube job can override it. Every
  change goes to the log and GlitchTip like the other settings.
- **The team's own 5090 brand font** (optional). The brand wordmark font is commercial and is not in git. To use it, copy it to
  `<CNC_DATA_DIR>/fonts/brand.ttf` (default `/data/cnc/fonts/brand.ttf`) on the server. The generator picks it up on the next build (no
  restart): the "5090 brand" font entry is then cut with that file instead of the free lookalike (Cinzel Black). Delete the file to go back.
  There is no upload page and the file is never sent to browsers (the browser preview keeps showing the lookalike). The file is
  checked before use (regular file, not a symlink, 1 KB to 4 MB, parses, has A and 0, draws something); a bad file is skipped
  with one log line ("brand font ignored ...") and the lookalike is used. The real font gets the lookalike's minimum letter heights
  plus the generator's own stroke and gap checks, so a letter that cannot be cut is still refused.
- Fonts in the app are OFL files vendored under `packages/shared/src/cnc/lighten/fonts/` with their licence texts.
