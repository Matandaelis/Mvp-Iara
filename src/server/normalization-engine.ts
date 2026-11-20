import {CanonicalStore} from './seed-data';
import {fxConvert} from './rbac-engine';
import {Datapoint, Project} from './types';

export interface PartnerPreset {
  id: string;
  name: string;
  source_system_code: string;
  project_id: number;
  indicator_id: number;
  format: 'csv' | 'json';
  description: string;
  sample_payload: string;
  default_mapping: {
    sex_col: string;
    age_col: string;
    disability_col: string;
    location_col: string;
    period_start_col: string;
    period_end_col: string;
    value_col: string;
    kind_col: string;
    currency_col: string;
  };
}

export const PARTNER_PRESETS: PartnerPreset[] = [
  {
    id: 'kobo_wash',
    name: 'KoboToolbox Field Survey Export (Turkana WASH)',
    source_system_code: 'KOBO_FIELD',
    project_id: 1,
    indicator_id: 101,
    format: 'csv',
    description: 'Non-uniform field survey labels ("Woman", "15-24 yrs", "PWD") normalized into canonical disagg_set keys.',
    default_mapping: {
      sex_col: 'Respondent_Sex',
      age_col: 'Age_Bracket',
      disability_col: 'Disability_Flag',
      location_col: 'District_Code',
      period_start_col: 'Start_Date',
      period_end_col: 'End_Date',
      value_col: 'Reached_Count',
      kind_col: 'Record_Type',
      currency_col: 'Local_Ccy',
    },
    sample_payload: `Respondent_Sex,Age_Bracket,Disability_Flag,District_Code,Start_Date,End_Date,Reached_Count,Record_Type,Local_Ccy
Woman,15-24 yrs,without_disability,KE-TUR,2026-10-01,2026-12-31,4820,actual,KES
F,25-49 yrs,PWD,KE-TUR,2026-10-01,2026-12-31,1190,actual,KES
Male,15-24,without_disability,UG-KAR,2026-10-01,2026-12-31,3640,actual,KES
M,25-49,without_disability,UG-KAR,2026-10-01,2026-12-31,4120,actual,KES`,
  },
  {
    id: 'dhis2_clinic',
    name: 'DHIS2 Maternal Clinic Routine Feed (Bengal Delta)',
    source_system_code: 'DHIS2_CLINIC',
    project_id: 2,
    indicator_id: 201,
    format: 'csv',
    description: 'Percentage indicator enforcing 0-100 range checks (validate_datapoint) and validation rule alerts.',
    default_mapping: {
      sex_col: 'sex_dim',
      age_col: 'age_dim',
      disability_col: 'pwd_dim',
      location_col: 'org_unit',
      period_start_col: 'pe_start',
      period_end_col: 'pe_end',
      value_col: 'satisfaction_pct',
      kind_col: 'kind',
      currency_col: 'ccy',
    },
    sample_payload: `sex_dim,age_dim,pwd_dim,org_unit,pe_start,pe_end,satisfaction_pct,kind,ccy
Female,,,BD-KHL,2026-10-01,2027-03-31,87.6,actual,BDT
Female,,,BD-KHL,2026-10-01,2027-03-31,108.4,actual,BDT`,
  },
  {
    id: 'partner_xlsx',
    name: 'Andean Partner Quarterly Civic Training CSV (Cauca)',
    source_system_code: 'PARTNER_XLSX',
    project_id: 3,
    indicator_id: 301,
    format: 'csv',
    description: 'Tests required sex + age disaggregation enforcement (indicator_dimension.required = true) and QA thresholds.',
    default_mapping: {
      sex_col: 'Genero',
      age_col: 'Rango_Edad',
      disability_col: 'Discapacidad',
      location_col: 'Municipio',
      period_start_col: 'Inicio',
      period_end_col: 'Fin',
      value_col: 'Participantes',
      kind_col: 'Tipo',
      currency_col: 'Moneda',
    },
    sample_payload: `Genero,Rango_Edad,Discapacidad,Municipio,Inicio,Fin,Participantes,Tipo,Moneda
Mujer,15-24,,CO-CAU,2026-10-01,2026-12-31,215,actual,USD
Hombre,15-24,,CO-CAU,2026-10-01,2026-12-31,188,actual,USD
Mujer,,with_disability,CO-CAU,2026-10-01,2026-12-31,32,actual,USD`,
  },
];

