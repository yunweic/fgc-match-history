---
name: startgg-ingestion
description: Run, monitor, resume, debug and extend the start.gg → Postgres ingestion in this repo (the `dotnet run -- ingest` backfill, IngestionService, SetMapper, StartGgClient). Use this whenever the user wants to pull tournaments, events, sets or players from start.gg, do a trial or full backfill, check ingestion progress, re-ingest an event, add another game, investigate missing or wrong head-to-head data, handle start.gg rate limits or query errors, or add a new start.gg field to the stored data — even if they don't say "ingestion".
---

# start.gg ingestion

The ingestion copies start.gg data into local Postgres so the lookup API
(`/api/players`, `/api/head-to-head`) can answer from our own database. All code
lives in `backend/MatchHistory.Api/`; run every `dotnet` command from there.

## How it works (read before changing anything)

`dotnet run -- ingest` runs two phases and exits instead of starting the web server:

1. **`SyncTournamentsAsync`** pages through past tournaments for
   `Ingestion:VideogameId` (appsettings.json, 36963 = KOF XV), 50 per page, and
   upserts tournaments plus that game's events.
2. **`IngestPendingEventSetsAsync`** takes every event with
   `sets_ingested_at IS NULL`, newest tournament first, pages its completed sets
   (state 3) 40 at a time, upserts players then sets, and only stamps
   `sets_ingested_at` after the last page succeeds.

The design guarantees this skill relies on:

- **start.gg ids are primary keys and every write is an upsert**, so re-running
  is always safe. A crash or Ctrl+C mid-event leaves that event pending, and the
  next run picks it up. Don't "clean up" before a re-run; just run again.
- **Ordered pair:** when both players have ids, `player_a_id < player_b_id`
  (a check constraint enforces it). `SetMapper` swaps sides, scores included,
  to satisfy it. Any new per-side field must be swapped too.
- **`winner_id` is a player id.** start.gg's `winnerId` is an *entrant* id;
  `SetMapper` translates it. Mixing these up silently breaks win counts.
- **Store everything, filter at query time.** Don't add size or "notable event"
  filters to ingestion; use `minEntrants` on the API instead.
- `SetMapper.Map` returns null (set skipped) for byes or malformed slots, and
  for a player facing themself. Team entrants keep their name with a null player id.
  DQs are stored with `is_dq = true` and null scores.
- `StartGgRateLimiter` spaces requests 800 ms apart (start.gg allows 80/min).
  `StartGgClient` retries 429 and 5xx up to 5 times with 5s·attempt backoff.
  GraphQL errors arrive as HTTP 200 with an `errors` array and are not retried.
  The most common one is the ~1,000-object complexity cap, which is why
  `SetsPerPage` is 40.

## Running it

Check the prerequisites first, since each one fails in a confusing way when missing:

```bash
docker compose up -d                       # from repo root; Postgres 17 on :5432
cd backend/MatchHistory.Api
dotnet user-secrets list                   # must show StartGg:ApiToken
dotnet tool restore && dotnet ef database update
```

If the token is missing, ask the user to set it themselves with
`dotnet user-secrets set "StartGg:ApiToken" "<token>"`. Don't ask them to paste
it into chat, and never write it into appsettings or any tracked file.

**Start with a trial run** unless the user explicitly asks for the full backfill.
A full KOF XV backfill means thousands of events at about 75 requests/min, so it
takes hours:

```bash
dotnet run -- ingest --max-tournament-pages 1 --max-events 20
```

For the full backfill, run `dotnet run -- ingest` in the background and watch
the log lines (`Tournaments: page X/Y stored`, `Sets: [i/n] Tournament / Event: k sets`).

Exit codes: `0` finished, `130` cancelled (resume by re-running), `1` start.gg
failure after retries (the message is logged; resume by re-running once the cause is fixed).

## Checking progress and data

Query through the container, so no local psql is needed:

```bash
docker exec -it fgc-match-history-db psql -U fgc -d match_history -c "<sql>"
```

Useful queries (tables and columns are snake_case):

```sql
-- progress
select count(*) filter (where sets_ingested_at is not null) as done,
       count(*) filter (where sets_ingested_at is null)     as pending
from events;

-- totals
select (select count(*) from tournaments) t, (select count(*) from events) e,
       (select count(*) from sets) s, (select count(*) from players) p;

-- sanity: should always be 0 (ordered-pair rule)
select count(*) from sets where player_a_id > player_b_id;

-- sanity: winner must be one of the two players
select count(*) from sets
where winner_id is not null and winner_id not in (player_a_id, player_b_id);
```

To spot-check a result, hit the API (`dotnet run`, then
`/api/players?search=<tag>` and `/api/head-to-head?playerA=..&playerB=..`) and
compare it with the event's bracket on start.gg (`https://www.start.gg/<tournament slug>`).

## Common tasks

**Re-ingest specific events** (e.g. after a mapper fix): clear the marker, then run the ingest.
Upserts overwrite the existing rows in place.

```sql
update events set sets_ingested_at = null where id in (...);   -- or a where clause on the tournament
```

To re-ingest everything after a mapper change, clear the marker on all events.
Tell the user first that this means a full multi-hour re-fetch.

**Add another game:** find its id with `/api/startgg/videogames?name=...`, then
run the ingest with `--Ingestion:VideogameId <id>` or change appsettings.json.
Events store their own `videogame_id`, so games can share the database. Note that
phase 2 ingests *all* pending events regardless of game.

**Missing or wrong head-to-head:** check, in this order:
1. Is the event in `events`, and is `sets_ingested_at` set?
2. Is the set in `sets`? If not, it was probably skipped by `SetMapper.Map`
   (bye, team entrant, or a player with no start.gg account).
3. Do the players have two different ids? The same person can have two start.gg
   accounts, and players without an account have null ids and never appear in head-to-heads.

## Extending what gets stored

Adding a field touches every layer, in this order:

1. GraphQL query in `StartGg/StartGgClient.cs`. Watch the object count per page.
   If start.gg starts returning complexity errors, lower `SetsPerPage`.
2. Response record in `StartGg/StartGgModels.cs` (nullable; start.gg omits a lot).
3. `Ingestion/SetMapper.cs` (keep it pure; swap per-side fields with the pair).
4. Entity in `Data/Entities.cs` and the upsert assignment in `IngestionService`.
   Assign it in the update path too, not only on insert, so re-runs refresh it.
5. Migration: `dotnet ef migrations add <Name>` then `dotnet ef database update`.
6. Existing rows only get the new field once their events are re-ingested (see above).

Then build with `dotnet build` and do a trial ingest to confirm the field is populated.
