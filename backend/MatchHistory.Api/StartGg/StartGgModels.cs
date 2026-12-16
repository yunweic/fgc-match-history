namespace MatchHistory.Api.StartGg;

// Shapes of the JSON that start.gg sends back. Property names are matched
// case-insensitively, so "numAttendees" in JSON maps to NumAttendees here.

public sealed record GraphQlResponse<T>(T? Data, List<GraphQlError>? Errors);

public sealed record GraphQlError(string Message);

// --- Videogames ---

public sealed record VideogamesData(VideogameConnection? Videogames);

public sealed record VideogameConnection(List<Videogame> Nodes);

public sealed record Videogame(long Id, string Name, string? DisplayName);

// --- Tournaments ---

public sealed record TournamentsData(TournamentPage? Tournaments);

public sealed record TournamentPage(PageInfo? PageInfo, List<Tournament> Nodes);

public sealed record PageInfo(int Total, int TotalPages);

public sealed record Tournament(
    long Id,
    string Name,
    string Slug,
    long? StartAt, // Unix seconds
    int? NumAttendees,
    bool? IsOnline,
    List<TournamentEvent>? Events);

public sealed record TournamentEvent(long Id, string Name, int? NumEntrants);

// --- Sets ---

public sealed record EventSetsData(EventWithSets? Event);

public sealed record EventWithSets(SetPage? Sets);

public sealed record SetPage(PageInfo? PageInfo, List<SetNode> Nodes);

public sealed record SetNode(
    long Id,
    string? FullRoundText,
    long? CompletedAt, // Unix seconds
    string? DisplayScore, // "DQ" for disqualifications
    long? WinnerId, // an entrant id, not a player id
    List<SetSlot>? Slots);

public sealed record SetSlot(SlotEntrant? Entrant, SlotStanding? Standing);

/// <summary>A per-event registration. One participant for singles, several for team events.</summary>
public sealed record SlotEntrant(long Id, string? Name, List<Participant>? Participants);

public sealed record Participant(ParticipantPlayer? Player);

/// <summary>The persistent identity. Null on a participant who has no start.gg account.</summary>
public sealed record ParticipantPlayer(long Id, string? GamerTag, string? Prefix);

public sealed record SlotStanding(StandingStats? Stats);

public sealed record StandingStats(StandingScore? Score);

public sealed record StandingScore(double? Value); // -1 marks a disqualification