const SEX_SYNONYMS: Record<string, string> = {
  f: 'female',
  female: 'female',
  woman: 'female',
  women: 'female',
  mujer: 'female',
  m: 'male',
  male: 'male',
  man: 'male',
  men: 'male',
  hombre: 'male',
};

const AGE_SYNONYMS: Record<string, string> = {
  '15-24': 'y15t24',
  '15-24 yrs': 'y15t24',
  y15t24: 'y15t24',
  youth: 'y15t24',
  '25-49': 'y25t49',
  '25-49 yrs': 'y25t49',
  y25t49: 'y25t49',
  adult: 'y25t49',
};

const DISABILITY_SYNONYMS: Record<string, string> = {
  pwd: 'with_disability',
  yes: 'with_disability',
  with_disability: 'with_disability',
  'with disability': 'with_disability',
  no: 'without_disability',
  none: 'without_disability',
  without_disability: 'without_disability',
  'without disability': 'without_disability',
};

export function parseCsvRows(raw: string): {headers: string[]; rows: Record<string, string>[]} {
  const trimmed = raw.trim();
  if (!trimmed) return {headers: [], rows: []};

  // Also support JSON arrays
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr: Record<string, unknown>[] = Array.isArray(parsed) ? parsed : [parsed];
      const headers = Array.from(new Set(arr.flatMap((item) => Object.keys(item))));
      const rows = arr.map((item) => {
        const rec: Record<string, string> = {};
        for (const h of headers) {
          rec[h] = item[h] !== undefined && item[h] !== null ? String(item[h]) : '';
        }
        return rec;
      });
      return {headers, rows};
    } catch {
      return {headers: [], rows: []};
    }
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return {headers: [], rows: []};
  const headers = lines[0].split(',').map((h) => h.trim());
  const rows = lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim());
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? '';
    });
    return rec;
  });
  return {headers, rows};
}

export function resolveOrCreateDisaggSet(store: CanonicalStore, optionIds: number[], commit = false): {
  disagg_set_id: number;
  canonical_key: string;
  labels: string[];
} {
  const sorted = [...new Set(optionIds)].sort((a, b) => a - b);
  const key = sorted.join(',');
  const existing = store.disaggSets.find((s) => s.canonical_key === key);
  if (existing) {
    return {disagg_set_id: existing.id, canonical_key: existing.canonical_key, labels: existing.labels};
  }
  const labels = sorted.map((id) => store.dimOptions.find((o) => o.id === id)?.label ?? `Opt#${id}`);
  if (commit) {
    const newId = store.disaggSets.reduce((max, d) => Math.max(max, d.id), 1) + 1;
    store.disaggSets.push({id: newId, canonical_key: key, option_ids: sorted, labels});
    return {disagg_set_id: newId, canonical_key: key, labels};
  }
  return {disagg_set_id: -1, canonical_key: key, labels};
}

export interface NormalizedPreviewRow {
  rowIndex: number;
  raw: Record<string, string>;
  resolved: {
    indicator_id: number;
    indicator_code: string;
    kind: 'baseline' | 'target' | 'actual';
    period_start: string;
    period_end: string;
    location_id: number | null;
    location_name: string;
    disagg_canonical_key: string;
    disagg_labels: string[];
    option_ids: number[];
    value_num: number | null;
    fx_note: string | null;
  };
  status: 'valid' | 'warning' | 'error';
  diagnostics: string[];
}

