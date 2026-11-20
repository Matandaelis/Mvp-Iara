import {CanonicalStore} from './seed-data';
import {
  AccessLevel,
  AppUser,
  Datapoint,
  DqaStatus,
  Project,
  RedactionManifest,
  RedactionRuleEvent,
  RegionKey,
  UserRole,
} from './types';

const ACCESS_ORDER: Record<AccessLevel, number> = {
  public: 1,
  internal: 2,
  restricted: 3,
  confidential: 4,
};

export function fxConvert(
  store: CanonicalStore,
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  rateDate: string,
): number {
  if (fromCurrency === toCurrency) {
    return amount;
  }
  const matches = store.fxRates
    .filter((r) => r.from_currency === fromCurrency && r.to_currency === toCurrency && r.rate_date <= rateDate)
    .sort((a, b) => (a.rate_date < b.rate_date ? 1 : -1));
  if (matches.length > 0) {
    return amount * matches[0].rate;
  }
  // Fallback cross-rate via USD
  const toUsd = store.fxRates.find((r) => r.from_currency === fromCurrency && r.to_currency === 'USD');
  const fromUsd = store.fxRates.find((r) => r.from_currency === 'USD' && r.to_currency === toCurrency);
  if (toUsd && fromUsd) {
    return amount * toUsd.rate * fromUsd.rate;
  }
  return amount;
}

export function resolveUser(store: CanonicalStore, roleParam?: string): AppUser {
  const found = store.users.find((u) => u.role === (roleParam as UserRole));
  return found ?? store.users[0];
}

export function getMaxAccessLevel(role: UserRole): AccessLevel {
  switch (role) {
    case 'admin':
      return 'confidential';
    case 'project_manager':
    case 'evaluator':
      return 'restricted';
    case 'finance':
      return 'internal';
    case 'data_entry':
    case 'donor':
    case 'viewer':
    default:
      return 'public';
  }
}

export function getAllowedDqaStatuses(role: UserRole): DqaStatus[] {
  switch (role) {
    case 'admin':
    case 'project_manager':
      return ['draft', 'submitted', 'verified', 'approved', 'rejected'];
    case 'evaluator':
      return ['verified', 'approved'];
    case 'data_entry':
      return ['draft', 'submitted', 'rejected', 'approved'];
    case 'finance':
    case 'donor':
    case 'viewer':
    default:
      return ['approved'];
  }
}

export function getScopedProjects(
  store: CanonicalStore,
  user: AppUser,
  region: RegionKey = 'ALL',
): Project[] {
  let projects = store.projects;

  if (user.role === 'donor') {
    const fundedProjectIds = new Set(
      store.projectOrgs.filter((po) => po.org_id === user.org_id && po.role === 1).map((po) => po.project_id),
    );
    projects = projects.filter((p) => fundedProjectIds.has(p.id));
  } else if (user.role === 'evaluator') {
    const evalProjectIds = new Set(
      store.evaluations.flatMap((e) => e.project_ids),
    );
    projects = projects.filter((p) => evalProjectIds.has(p.id));
  } else if (user.role === 'data_entry') {
    const roundProjectIds = new Set(
      store.collectionRounds
        .filter((r) => r.enumerator_names.some((n) => n === 'J. Wanjiku'))
        .map((r) => r.project_id),
    );
    projects = projects.filter((p) => roundProjectIds.has(p.id));
  } else if (user.role === 'viewer') {
    projects = projects.filter((p) => p.status >= 2 && p.status <= 4);
  }

  if (region !== 'ALL') {
    projects = projects.filter((p) => p.region === region);
  }
  return projects;
}

