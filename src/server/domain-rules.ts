import {CanonicalStore} from './seed-data';
import {fxConvert} from './rbac-engine';
import {AbcCostCategory, Datapoint, DqaStatus, Project, ProjectSector, UserRole} from './types';

export interface DomainValidationError {
  code: string;
  field: string;
  message: string;
}

export function validateActivitySchedule(
  store: CanonicalStore,
  projectId: number,
  plannedStart: string,
  plannedEnd: string,
  actualStart: string | null,
  actualEnd: string | null,
): DomainValidationError[] {
  const errors: DomainValidationError[] = [];

  if (!plannedStart || !plannedEnd) {
    errors.push({
      code: 'DATE_REQUIRED',
      field: 'planned_start',
      message: 'Both planned_start and planned_end are required.',
    });
    return errors;
  }

  if (plannedEnd < plannedStart) {
    errors.push({
      code: 'ACTIVITY_DATE_ORDER',
      field: 'planned_end',
      message: `Planned end date (${plannedEnd}) cannot precede planned start date (${plannedStart}).`,
    });
  }

  if (actualStart && actualEnd && actualEnd < actualStart) {
    errors.push({
      code: 'ACTUAL_DATE_ORDER',
      field: 'actual_end',
      message: `Actual end date (${actualEnd}) cannot precede actual start date (${actualStart}).`,
    });
  }

  // Cross-module guardrail: reporting periods on this project's indicators must remain inside activity window
  const projResultIds = new Set(store.results.filter((r) => r.project_id === projectId).map((r) => r.id));
  const projIndicatorIds = new Set(store.indicators.filter((i) => projResultIds.has(i.result_id)).map((i) => i.id));
  for (const period of store.periods) {
    if (!projIndicatorIds.has(period.indicator_id)) continue;
    if (period.start_date < plannedStart || period.end_date > plannedEnd) {
      errors.push({
        code: 'PERIOD_OUTSIDE_ACTIVITY',
        field: 'planned_end',
        message: `Reporting period "${period.label}" (${period.start_date}..${period.end_date}) falls outside activity window ${plannedStart}..${plannedEnd}.`,
      });
    }
  }

  return errors;
}

export function validateDacSectorsSum100(sectors: Pick<ProjectSector, 'code' | 'name' | 'pct'>[]): DomainValidationError[] {
  const errors: DomainValidationError[] = [];
  if (sectors.length === 0) {
    errors.push({
      code: 'DAC_EMPTY',
      field: 'sectors',
      message: 'At least one OECD-DAC sector allocation is required.',
    });
    return errors;
  }

  const seen = new Set<string>();
  let total = 0;
  for (const s of sectors) {
    if (!s.code || s.code.trim().length === 0) {
      errors.push({
        code: 'DAC_CODE_MISSING',
        field: 'sectors',
        message: 'Every DAC sector row must specify a valid 5-digit DAC code.',
      });
    }
    if (seen.has(s.code)) {
      errors.push({
        code: 'DAC_DUPLICATE',
        field: 'sectors',
        message: `Duplicate DAC sector code "${s.code}" is not permitted on the same activity.`,
      });
    }
    seen.add(s.code);

    if (Number.isNaN(s.pct) || s.pct <= 0 || s.pct > 100) {
      errors.push({
        code: 'DAC_PCT_RANGE',
        field: 'sectors',
        message: `DAC sector ${s.code} percentage (${s.pct}%) must be strictly > 0 and <= 100.`,
      });
    }
    total += Number(s.pct) || 0;
  }

  const rounded = Number(total.toFixed(2));
  if (Math.abs(rounded - 100) > 0.01) {
    const delta = Number((100 - rounded).toFixed(2));
    errors.push({
      code: 'DAC_SUM_NOT_100',
      field: 'sectors',
      message: `IATI DAC sector percentages must sum to exactly 100% (current sum: ${rounded}%, delta: ${delta > 0 ? '+' : ''}${delta}%).`,
    });
  }

  return errors;
}

