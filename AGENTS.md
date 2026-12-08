# AGENTS.md

This file provides guidance to AI coding agents working in this repository.

## Project Overview

`dunga-dunga-backend` — Node.js/Express + TypeScript + Mongoose REST API for the Decked Out 2 tracking system. Receives game events from Minecraft servers, processes them, and serves data to the `ember` frontend.

## Adding a New Endpoint

Follow the existing module pattern:

1. Create `src/modules/<name>/` with:
   - `<name>.service.ts` — business logic / DB queries
   - `<name>.controller.ts` — request handling using `catchAsync` and `pick` from `../utils`
   - `<name>.validation.ts` — Joi schema for query/body params
   - `index.ts` — barrel export of controller and validation
2. Create `src/routes/v1/<name>.route.ts` — wire up `validate()` + controller handler
3. Register the route in `src/routes/v1/index.ts` (internal API)
4. Register the route in `src/app-public.ts` (public API) — add import + `app.use('/v1/<name>', route)`

See `src/modules/feed/` or `src/modules/killers/` for recent examples.

## Key Utilities

Import from `../utils`:
- `catchAsync(fn)` — wraps async handlers, forwards errors to Express error middleware
- `pick(obj, keys)` — safely extract allowed query/body fields
- `getEventMetadata(event)` / `getMetadata(obj)` — normalise Mongoose `Map` or plain object metadata to a `Map<string, any>`

## Common Commands

| Task | Command |
|------|---------|
| Type check | `bunx tsc --noEmit` |
| Lint | `bun run lint` (note: eslint config warning is pre-existing, not a blocker) |
| Tests | `NODE_ENV=test MONGODB_URL=mongodb://localhost:27017/dunga-dunga bun test src/modules/league` (needs a MongoDB you can write to, uses the `-test` database; skipped without `MONGODB_URL`) |
| Dev public API (watch) | `bun run dev:public` |
| Dev main API (watch) | `bun run dev` |

No build script — Bun runs TypeScript directly.

## Deployment

Auto-builds and redeploys any source changes regardless of commit state to burn (dev cluster). Check status with:
```bash
kubectl --context=burn logs -n davybones deployments/dunga-dunga --tail 20
```

## Environment Variables

| Var | Required | Default | Description |
|-----|----------|---------|-------------|
| `NODE_ENV` | yes | — | `production` / `development` / `test` |
| `MONGODB_URL` | yes | — | MongoDB connection string |
| `PORT` | no | 3000 | Internal API port |
| `PUBLIC_PORT` | no | 3001 | Public API port |
| `PUBLIC_CORS_ORIGINS` | no | — | Comma-separated allowed origins for public API |

## MongoDB Collections

```
events    # All game events (4M+). 'metadata.run-id' groups events into a run.
claims    # One per run attempt. 'metadata.run-id' links to events. Contains dungeon/difficulty/timing metadata.
cards     # Player cards (deck items)
scores    # Minecraft scoreboards per player & run type
players   # Known players with state, lastSeen, server, lastQueuedAt
instances # Dungeon server instances with state, reservedBy, activePlayers
tasks     # Distributed work queue
leaguePhaseStates       # Runtime state of each league phase (ACTIVE, COMPLETED, NOT_STARTED)
leaguePhaseStats        # Per player stats of a finished phase, the lobby leaderboard reads them
leaguePhaseTransitions  # Progress of each phase end, one record per league and phase
leaguePhaseAllocations  # The shards each player gets at a phase start, one row per league, phase and player
```

Key indexes on `events`: `name`, `createdAt`, `metadata.run-id`, `metadata.run-type`, `player`.
Key index on `claims`: `metadata.run-id`, `createdAt`.
Partial index on `events`: `name`, `metadata.idempotency-key`, only for events that carry the key.

Collections marked ignore in the frontend AGENTS.md (cardsBackup, configs, etc.) are legacy/internal — do not query them.

## Metadata Access

All `metadata` fields on `events` and `claims` are stored as a Mongoose `Map`. To read them safely:
```ts
const meta = event.metadata as unknown as Record<string, string>;
const runId = meta['run-id'];
```
Or use `getMetadata(obj)` from `../utils` which returns a `Map<string, any>`.

## Key Event Metadata Fields

On `events`:
- `metadata.run-id` — links event to a run
- `metadata.run-type` — `practice`/`competitive`/`hardcore` (old) or `p`/`c`/`h` (new)
- `metadata.difficulty` — `easy`/`medium`/`hard`/`deadly`/`deepfrost`
- `metadata.start-time` / `metadata.end-time` — unix seconds (string)
- `metadata.game-won` — `"true"` if the run was won
- `metadata.killer` / `metadata.killer-type` — on `player-died` events
- `metadata.death-message` — on `player-died` events