export function previewNormalization(
  store: CanonicalStore,
  params: {
    indicatorId: number;
    rawPayload: string;
    mapping: PartnerPreset['default_mapping'];
  },
): {headers: string[]; previewRows: NormalizedPreviewRow[]; summary: {total: number; valid: number; warning: number; error: number}} {
  const {headers, rows} = parseCsvRows(params.rawPayload);
  const indicator = store.indicators.find((i) => i.id === params.indicatorId) ?? store.indicators[0];
  const reqDims = store.indicatorDimensions.filter((d) => d.indicator_id === indicator.id);
  const rules = store.indicatorValidationRules.filter((r) => r.indicator_id === indicator.id);
  const existingPeriods = store.periods.filter((p) => p.indicator_id === indicator.id);

  const previewRows: NormalizedPreviewRow[] = rows.map((raw, idx) => {
    const diagnostics: string[] = [];
    let status: 'valid' | 'warning' | 'error' = 'valid';

    const sexRaw = (raw[params.mapping.sex_col] ?? '').toLowerCase();
    const ageRaw = (raw[params.mapping.age_col] ?? '').toLowerCase();
    const disRaw = (raw[params.mapping.disability_col] ?? '').toLowerCase();

    const optionIds: number[] = [];
    const presentCategories = new Set<number>();

    if (sexRaw) {
      const code = SEX_SYNONYMS[sexRaw];
      const opt = store.dimOptions.find((o) => o.category_id === 1 && o.code === code);
      if (opt) {
        optionIds.push(opt.id);
        presentCategories.add(1);
      } else {
        diagnostics.push(`Unrecognized sex value "${raw[params.mapping.sex_col]}"`);
        status = 'error';
      }
    }

    if (ageRaw) {
      const code = AGE_SYNONYMS[ageRaw];
      const opt = store.dimOptions.find((o) => o.category_id === 2 && o.code === code);
      if (opt) {
        optionIds.push(opt.id);
        presentCategories.add(2);
      } else {
        diagnostics.push(`Unrecognized age bracket "${raw[params.mapping.age_col]}"`);
        status = 'error';
      }
    }

    if (disRaw) {
      const code = DISABILITY_SYNONYMS[disRaw];
      const opt = store.dimOptions.find((o) => o.category_id === 3 && o.code === code);
      if (opt) {
        optionIds.push(opt.id);
        presentCategories.add(3);
      } else {
        diagnostics.push(`Unrecognized disability value "${raw[params.mapping.disability_col]}"`);
        status = 'error';
      }
    }

    // Trigger simulation: validate_datapoint() undeclared or missing required dimensions
    for (const catId of presentCategories) {
      if (!reqDims.some((d) => d.category_id === catId)) {
        const catName = store.dimCategories.find((c) => c.id === catId)?.name ?? String(catId);
        diagnostics.push(`Dimension "${catName}" not declared in indicator_dimension for ${indicator.code}`);
        status = 'error';
      }
    }
    for (const dim of reqDims.filter((d) => d.required)) {
      if (!presentCategories.has(dim.category_id)) {
        const catName = store.dimCategories.find((c) => c.id === dim.category_id)?.label ?? String(dim.category_id);
        diagnostics.push(`Missing required disaggregation dimension: ${catName}`);
        status = 'error';
      }
    }

    const valStr = raw[params.mapping.value_col] ?? '';
    const valNum = valStr === '' ? null : Number(valStr);
    if (indicator.measure !== 5 && (valNum === null || Number.isNaN(valNum) || valNum < 0)) {
      diagnostics.push(`Quantitative indicator ${indicator.code} requires non-negative value_num`);
      status = 'error';
    }
    if (indicator.measure === 2 && valNum !== null && (valNum < 0 || valNum > 100)) {
      diagnostics.push(`validate_datapoint(): Percentage value ${valNum} outside [0, 100]`);
      status = 'error';
    }

    for (const rule of rules) {
      if (valNum !== null) {
        if ((rule.min_value !== null && valNum < rule.min_value) || (rule.max_value !== null && valNum > rule.max_value)) {
          diagnostics.push(`${rule.severity.toUpperCase()}: ${rule.rule}`);
          if (rule.severity === 'error') status = 'error';
          else if (status !== 'error') status = 'warning';
        }
      }
    }

    const pStart = raw[params.mapping.period_start_col] || '2026-10-01';
    const pEnd = raw[params.mapping.period_end_col] || '2026-12-31';
    if (pEnd < pStart) {
      diagnostics.push('Period end_date must be >= start_date');
      status = 'error';
    }

    const parentResult = store.results.find((r) => r.id === indicator.result_id);
    const parentProject = parentResult ? store.projects.find((p) => p.id === parentResult.project_id) : null;
    if (parentProject && (pStart < parentProject.planned_start || pEnd > parentProject.planned_end)) {
      diagnostics.push(
        `Activity boundary guardrail: period (${pStart}..${pEnd}) falls outside ${parentProject.code} window (${parentProject.planned_start}..${parentProject.planned_end})`,
      );
      status = 'error';
    }

    // GiST overlap check against non-identical existing periods
    const overlap = existingPeriods.find(
      (ep) => !(ep.start_date === pStart && ep.end_date === pEnd) && pStart <= ep.end_date && pEnd >= ep.start_date,
    );
    if (overlap) {
      diagnostics.push(`GiST period overlap with existing window ${overlap.start_date}..${overlap.end_date}`);
      status = 'error';
    }

    const kindRaw = (raw[params.mapping.kind_col] || 'actual').toLowerCase();
    const kind: 'baseline' | 'target' | 'actual' =
      kindRaw === 'baseline' || kindRaw === 'target' ? kindRaw : 'actual';

    if (kind === 'baseline') {
      const yr = pStart.slice(0, 4);
      if (pStart !== `${yr}-01-01` || pEnd !== `${yr}-12-31`) {
        diagnostics.push('Baseline period must span a single calendar year (Jan 1 – Dec 31)');
        status = 'error';
      }
    }

    const locRef = raw[params.mapping.location_col] || '';
    const loc = store.locations.find((l) => l.ref === locRef || l.name === locRef) ?? null;
    if (locRef && !loc) {
      diagnostics.push(`Location ref "${locRef}" not found; defaulting to Global`);
      if (status === 'valid') status = 'warning';
    }

    const disagg = resolveOrCreateDisaggSet(store, optionIds, false);
    const ccy = raw[params.mapping.currency_col] || 'USD';
    const fxSample = ccy !== 'USD' ? `FX rate ${ccy}→USD: ${fxConvert(store, 1, ccy, 'USD', '2026-01-01').toFixed(4)}` : null;

    if (diagnostics.length === 0) {
      diagnostics.push(`Normalized cleanly into disagg_set('${disagg.canonical_key || 'total'}')`);
    }

    return {
      rowIndex: idx + 1,
      raw,
      resolved: {
        indicator_id: indicator.id,
        indicator_code: indicator.code,
        kind,
        period_start: pStart,
        period_end: pEnd,
        location_id: loc?.id ?? null,
        location_name: loc?.name ?? 'Global',
        disagg_canonical_key: disagg.canonical_key,
        disagg_labels: disagg.labels.length > 0 ? disagg.labels : ['Total (Unsegmented)'],
        option_ids: optionIds,
        value_num: valNum,
        fx_note: fxSample,
      },
      status,
      diagnostics,
    };
  });

  // Batch-level Disagg Sum == Total validation per (period_start, period_end, kind, location_name)
  if (indicator.measure === 1) {
    const groups = new Map<string, NormalizedPreviewRow[]>();
    for (const pr of previewRows) {
      const key = `${pr.resolved.period_start}|${pr.resolved.period_end}|${pr.resolved.kind}|${pr.resolved.location_name}`;
      const arr = groups.get(key) ?? [];
      arr.push(pr);
      groups.set(key, arr);
    }
    for (const group of groups.values()) {
      const totalRows = group.filter((r) => r.resolved.option_ids.length === 0 && r.resolved.value_num !== null);
      const sexRows = group.filter(
        (r) => (r.resolved.option_ids.includes(1) || r.resolved.option_ids.includes(2)) && r.resolved.value_num !== null,
      );
      if (totalRows.length > 0 && sexRows.length > 0) {
        const totalSum = totalRows.reduce((s, r) => s + (r.resolved.value_num ?? 0), 0);
        const sexSum = sexRows.reduce((s, r) => s + (r.resolved.value_num ?? 0), 0);
        if (Math.abs(totalSum - sexSum) > 0.01) {
          for (const row of [...totalRows, ...sexRows]) {
            row.status = 'error';
            row.diagnostics.push(
              `Disagg consistency failed: Total (${totalSum}) != sum of sex slices (${sexSum}) for ${row.resolved.location_name}.`,
            );
          }
        }
      }
    }
  }

  return {
    headers,
    previewRows,
    summary: {
      total: previewRows.length,
      valid: previewRows.filter((r) => r.status === 'valid').length,
      warning: previewRows.filter((r) => r.status === 'warning').length,
      error: previewRows.filter((r) => r.status === 'error').length,
    },
  };
}

