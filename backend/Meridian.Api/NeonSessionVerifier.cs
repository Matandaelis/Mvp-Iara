using System.Net;
using System.Text.Json;
using Npgsql;

namespace Meridian.Api;

public enum SessionStatus { Authenticated, Unauthenticated, Unavailable }
public sealed record SessionResult(SessionStatus Status, Guid? UserId = null);

public interface IAccountStatusReader
{
    Task<bool> IsActiveAsync(Guid userId, CancellationToken cancellationToken);
}

public sealed class NeonAccountStatusReader(NpgsqlDataSource dataSource) : IAccountStatusReader
{
    public async Task<bool> IsActiveAsync(Guid userId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("SELECT COALESCE(banned, false) FROM neon_auth.\"user\" WHERE id = $1");
        command.Parameters.AddWithValue(userId);
        var banned = await command.ExecuteScalarAsync(cancellationToken);
        return banned is false;
    }
}

public sealed class NeonSessionVerifier(HttpClient client, IConfiguration configuration, IAccountStatusReader accounts)
{
    public const string CookieName = "__Secure-neon-auth.session_token";
    private const int MaxResponseBytes = 64 * 1024;

    public async Task<SessionResult> VerifyAsync(string? cookieValue, CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(cookieValue) || cookieValue.Length > 4096 ||
            cookieValue.Any(character => character <= ' ' || character >= 127 || character is ';' or ','))
            return new(SessionStatus.Unauthenticated);

        var baseUrl = configuration["NEON_AUTH_BASE_URL"];
        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out var authUrl) || authUrl.Scheme != Uri.UriSchemeHttps ||
            !string.IsNullOrEmpty(authUrl.UserInfo) || !string.IsNullOrEmpty(authUrl.Query) || !string.IsNullOrEmpty(authUrl.Fragment))
            return new(SessionStatus.Unavailable);
        var sessionUrl = new Uri(authUrl.AbsoluteUri.TrimEnd('/') + "/get-session?disableCookieCache=true");

        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(5));
            var token = timeout.Token;
            using var request = new HttpRequestMessage(HttpMethod.Get, sessionUrl);
            request.Headers.TryAddWithoutValidation("Cookie", $"{CookieName}={cookieValue}");
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
            if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
                return new(SessionStatus.Unauthenticated);
            if (!response.IsSuccessStatusCode || response.Content.Headers.ContentLength > MaxResponseBytes)
                return new(SessionStatus.Unavailable);

            await using var stream = await response.Content.ReadAsStreamAsync(token);
            using var buffer = new MemoryStream();
            var chunk = new byte[4096];
            int count;
            while ((count = await stream.ReadAsync(chunk, token)) > 0)
            {
                if (buffer.Length + count > MaxResponseBytes) return new(SessionStatus.Unavailable);
                buffer.Write(chunk, 0, count);
            }
            buffer.Position = 0;
            using var document = await JsonDocument.ParseAsync(buffer, cancellationToken: token);
            var root = document.RootElement;
            if (root.ValueKind == JsonValueKind.Null) return new(SessionStatus.Unauthenticated);
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("user", out var user) || user.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("session", out var session) || session.ValueKind != JsonValueKind.Object ||
                !ReadGuid(user, "id", out var userId) || !ReadGuid(session, "userId", out var sessionUserId) || userId != sessionUserId ||
                !session.TryGetProperty("expiresAt", out var expires) || expires.ValueKind != JsonValueKind.String ||
                !DateTimeOffset.TryParse(expires.GetString(), out var expiration) || expiration <= DateTimeOffset.UtcNow ||
                (session.TryGetProperty("impersonatedBy", out var impersonatedBy) && impersonatedBy.ValueKind != JsonValueKind.Null))
                return new(SessionStatus.Unauthenticated);

            return await accounts.IsActiveAsync(userId, token)
                ? new(SessionStatus.Authenticated, userId)
                : new(SessionStatus.Unauthenticated);
        }
        catch (Exception exception) when (exception is HttpRequestException or IOException or JsonException or NpgsqlException or ArgumentException or InvalidOperationException or TimeoutException ||
            exception is OperationCanceledException && !cancellationToken.IsCancellationRequested)
        {
            return new(SessionStatus.Unavailable);
        }
    }

    private static bool ReadGuid(JsonElement parent, string name, out Guid value)
    {
        value = default;
        return parent.TryGetProperty(name, out var element) && element.ValueKind == JsonValueKind.String &&
            Guid.TryParse(element.GetString(), out value) && value != Guid.Empty;
    }
}
