namespace Meridian.Api.Domain;

public sealed record DimensionOption(int Id, int CategoryId, string Code);
public sealed record IndicatorDimension(int CategoryId, string Name, bool Required);
public sealed record NormalizedDimensions(IReadOnlyList<int> OptionIds, IReadOnlyList<ValidationError> Errors)
{
    public string CanonicalKey => string.Join(",", OptionIds);
}

public static class DimensionNormalization
{
    private static readonly IReadOnlyDictionary<string, IReadOnlyDictionary<string, string>> Synonyms =
        new Dictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.Ordinal)
        {
            ["sex"] = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["f"] = "female", ["female"] = "female", ["woman"] = "female", ["women"] = "female", ["mujer"] = "female",
                ["m"] = "male", ["male"] = "male", ["man"] = "male", ["men"] = "male", ["hombre"] = "male"
            },
            ["age"] = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["15-24"] = "y15t24", ["15-24 yrs"] = "y15t24", ["y15t24"] = "y15t24", ["youth"] = "y15t24",
                ["25-49"] = "y25t49", ["25-49 yrs"] = "y25t49", ["y25t49"] = "y25t49", ["adult"] = "y25t49"
            },
            ["disability"] = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["pwd"] = "with_disability", ["yes"] = "with_disability", ["with_disability"] = "with_disability", ["with disability"] = "with_disability",
                ["no"] = "without_disability", ["none"] = "without_disability", ["without_disability"] = "without_disability", ["without disability"] = "without_disability"
            }
        };

    public static NormalizedDimensions Normalize(
        IReadOnlyDictionary<string, string> rawValues,
        IReadOnlyCollection<IndicatorDimension> declaredDimensions,
        IReadOnlyCollection<DimensionOption> options)
    {
        var errors = new List<ValidationError>();
        var selected = new SortedSet<int>();
        var declared = declaredDimensions.ToDictionary(dimension => dimension.Name, StringComparer.Ordinal);
        foreach (var (name, rawValue) in rawValues)
        {
            if (string.IsNullOrWhiteSpace(rawValue)) continue;
            if (!declared.TryGetValue(name, out var dimension))
            {
                errors.Add(new("DIMENSION_UNDECLARED", name, "Dimension is not declared for this indicator."));
                continue;
            }
            if (!Synonyms.TryGetValue(name, out var synonyms) || !synonyms.TryGetValue(rawValue.Trim(), out var code))
            {
                errors.Add(new("DIMENSION_UNKNOWN_VALUE", name, "Dimension value is not recognized."));
                continue;
            }
            var matchingOptions = options.Where(option => option.CategoryId == dimension.CategoryId && option.Code == code).ToArray();
            if (matchingOptions.Length != 1)
            {
                errors.Add(new("DIMENSION_OPTION_UNAVAILABLE", name, "The canonical dimension option is missing or ambiguous."));
                continue;
            }
            selected.Add(matchingOptions[0].Id);
        }
        foreach (var dimension in declaredDimensions.Where(dimension => dimension.Required))
            if (!rawValues.TryGetValue(dimension.Name, out var raw) || string.IsNullOrWhiteSpace(raw))
                errors.Add(new("DIMENSION_REQUIRED", dimension.Name, "Required disaggregation dimension is missing."));
        return new NormalizedDimensions(selected.ToArray(), errors);
    }
}
