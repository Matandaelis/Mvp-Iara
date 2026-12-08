using Npgsql;

namespace Meridian.Api;

public static class DatabaseConnection
{
    public static string BuildConnectionString(string databaseUrl)
    {
        if (!Uri.TryCreate(databaseUrl, UriKind.Absolute, out var uri) ||
            (uri.Scheme != "postgres" && uri.Scheme != "postgresql") ||
            string.IsNullOrWhiteSpace(uri.Host) || string.IsNullOrWhiteSpace(uri.UserInfo))
            throw new ArgumentException("DATABASE_URL must be a valid PostgreSQL URL.");

        var credentials = uri.UserInfo.Split(':', 2);
        var database = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/'));
        if (credentials.Length != 2 || string.IsNullOrWhiteSpace(credentials[0]) || string.IsNullOrWhiteSpace(database))
            throw new ArgumentException("DATABASE_URL must specify a user, password, and database.");

        var parameters = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var part in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var pair = part.Split('=', 2);
            var key = Uri.UnescapeDataString(pair[0]);
            if (pair.Length != 2 || !parameters.TryAdd(key, Uri.UnescapeDataString(pair[1])))
                throw new ArgumentException("DATABASE_URL contains an invalid or duplicate option.");
        }

        foreach (var option in parameters.Keys)
            if (!option.Equals("sslmode", StringComparison.OrdinalIgnoreCase) &&
                !option.Equals("channel_binding", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("DATABASE_URL contains an unsupported option.");

        if (parameters.TryGetValue("sslmode", out var sslMode) &&
            sslMode is not ("require" or "verify-ca" or "verify-full"))
            throw new ArgumentException("DATABASE_URL must require TLS.");

        var channelBinding = parameters.GetValueOrDefault("channel_binding", "prefer");
        if (channelBinding is not ("require" or "prefer"))
            throw new ArgumentException("DATABASE_URL has an unsupported channel binding setting.");

        var connection = new NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = uri.IsDefaultPort || uri.Port == -1 ? 5432 : uri.Port,
            Database = database,
            Username = Uri.UnescapeDataString(credentials[0]),
            Password = Uri.UnescapeDataString(credentials[1]),
            SslMode = SslMode.VerifyFull,
            ChannelBinding = channelBinding == "require" ? ChannelBinding.Require : ChannelBinding.Prefer,
            Timeout = 5,
            CommandTimeout = 5,
        };
        return connection.ConnectionString;
    }
}