export function buildRedactionManifest(
  store: CanonicalStore,
  user: AppUser,
  events: RedactionRuleEvent[],
): RedactionManifest {
  const maxAccess = getMaxAccessLevel(user.role);
  const dqaGate =
    user.role === 'donor' || user.role === 'viewer' || user.role === 'finance'
      ? 'Approved DQA records only'
      : user.role === 'evaluator'
        ? 'Verified & Approved DQA records'
        : user.role === 'data_entry'
          ? 'Own draft, submitted & rejected entries'
          : 'All DQA lifecycle states';

  const piiVisibility =
    user.role === 'admin'
      ? 'Full PII register & consented refs'
      : user.role === 'project_manager'
        ? 'Masked unless consent=granted & DPO-reviewed'
        : 'Stripped / Tokenized (zero PII)';

  const safeguardingVisibility =
    user.role === 'admin'
      ? 'Full safeguarding incident & victim_ref access'
      : 'Suppressed (Admin/Safeguarding Focal Point only)';

  return {
    active_role: user.role,
    active_org_name: user.org_name,
    max_access_level: maxAccess,
    dqa_gate: dqaGate,
    pii_visibility: piiVisibility,
    safeguarding_visibility: safeguardingVisibility,
    events,
  };
}

export function getScopedDatapoints(
  store: CanonicalStore,
  user: AppUser,
  scopedProjectIds: Set<number>,
): {datapoints: Datapoint[]; suppressedCount: number} {
  const allowedDqa = new Set(getAllowedDqaStatuses(user.role));
  const resultToProject = new Map(store.results.map((r) => [r.id, r.project_id]));
  const indicatorToProject = new Map(
    store.indicators.map((ind) => [ind.id, resultToProject.get(ind.result_id) ?? 0]),
  );

  let suppressedCount = 0;
  const datapoints: Datapoint[] = [];
  for (const dp of store.datapoints) {
    const projectId = indicatorToProject.get(dp.indicator_id) ?? 0;
    if (!scopedProjectIds.has(projectId)) {
      continue;
    }
    if (!allowedDqa.has(dp.dqa_status)) {
      suppressedCount++;
      continue;
    }
    datapoints.push(dp);
  }
  return {datapoints, suppressedCount};
}

export function computeFundingSummary(
  store: CanonicalStore,
  projects: Project[],
  targetCurrency: string,
) {
  return projects.map((p) => {
    // v_effective_budget: DISTINCT ON (project_id, period_start, period_end) ORDER BY type DESC
    const projectBudgets = store.budgets.filter((b) => b.project_id === p.id);
    const effectiveMap = new Map<string, (typeof projectBudgets)[number]>();
    for (const b of projectBudgets.sort((a, b2) => b2.type - a.type)) {
      const key = `${b.period_start}:${b.period_end}`;
      if (!effectiveMap.has(key)) {
        effectiveMap.set(key, b);
      }
    }
    const budgetTotal = Array.from(effectiveMap.values()).reduce(
      (sum, b) => sum + fxConvert(store, b.value, b.currency, targetCurrency, b.value_date),
      0,
    );

    const txns = store.transactions.filter((t) => t.project_id === p.id);
    const sumType = (type: number) =>
      txns
        .filter((t) => t.type === type)
        .reduce((s, t) => s + fxConvert(store, t.value, t.currency, targetCurrency, t.value_date), 0);

    const incomingFunds = sumType(1);
    const committed = sumType(2);
    const disbursed = sumType(3);
    const spent = sumType(4);

    return {
      project_id: p.id,
      code: p.code,
      iati_identifier: p.iati_identifier,
      title: p.title,
      region: p.region,
      ccy: targetCurrency,
      original_ccy: p.default_currency,
      budget_total: Math.round(budgetTotal),
      incoming_funds: Math.round(incomingFunds),
      committed: Math.round(committed),
      disbursed: Math.round(disbursed),
      spent: Math.round(spent),
      burn_rate_pct: budgetTotal > 0 ? Number(((100 * spent) / budgetTotal).toFixed(1)) : 0,
      disbursement_rate_pct: committed > 0 ? Number(((100 * disbursed) / committed).toFixed(1)) : 0,
    };
  });
}

