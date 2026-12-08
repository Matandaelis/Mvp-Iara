using System.Globalization;

namespace Meridian.Api.Domain;

public sealed record DatapointIndicator(int Id, string Code, int Measure);
public sealed record DatapointPeriod(int Id, int IndicatorId, DateOnly Start, DateOnly End);
public sealed record DatapointValue(int IndicatorId, int PeriodId, string Kind, int DisaggregationSetId, int? LocationId, decimal? NumericValue, string? TextValue);
public sealed record DisaggregationSet(int Id, IReadOnlyCollection<int> OptionIds);
public sealed record IndicatorValueRule(int IndicatorId, string Rule, string Severity, decimal? Minimum, decimal? Maximum);

public static class DatapointValidation
{
    public static IReadOnlyList<ValidationError> Validate(
        DatapointValue input,
        DatapointIndicator? indicator,
        DatapointPeriod? period,
        IReadOnlyCollection<DisaggregationSet> disaggregationSets,
        IEnumerable<IndicatorValueRule> validationRules,
        IEnumerable<DatapointValue> existingValues)
    {
        var errors = new List<ValidationError>();
        if (indicator is null || indicator.Id != input.IndicatorId || period is null || period.Id != input.PeriodId)
            return [new("FK_MISSING", "indicator_id", "Indicator or reporting period not found.")];

        if (period.IndicatorId != indicator.Id)
            errors.Add(new("PERIOD_INDICATOR_MISMATCH", "period_id", "The reporting period must belong to the selected indicator."));
        if (input.Kind is not ("baseline" or "target" or "actual"))
            errors.Add(new("INVALID_DATAPOINT_KIND", "kind", "Datapoint kind must be baseline, target or actual."));
        var sets = disaggregationSets.ToDictionary(set => set.Id);
        if (!sets.TryGetValue(input.DisaggregationSetId, out var selectedSet))
            errors.Add(new("DISAGG_SET_NOT_FOUND", "disagg_set_id", "The selected disaggregation set does not exist."));

        if (indicator.Measure == 5)
        {
            if (string.IsNullOrWhiteSpace(input.TextValue))
                errors.Add(new("QUALITATIVE_TEXT_REQUIRED", "value_text", "Qualitative indicators (measure=5) require narrative value_text."));
        }
        else
        {
            if (input.NumericValue is null or < 0)
                errors.Add(new("NUMERIC_NON_NEGATIVE", "value_num", $"Quantitative indicator {indicator.Code} requires non-negative value_num."));
            if (indicator.Measure == 2 && input.NumericValue is < 0 or > 100)
                errors.Add(new("PCT_OUT_OF_RANGE", "value_num", $"Percentage indicator {indicator.Code} (measure=2) must be between 0 and 100 (received {Format(input.NumericValue!.Value)})."));
            if (input.NumericValue is decimal number)
                foreach (var rule in validationRules.Where(rule => rule.IndicatorId == indicator.Id && rule.Severity == "error"))
                    if ((rule.Minimum.HasValue && number < rule.Minimum) || (rule.Maximum.HasValue && number > rule.Maximum))
                        errors.Add(new("VALIDATION_RULE_BREACH", "value_num", $"Indicator validation rule failed: {rule.Rule}."));
        }

        if (input.Kind == "baseline" &&
            (period.Start.Month != 1 || period.Start.Day != 1 || period.End.Year != period.Start.Year || period.End.Month != 12 || period.End.Day != 31))
            errors.Add(new("BASELINE_CALENDAR_YEAR", "period_id", "Baseline datapoints require a full calendar-year period (Jan 1 – Dec 31)."));

        if (indicator.Measure == 1 && input.NumericValue is decimal numericValue && selectedSet is not null)
        {
            var siblings = existingValues.Where(value => value.IndicatorId == input.IndicatorId && value.PeriodId == input.PeriodId &&
                value.Kind == input.Kind && value.LocationId == input.LocationId).ToList();
            bool IsSexDisaggregated(DatapointValue value) => sets.TryGetValue(value.DisaggregationSetId, out var set) &&
                (set.OptionIds.Contains(1) || set.OptionIds.Contains(2));
            if (input.DisaggregationSetId == 1)
            {
                var sum = siblings.Where(IsSexDisaggregated).Sum(value => value.NumericValue ?? 0);
                if (sum > 0 && Math.Abs(numericValue - sum) > 0.01m)
                    errors.Add(new("DISAGG_TOTAL_MISMATCH", "value_num", $"Disaggregation consistency failed: reported Total ({Format(numericValue)}) does not equal existing sex-disaggregated sum ({Format(sum)})."));
            }
            else if (selectedSet.OptionIds.Contains(1) || selectedSet.OptionIds.Contains(2))
            {
                var total = siblings.FirstOrDefault(value => value.DisaggregationSetId == 1)?.NumericValue;
                var sum = siblings.Where(value => value.DisaggregationSetId != input.DisaggregationSetId && IsSexDisaggregated(value))
                    .Sum(value => value.NumericValue ?? 0) + numericValue;
                if (total.HasValue && sum > total.Value)
                    errors.Add(new("DISAGG_EXCEEDS_TOTAL", "value_num", $"Disaggregated sum ({Format(sum)}) exceeds recorded unsegmented Total ({Format(total.Value)}) for this period and location."));
            }
        }
        return errors;
    }

    private static string Format(decimal value) => value.ToString(CultureInfo.InvariantCulture);
}