export function commitNormalizedRows(
  store: CanonicalStore,
  params: {
    indicatorId: number;
    sourceSystemCode: string;
    recordedBy: string;
    rows: NormalizedPreviewRow[];
  },
): {committedCount: number; etlRunId: string; createdIds: number[]} {
  const etlRunId = `ETL-${new Date().toISOString().slice(0, 10)}-${Math.floor(100 + Math.random() * 900)}`;
  const sourceSys = store.sourceSystems.find((s) => s.code === params.sourceSystemCode) ?? store.sourceSystems[0];
  const createdIds: number[] = [];

  for (const row of params.rows) {
    if (row.status === 'error') continue;

    // Find or create period
    let period = store.periods.find(
      (p) =>
        p.indicator_id === params.indicatorId &&
        p.start_date === row.resolved.period_start &&
        p.end_date === row.resolved.period_end,
    );
    if (!period) {
      const pId = store.periods.reduce((m, p) => Math.max(m, p.id), 1) + 1;
      period = {
        id: pId,
        indicator_id: params.indicatorId,
        start_date: row.resolved.period_start,
        end_date: row.resolved.period_end,
        label: `${row.resolved.period_start.slice(0, 7)}..${row.resolved.period_end.slice(0, 7)}`,
      };
      store.periods.push(period);
    }

    const disagg = resolveOrCreateDisaggSet(store, row.resolved.option_ids, true);
    const nowIso = new Date().toISOString();

    const dpId = ++store.nextId;
    const newDp: Datapoint = {
      id: dpId,
      indicator_id: params.indicatorId,
      period_id: period.id,
      kind: row.resolved.kind,
      disagg_set_id: disagg.disagg_set_id,
      location_id: row.resolved.location_id,
      value_num: row.resolved.value_num,
      value_text: null,
      comment: `Ingested via ${sourceSys.name} (${etlRunId})`,
      baseline_year: row.resolved.kind === 'baseline' ? Number(row.resolved.period_start.slice(0, 4)) : null,
      dqa_status: 'submitted',
      verified_by: null,
      verified_at: null,
      recorded_by: params.recordedBy,
      created_at: nowIso,
      updated_at: nowIso,
      evidence_document_ids: [],
    };
    store.datapoints.push(newDp);
    store.datapointLineages.push({
      datapoint_id: dpId,
      source_system_id: sourceSys.id,
      source_ref: `${sourceSys.code}-ROW-${row.rowIndex}`,
      collected_at: nowIso,
      ingested_at: nowIso,
      transformed: true,
      transformation_note: `Normalized to disagg_set('${disagg.canonical_key || 'total'}')`,
      etl_run_id: etlRunId,
    });
    store.datapointAudits.unshift({
      id: store.datapointAudits.length + 1,
      datapoint_id: dpId,
      op: 'I',
      changed_at: nowIso,
      changed_by: params.recordedBy,
      old_row: null,
      new_row: {
        indicator_id: params.indicatorId,
        value_num: row.resolved.value_num,
        disagg_set: disagg.labels,
        dqa_status: 'submitted',
      },
    });
    createdIds.push(dpId);
  }

  return {committedCount: createdIds.length, etlRunId, createdIds};
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateIatiXml(
  store: CanonicalStore,
  projects: Project[],
  allowedDatapoints: Datapoint[],
  options?: {includeBudgets?: boolean; includeTransactions?: boolean},
): string {
  const includeBudgets = options?.includeBudgets ?? true;
  const includeTransactions = options?.includeTransactions ?? true;
  const generatedAt = new Date().toISOString();
  const dpSet = new Set(allowedDatapoints.map((d) => d.id));
  const orgMap = new Map(store.organisations.map((o) => [o.id, o]));
  const periodMap = new Map(store.periods.map((p) => [p.id, p]));
  const disaggMap = new Map(store.disaggSets.map((d) => [d.id, d]));

  const activitiesXml = projects
    .map((proj) => {
      const reportingOrg = orgMap.get(proj.org_id);
      const pOrgs = store.projectOrgs.filter((po) => po.project_id === proj.id);
      const pCountries = store.projectCountries.filter((pc) => pc.project_id === proj.id);
      const pSectors = store.projectSectors.filter((ps) => ps.project_id === proj.id);
      const pMarkers = store.projectMarkers.filter((pm) => pm.project_id === proj.id);
      const pBudgets = includeBudgets ? store.budgets.filter((b) => b.project_id === proj.id) : [];
      const pTxns = includeTransactions ? store.transactions.filter((t) => t.project_id === proj.id) : [];
      const pResults = store.results.filter((r) => r.project_id === proj.id);

      const participatingXml = pOrgs
        .map((po) => {
          const o = orgMap.get(po.org_id);
          return `      <participating-org ref="${escapeXml(o?.iati_org_id ?? '')}" role="${po.role}">
        <narrative>${escapeXml(o?.name ?? '')}</narrative>
      </participating-org>`;
        })
        .join('\n');

      const countriesXml = pCountries
        .map((pc) => `      <recipient-country code="${pc.country}" percentage="${pc.pct}"/>`)
        .join('\n');

      const sectorsXml = pSectors
        .map((ps) => `      <sector vocabulary="${ps.vocabulary}" code="${ps.code}" percentage="${ps.pct}"/>`)
        .join('\n');

      const markersXml = pMarkers
        .map((pm) => `      <policy-marker vocabulary="1" code="${pm.marker}" significance="${pm.significance}"/>`)
        .join('\n');

      const budgetsXml = pBudgets
        .map(
          (b) => `      <budget type="${b.type}" status="1">
        <period-start iso-date="${b.period_start}"/>
        <period-end iso-date="${b.period_end}"/>
        <value currency="${b.currency}" value-date="${b.value_date}">${b.value.toFixed(2)}</value>
      </budget>`,
        )
        .join('\n');

      const txnsXml = pTxns
        .map(
          (t) => `      <transaction ref="${escapeXml(t.ref)}">
        <transaction-type code="${t.type}"/>
        <transaction-date iso-date="${t.txn_date}"/>
        <value currency="${t.currency}" value-date="${t.value_date}">${t.value.toFixed(2)}</value>
        <description><narrative>${escapeXml(t.description)}</narrative></description>
        <flow-type code="${t.flow_type}"/>
        <finance-type code="${t.finance_type}"/>
        <aid-type code="${t.aid_type}"/>
      </transaction>`,
        )
        .join('\n');

      const resultsXml = pResults
        .map((res) => {
          const inds = store.indicators.filter((i) => i.result_id === res.id);
          const indsXml = inds
            .map((ind) => {
              const dps = store.datapoints.filter((d) => d.indicator_id === ind.id && dpSet.has(d.id));
              const baselines = dps.filter((d) => d.kind === 'baseline');
              const baselineXml = baselines
                .map(
                  (b) =>
                    `          <baseline year="${b.baseline_year ?? 2025}" value="${b.value_num ?? 0}"/>`,
                )
                .join('\n');

              const periodIds = Array.from(new Set(dps.filter((d) => d.kind !== 'baseline').map((d) => d.period_id)));
              const periodsXml = periodIds
                .map((pid) => {
                  const p = periodMap.get(pid);
                  if (!p) return '';
                  const pdps = dps.filter((d) => d.period_id === pid && d.kind !== 'baseline');
                  const entriesXml = pdps
                    .map((d) => {
                      const dis = disaggMap.get(d.disagg_set_id);
                      const dims = (dis?.option_ids ?? [])
                        .map((oid) => {
                          const opt = store.dimOptions.find((o) => o.id === oid);
                          const cat = opt ? store.dimCategories.find((c) => c.id === opt.category_id) : null;
                          return opt && cat ? `<dimension name="${cat.name}" value="${opt.code}"/>` : '';
                        })
                        .filter(Boolean)
                        .join('');
                      return dims
                        ? `            <${d.kind} value="${d.value_num ?? 0}">${dims}</${d.kind}>`
                        : `            <${d.kind} value="${d.value_num ?? 0}"/>`;
                    })
                    .join('\n');
                  return `          <period>
            <period-start iso-date="${p.start_date}"/>
            <period-end iso-date="${p.end_date}"/>
${entriesXml}
          </period>`;
                })
                .filter(Boolean)
                .join('\n');

              return `        <indicator measure="${ind.measure}" ascending="${ind.ascending ? 1 : 0}" aggregation-status="${ind.aggregation_status ? 1 : 0}">
          <title><narrative>${escapeXml(ind.title)}</narrative></title>
${baselineXml ? baselineXml + '\n' : ''}${periodsXml}
        </indicator>`;
            })
            .join('\n');

          return `      <result type="${res.type}" aggregation-status="1">
        <title><narrative>${escapeXml(res.title)}</narrative></title>
${indsXml}
      </result>`;
        })
        .join('\n');

      const sections = [
        participatingXml,
        countriesXml,
        sectorsXml,
        markersXml,
        budgetsXml,
        txnsXml,
        resultsXml,
      ].filter((s) => s.trim().length > 0);

      return `  <iati-activity xml:lang="en" default-currency="${proj.default_currency}" hierarchy="${proj.hierarchy}" humanitarian="${proj.humanitarian ? 1 : 0}">
    <iati-identifier>${escapeXml(proj.iati_identifier)}</iati-identifier>
    <reporting-org ref="${escapeXml(reportingOrg?.iati_org_id ?? '')}" type="21">
      <narrative>${escapeXml(reportingOrg?.name ?? '')}</narrative>
    </reporting-org>
    <title><narrative>${escapeXml(proj.title)}</narrative></title>
    <activity-status code="${proj.status}"/>
    <activity-date type="1" iso-date="${proj.planned_start}"/>
    ${proj.actual_start ? `<activity-date type="2" iso-date="${proj.actual_start}"/>` : ''}
    <activity-date type="3" iso-date="${proj.planned_end}"/>
${sections.join('\n')}
  </iati-activity>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<iati-activities version="2.03" generated-datetime="${generatedAt}">
${activitiesXml}
</iati-activities>`;
}