export function computeIndicatorVariance(
  store: CanonicalStore,
  projects: Project[],
  scopedDatapoints: Datapoint[],
) {
  const resultMap = new Map(store.results.map((r) => [r.id, r]));
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const periodMap = new Map(store.periods.map((pe) => [pe.id, pe]));
  const disaggMap = new Map(store.disaggSets.map((d) => [d.id, d]));

  const rows: {
    indicator_id: number;
    indicator_code: string;
    indicator_name: string;
    project_id: number;
    project_code: string;
    region: string;
    unit: string;
    measure: number;
    sdg_indicator: string | null;
    period_label: string;
    baseline_value: number | null;
    target_value: number | null;
    actual_value: number | null;
    absolute_variance: number;
    pct_achieved: number;
    status: 'achieved' | 'on_track' | 'off_track' | 'no_target' | 'no_actual';
    disagg_breakdown: {label: string; kind: string; value: number; dqa_status: DqaStatus}[];
  }[] = [];

  for (const ind of store.indicators) {
    const res = resultMap.get(ind.result_id);
    if (!res) continue;
    const proj = projectMap.get(res.project_id);
    if (!proj) continue;

    const indDps = scopedDatapoints.filter((d) => d.indicator_id === ind.id);
    if (indDps.length === 0) continue;

    const baselines = indDps.filter((d) => d.kind === 'baseline' && d.value_num !== null);
    const targets = indDps.filter((d) => d.kind === 'target' && d.value_num !== null);
    const actuals = indDps.filter((d) => d.kind === 'actual' && d.value_num !== null);

    const aggMethod = store.indicatorAggregations.find((a) => a.indicator_id === ind.id)?.method ?? 'sum';
    const aggregateNums = (items: Datapoint[]) => {
      if (items.length === 0) return null;
      const nums = items.map((i) => i.value_num ?? 0);
      if (aggMethod === 'mean' || aggMethod === 'weighted_mean' || aggMethod === 'ratio' || ind.measure === 2) {
        return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1));
      }
      return Number(nums.reduce((a, b) => a + b, 0).toFixed(1));
    };

    const baselineValue = aggregateNums(baselines);
    const targetValue = aggregateNums(targets);
    const actualValue = aggregateNums(actuals);

    const latestPeriod = periodMap.get((actuals[0] ?? targets[0] ?? indDps[0]).period_id);
    const pctAchieved =
      targetValue && targetValue > 0 && actualValue !== null
        ? Number(((100 * actualValue) / targetValue).toFixed(1))
        : 0;

    let status: 'achieved' | 'on_track' | 'off_track' | 'no_target' | 'no_actual' = 'off_track';
    if (targetValue === null) status = 'no_target';
    else if (actualValue === null) status = 'no_actual';
    else if (actualValue >= targetValue) status = 'achieved';
    else if (actualValue >= targetValue * 0.75) status = 'on_track';

    rows.push({
      indicator_id: ind.id,
      indicator_code: ind.code,
      indicator_name: ind.title,
      project_id: proj.id,
      project_code: proj.code,
      region: proj.region,
      unit: ind.unit ?? 'units',
      measure: ind.measure,
      sdg_indicator: ind.sdg_indicator,
      period_label: latestPeriod?.label ?? 'Current Period',
      baseline_value: baselineValue,
      target_value: targetValue,
      actual_value: actualValue,
      absolute_variance: Number(((actualValue ?? 0) - (targetValue ?? 0)).toFixed(1)),
      pct_achieved: pctAchieved,
      status,
      disagg_breakdown: indDps.map((dp) => ({
        label: disaggMap.get(dp.disagg_set_id)?.labels.join(' · ') ?? 'Total',
        kind: dp.kind,
        value: dp.value_num ?? 0,
        dqa_status: dp.dqa_status,
      })),
    });
  }
  return rows;
}

