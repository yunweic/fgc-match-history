using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace MatchHistory.Api.StartGg;

/// <summary>
/// Thin wrapper over the start.gg GraphQL API (https://api.start.gg/gql/alpha).
/// Every call is a POST with a query string and a variables object.
/// </summary>
public sealed class StartGgClient(HttpClient http, StartGgRateLimiter rateLimiter, ILogger<StartGgClient> log)
{
    private const int MaxAttempts = 5;
    private const int CompletedSetState = 3;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private const string VideogamesQuery = """
        query Videogames($name: String!) {
          videogames(query: { perPage: 10, filter: { name: $name } }) {
            nodes { id name displayName }
          }
        }
        """;

    private const string TournamentsQuery = """
        query Tournaments($page: Int!, $perPage: Int!, $videogameIds: [ID]!) {
          tournaments(query: {
            page: $page
            perPage: $perPage
            sortBy: "startAt desc"
            filter: { past: true, videogameIds: $videogameIds }
          }) {
            pageInfo { total totalPages }
            nodes {
              id
              name
              slug
              startAt
              numAttendees
              isOnline
              events(filter: { videogameId: $videogameIds }) {
                id
                name
                numEntrants
              }
            }
          }
        }
        """;

    private const string EventSetsQuery = """
        query EventSets($eventId: ID!, $page: Int!, $perPage: Int!, $states: [Int]!) {
          event(id: $eventId) {
            sets(page: $page, perPage: $perPage, sortType: RECENT, filters: { state: $states }) {
              pageInfo { total totalPages }
              nodes {
                id
                fullRoundText
                completedAt
                displayScore
                winnerId
                slots {
                  entrant {
                    id
                    name
                    participants { player { id gamerTag prefix } }
                  }
                  standing { stats { score { value } } }
                }
              }
            }
          }
        }
        """;

    public async Task<IReadOnlyList<Videogame>> FindVideogamesAsync(string name, CancellationToken ct = default)
    {
        var data = await SendAsync<VideogamesData>(VideogamesQuery, new { name }, ct);
        return data.Videogames?.Nodes ?? [];
    }

    public async Task<TournamentPage> GetPastTournamentsAsync(
        long videogameId, int page = 1, int perPage = 25, CancellationToken ct = default)
    {
        var data = await SendAsync<TournamentsData>(
            TournamentsQuery,
            new { page, perPage, videogameIds = new[] { videogameId } },
            ct);

        return data.Tournaments ?? new TournamentPage(null, []);
    }

    /// <summary>One page of an event's completed sets. Null when start.gg no longer has the event.</summary>
    public async Task<SetPage?> GetEventSetsAsync(
        long eventId, int page, int perPage, CancellationToken ct = default)
    {
        var data = await SendAsync<EventSetsData>(
            EventSetsQuery,
            new { eventId, page, perPage, states = new[] { CompletedSetState } },
            ct);

        return data.Event?.Sets;
    }

    private async Task<T> SendAsync<T>(string query, object variables, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            await rateLimiter.WaitAsync(ct);

            using var response = await http.PostAsJsonAsync("", new { query, variables }, Json, ct);

            // Rate limited or a start.gg hiccup: back off and try again.
            var retryable = response.StatusCode == HttpStatusCode.TooManyRequests
                            || (int)response.StatusCode >= 500;
            if (retryable && attempt < MaxAttempts)
            {
                var delay = TimeSpan.FromSeconds(5 * attempt);
                log.LogWarning("start.gg returned HTTP {Status}; retrying in {Delay}s (attempt {Attempt}/{Max})",
                    (int)response.StatusCode, delay.TotalSeconds, attempt, MaxAttempts);
                await Task.Delay(delay, ct);
                continue;
            }

            if (!response.IsSuccessStatusCode)
            {
                var body = await response.Content.ReadAsStringAsync(ct);
                throw new StartGgException(
                    $"start.gg returned HTTP {(int)response.StatusCode}: {Truncate(body)}");
            }

            var payload = await response.Content.ReadFromJsonAsync<GraphQlResponse<T>>(Json, ct);

            // GraphQL reports query errors with HTTP 200 and an "errors" array.
            if (payload?.Errors is { Count: > 0 } errors)
            {
                throw new StartGgException(
                    "start.gg query failed: " + string.Join("; ", errors.Select(e => e.Message)));
            }

            return payload is { Data: not null }
                ? payload.Data
                : throw new StartGgException("start.gg returned an empty response.");
        }
    }

    private static string Truncate(string s) => s.Length <= 300 ? s : s[..300] + "...";
}

/// <summary>
/// Spaces requests out so we stay under start.gg's limit of 80 requests per minute.
/// Registered as a singleton so every StartGgClient instance shares one clock.
/// </summary>
public sealed class StartGgRateLimiter
{
    private static readonly TimeSpan MinInterval = TimeSpan.FromMilliseconds(800); // 75 per minute

    private readonly SemaphoreSlim _gate = new(1, 1);
    private DateTimeOffset _nextAllowed = DateTimeOffset.MinValue;

    public async Task WaitAsync(CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            var wait = _nextAllowed - DateTimeOffset.UtcNow;
            if (wait > TimeSpan.Zero)
            {
                await Task.Delay(wait, ct);
            }

            _nextAllowed = DateTimeOffset.UtcNow + MinInterval;
        }
        finally
        {
            _gate.Release();
        }
    }
}

public sealed class StartGgException(string message) : Exception(message);