export function validateResultParentAcyclic(
  store: CanonicalStore,
  projectId: number,
  resultId: number | null,
  parentResultId: number | null,
): DomainValidationError[] {
  if (parentResultId === null) return [];
  const parent = store.results.find((r) => r.id === parentResultId);
  if (!parent) {
    return [{code: 'PARENT_NOT_FOUND', field: 'parent_result_id', message: 'Selected parent result does not exist.'}];
  }
  if (parent.project_id !== projectId) {
    return [
      {
        code: 'PARENT_CROSS_PROJECT',
        field: 'parent_result_id',
        message: 'Parent result must belong to the same IATI activity.',
      },
    ];
  }
  if (resultId !== null) {
    let cursor: number | null = parentResultId;
    const visited = new Set<number>([resultId]);
    while (cursor !== null) {
      if (visited.has(cursor)) {
        return [
          {
            code: 'RESULT_CYCLE',
            field: 'parent_result_id',
            message: 'result_no_cycle() constraint triggered: cyclic parent_result_id hierarchy is forbidden.',
          },
        ];
      }
      visited.add(cursor);
      cursor = store.results.find((r) => r.id === cursor)?.parent_result_id ?? null;
    }
  }
  return [];
}

export function validatePeriodBounds(
  store: CanonicalStore,
  indicatorId: number,
  startDate: string,
  endDate: string,
): DomainValidationError[] {
  const errors: DomainValidationError[] = [];
  if (!startDate || !endDate) {
    errors.push({code: 'PERIOD_DATES_REQUIRED', field: 'start_date', message: 'Period start_date and end_date are required.'});
    return errors;
  }
  if (endDate < startDate) {
    errors.push({
      code: 'PERIOD_DATE_ORDER',
      field: 'end_date',
      message: `Period end_date (${endDate}) must be on or after start_date (${startDate}).`,
    });
  }

  const indicator = store.indicators.find((i) => i.id === indicatorId);
  const result = indicator ? store.results.find((r) => r.id === indicator.result_id) : null;
  const project = result ? store.projects.find((p) => p.id === result.project_id) : null;
  if (project) {
    if (startDate < project.planned_start || endDate > project.planned_end) {
      errors.push({
        code: 'PERIOD_OUTSIDE_ACTIVITY',
        field: 'start_date',
        message: `Period (${startDate}..${endDate}) must sit within activity ${project.code} window (${project.planned_start}..${project.planned_end}).`,
      });
    }
  }

  const existing = store.periods.filter((p) => p.indicator_id === indicatorId);
  const overlap = existing.find((ep) => startDate <= ep.end_date && endDate >= ep.start_date);
  if (overlap) {
    errors.push({
      code: 'PERIOD_GIST_OVERLAP',
      field: 'start_date',
      message: `GiST non-overlap constraint violated: overlaps existing period "${overlap.label}" (${overlap.start_date}..${overlap.end_date}).`,
    });
  }

  return errors;
}