export function computeScheduleVariance(projects: Project[]) {
  const dayMs = 86_400_000;
  const referenceDate = new Date('2026-11-20T00:00:00Z').getTime();

  return projects.map((p) => {
    const pStart = new Date(p.planned_start).getTime();
    const pEnd = new Date(p.planned_end).getTime();
    const aStart = p.actual_start ? new Date(p.actual_start).getTime() : null;
    const aEnd = p.actual_end ? new Date(p.actual_end).getTime() : null;
    const startDelayDays = aStart !== null ? Math.round((aStart - pStart) / dayMs) : null;
    const endDelayDays = aEnd !== null ? Math.round((aEnd - pEnd) / dayMs) : null;
    const scheduleStatus =
      aEnd !== null
        ? aEnd > pEnd
          ? 'delayed'
          : aEnd < pEnd
            ? 'ahead'
            : 'on_time'
        : startDelayDays !== null && startDelayDays > 14
          ? 'delayed_start'
          : 'in_progress';
    const elapsedPct = Math.min(
      100,
      Math.max(0, Math.round(((referenceDate - pStart) / Math.max(dayMs, pEnd - pStart)) * 100)),
    );

    return {
      project_id: p.id,
      code: p.code,
      title: p.title,
      region: p.region,
      planned_start: p.planned_start,
      planned_end: p.planned_end,
      actual_start: p.actual_start,
      actual_end: p.actual_end,
      start_delay_days: startDelayDays,
      end_delay_days: endDelayDays,
      schedule_status: scheduleStatus,
      elapsed_pct: elapsedPct,
    };
  });
}

export function computeBeneficiaryReach(
  store: CanonicalStore,
  projects: Project[],
  scopedDatapoints: Datapoint[],
) {
  const resultMap = new Map(store.results.map((r) => [r.id, r]));
  const projectSet = new Set(projects.map((p) => p.id));
  const disaggMap = new Map(store.disaggSets.map((d) => [d.id, d]));

  const peopleIndicators = new Set(
    store.indicators
      .filter((i) => i.unit === 'people' && projectSet.has(resultMap.get(i.result_id)?.project_id ?? 0))
      .map((i) => i.id),
  );

  let totalPeopleReached = 0;
  let femaleReached = 0;
  let maleReached = 0;
  let youthReached = 0;
  let disabilityReached = 0;

  for (const dp of scopedDatapoints) {
    if (dp.kind !== 'actual' || !peopleIndicators.has(dp.indicator_id) || dp.value_num === null) continue;
    const val = dp.value_num;
    totalPeopleReached += val;
    const dis = disaggMap.get(dp.disagg_set_id);
    const optIds = dis?.option_ids ?? [];
    if (optIds.includes(1)) femaleReached += val;
    if (optIds.includes(2)) maleReached += val;
    if (optIds.includes(3)) youthReached += val;
    if (optIds.includes(5)) disabilityReached += val;
  }

  const regionalBars = (['EAST_AFRICA', 'SOUTH_ASIA', 'LATIN_AMERICA', 'MENA'] as const).map((regionKey) => {
    const regProjs = new Set(projects.filter((p) => p.region === regionKey).map((p) => p.id));
    const regInds = new Set(
      store.indicators
        .filter((i) => i.unit === 'people' && regProjs.has(resultMap.get(i.result_id)?.project_id ?? 0))
        .map((i) => i.id),
    );
    const reached = scopedDatapoints
      .filter((d) => d.kind === 'actual' && regInds.has(d.indicator_id))
      .reduce((s, d) => s + (d.value_num ?? 0), 0);
    const targeted = scopedDatapoints
      .filter((d) => d.kind === 'target' && regInds.has(d.indicator_id))
      .reduce((s, d) => s + (d.value_num ?? 0), 0);

    return {
      region: regionKey,
      reached: Math.round(reached),
      targeted: Math.round(targeted),
    };
  });

  return {
    totalPeopleReached: Math.round(totalPeopleReached),
    femaleReached: Math.round(femaleReached),
    maleReached: Math.round(maleReached),
    youthReached: Math.round(youthReached),
    disabilityReached: Math.round(disabilityReached),
    regionalBars,
  };
}

