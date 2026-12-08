using System.Text;
using System.Text.Json;

namespace Meridian.Api.Domain;

public sealed record TabularData(IReadOnlyList<string> Headers, IReadOnlyList<IReadOnlyDictionary<string, string>> Rows);

public static class TabularInput
{
    public const int MaxPayloadBytes = 2 * 1024 * 1024;
    public const int MaxRows = 10_000;
    public const int MaxColumns = 100;
    public const int MaxCellLength = 16_384;

    public static TabularData Parse(string payload)
    {
        ArgumentNullException.ThrowIfNull(payload);
        if (Encoding.UTF8.GetByteCount(payload) > MaxPayloadBytes)
            throw new FormatException("Import payload is too large.");

        var trimmed = payload.Trim().TrimStart('\uFEFF');
        if (trimmed.Length == 0) return new TabularData([], []);
        return trimmed[0] is '[' or '{' ? ParseJson(trimmed) : ParseCsv(trimmed);
    }

    private static TabularData ParseJson(string payload)
    {
        try
        {
            using var document = JsonDocument.Parse(payload, new JsonDocumentOptions { MaxDepth = 8 });
            var root = document.RootElement;
            if (root.ValueKind is not (JsonValueKind.Array or JsonValueKind.Object))
                throw new FormatException("JSON import must contain an object or an array of objects.");
            if (root.ValueKind == JsonValueKind.Array && root.GetArrayLength() > MaxRows)
                throw new FormatException("Import has too many rows.");

            var headers = new List<string>();
            var headerSet = new HashSet<string>(StringComparer.Ordinal);
            var rows = new List<IReadOnlyDictionary<string, string>>();
            var elements = root.ValueKind == JsonValueKind.Array ? root.EnumerateArray().ToArray() : [root];
            foreach (var element in elements)
            {
                if (element.ValueKind != JsonValueKind.Object)
                    throw new FormatException("Every JSON row must be an object.");
                var row = new Dictionary<string, string>(StringComparer.Ordinal);
                foreach (var property in element.EnumerateObject())
                {
                    ValidateHeader(property.Name);
                    var value = property.Value.ValueKind switch
                    {
                        JsonValueKind.String => property.Value.GetString()!,
                        JsonValueKind.Number => property.Value.GetRawText(),
                        JsonValueKind.True => "true",
                        JsonValueKind.False => "false",
                        JsonValueKind.Null => "",
                        _ => throw new FormatException("JSON cells must contain scalar values.")
                    };
                    ValidateCell(value);
                    if (!row.TryAdd(property.Name, value)) throw new FormatException("Duplicate JSON column name.");
                    if (headerSet.Add(property.Name))
                    {
                        headers.Add(property.Name);
                        if (headers.Count > MaxColumns) throw new FormatException("Import has too many columns.");
                    }
                }
                rows.Add(row);
            }
            return new TabularData(headers, rows.Select(row => (IReadOnlyDictionary<string, string>)
                headers.ToDictionary(header => header, header => row.TryGetValue(header, out var value) ? value : "", StringComparer.Ordinal)).ToArray());
        }
        catch (JsonException exception)
        {
            throw new FormatException("Invalid JSON import.", exception);
        }
    }

    private static TabularData ParseCsv(string payload)
    {
        var records = new List<List<string>>();
        var record = new List<string>();
        var cell = new StringBuilder();
        var quoted = false;
        var closedQuote = false;

        void EndCell()
        {
            var value = cell.ToString();
            ValidateCell(value);
            record.Add(closedQuote ? value : value.Trim());
            if (record.Count > MaxColumns) throw new FormatException("Import has too many columns.");
            cell.Clear();
            closedQuote = false;
        }
        void EndRecord()
        {
            EndCell();
            records.Add(record);
            if (records.Count > MaxRows + 1) throw new FormatException("Import has too many rows.");
            record = [];
        }

        for (var index = 0; index < payload.Length; index++)
        {
            var character = payload[index];
            if (quoted)
            {
                if (character == '"')
                {
                    if (index + 1 < payload.Length && payload[index + 1] == '"') { cell.Append('"'); index++; }
                    else { quoted = false; closedQuote = true; }
                }
                else cell.Append(character);
            }
            else if (character == ',') EndCell();
            else if (character is '\r' or '\n')
            {
                EndRecord();
                if (character == '\r' && index + 1 < payload.Length && payload[index + 1] == '\n') index++;
            }
            else if (character == '"')
            {
                if (cell.Length != 0 || closedQuote) throw new FormatException("Invalid quote in CSV field.");
                quoted = true;
            }
            else
            {
                if (closedQuote) throw new FormatException("Unexpected characters after quoted CSV field.");
                cell.Append(character);
            }
            if (cell.Length > MaxCellLength) throw new FormatException("Import cell is too long.");
        }
        if (quoted) throw new FormatException("Unclosed quoted CSV field.");
        EndRecord();
        var headers = records[0];
        var names = new HashSet<string>(StringComparer.Ordinal);
        foreach (var header in headers)
        {
            ValidateHeader(header);
            if (!names.Add(header)) throw new FormatException("Duplicate CSV column name.");
        }
        var rows = new List<IReadOnlyDictionary<string, string>>();
        foreach (var values in records.Skip(1))
        {
            if (values.Count != headers.Count) throw new FormatException("CSV row has the wrong number of columns.");
            rows.Add(headers.Select((header, index) => (header, value: values[index]))
                .ToDictionary(pair => pair.header, pair => pair.value, StringComparer.Ordinal));
        }
        return new TabularData(headers, rows);
    }

    private static void ValidateHeader(string header)
    {
        if (string.IsNullOrWhiteSpace(header) || header.Length > 256 || header.Any(char.IsControl))
            throw new FormatException("Invalid import column name.");
    }

    private static void ValidateCell(string cell)
    {
        if (cell.Length > MaxCellLength) throw new FormatException("Import cell is too long.");
    }
}