export function validateDatapointRules(
  store: CanonicalStore,
  input: {
    indicator_id: number;
    period_id: number;
    kind: 'baseline' | 'target' | 'actual';
    disagg_set_id: number;
    location_id: number | null;
    value_num: number | null;
    value_text: string | null;
  },
): DomainValidationError[] {
  const errors: DomainValidationError[] = [];
  const ind = store.indicators.find((i) => i.id === input.indicator_id);
  const period = store.periods.find((p) => p.id === input.period_id);
  if (!ind || !period) {
    errors.push({code: 'FK_MISSING', field: 'indicator_id', message: 'Indicator or reporting period not found.'});
    return errors;
  }

  if (ind.measure === 5) {
    if (!input.value_text || input.value_text.trim().length === 0) {
      errors.push({
        code: 'QUALITATIVE_TEXT_REQUIRED',
        field: 'value_text',
        message: 'Qualitative indicators (measure=5) require narrative value_text.',
      });
    }
  } else {
    if (input.value_num === null || Number.isNaN(input.value_num) || input.value_num < 0) {
      errors.push({
        code: 'NUMERIC_NON_NEGATIVE',
        field: 'value_num',
        message: `Quantitative indicator ${ind.code} requires non-negative value_num.`,
      });
    }
    if (ind.measure === 2 && input.value_num !== null && (input.value_num < 0 || input.value_num > 100)) {
      errors.push({
        code: 'PCT_OUT_OF_RANGE',
        field: 'value_num',
        message: `Percentage indicator ${ind.code} (measure=2) must be between 0 and 100 (received ${input.value_num}).`,
      });
    }
    for (const rule of store.indicatorValidationRules.filter((r) => r.indicator_id === ind.id && r.severity === 'error')) {
      if (
        input.value_num !== null &&
        ((rule.min_value !== null && input.value_num < rule.min_value) ||
          (rule.max_value !== null && input.value_num > rule.max_value))
      ) {
        errors.push({
          code: 'VALIDATION_RULE_BREACH',
          field: 'value_num',
          message: `Indicator validation rule failed: ${rule.rule}.`,
        });
      }
    }
  }

  if (input.kind === 'baseline') {
    const yr = period.start_date.slice(0, 4);
    if (period.start_date !== `${yr}-01-01` || period.end_date !== `${yr}-12-31`) {
      errors.push({
        code: 'BASELINE_CALENDAR_YEAR',
        field: 'period_id',
        message: 'Baseline datapoints require a full calendar-year period (Jan 1 – Dec 31).',
      });
    }
  }

  // Disagg sum == total consistency check across same indicator + period + kind + location
  if (ind.measure === 1 && input.value_num !== null) {
    const siblings = store.datapoints.filter(
      (d) =>
        d.indicator_id === input.indicator_id &&
        d.period_id === input.period_id &&
        d.kind === input.kind &&
        d.location_id === input.location_id,
    );
    const totalDp = siblings.find((s) => s.disagg_set_id === 1);
    const disaggMap = new Map(store.disaggSets.map((ds) => [ds.id, ds]));
    const newSet = disaggMap.get(input.disagg_set_id);

    if (input.disagg_set_id === 1) {
      const sexSum = siblings
        .filter((s) => {
          const opts = disaggMap.get(s.disagg_set_id)?.option_ids ?? [];
          return opts.includes(1) || opts.includes(2);
        })
        .reduce((acc, s) => acc + (s.value_num ?? 0), 0);
      if (sexSum > 0 && Math.abs(input.value_num - sexSum) > 0.01) {
        errors.push({
          code: 'DISAGG_TOTAL_MISMATCH',
          field: 'value_num',
          message: `Disaggregation consistency failed: reported Total (${input.value_num}) does not equal existing sex-disaggregated sum (${sexSum}).`,
        });
      }
    } else if (totalDp && totalDp.value_num !== null && newSet && (newSet.option_ids.includes(1) || newSet.option_ids.includes(2))) {
      const existingSexSum = siblings
        .filter((s) => {
          if (s.disagg_set_id === input.disagg_set_id) return false;
          const opts = disaggMap.get(s.disagg_set_id)?.option_ids ?? [];
          return opts.includes(1) || opts.includes(2);
        })
        .reduce((acc, s) => acc + (s.value_num ?? 0), 0);
      const projectedSum = existingSexSum + input.value_num;
      if (projectedSum > totalDp.value_num) {
        errors.push({
          code: 'DISAGG_EXCEEDS_TOTAL',
          field: 'value_num',
          message: `Disaggregated sum (${projectedSum}) exceeds recorded unsegmented Total (${totalDp.value_num}) for this period and location.`,
        });
      }
    }
  }

  return errors;
}