export function computeOutcomeTiers(
  store: CanonicalStore,
  indicatorVariance: ReturnType<typeof computeIndicatorVariance>,
) {
  const indToRes = new Map(store.indicators.map((i) => [i.id, store.results.find((r) => r.id === i.result_id)]));
  const tiers: {type: 1 | 2 | 3; label: string; count: number; avgPct: number; achieved: number}[] = [
    {type: 3, label: 'Impact (Result Type 3)', count: 0, avgPct: 0, achieved: 0},
    {type: 2, label: 'Outcome (Result Type 2)', count: 0, avgPct: 0, achieved: 0},
    {type: 1, label: 'Output (Result Type 1)', count: 0, avgPct: 0, achieved: 0},
  ];
  for (const tier of tiers) {
    const items = indicatorVariance.filter((iv) => {
      const res = indToRes.get(iv.indicator_id);
      if (tier.type === 2) return res?.type === 2 || res?.type === 3;
      return res?.type === tier.type;
    });
    tier.count = items.length;
    tier.achieved = items.filter((i) => i.status === 'achieved').length;
    tier.avgPct =
      items.length > 0
        ? Number((items.reduce((s, i) => s + Math.min(i.pct_achieved, 120), 0) / items.length).toFixed(1))
        : 0;
  }
  return tiers;
}

export function computeDonorFinancialReport(
  store: CanonicalStore,
  projects: Project[],
  targetCurrency: string,
) {
  const rows: {
    project_id: number;
    project_code: string;
    line_ref: string;
    line_name: string;
    period_start: string;
    period_end: string;
    ccy: string;
    planned: number;
    actual: number;
    variance: number;
    utilization_pct: number;
  }[] = [];

  for (const proj of projects) {
    const budgets = store.budgets.filter((b) => b.project_id === proj.id).sort((a, b) => b.type - a.type);
    const activeBudget = budgets[0];
    if (!activeBudget) continue;

    const lines = store.budgetLines.filter((l) => l.project_id === proj.id);
    for (const line of lines) {
      const bla = store.budgetLineAmounts.find((a) => a.budget_id === activeBudget.id && a.line_id === line.id);
      if (!bla) continue;
      const planned = fxConvert(store, bla.value, activeBudget.currency, targetCurrency, activeBudget.value_date);
      const actual = store.transactions
        .filter(
          (t) =>
            t.project_id === proj.id &&
            t.type === 4 &&
            t.budget_line_id === line.id &&
            t.txn_date >= activeBudget.period_start &&
            t.txn_date <= activeBudget.period_end,
        )
        .reduce((s, t) => s + fxConvert(store, t.value, t.currency, targetCurrency, t.value_date), 0);
      rows.push({
        project_id: proj.id,
        project_code: proj.code,
        line_ref: line.ref,
        line_name: line.name,
        period_start: activeBudget.period_start,
        period_end: activeBudget.period_end,
        ccy: targetCurrency,
        planned: Math.round(planned),
        actual: Math.round(actual),
        variance: Math.round(actual - planned),
        utilization_pct: planned > 0 ? Number(((100 * actual) / planned).toFixed(1)) : 0,
      });
    }
  }
  return rows;
}

export function filterDocumentsForUser(store: CanonicalStore, user: AppUser) {
  const maxRank = ACCESS_ORDER[getMaxAccessLevel(user.role)];
  const visible = store.documents.filter((d) => ACCESS_ORDER[d.access] <= maxRank);
  return {
    documents: visible,
    suppressedCount: store.documents.length - visible.length,
  };
}

