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
var app = builder.Build();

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