export function validateDqaTransition(
  role: UserRole,
  dp: Datapoint,
  targetStatus: DqaStatus,
  evidenceDocumentId?: number | null,
): DomainValidationError[] {
  const errors: DomainValidationError[] = [];
  if (role !== 'admin' && role !== 'project_manager') {
    errors.push({
      code: 'DQA_FORBIDDEN_ROLE',
      field: 'role',
      message: `Only Admin or Project Manager can transition DQA status (active role: ${role}).`,
    });
    return errors;
  }

  if (targetStatus === 'approved') {
    const hasExisting = dp.evidence_document_ids.length > 0;
    const hasNew = typeof evidenceDocumentId === 'number' && evidenceDocumentId > 0;
    if (!hasExisting && !hasNew) {
      errors.push({
        code: 'DQA_EVIDENCE_REQUIRED',
        field: 'evidence_document_ids',
        message: 'DQA approval requires at least one verified evidence document link attached to this datapoint.',
      });
    }
  }

  return errors;
}

export function computeDynamic5EsVfm(
  store: CanonicalStore,
  projectIds: Set<number>,
  targetCurrency: string,
) {
  const resultMap = new Map(store.results.map((r) => [r.id, r]));
  const indicatorMap = new Map(store.indicators.map((i) => [i.id, i]));
  const projectMap = new Map(store.projects.map((p) => [p.id, p]));
  const disaggMap = new Map(store.disaggSets.map((d) => [d.id, d]));

  return store.vfmIndicators
    .filter((v) => projectIds.has(v.project_id))
    .map((v) => {
      const proj = projectMap.get(v.project_id);
      const denomInd = v.denominator_indicator_id ? indicatorMap.get(v.denominator_indicator_id) : null;

      // Total FX-normalized spent (type=4) on this project
      const spentFx = store.transactions
        .filter((t) => t.project_id === v.project_id && t.type === 4)
        .reduce((s, t) => s + fxConvert(store, t.value, t.currency, targetCurrency, t.value_date), 0);

      // Approved actuals on denominator indicator
      const approvedActuals = v.denominator_indicator_id
        ? store.datapoints.filter(
            (d) => d.indicator_id === v.denominator_indicator_id && d.kind === 'actual' && d.dqa_status === 'approved',
          )
        : [];
      const denomTotal = approvedActuals.reduce((s, d) => s + (d.value_num ?? 0), 0);

      let liveValue = fxConvert(store, v.unit_cost, v.currency, targetCurrency, v.period_end);
      if (v.dimension === 'economy' || v.dimension === 'efficiency' || v.dimension === 'cost_effectiveness') {
        if (denomTotal > 0 && spentFx > 0) {
          liveValue = Number((spentFx / denomTotal).toFixed(2));
        }
      } else if (v.dimension === 'equity' && denomTotal > 0) {
        const marginalizedTotal = approvedActuals
          .filter((d) => {
            const opts = disaggMap.get(d.disagg_set_id)?.option_ids ?? [];
            return opts.includes(1) || opts.includes(5);
          })
          .reduce((s, d) => s + (d.value_num ?? 0), 0);
        if (marginalizedTotal > 0) {
          liveValue = Number(((100 * marginalizedTotal) / denomTotal).toFixed(1));
        }
      } else if (v.dimension === 'effectiveness') {
        // Cash transfer alpha ratio or SLA attainment
        const budgetFx = store.budgets
          .filter((b) => b.project_id === v.project_id)
          .sort((a, b) => b.type - a.type)[0];
        const effBudget = budgetFx
          ? fxConvert(store, budgetFx.value, budgetFx.currency, targetCurrency, budgetFx.value_date)
          : 0;
        if (effBudget > 0 && spentFx > 0) {
          liveValue = Number(Math.min(1, spentFx / effBudget).toFixed(2));
        }
      }

      const linkedRes = denomInd ? resultMap.get(denomInd.result_id) : null;

      return {
        ...v,
        project_code: proj?.code ?? '',
        project_title: proj?.title ?? '',
        region: proj?.region ?? '',
        display_currency: v.dimension === 'equity' ? '%' : v.dimension === 'effectiveness' ? 'ratio' : targetCurrency,
        live_unit_cost: liveValue,
        spent_fx: Math.round(spentFx),
        denominator_code: denomInd?.code ?? null,
        denominator_title: denomInd?.title ?? null,
        denominator_total: Math.round(denomTotal),
        linked_result_code: linkedRes?.code ?? null,
      };
    });
}