export function getGovernanceViewForUser(store: CanonicalStore, user: AppUser) {
  const projects = getScopedProjects(store, user, 'ALL');
  const projectIds = new Set(projects.map((p) => p.id));
  const {datapoints, suppressedCount: suppressedDqa} = getScopedDatapoints(store, user, projectIds);
  const events: RedactionRuleEvent[] = [];

  if (suppressedDqa > 0) {
    events.push({
      domain: 'datapoint',
      rule: `DQA visibility gate for role '${user.role}'`,
      affected_count: suppressedDqa,
      action: 'filtered',
    });
  }

  const {documents, suppressedCount: suppressedDocs} = filterDocumentsForUser(store, user);
  if (suppressedDocs > 0) {
    events.push({
      domain: 'document',
      rule: `access_level <= '${getMaxAccessLevel(user.role)}'`,
      affected_count: suppressedDocs,
      action: 'filtered',
    });
  }

  // Beneficiaries & Consent masking
  let maskedBeneficiaries = 0;
  let visibleBeneficiaries = store.beneficiaries.map((b) => {
    const piiEntry = store.piiRegister.find((p) => p.dpo_reviewed);
    const hasConsent = b.consent_status === 'granted' && !!piiEntry;
    if (!store.strictPiiAutoMasking && user.role === 'admin') {
      return b;
    }
    if (!store.strictPiiAutoMasking && user.role === 'project_manager' && hasConsent) {
      return b;
    }
    maskedBeneficiaries++;
    return {
      ...b,
      external_ref: `BEN-TOKEN-${String(b.id).padStart(4, '0')}`,
      safeguarding_concern: false,
    };
  });

  if (store.strictPiiAutoMasking) {
    events.push({
      domain: 'beneficiary',
      rule: 'Global PII auto-masking compliance toggle enabled (all identifiers tokenized)',
      affected_count: store.beneficiaries.length,
      action: 'masked',
    });
  }

  if (user.role === 'donor' || user.role === 'finance' || user.role === 'viewer') {
    events.push({
      domain: 'beneficiary',
      rule: 'Zero beneficiary PII exposure for external/finance roles',
      affected_count: visibleBeneficiaries.length,
      action: 'suppressed',
    });
    visibleBeneficiaries = [];
  } else if (maskedBeneficiaries > 0 && !store.strictPiiAutoMasking) {
    events.push({
      domain: 'beneficiary',
      rule: 'external_ref tokenized where consent != granted or role != admin',
      affected_count: maskedBeneficiaries,
      action: 'masked',
    });
  }

  // Complaints & Safeguarding isolation
  let suppressedSafeguarding = 0;
  const visibleComplaints = store.complaints
    .filter((c) => projectIds.has(c.project_id))
    .filter((c) => {
      if (c.is_safeguarding && user.role !== 'admin') {
        suppressedSafeguarding++;
        return false;
      }
      if (!c.consent_to_share && (user.role === 'donor' || user.role === 'viewer')) {
        suppressedSafeguarding++;
        return false;
      }
      return true;
    })
    .map((c) => ({
      ...c,
      description:
        user.role === 'donor' || user.role === 'viewer' || user.role === 'finance'
          ? '[Redacted operational text — summary status only]'
          : c.description,
    }));

  const visibleSafeguarding = user.role === 'admin' ? store.safeguardingIncidents : [];
  if (user.role !== 'admin') {
    events.push({
      domain: 'safeguarding_incident',
      rule: 'Safeguarding & victim_ref strictly restricted to Admin / Safeguarding Focal Point',
      affected_count: store.safeguardingIncidents.length + suppressedSafeguarding,
      action: 'suppressed',
    });
  }

  const piiRegister = user.role === 'admin' || user.role === 'project_manager' ? store.piiRegister : [];
  const dataBreaches = user.role === 'admin' ? store.dataBreaches : [];
  const dataSharingAgreements =
    user.role === 'admin' || user.role === 'project_manager' || user.role === 'donor'
      ? store.dataSharingAgreements
      : [];
  const retentionSchedules = user.role === 'admin' ? store.retentionSchedules : [];
  const audits =
    user.role === 'admin' || user.role === 'project_manager' || user.role === 'evaluator'
      ? store.datapointAudits
      : [];

  if (user.role !== 'admin') {
    events.push({
      domain: 'data_breach & retention_schedule',
      rule: 'DPO governance registers restricted to Admin',
      affected_count: store.dataBreaches.length + store.retentionSchedules.length,
      action: 'suppressed',
    });
  }

  const indicatorMap = new Map(store.indicators.map((i) => [i.id, i]));
  const periodMap = new Map(store.periods.map((p) => [p.id, p]));
  const disaggMap = new Map(store.disaggSets.map((d) => [d.id, d]));
  const locationMap = new Map(store.locations.map((l) => [l.id, l]));

  const docMap = new Map(store.documents.map((d) => [d.id, d]));

  const dqaQueue = datapoints.map((dp) => {
    const ind = indicatorMap.get(dp.indicator_id);
    const period = periodMap.get(dp.period_id);
    const disagg = disaggMap.get(dp.disagg_set_id);
    const loc = dp.location_id ? locationMap.get(dp.location_id) : null;
    const lineage = store.datapointLineages.find((l) => l.datapoint_id === dp.id);
    const source = lineage ? store.sourceSystems.find((s) => s.id === lineage.source_system_id) : null;
    const evidenceTitles = dp.evidence_document_ids
      .map((id) => docMap.get(id)?.title)
      .filter((t): t is string => Boolean(t));
    return {
      ...dp,
      indicator_code: ind?.code ?? '',
      indicator_title: ind?.title ?? '',
      unit: ind?.unit ?? '',
      period_label: period?.label ?? '',
      disagg_label: disagg?.labels.join(' · ') ?? 'Total',
      location_name: loc?.name ?? 'Global',
      source_system: source?.name ?? 'Manual Entry',
      etl_run_id: lineage?.etl_run_id ?? null,
      evidence_verified: dp.evidence_document_ids.length > 0,
      evidence_titles: evidenceTitles,
    };
  });

  return {
    dqaQueue,
    documents,
    beneficiaries: visibleBeneficiaries,
    strictPiiAutoMasking: store.strictPiiAutoMasking,
    complaints: visibleComplaints,
    safeguardingIncidents: visibleSafeguarding,
    piiRegister,
    dataBreaches,
    dataSharingAgreements,
    retentionSchedules,
    audits,
    redactionManifest: buildRedactionManifest(store, user, events),
  };
}