On `claims`:
- Same run-id, difficulty, run-type, start/end times as events
- `state` — `active` | `invalid` | `complete`
- `claimant` — the dungeon server name (e.g. `d099`)

## Season 2

Season 2 started `2026-03-15T00:00:00Z`. Before this date, card events used full names (e.g. `card-played-stumble`) instead of shorthands (`card-played-STU`). The `cardStats` service normalizes these via `CARD_NAME_TO_SHORTHAND`. The `killers` and `card-stats` endpoints accept a `since` ISO date param; the frontend defaults to the Season 2 start date.

## Leagues, phases and settings

- A league's `phases` are its authored schedule; the state of each phase (`ACTIVE`/`COMPLETED`/`NOT_STARTED`) is runtime data in `leaguePhaseStates`, advanced by the phase transition below. `GET /v1/leagues/:slug/phases` merges the two; `GET /v1/leagues/phases/current` picks the scored league with an active phase, else the one whose schedule ended last (the lobby leaderboard reads it). The old `comp-season` and `phase-N` configs are gone
- A phase end is a phase transition (`league.phase-automation.ts`). The worker runner checks every 5 seconds, on its own loop apart from `worker.ts`, for each league with `phaseTransition.autoTransition` whose `ACTIVE` phase is past its `end`. Each end is one `leaguePhaseTransitions` record keyed by league and phase, with a status per step (the league's `phaseTransition.actions`, in order), so a crash resumes at the step that was running and a phase never ends twice. A runner holds a lease on the record (`league.phase-transition-record.ts`) and every write checks it, so a second worker is safe. A failed step retries with backoff, then marks the transition `FAILED`, stops that league's later transitions and posts to ops. `POST /v1/leagues/:slug/phases/transition` runs the check for one league now, and with `{ "retry": true }` first puts `FAILED` transitions back to running
- Players hear about phases through `broadcast-message` tasks to the lobby and every dungeon (`league.phase-messages.ts`): when a phase window starts (once, `leaguePhaseStates.openedAt`, which also creates the state of a league's first phase), when it ends with when the next one opens, and from `notify-players` when the standings are in. Each player gets a `message-player` with the shards they got. `activePhase` is only a phase that is `ACTIVE` and inside its window, so it is null in the break
- The same phase start and end go to every Discord webhook in `DISCORD_PHASE_WEBHOOK_URLS` (comma-separated, `league.phase-discord.ts`). Phase ends link to the Ember leaderboard instead of posting standings. A failing webhook is logged by its position, never its URL
- `allocate-shards` stores its plan once per player in `leaguePhaseAllocations` (unique on league, phase, player), because the formula reads shard scores that applying changes. It reads `phaseTransition.allocation.type`: `ember-potential` runs the formula, `none` gives nothing, anything else fails the step. Each row is applied through `eventService.createEvent` with `metadata.idempotency-key`, and a row left `APPLYING` by a crash is checked against `hasProcessedEvent` before it is applied again. A player in transit to a dungeon, in one or spectating keeps their row `PENDING`: the dungeon writes back every score it loaded when they leave, which would undo the shards. The step then waits, checking again every 5 seconds without using an attempt, so the later steps and transitions of that league wait too League code must create events only through `createEvent`, never `Event.create`: that skips `performTrade`, so nothing changes on a scoreboard. A test enforces it
- `compute-stats` and `allocate-shards` skip `phaseTransition.excludedPlayers` (staff), and the lobby leaderboard reads `leaguePhaseStats` as it is, so excluded players are not stored. Rows computed before that still hold them
- Scores change with an atomic `$inc` (`addToScore` in `event.service.ts`), because a player's own trade and a phase allocation can arrive together
- Seasons that ended before phase automation get their phase stats from `mongo-scripts/backfill-phase-stats.js` in davybones (`just backfill-phase-stats`), which copies the `compute-stats` pipeline. Change both together
- `GET/POST /v1/settings` holds network-wide settings authored in the leagues repo (`src/settings/server.ts`, slug `server`): `defaultRunMode`, `primaryLeague` (the league the proxy advertises in the server list, its phases at `GET /v1/leagues/phases/primary`), `lobby` (`world`, `showLeaderboard`, `showTots`) and `leagues` (`practice`, `hardcore`, `advancements`, `shopRewriteCompetitive`, `phaseFilter`; the website no longer reads `phaseFilter`, its phase filters name their league with `league=<slug>`). Read them with `getServerSettings()`, never hardcode those slugs
- `GET /v1/catalog`, `GET /v1/catalog/:slug` and `POST /v1/catalog` (upsert, replaces the document) hold one resolved catalog per league, authored in the specs repo (`out/catalog/<league-slug>.json`): `cards`, `artifacts` and `items` keyed `<namespace>:<KEY>` plus the league's `lobby` list (actions `open-deck`, `queue`, `show-collection`). The league must exist and the lobby shapes are validated; NBT `tag`s are stored as they come. The internal API accepts bodies up to 1mb for these documents
- On-demand sandboxes are only for worlds with restic storage; `s3-zip` worlds get a 409
- A world's `mods` and `datapacks` entries are `{ source: 'github', repo, asset, version, enabled, authenticated }` or `{ source: 'modrinth', project, versionId, file, url, sha512, enabled }` (a pinned `cdn.modrinth.com` url the servers verify against the sha512). `resources` is `{ zip }` (a bundle key like `resources/dungeon-20260101-0123456789ab.zip` in the cluster's backups bucket, unpacked into `/config`, `/packs` and `/lists`) or `{ none: true }`. Both are returned as stored by `GET /v1/worlds/:slug/server-spec`
- A league with `phases` can be queued only inside a phase window (`assertLeagueIsInPhase`, by the clock, not the phase state), drafts included. Real seasons leave an hour between phases so runs end before the next allocation
- A `draft` league can be queued and its deck seeded (`joined-queue`, `draft-league-selected`) only by players listed in its world's `builders` (case-insensitive player names); everyone else gets a 412. There is no global draft permission

## Public API (`app-public.ts`)

`src/app-public.ts` is a separate Express app exposed to the open internet. Currently serves:
- `GET /ember/feed` — paginated run feed (supports `hasEvent` multi-filter). `runType` and `runInfo.runType` are the run's league slug (`metadata.slug`, null before slugs existed). Filters: `runType` is a league slug, a world slug (one season) or p/c/h; `phase` needs `league=<slug>` (the phase's window in that league's schedule)
- `GET /ember/catalog/:slug` — a league's resolved catalog (cards, artifacts, items, lobby), read-only
- `GET /ember/leaderboard?league=<slug>` — the competitive standings of a league, per phase and in total, ranked like the lobby leaderboard (`modules/leaderboard`, pure ranking in `leaderboard.ranking.ts`). Only phases 1..`leaderboardPhase` count; 400 when the league has no `tomes` scoring, 404 for an unknown league
- `GET /ember/leagues` — every league (all states) with `slug`, `displayName`, `display`, `state`, `world`, `phases`; the website's badge and season data
- `GET /v1/runs/:runId` — full run detail
- `GET /v1/players/:name` — player scores + recent run stats + nemesis
- `GET /v1/overview` — online players + dungeon instances + pending claims
- `GET /v1/killers` — kill stats (unique per run)
- `GET /v1/card-stats` — card played/bought counts

- `GET /v1/players` — list all players with run/win counts
- `GET /v1/killers/:killer` — killer detail (victims by count)
- `GET /v1/events/names` — distinct event names (cached 1h)

Security constraints (do not relax without explicit approval):
- **CORS**: locked to `PUBLIC_CORS_ORIGINS` env var. Only `GET` allowed.
- **Rate limit**: 30 req/min per IP.
- **Body size**: capped at `10kb`.
- **XSS sanitization**: via `xss-filters`.
- **MongoDB operator injection**: via `express-mongo-sanitize`.

## Key Conventions

- All metadata fields on `events` and `claims` are stored as a Mongoose `Map` — cast to `Record<string, string>` to read.
- Use `catchAsync` on every controller handler — never use try/catch directly.
- Joi validation schemas live in `<name>.validation.ts` and are applied via `validate()` middleware in the route file.
- Do not add routes outside `src/routes/v1/` — all endpoints are versioned under `/v1/`.
- `difficulty` on a run should be read from `claim.metadata['difficulty']` first, then event metadata as fallback — claims are more reliable.
- Run type normalization: old events use `practice`/`competitive`/`hardcore`; new use `p`/`c`/`h`. Always normalize to short codes in responses.

## End of Dev Cycle Checklist

1. `bunx tsc --noEmit` — must pass
2. `git add <changed files> && git commit -m "<short description>"`
3. Update AGENTS.md if architecture/API/conventions changed
