using MatchHistory.Api.StartGg;

namespace MatchHistory.Api.Ingestion;

/// <summary>One side of a set after mapping. Player is null when there is no single start.gg identity.</summary>
public sealed record MappedSide(ParticipantPlayer? Player, string Name, int? Score);

public sealed record MappedSet(
    long Id,
    string? RoundText,
    long? CompletedAt,
    MappedSide A,
    MappedSide B,
    long? WinnerPlayerId,
    bool IsDq);

/// <summary>
/// Turns start.gg's set shape into ours. Pure logic with no database or network,
/// so the data-quality rules live in one place and are easy to unit test.
/// </summary>
public static class SetMapper
{
    private const double DqScore = -1;

    /// <summary>Returns null for sets we can't use (byes, malformed slots, a player facing themself).</summary>
    public static MappedSet? Map(SetNode node)
    {
        if (node.Slots is not { Count: 2 } slots
            || slots[0].Entrant is not { } entrant0
            || slots[1].Entrant is not { } entrant1)
        {
            return null;
        }

        var score0 = slots[0].Standing?.Stats?.Score?.Value;
        var score1 = slots[1].Standing?.Stats?.Score?.Value;
        var isDq = node.DisplayScore == "DQ" || score0 == DqScore || score1 == DqScore;

        var side0 = ToSide(entrant0, isDq ? null : score0);
        var side1 = ToSide(entrant1, isDq ? null : score1);

        if (side0.Player is not null && side0.Player.Id == side1.Player?.Id)
        {
            return null;
        }

        long? winnerPlayerId =
            node.WinnerId == entrant0.Id ? side0.Player?.Id :
            node.WinnerId == entrant1.Id ? side1.Player?.Id :
            null;

        // Ordered-pair rule: when both players are known, A is the lower id.
        var swap = side0.Player is not null && side1.Player is not null && side0.Player.Id > side1.Player.Id;
        var (a, b) = swap ? (side1, side0) : (side0, side1);

        return new MappedSet(node.Id, node.FullRoundText, node.CompletedAt, a, b, winnerPlayerId, isDq);
    }

    private static MappedSide ToSide(SlotEntrant entrant, double? score)
    {
        // Only a singles entrant maps to one player. Team entrants keep their name but no player id.
        var player = entrant.Participants is { Count: 1 } participants ? participants[0].Player : null;
        var name = string.IsNullOrWhiteSpace(entrant.Name) ? player?.GamerTag ?? "(unknown)" : entrant.Name;

        return new MappedSide(player, name, score is double value ? (int)value : null);
    }
}