export function composeStakeholderReport(
  store: CanonicalStore,
  targetRole: UserRole,
  region: RegionKey,
  currency: string,
) {
  const user = resolveUser(store, targetRole);
  const projects = getScopedProjects(store, user, region);
  const projectIds = new Set(projects.map((p) => p.id));
  const {datapoints, suppressedCount: suppressedDqa} = getScopedDatapoints(store, user, projectIds);
  const {documents, suppressedCount: suppressedDocs} = filterDocumentsForUser(store, user);

  const funding = computeFundingSummary(store, projects, currency);
  const donorFinancials = computeDonorFinancialReport(store, projects, currency);
  const indicators = computeIndicatorVariance(store, projects, datapoints);
  const vfm = store.vfmIndicators.filter((v) => projectIds.has(v.project_id));
  const evals = store.evaluations.filter((e) => e.project_ids.some((id) => projectIds.has(id)));
  const rounds = store.collectionRounds.filter((r) => projectIds.has(r.project_id));
  const gov = getGovernanceViewForUser(store, user);

  const events: RedactionRuleEvent[] = [...gov.redactionManifest.events];
  if (targetRole === 'data_entry') {
    events.push({
      domain: 'budget & transaction',
      rule: 'Financial ledgers hidden from Field Staff (data_entry)',
      affected_count: funding.length + donorFinancials.length,
      action: 'suppressed',
    });
  }
  if (targetRole === 'finance') {
    events.push({
      domain: 'evaluation & qualitative',
      rule: 'Qualitative findings and beneficiary rosters omitted from Finance ledger',
      affected_count: store.findings.length,
      action: 'suppressed',
    });
  }
  if (suppressedDqa === 0 && suppressedDocs === 0 && targetRole === 'admin') {
    events.push({
      domain: 'global_clearance',
      rule: 'Full administrative clearance active — zero rows redacted',
      affected_count: 0,
      action: 'read_only',
    });
  }

  const reportTitles: Record<UserRole, {title: string; subtitle: string; purpose: string}> = {
    donor: {
      title: 'Donor Impact, Value for Money & IATI Accountability Pack',
      subtitle: 'Approved DQA indicators · FX-normalized donor line variances · Public evidence',
      purpose: 'Designed for bilateral/multilateral donors (FCDO, USAID) requiring verified impact and zero PII exposure.',
    },
    project_manager: {
      title: 'Program Operations, Logframe & DQA Exception Brief',
      subtitle: 'All DQA lifecycle states · Schedule variance · Risk & learning adaptations',
      purpose: 'Equips regional managers to resolve DQA bottlenecks, monitor assumptions, and track overdue evaluation actions.',
    },
    data_entry: {
      title: 'Field Collection, Consent & Validation Roster',
      subtitle: 'Assigned collection rounds · Indicator bounds · Rejected datapoint remediation',
      purpose: 'Focused operational checklist for enumerators and field officers without financial ledger exposure.',
    },
    finance: {
      title: 'Multi-Currency Financial Burn & 5Es Value for Money Ledger',
      subtitle: 'Effective budgets · Transaction flows (1–13) · Unit-cost VfM benchmarks',
      purpose: 'Reconciles planned vs. actual disbursements via fx_convert() paired with cost-effectiveness denominators.',
    },
    evaluator: {
      title: 'Independent Impact Evaluation & OECD-DAC Synthesis',
      subtitle: 'Maryland SMS rigor · Counterfactual samples · GRADE-CERQual evidence chains',
      purpose: 'Supports independent evaluation teams with verified indicator evidence and anonymized DDI dataset metadata.',
    },
    admin: {
      title: 'Global Data Governance, PII Compliance & Safeguarding Audit',
      subtitle: 'PII register · DSA & retention compliance · Safeguarding & breach oversight',
      purpose: 'Comprehensive DPO & MEAL administrator audit report across all 10 schema domains.',
    },
    viewer: {
      title: 'Public IATI Transparency & SDG Progress Summary',
      subtitle: 'Published activities · Approved SDG indicators · Aggregated reach',
      purpose: 'Open-access transparency digest compliant with IATI Standard v2.03 public disclosure rules.',
    },
  };

  return {
    generated_at: new Date().toISOString(),
    role: targetRole,
    persona: user,
    meta: reportTitles[targetRole],
    currency,
    region,
    projects,
    funding: targetRole === 'data_entry' ? [] : funding,
    donorFinancials: targetRole === 'donor' || targetRole === 'finance' || targetRole === 'admin' || targetRole === 'project_manager' ? donorFinancials : [],
    indicators,
    vfm: targetRole === 'data_entry' || targetRole === 'viewer' ? [] : vfm,
    evaluations: targetRole === 'finance' || targetRole === 'data_entry' ? [] : evals,
    evaluationRatings:
      targetRole === 'finance' || targetRole === 'data_entry'
        ? []
        : store.evaluationRatings.filter((r) => evals.some((e) => e.id === r.evaluation_id)),
    collectionRounds: targetRole === 'data_entry' || targetRole === 'project_manager' || targetRole === 'admin' ? rounds : [],
    documents,
    safeguardingIncidents: gov.safeguardingIncidents,
    piiRegister: gov.piiRegister,
    dataBreaches: gov.dataBreaches,
    redactionManifest: buildRedactionManifest(store, user, events),
  };
}
