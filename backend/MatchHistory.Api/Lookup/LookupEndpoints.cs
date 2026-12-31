using MatchHistory.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace MatchHistory.Api.Lookup;

public static class LookupEndpoints
{
    public static void MapLookupEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/players", SearchPlayersAsync);
        app.MapGet("/api/players/{playerId:long}/sets", GetPlayerSetsAsync);
        app.MapGet("/api/head-to-head", GetHeadToHeadAsync);
    }

    /// <summary>
    /// Type-ahead player search, e.g. /api/players?search=xiao
    /// Matches substrings and near-misses (typos) using the trigram index, then ranks
    /// exact tag, then tags starting with the text, then substring matches, each by activity.
    /// </summary>
    private static async Task<IResult> SearchPlayersAsync(
        string search, MatchHistoryDbContext db, CancellationToken ct, int limit = 10)
    {
        search = search.Trim();
        if (search.Length < 2)
        {
            return Results.BadRequest(new { error = "Search text must be at least 2 characters." });
        }

        limit = Math.Clamp(limit, 1, 50);
        var escaped = EscapeLike(search);
        var contains = $"%{escaped}%";
        var startsWith = $"{escaped}%";

        var players = await db.Players
            .Where(p => EF.Functions.ILike(p.GamerTag, contains, "\\")
                        || EF.Functions.TrigramsAreSimilar(p.GamerTag, search))
            .Select(p => new
            {
                p.Id,
                p.GamerTag,
                p.Prefix,
                SetCount = db.Sets.Count(s => s.PlayerAId == p.Id) + db.Sets.Count(s => s.PlayerBId == p.Id),
                IsExact = EF.Functions.ILike(p.GamerTag, escaped, "\\"),
                IsPrefix = EF.Functions.ILike(p.GamerTag, startsWith, "\\"),
                IsSubstring = EF.Functions.ILike(p.GamerTag, contains, "\\"),
            })
            .OrderByDescending(p => p.IsExact)
            .ThenByDescending(p => p.IsPrefix)
            .ThenByDescending(p => p.IsSubstring)
            .ThenByDescending(p => p.SetCount)
            .ThenBy(p => p.Id)
            .Take(limit)
            .Select(p => new PlayerSummary(p.Id, p.GamerTag, p.Prefix, p.SetCount))
            .ToListAsync(ct);

        return Results.Ok(players);
    }

    /// <summary>
    /// Every decided set between two players, e.g. /api/head-to-head?playerA=1&amp;playerB=2
    /// Disqualifications and sets with no recorded winner are excluded and counted separately.
    /// minEntrants filters out small events at query time (everything is stored).
    /// online=true keeps only online tournaments, online=false only offline ones.
    /// </summary>
    private static async Task<IResult> GetHeadToHeadAsync(
        long playerA, long playerB, MatchHistoryDbContext db, CancellationToken ct,
        int minEntrants = 0, bool? online = null, int limit = 20)
    {
        if (playerA == playerB)
        {
            return Results.BadRequest(new { error = "Choose two different players." });
        }

        var found = await db.Players
            .Where(p => p.Id == playerA || p.Id == playerB)
            .Select(p => new PlayerRef(p.Id, p.GamerTag, p.Prefix))
            .ToDictionaryAsync(p => p.Id, ct);
        if (!found.TryGetValue(playerA, out var a) || !found.TryGetValue(playerB, out var b))
        {
            return Results.NotFound(new { error = "One or both players were not found." });
        }

        // Sets are stored with the lower player id as A, so one ordered lookup finds every meeting.
        var (lowId, highId) = playerA < playerB ? (playerA, playerB) : (playerB, playerA);
        var requestedAIsLow = playerA == lowId;

        var rows = await db.Sets
            .Where(s => s.PlayerAId == lowId && s.PlayerBId == highId)
            .Where(s => minEntrants <= 0 || s.Event.NumEntrants >= minEntrants)
            .Where(s => online == null || s.Event.Tournament.IsOnline == online)
            // Postgres sorts nulls first when descending, so push undated sets to the end explicitly.
            .OrderBy(s => s.CompletedAt == null)
            .ThenByDescending(s => s.CompletedAt)
            .Select(s => new
            {
                s.Id,
                s.CompletedAt,
                s.RoundText,
                LowScore = s.PlayerAScore,
                HighScore = s.PlayerBScore,
                s.WinnerId,
                s.IsDq,
                EventName = s.Event.Name,
                s.Event.NumEntrants,
                TournamentName = s.Event.Tournament.Name,
                TournamentSlug = s.Event.Tournament.Slug,
                s.Event.Tournament.IsOnline,
            })
            .ToListAsync(ct);

        // A few sets are marked completed on start.gg without a winner. Counting them would
        // make the total disagree with the wins, so they are left out like DQs.
        var played = rows.Where(r => !r.IsDq && r.WinnerId != null).ToList();

        var sets = played
            .Take(Math.Clamp(limit, 1, 200))
            .Select(r => new HeadToHeadSet(
                r.Id,
                r.CompletedAt,
                r.TournamentName,
                r.TournamentSlug,
                r.EventName,
                r.NumEntrants,
                r.IsOnline,
                r.RoundText,
                requestedAIsLow ? r.LowScore : r.HighScore,
                requestedAIsLow ? r.HighScore : r.LowScore,
                r.WinnerId))
            .ToList();

        return Results.Ok(new HeadToHeadResponse(
            a,
            b,
            TotalSets: played.Count,
            PlayerAWins: played.Count(r => r.WinnerId == playerA),
            PlayerBWins: played.Count(r => r.WinnerId == playerB),
            DqsExcluded: rows.Count(r => r.IsDq),
            NoWinnerExcluded: rows.Count(r => !r.IsDq && r.WinnerId == null),
            LastMet: played.FirstOrDefault()?.CompletedAt,
            Sets: sets));
    }

    /// <summary>
    /// One player's record and most recent sets against anyone, e.g. /api/players/468616/sets
    /// Counts the same way as head-to-head: disqualifications and sets with no recorded winner
    /// are excluded and counted separately, and minEntrants and online filter the same way.
    /// </summary>
    private static async Task<IResult> GetPlayerSetsAsync(
        long playerId, MatchHistoryDbContext db, CancellationToken ct,
        int minEntrants = 0, bool? online = null, int limit = 20)
    {
        var player = await db.Players
            .Where(p => p.Id == playerId)
            .Select(p => new PlayerRef(p.Id, p.GamerTag, p.Prefix))
            .FirstOrDefaultAsync(ct);
        if (player is null)
        {
            return Results.NotFound(new { error = "Player was not found." });
        }

        var all = db.Sets
            .Where(s => s.PlayerAId == playerId || s.PlayerBId == playerId)
            .Where(s => minEntrants <= 0 || s.Event.NumEntrants >= minEntrants)
            .Where(s => online == null || s.Event.Tournament.IsOnline == online);

        // Active players have thousands of sets, so count in the database and load only the newest.
        var counts = await all
            .GroupBy(_ => 1)
            .Select(g => new
            {
                Wins = g.Count(s => !s.IsDq && s.WinnerId == playerId),
                Losses = g.Count(s => !s.IsDq && s.WinnerId != null && s.WinnerId != playerId),
                Dqs = g.Count(s => s.IsDq),
                NoWinner = g.Count(s => !s.IsDq && s.WinnerId == null),
            })
            .FirstOrDefaultAsync(ct);

        var sets = await all
            .Where(s => !s.IsDq && s.WinnerId != null)
            .OrderBy(s => s.CompletedAt == null)
            .ThenByDescending(s => s.CompletedAt)
            .ThenByDescending(s => s.Id)
            .Take(Math.Clamp(limit, 1, 200))
            .Select(s => new PlayerSet(
                s.Id,
                s.CompletedAt,
                s.Event.Tournament.Name,
                s.Event.Tournament.Slug,
                s.Event.Name,
                s.Event.NumEntrants,
                s.Event.Tournament.IsOnline,
                s.RoundText,
                // An opponent without a start.gg account has no player row, only the name on the set.
                s.PlayerAId == playerId
                    ? new OpponentRef(s.PlayerBId, s.PlayerB != null ? s.PlayerB.GamerTag : s.PlayerBName, s.PlayerB!.Prefix)
                    : new OpponentRef(s.PlayerAId, s.PlayerA != null ? s.PlayerA.GamerTag : s.PlayerAName, s.PlayerA!.Prefix),
                s.PlayerAId == playerId ? s.PlayerAScore : s.PlayerBScore,
                s.PlayerAId == playerId ? s.PlayerBScore : s.PlayerAScore,
                s.WinnerId == playerId))
            .ToListAsync(ct);

        var wins = counts?.Wins ?? 0;
        var losses = counts?.Losses ?? 0;
        return Results.Ok(new PlayerSetsResponse(
            player,
            TotalSets: wins + losses,
            Wins: wins,
            Losses: losses,
            DqsExcluded: counts?.Dqs ?? 0,
            NoWinnerExcluded: counts?.NoWinner ?? 0,
            Sets: sets));
    }

    // Make %, _ and \ in user input match literally instead of acting as wildcards.
    private static string EscapeLike(string value) =>
        value.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
}

