using Meridian.Api;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddSingleton<NpgsqlDataSource>(services =>
{
    var databaseUrl = services.GetRequiredService<IConfiguration>()["DATABASE_URL"];
    if (string.IsNullOrWhiteSpace(databaseUrl))
        throw new ArgumentException("DATABASE_URL is not configured.");
    return NpgsqlDataSource.Create(DatabaseConnection.BuildConnectionString(databaseUrl));
});
builder.Services.AddScoped<IAccountStatusReader, NeonAccountStatusReader>();
builder.Services.AddHttpClient<NeonSessionVerifier>(client => client.Timeout = TimeSpan.FromSeconds(5))
    .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false });
var app = builder.Build();

app.MapGet("/api/identity", async (HttpContext context, IServiceProvider services, CancellationToken cancellationToken) =>
{
    context.Response.Headers.CacheControl = "no-store";
    if (!context.Request.Cookies.TryGetValue(NeonSessionVerifier.CookieName, out var cookie))
        return Results.Unauthorized();
    try
    {
        var verifier = services.GetRequiredService<NeonSessionVerifier>();
        var result = await verifier.VerifyAsync(cookie, cancellationToken);
        return result.Status switch
        {
            SessionStatus.Authenticated => Results.Ok(new { userId = result.UserId }),
            SessionStatus.Unauthenticated => Results.Unauthorized(),
            _ => Results.StatusCode(StatusCodes.Status503ServiceUnavailable)
        };
    }
    catch (Exception exception) when (exception is ArgumentException or InvalidOperationException)
    {
        return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
    }
});

app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
app.MapGet("/health/ready", async (IServiceProvider services, CancellationToken cancellationToken) =>
{
    try
    {
        var dataSource = services.GetRequiredService<NpgsqlDataSource>();
        await using var command = dataSource.CreateCommand("SELECT 1");
        await command.ExecuteScalarAsync(cancellationToken);
        return Results.Ok(new { status = "ok" });
    }
    catch (Exception exception) when (exception is NpgsqlException or ArgumentException or TimeoutException)
    {
        return Results.Json(new { status = "unavailable" }, statusCode: 503);
    }
});

app.Run();