export const ABC_CATEGORY_LABELS: Record<AbcCostCategory, string> = {
  human_resources: 'Human Resources & Enumerators',
  transport_logistics: 'Transport & Field Logistics',
  equipment_tech: 'Equipment & Telemetry Tech',
  training_workshops: 'Training & DQA Workshops',
  field_surveys: 'Surveys & Lab Assays',
  printing_comms: 'Printing & Community Comms',
  evaluation_qa: 'Evaluation & QA Consultants',
  overhead: 'Operations & Hotline Overhead',
};

export function computeAbcPlan(
  store: CanonicalStore,
  projects: Project[],
  targetCurrency: string,
) {
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const resultMap = new Map(store.results.map((r) => [r.id, r]));
  const lineMap = new Map(store.budgetLines.map((l) => [l.id, l]));
  const rateDate = '2026-06-01';

  // Compute effective budget per project in targetCurrency
  const effectiveBudgetByProj = new Map<number, number>();
  for (const p of projects) {
    const projectBudgets = store.budgets.filter((b) => b.project_id === p.id).sort((a, b) => b.type - a.type);
    const seen = new Map<string, (typeof projectBudgets)[number]>();
    for (const b of projectBudgets) {
      const k = `${b.period_start}:${b.period_end}`;
      if (!seen.has(k)) seen.set(k, b);
    }
    const total = Array.from(seen.values()).reduce(
      (s, b) => s + fxConvert(store, b.value, b.currency, targetCurrency, b.value_date),
      0,
    );
    effectiveBudgetByProj.set(p.id, Math.round(total));
  }

  const categoryTotals = new Map<AbcCostCategory, number>();
  for (const cat of Object.keys(ABC_CATEGORY_LABELS) as AbcCostCategory[]) {
    categoryTotals.set(cat, 0);
  }

  const scopedActivities = store.abcActivities.filter((a) => projectMap.has(a.project_id));

  const activities = scopedActivities.map((act) => {
    const proj = projectMap.get(act.project_id)!;
    const res = act.linked_result_id ? resultMap.get(act.linked_result_id) ?? null : null;
    const line = act.linked_budget_line_id ? lineMap.get(act.linked_budget_line_id) ?? null : null;

    const rawItems = store.abcCostDrivers.filter((d) => d.abc_activity_id === act.id);
    const items = rawItems.map((d) => {
      const lineTotalNative = Number((d.quantity * d.frequency * d.unit_cost).toFixed(2));
      const unitCostFx = Number(fxConvert(store, d.unit_cost, d.currency, targetCurrency, rateDate).toFixed(2));
      const lineTotalFx = Math.round(fxConvert(store, lineTotalNative, d.currency, targetCurrency, rateDate));
      categoryTotals.set(d.category, (categoryTotals.get(d.category) ?? 0) + lineTotalFx);
      return {
        ...d,
        category_label: ABC_CATEGORY_LABELS[d.category],
        line_total_native: lineTotalNative,
        unit_cost_fx: unitCostFx,
        line_total_fx: lineTotalFx,
      };
    });

    const totalNeededFx = items.reduce((s, i) => s + i.line_total_fx, 0);
    const securedFundingFx = Math.round(fxConvert(store, act.secured_funding, act.currency, targetCurrency, rateDate));
    const actualSpentFx = Math.round(fxConvert(store, act.actual_spent, act.currency, targetCurrency, rateDate));
    const resourceGapFx = totalNeededFx - securedFundingFx;
    const varianceFx = totalNeededFx - actualSpentFx;
    const adherencePct = totalNeededFx > 0 ? Number(((100 * actualSpentFx) / totalNeededFx).toFixed(1)) : 0;

    return {
      ...act,
      project_code: proj.code,
      project_title: proj.title,
      region: proj.region,
      linked_result_code: res?.code ?? null,
      linked_result_title: res?.title ?? null,
      linked_budget_line_ref: line?.ref ?? null,
      linked_budget_line_name: line?.name ?? null,
      display_currency: targetCurrency,
      items,
      total_needed_fx: totalNeededFx,
      secured_funding_fx: securedFundingFx,
      actual_spent_fx: actualSpentFx,
      resource_gap_fx: resourceGapFx,
      variance_fx: varianceFx,
      adherence_pct: adherencePct,
    };
  });

  const totalNeededFx = activities.reduce((s, a) => s + a.total_needed_fx, 0);
  const totalSecuredFx = activities.reduce((s, a) => s + a.secured_funding_fx, 0);
  const totalActualFx = activities.reduce((s, a) => s + a.actual_spent_fx, 0);
  const totalGapFx = totalNeededFx - totalSecuredFx;
  const portfolioBudgetFx = Array.from(effectiveBudgetByProj.values()).reduce((s, v) => s + v, 0);
  const meSharePct = portfolioBudgetFx > 0 ? Number(((100 * totalNeededFx) / portfolioBudgetFx).toFixed(2)) : 0;

  const categoryBreakdown = (Object.keys(ABC_CATEGORY_LABELS) as AbcCostCategory[])
    .map((category) => {
      const amountFx = Math.round(categoryTotals.get(category) ?? 0);
      return {
        category,
        label: ABC_CATEGORY_LABELS[category],
        amountFx,
        sharePct: totalNeededFx > 0 ? Number(((100 * amountFx) / totalNeededFx).toFixed(1)) : 0,
      };
    })
    .filter((c) => c.amountFx > 0)
    .sort((a, b) => b.amountFx - a.amountFx);

  const projectRollup = projects.map((p) => {
    const pActs = activities.filter((a) => a.project_id === p.id);
    const effBudget = effectiveBudgetByProj.get(p.id) ?? 0;
    const neededFx = pActs.reduce((s, a) => s + a.total_needed_fx, 0);
    const securedFx = pActs.reduce((s, a) => s + a.secured_funding_fx, 0);
    const actualFx = pActs.reduce((s, a) => s + a.actual_spent_fx, 0);
    return {
      project_id: p.id,
      code: p.code,
      title: p.title,
      region: p.region,
      activityCount: pActs.length,
      effectiveBudgetFx: effBudget,
      neededFx,
      securedFx,
      actualFx,
      gapFx: neededFx - securedFx,
      meSharePct: effBudget > 0 ? Number(((100 * neededFx) / effBudget).toFixed(2)) : 0,
    };
  });

  const unitCostRates = store.abcUnitCostRates.map((r) => ({
    ...r,
    category_label: ABC_CATEGORY_LABELS[r.category],
    unit_cost_fx: Number(fxConvert(store, r.default_unit_cost, r.currency, targetCurrency, rateDate).toFixed(2)),
    display_currency: targetCurrency,
  }));

  return {
    currency: targetCurrency,
    activities,
    unitCostRates,
    summary: {
      totalNeededFx,
      totalSecuredFx,
      totalActualFx,
      totalGapFx,
      portfolioBudgetFx,
      meSharePct,
      fundedPct: totalNeededFx > 0 ? Number(((100 * totalSecuredFx) / totalNeededFx).toFixed(1)) : 0,
      categoryBreakdown,
      projectRollup,
    },
  };
}

