using MatchHistory.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace MatchHistory.Api.Lookup;

public static class LookupEndpoints
{
    public static void MapLookupEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/players", SearchPlayersAsync);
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
    /// </summary>
    private static async Task<IResult> GetHeadToHeadAsync(
        long playerA, long playerB, MatchHistoryDbContext db, CancellationToken ct,
        int minEntrants = 0, int limit = 20)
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