public sealed record PlayerSummary(long Id, string GamerTag, string? Prefix, int SetCount);

public sealed record PlayerRef(long Id, string GamerTag, string? Prefix);

public sealed record HeadToHeadSet(
    long Id,
    DateTimeOffset? CompletedAt,
    string Tournament,
    string TournamentSlug,
    string Event,
    int? EventEntrants,
    bool IsOnline,
    string? Round,
    int? PlayerAScore,
    int? PlayerBScore,
    long? WinnerId);

public sealed record HeadToHeadResponse(
    PlayerRef PlayerA,
    PlayerRef PlayerB,
    int TotalSets,
    int PlayerAWins,
    int PlayerBWins,
    int DqsExcluded,
    int NoWinnerExcluded,
    DateTimeOffset? LastMet,
    List<HeadToHeadSet> Sets);

/// <summary>Id is null when the opponent has no start.gg account.</summary>
public sealed record OpponentRef(long? Id, string GamerTag, string? Prefix);

public sealed record PlayerSet(
    long Id,
    DateTimeOffset? CompletedAt,
    string Tournament,
    string TournamentSlug,
    string Event,
    int? EventEntrants,
    bool IsOnline,
    string? Round,
    OpponentRef Opponent,
    int? PlayerScore,
    int? OpponentScore,
    bool Won);

public sealed record PlayerSetsResponse(
    PlayerRef Player,
    int TotalSets,
    int Wins,
    int Losses,
    int DqsExcluded,
    int NoWinnerExcluded,
    List<PlayerSet> Sets);
