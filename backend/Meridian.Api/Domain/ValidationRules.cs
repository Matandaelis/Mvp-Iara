using System.Globalization;

namespace Meridian.Api.Domain;

public sealed record ValidationError(string Code, string Field, string Message);
public sealed record SectorAllocation(string Code, decimal Percentage);
public sealed record ReportingPeriod(int IndicatorId, string Label, DateOnly Start, DateOnly End);
public sealed record ResultNode(int Id, int ProjectId, int? ParentResultId);

public static class ValidationRules
{
    public static IReadOnlyList<ValidationError> ValidateSectors(IReadOnlyList<SectorAllocation> sectors)
    {
        var errors = new List<ValidationError>();
        if (sectors.Count == 0)
        {
            errors.Add(new("DAC_EMPTY", "sectors", "At least one OECD-DAC sector allocation is required."));
            return errors;
        }

        var seen = new HashSet<string>(StringComparer.Ordinal);
        decimal total = 0;
        foreach (var sector in sectors)
        {
            if (string.IsNullOrWhiteSpace(sector.Code))
                errors.Add(new("DAC_CODE_MISSING", "sectors", "Every DAC sector row must specify a valid 5-digit DAC code."));
            if (!seen.Add(sector.Code))
                errors.Add(new("DAC_DUPLICATE", "sectors", $"Duplicate DAC sector code \"{sector.Code}\" is not permitted on the same activity."));
            if (sector.Percentage <= 0 || sector.Percentage > 100)
                errors.Add(new("DAC_PCT_RANGE", "sectors", $"DAC sector {sector.Code} percentage ({Format(sector.Percentage)}%) must be strictly > 0 and <= 100."));
            total += sector.Percentage;
        }

        var rounded = decimal.Round(total, 2, MidpointRounding.AwayFromZero);
        if (Math.Abs(rounded - 100) > 0.01m)
        {
            var delta = decimal.Round(100 - rounded, 2, MidpointRounding.AwayFromZero);
            errors.Add(new("DAC_SUM_NOT_100", "sectors", $"IATI DAC sector percentages must sum to exactly 100% (current sum: {Format(rounded)}%, delta: {(delta > 0 ? "+" : "")}{Format(delta)}%)."));
        }
        return errors;
    }

    public static IReadOnlyList<ValidationError> ValidateActivitySchedule(
        DateOnly plannedStart, DateOnly plannedEnd, DateOnly? actualStart, DateOnly? actualEnd,
        IEnumerable<ReportingPeriod> projectPeriods)
    {
        var errors = new List<ValidationError>();
        if (plannedEnd < plannedStart)
            errors.Add(new("ACTIVITY_DATE_ORDER", "planned_end", $"Planned end date ({Iso(plannedEnd)}) cannot precede planned start date ({Iso(plannedStart)})."));
        if (actualStart.HasValue && actualEnd.HasValue && actualEnd < actualStart)
            errors.Add(new("ACTUAL_DATE_ORDER", "actual_end", $"Actual end date ({Iso(actualEnd.Value)}) cannot precede actual start date ({Iso(actualStart.Value)})."));
        foreach (var period in projectPeriods)
            if (period.Start < plannedStart || period.End > plannedEnd)
                errors.Add(new("PERIOD_OUTSIDE_ACTIVITY", "planned_end", $"Reporting period \"{period.Label}\" ({Iso(period.Start)}..{Iso(period.End)}) falls outside activity window {Iso(plannedStart)}..{Iso(plannedEnd)}."));
        return errors;
    }

    public static IReadOnlyList<ValidationError> ValidateParent(int projectId, int? resultId, int? parentId, IReadOnlyCollection<ResultNode> results)
    {
        if (parentId is null) return [];
        var byId = results.ToDictionary(result => result.Id);
        if (!byId.TryGetValue(parentId.Value, out var parent))
            return [new("PARENT_NOT_FOUND", "parent_result_id", "Selected parent result does not exist.")];
        if (parent.ProjectId != projectId)
            return [new("PARENT_CROSS_PROJECT", "parent_result_id", "Parent result must belong to the same IATI activity.")];
        if (resultId is null) return [];

        var visited = new HashSet<int> { resultId.Value };
        int? cursor = parentId;
        while (cursor is not null)
        {
            if (!visited.Add(cursor.Value))
                return [new("RESULT_CYCLE", "parent_result_id", "result_no_cycle() constraint triggered: cyclic parent_result_id hierarchy is forbidden.")];
            cursor = byId.TryGetValue(cursor.Value, out var node) ? node.ParentResultId : null;
        }
        return [];
    }

    public static IReadOnlyList<ValidationError> ValidatePeriod(
        int indicatorId, DateOnly start, DateOnly end, string? projectCode,
        DateOnly? projectStart, DateOnly? projectEnd, IEnumerable<ReportingPeriod> existingPeriods)
    {
        var errors = new List<ValidationError>();
        if (end < start)
            errors.Add(new("PERIOD_DATE_ORDER", "end_date", $"Period end_date ({Iso(end)}) must be on or after start_date ({Iso(start)})."));
        if (projectStart.HasValue && projectEnd.HasValue && (start < projectStart || end > projectEnd))
            errors.Add(new("PERIOD_OUTSIDE_ACTIVITY", "start_date", $"Period ({Iso(start)}..{Iso(end)}) must sit within activity {projectCode} window ({Iso(projectStart.Value)}..{Iso(projectEnd.Value)})."));
        var overlap = existingPeriods.FirstOrDefault(period => period.IndicatorId == indicatorId && start <= period.End && end >= period.Start);
        if (overlap is not null)
            errors.Add(new("PERIOD_GIST_OVERLAP", "start_date", $"GiST non-overlap constraint violated: overlaps existing period \"{overlap.Label}\" ({Iso(overlap.Start)}..{Iso(overlap.End)})."));
        return errors;
    }

    public static IReadOnlyList<ValidationError> ValidateDqaTransition(
        string role, string targetStatus, bool hasExistingEvidence, bool hasNewVerifiedEvidence)
    {
        if (role is not ("admin" or "project_manager"))
            return [new("DQA_FORBIDDEN_ROLE", "role", $"Only Admin or Project Manager can transition DQA status (active role: {role}).")];
        if (targetStatus is not ("draft" or "submitted" or "verified" or "approved" or "rejected"))
            return [new("DQA_INVALID_STATUS", "status", "Invalid DQA status.")];
        if (targetStatus == "approved" && !hasExistingEvidence && !hasNewVerifiedEvidence)
            return [new("DQA_EVIDENCE_REQUIRED", "evidence_document_ids", "DQA approval requires at least one verified evidence document link attached to this datapoint.")];
        return [];
    }

    private static string Iso(DateOnly date) => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    private static string Format(decimal value) => value.ToString("0.##", CultureInfo.InvariantCulture);
}
