using MatchHistory.Api.Data;
using MatchHistory.Api.StartGg;
using Microsoft.EntityFrameworkCore;

namespace MatchHistory.Api.Ingestion;

/// <summary>
/// Copies tournaments, events and completed sets from start.gg into Postgres.
///
/// Two phases, both safe to re-run:
///   1. Sync the tournament list (and each tournament's events for the game).
///   2. For every event not yet marked as ingested, fetch its sets.
/// Everything is an upsert keyed on start.gg ids, so stopping and restarting
/// never duplicates data; phase 2 simply resumes with the events still pending.
/// </summary>
public sealed class IngestionService(
    StartGgClient startGg,
    MatchHistoryDbContext db,
    ILogger<IngestionService> log)
{
    private const int TournamentsPerPage = 50;

    // Each set pulls in slots, entrants, participants, players and scores, and
    // start.gg caps a request at about 1,000 objects. 40 sets stays well under.
    private const int SetsPerPage = 40;

    public async Task SyncTournamentsAsync(long videogameId, int? maxPages, CancellationToken ct)
    {
        for (var page = 1; maxPages is null || page <= maxPages; page++)
        {
            var result = await startGg.GetPastTournamentsAsync(videogameId, page, TournamentsPerPage, ct);
            if (result.Nodes.Count == 0)
            {
                break;
            }

            var ids = result.Nodes.Select(t => t.Id).ToList();
            var existing = await db.Tournaments
                .Include(t => t.Events)
                .Where(t => ids.Contains(t.Id))
                .ToDictionaryAsync(t => t.Id, ct);

            foreach (var node in result.Nodes.DistinctBy(t => t.Id))
            {
                if (!existing.TryGetValue(node.Id, out var tournament))
                {
                    tournament = new Data.Tournament { Id = node.Id, Name = node.Name, Slug = node.Slug };
                    db.Tournaments.Add(tournament);
                }

                tournament.Name = node.Name;
                tournament.Slug = node.Slug;
                tournament.StartAt = FromUnixSeconds(node.StartAt);
                tournament.IsOnline = node.IsOnline ?? false;

                foreach (var eventNode in (node.Events ?? []).DistinctBy(e => e.Id))
                {
                    var ev = tournament.Events.FirstOrDefault(e => e.Id == eventNode.Id);
                    if (ev is null)
                    {
                        ev = new Event { Id = eventNode.Id, VideogameId = videogameId, Name = eventNode.Name };
                        tournament.Events.Add(ev);
                    }

                    ev.Name = eventNode.Name;
                    ev.NumEntrants = eventNode.NumEntrants;
                }
            }

            await db.SaveChangesAsync(ct);
            db.ChangeTracker.Clear();

            var totalPages = result.PageInfo?.TotalPages ?? page;
            log.LogInformation("Tournaments: page {Page}/{TotalPages} stored", page, totalPages);

            if (page >= totalPages)
            {
                break;
            }
        }
    }

    public async Task IngestPendingEventSetsAsync(int? maxEvents, CancellationToken ct)
    {
        // Newest tournaments first, so the most relevant history arrives early.
        var query = db.Events
            .Where(e => e.SetsIngestedAt == null)
            .OrderByDescending(e => e.Tournament.StartAt)
            .ThenBy(e => e.Id)
            .Select(e => new { e.Id, e.Name, Tournament = e.Tournament.Name });

        var pending = maxEvents is int limit
            ? await query.Take(limit).ToListAsync(ct)
            : await query.ToListAsync(ct);

        log.LogInformation("Sets: {Count} events to ingest", pending.Count);

        for (var i = 0; i < pending.Count; i++)
        {
            var ev = pending[i];
            var stored = await IngestEventSetsAsync(ev.Id, ct);
            log.LogInformation("Sets: [{Index}/{Count}] {Tournament} / {Event}: {Stored} sets",
                i + 1, pending.Count, ev.Tournament, ev.Name, stored);
        }
    }

    private async Task<int> IngestEventSetsAsync(long eventId, CancellationToken ct)
    {
        var stored = 0;

        for (var page = 1; ; page++)
        {
            var result = await startGg.GetEventSetsAsync(eventId, page, SetsPerPage, ct);
            if (result is null || result.Nodes.Count == 0)
            {
                break;
            }

            stored += await UpsertSetsAsync(eventId, result.Nodes, ct);

            if (page >= (result.PageInfo?.TotalPages ?? page))
            {
                break;
            }
        }

        // Only reached when every page succeeded, so a crash mid-event leaves it pending.
        await db.Events
            .Where(e => e.Id == eventId)
            .ExecuteUpdateAsync(s => s.SetProperty(e => e.SetsIngestedAt, DateTimeOffset.UtcNow), ct);

        return stored;
    }

    private async Task<int> UpsertSetsAsync(long eventId, List<SetNode> nodes, CancellationToken ct)
    {
        var mapped = nodes
            .DistinctBy(n => n.Id)
            .Select(SetMapper.Map)
            .OfType<MappedSet>()
            .ToList();

        // Players first: sets reference them by foreign key.
        var seenPlayers = mapped
            .SelectMany(m => new[] { m.A.Player, m.B.Player })
            .OfType<ParticipantPlayer>()
            .DistinctBy(p => p.Id)
            .ToList();
        var playerIds = seenPlayers.Select(p => p.Id).ToList();
        var existingPlayers = await db.Players
            .Where(p => playerIds.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, ct);

        foreach (var seen in seenPlayers)
        {
            var tag = string.IsNullOrWhiteSpace(seen.GamerTag) ? "(unknown)" : seen.GamerTag;
            if (!existingPlayers.TryGetValue(seen.Id, out var player))
            {
                player = new Player { Id = seen.Id, GamerTag = tag };
                db.Players.Add(player);
            }

            player.GamerTag = tag;
            player.Prefix = string.IsNullOrWhiteSpace(seen.Prefix) ? null : seen.Prefix;
        }

        var setIds = mapped.Select(m => m.Id).ToList();
        var existingSets = await db.Sets
            .Where(s => setIds.Contains(s.Id))
            .ToDictionaryAsync(s => s.Id, ct);

        foreach (var m in mapped)
        {
            if (!existingSets.TryGetValue(m.Id, out var set))
            {
                set = new MatchSet { Id = m.Id, PlayerAName = m.A.Name, PlayerBName = m.B.Name };
                db.Sets.Add(set);
            }

            set.EventId = eventId;
            set.RoundText = m.RoundText;
            set.CompletedAt = FromUnixSeconds(m.CompletedAt);
            set.PlayerAId = m.A.Player?.Id;
            set.PlayerBId = m.B.Player?.Id;
            set.PlayerAName = m.A.Name;
            set.PlayerBName = m.B.Name;
            set.PlayerAScore = m.A.Score;
            set.PlayerBScore = m.B.Score;
            set.WinnerId = m.WinnerPlayerId;
            set.IsDq = m.IsDq;
        }

        await db.SaveChangesAsync(ct);
        db.ChangeTracker.Clear();

        return mapped.Count;
    }

    private static DateTimeOffset? FromUnixSeconds(long? seconds) =>
        seconds is long s ? DateTimeOffset.FromUnixTimeSeconds(s) : null;
}
