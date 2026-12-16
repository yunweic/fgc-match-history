using System.Net.Http.Headers;
using MatchHistory.Api.Data;
using MatchHistory.Api.Ingestion;
using MatchHistory.Api.Lookup;
using MatchHistory.Api.StartGg;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

// The token lives in user-secrets (outside the repo), never in appsettings.json.
// Set it with: dotnet user-secrets set "StartGg:ApiToken" "<your token>"
builder.Services.AddSingleton<StartGgRateLimiter>();
builder.Services.AddHttpClient<StartGgClient>((services, http) =>
{
    var token = services.GetRequiredService<IConfiguration>()["StartGg:ApiToken"];
    if (string.IsNullOrWhiteSpace(token))
    {
        throw new StartGgException(
            "No start.gg token configured. Run: dotnet user-secrets set \"StartGg:ApiToken\" \"<your token>\"");
    }

    http.BaseAddress = new Uri("https://api.start.gg/gql/alpha");
    http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
});

// Local Postgres from docker-compose.yml; the connection string is in appsettings.Development.json.
builder.Services.AddDbContext<MatchHistoryDbContext>(options => options
    .UseNpgsql(builder.Configuration.GetConnectionString("MatchHistory"))
    .UseSnakeCaseNamingConvention());

builder.Services.AddScoped<IngestionService>();

var app = builder.Build();

// "dotnet run -- ingest" runs the start.gg backfill and exits instead of starting the web server.
// Optional limits for trial runs: --max-tournament-pages 1 --max-events 20
if (args.FirstOrDefault() == "ingest")
{
    return await RunIngestAsync(app);
}

// Turn start.gg failures into a readable 502 instead of a stack trace.
app.Use(async (context, next) =>
{
    try
    {
        await next(context);
    }
    catch (StartGgException ex)
    {
        context.Response.StatusCode = StatusCodes.Status502BadGateway;
        await context.Response.WriteAsJsonAsync(new { error = ex.Message });
    }
});

app.MapGet("/", () => "Match history API is running.");

// Step 1: find the game's id on start.gg, e.g. /api/startgg/videogames?name=King of Fighters XV
app.MapGet("/api/startgg/videogames", async (string name, StartGgClient startGg, CancellationToken ct) =>
    Results.Ok(await startGg.FindVideogamesAsync(name, ct)));

// Step 2: list past tournaments for that id, e.g. /api/startgg/tournaments?videogameId=123
app.MapGet("/api/startgg/tournaments", async (
    long videogameId, StartGgClient startGg, CancellationToken ct, int page = 1, int perPage = 25) =>
    Results.Ok(await startGg.GetPastTournamentsAsync(videogameId, page, perPage, ct)));

// Player search and head-to-head, served from our own database.
app.MapLookupEndpoints();

app.Run();
return 0;

static async Task<int> RunIngestAsync(WebApplication app)
{
    var config = app.Configuration;
    var log = app.Services.GetRequiredService<ILogger<Program>>();
    var videogameId = config.GetValue<long>("Ingestion:VideogameId");
    var maxTournamentPages = config.GetValue<int?>("max-tournament-pages");
    var maxEvents = config.GetValue<int?>("max-events");

    // Ctrl+C stops cleanly; everything already stored stays, and the next run resumes.
    using var cts = new CancellationTokenSource();
    Console.CancelKeyPress += (_, e) =>
    {
        e.Cancel = true;
        cts.Cancel();
    };

    using var scope = app.Services.CreateScope();
    var ingestion = scope.ServiceProvider.GetRequiredService<IngestionService>();

    try
    {
        await ingestion.SyncTournamentsAsync(videogameId, maxTournamentPages, cts.Token);
        await ingestion.IngestPendingEventSetsAsync(maxEvents, cts.Token);
        log.LogInformation("Ingestion finished.");
        return 0;
    }
    catch (OperationCanceledException)
    {
        log.LogWarning("Ingestion stopped. Run it again to resume.");
        return 130;
    }
    catch (StartGgException ex)
    {
        log.LogError("Ingestion failed: {Message}. Run it again to resume.", ex.Message);
        return 1;
    }
}
