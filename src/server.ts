import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import {join} from 'node:path';
import {createSeedStore} from './server/seed-data';
import {
  buildRedactionManifest,
  composeStakeholderReport,
  computeBeneficiaryReach,
  computeDonorFinancialReport,
  computeFundingSummary,
  computeIndicatorVariance,
  computeOutcomeTiers,
  computeScheduleVariance,
  getGovernanceViewForUser,
  getScopedDatapoints,
  getScopedProjects,
  resolveUser,
} from './server/rbac-engine';
import {
  PARTNER_PRESETS,
  commitNormalizedRows,
  generateIatiXml,
  previewNormalization,
} from './server/normalization-engine';
import {
  DOTNET_11_SPEC_FILES,
  MODULAR_MONOLITH_MODULES,
  SCHEMA_ENUMS_AND_DOMAINS,
  SCHEMA_TABLES,
  SCHEMA_TRIGGERS_AND_VIEWS,
} from './server/schema-spec';
import {
  computeAbcPlan,
  computeDynamic5EsVfm,
  validateActivitySchedule,
  validateDacSectorsSum100,
  validateDatapointRules,
  validateDqaTransition,
  validatePeriodBounds,
  validateResultParentAcyclic,
} from './server/domain-rules';
import {
  AbcActivityStatus,
  AbcCostCategory,
  AccessAuditAction,
  ActionStatus,
  ComplaintCategory,
  ComplaintSeverity,
  ComplaintStatus,
  ConsentStatus,
  DacCriterion,
  DatapointKind,
  DqaStatus,
  EvaluationStatus,
  EvidenceCertainty,
  FeedbackChannel,
  FindingKind,
  RegionKey,
  ResponseStatus,
  RiskStatus,
  TocEvidenceStrength,
  TocSphere,
  TocStage,
  UserRole,
} from './server/types';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
app.use(express.json({limit: '2mb'}));
const angularApp = new AngularNodeAppEngine();

const store = createSeedStore();

function getReqContext(req: express.Request) {
  const roleHeader = (req.header('x-user-role') || req.query['role'] || 'project_manager') as string;
  const regionParam = ((req.query['region'] as string) || 'ALL') as RegionKey;
  const currency = ((req.query['currency'] as string) || 'USD').toUpperCase();
  const user = resolveUser(store, roleHeader);
  return {user, region: regionParam, currency};
}

function resolveAuditDomain(path: string): {domain: string; resourceId: string | null} {
  const idMatch = path.match(/\/(\d+)(?:\/|$)/);
  const resourceId = idMatch ? `#${idMatch[1]}` : null;

  if (path.startsWith('/api/dashboard')) return {domain: 'Executive Dashboard', resourceId};
  if (path.startsWith('/api/activities') || path.startsWith('/api/risks')) return {domain: 'Projects & DAC Sectors', resourceId};
  if (path.startsWith('/api/theory-of-change')) return {domain: 'Theory of Change', resourceId};
  if (
    path.startsWith('/api/logframes') ||
    path.startsWith('/api/results') ||
    path.startsWith('/api/assumptions') ||
    path.startsWith('/api/indicators') ||
    path.startsWith('/api/periods') ||
    path.startsWith('/api/datapoints/matrix')
  ) {
    return {domain: 'Results & Logframes', resourceId};
  }
  if (path.includes('/dqa')) return {domain: 'DQA & Evidence Gate', resourceId};
  if (path.startsWith('/api/data-ops') || path.startsWith('/api/data-tables')) return {domain: 'Data Collection & ETL', resourceId};
  if (path.startsWith('/api/finance')) return {domain: 'Finance & 5Es VfM', resourceId};
  if (
    path.startsWith('/api/evaluations') ||
    path.startsWith('/api/recommendations') ||
    path.startsWith('/api/actions') ||
    path.startsWith('/api/learning-logs')
  ) {
    return {domain: 'Evaluations & Learning', resourceId};
  }
  if (path.startsWith('/api/iati')) return {domain: 'IATI Schema & Export', resourceId};
  if (path.startsWith('/api/reports')) return {domain: 'Stakeholder Reports', resourceId};
  if (
    path.startsWith('/api/governance') ||
    path.startsWith('/api/beneficiaries') ||
    path.startsWith('/api/complaints')
  ) {
    return {domain: 'PII & AAP Governance', resourceId};
  }
  return {domain: 'Platform API', resourceId};
}

app.use('/api', (req, res, next) => {
  const reqPath = req.originalUrl.split('?')[0];
  if (
    reqPath === '/api/context' ||
    reqPath === '/api/spec/catalog' ||
    reqPath === '/api/governance/access-audit'
  ) {
    next();
    return;
  }

  res.on('finish', () => {
    const {user, region, currency} = getReqContext(req);
    const status = res.statusCode;
    const {domain, resourceId} = resolveAuditDomain(reqPath);

    let action: AccessAuditAction = 'READ';
    if (status === 403 || status === 422) {
      action = 'DENIED';
    } else if (reqPath.startsWith('/api/iati/export') || reqPath.startsWith('/api/reports/generate')) {
      action = 'EXPORT';
    } else if (req.method === 'POST') {
      action = reqPath.includes('/dqa') ? 'UPDATE' : 'CREATE';
    } else if (req.method === 'PATCH' || req.method === 'PUT') {
      action = 'UPDATE';
    }

    const isRedactedRole =
      user.role === 'donor' ||
      user.role === 'viewer' ||
      user.role === 'finance' ||
      user.role === 'data_entry' ||
      user.role === 'evaluator';

    const outcome: 'allowed' | 'redacted' | 'denied' =
      status >= 400 ? 'denied' : action === 'READ' || action === 'EXPORT' ? (isRedactedRole ? 'redacted' : 'allowed') : 'allowed';

    const summary =
      action === 'DENIED'
        ? `Blocked ${req.method} on ${domain} (${status})`
        : action === 'EXPORT'
          ? `Exported ${domain} (${currency}, ${region})`
          : action === 'CREATE'
            ? `Created record in ${domain}${resourceId ? ' (' + resourceId + ')' : ''}`
            : action === 'UPDATE'
              ? `Modified ${domain}${resourceId ? ' (' + resourceId + ')' : ''}`
              : `Accessed ${domain} (${currency}, ${region})`;

    store.accessAuditLogs.unshift({
      id: ++store.nextId,
      timestamp: new Date().toISOString(),
      role: user.role,
      actor_email: user.email,
      actor_name: user.full_name,
      action,
      resource_domain: domain,
      resource_id: resourceId,
      endpoint: `${req.method} ${reqPath}`,
      http_status: status,
      outcome,
      summary,
    });
    if (store.accessAuditLogs.length > 250) {
      store.accessAuditLogs.length = 250;
    }
  });

  next();
});

// 1. Context & Roles
app.get('/api/context', (req, res) => {
  const {user, region, currency} = getReqContext(req);
  res.json({
    activeUser: user,
    users: store.users,
    regions: [
      {key: 'ALL', label: 'All Regions'},
      {key: 'EAST_AFRICA', label: 'East Africa'},
      {key: 'SOUTH_ASIA', label: 'South Asia'},
      {key: 'LATIN_AMERICA', label: 'Latin America'},
      {key: 'MENA', label: 'MENA'},
    ],
    currencies: ['USD', 'EUR', 'GBP'],
    activeRegion: region,
    activeCurrency: currency,
  });
});

// 2. Module 1A: Executive Dashboard
app.get('/api/dashboard', (req, res) => {
  const {user, region, currency} = getReqContext(req);
  const projects = getScopedProjects(store, user, region);
  const projectIds = new Set(projects.map((p) => p.id));
  const {datapoints, suppressedCount} = getScopedDatapoints(store, user, projectIds);

  const funding = user.role === 'data_entry' ? [] : computeFundingSummary(store, projects, currency);
  const donorFinancials =
    user.role === 'donor' || user.role === 'finance' || user.role === 'admin' || user.role === 'project_manager'
      ? computeDonorFinancialReport(store, projects, currency)
      : [];
  const indicatorVariance = computeIndicatorVariance(store, projects, datapoints);
  const scheduleVariance = computeScheduleVariance(projects);
  const beneficiaryReach = computeBeneficiaryReach(store, projects, datapoints);
  const outcomeTiers = computeOutcomeTiers(store, indicatorVariance);
  const scopedComplaints = store.complaints.filter((c) => projectIds.has(c.project_id) && !c.is_safeguarding);
  const aapSummary = {
    totalFeedback: scopedComplaints.length,
    resolvedFeedback: scopedComplaints.filter((c) => c.status === 'resolved' || c.status === 'closed').length,
  };
  const vfmIndicators =
    user.role === 'data_entry' || user.role === 'viewer'
      ? []
      : computeDynamic5EsVfm(store, projectIds, currency).map((v) => ({
          id: v.id,
          dimension: v.dimension,
          name: v.name,
          unit_cost: v.live_unit_cost,
          unit: v.unit,
          currency: v.display_currency,
          note: v.note,
        }));

  const locations = store.locations
    .filter((l) => region === 'ALL' || l.region === region)
    .map((loc) => {
      const locDps = datapoints.filter((d) => d.location_id === loc.id && d.kind === 'actual');
      const totalReach = locDps.reduce((s, d) => s + (d.value_num ?? 0), 0);
      const regionProjects = projects.filter((p) => p.region === loc.region);
      return {
        ...loc,
        project_count: regionProjects.length,
        datapoint_count: locDps.length,
        measured_sum: Math.round(totalReach),
      };
    });

  const totalBudget = funding.reduce((s, f) => s + f.budget_total, 0);
  const totalSpent = funding.reduce((s, f) => s + f.spent, 0);
  const achievedCount = indicatorVariance.filter((i) => i.status === 'achieved').length;
  const avgAttainment =
    indicatorVariance.length > 0
      ? Number(
          (
            indicatorVariance.reduce((s, i) => s + Math.min(i.pct_achieved, 120), 0) /
            indicatorVariance.length
          ).toFixed(1),
        )
      : 0;
  const pendingDqa = datapoints.filter((d) => d.dqa_status === 'submitted' || d.dqa_status === 'draft').length;

  const events = [];
  if (suppressedCount > 0) {
    events.push({
      domain: 'datapoint',
      rule: `DQA visibility gate for '${user.role}'`,
      affected_count: suppressedCount,
      action: 'filtered' as const,
    });
  }
  if (user.role === 'data_entry') {
    events.push({
      domain: 'funding_summary',
      rule: 'Financial budgets hidden from Field Staff (data_entry)',
      affected_count: projects.length,
      action: 'suppressed' as const,
    });
  }
  if (user.role === 'viewer') {
    events.push({
      domain: 'finance & pii',
      rule: 'Internal line budgets and beneficiary PII stripped for Community / Beneficiary view',
      affected_count: donorFinancials.length + store.beneficiaries.length,
      action: 'suppressed' as const,
    });
  }

  res.json({
    kpis: {
      projectsCount: projects.length,
      totalBudget,
      totalSpent,
      burnRatePct: totalBudget > 0 ? Number(((100 * totalSpent) / totalBudget).toFixed(1)) : 0,
      avgAttainmentPct: avgAttainment,
      achievedIndicators: achievedCount,
      totalIndicators: indicatorVariance.length,
      pendingDqa,
    },
    projects,
    locations,
    funding,
    donorFinancials: user.role === 'viewer' ? [] : donorFinancials,
    indicatorVariance,
    scheduleVariance,
    beneficiaryReach,
    outcomeTiers,
    aapSummary,
    vfmIndicators,
    redactionManifest: buildRedactionManifest(store, user, events),
  });
});

// 2B. Module 1B & 1C: Activity Charters, DAC Sectors (100% Sum Rule) & Risk Register
app.get('/api/activities', (req, res) => {
  const {user, region} = getReqContext(req);
  const projects = getScopedProjects(store, user, region);
  const schedMap = new Map(computeScheduleVariance(projects).map((s) => [s.project_id, s]));
  const orgMap = new Map(store.organisations.map((o) => [o.id, o]));
  const resultMap = new Map(store.results.map((r) => [r.id, r]));

  const activities = projects.map((p) => {
    const orgs = store.projectOrgs
      .filter((po) => po.project_id === p.id)
      .map((po) => ({
        role: po.role,
        org_id: po.org_id,
        name: orgMap.get(po.org_id)?.name ?? '',
        iati_org_id: orgMap.get(po.org_id)?.iati_org_id ?? '',
      }));
    const sectors = store.projectSectors.filter((s) => s.project_id === p.id);
    const markers = store.projectMarkers.filter((m) => m.project_id === p.id);
    const countries = store.projectCountries.filter((c) => c.project_id === p.id);
    const risks = store.projectRisks
      .filter((rk) => rk.project_id === p.id)
      .map((rk) => ({
        ...rk,
        linked_result_code: rk.linked_result_id ? resultMap.get(rk.linked_result_id)?.code ?? null : null,
      }));
    const results = store.results.filter((r) => r.project_id === p.id).map((r) => ({id: r.id, code: r.code, title: r.title}));

    return {
      project: p,
      schedule: schedMap.get(p.id) ?? null,
      orgs,
      sectors,
      markers,
      countries,
      risks,
      results,
    };
  });

  res.json({
    activities,
    dacCodelist: store.codelists.filter((c) => c.list === '1'),
    canEdit: user.role === 'admin' || user.role === 'project_manager',
  });
});

app.patch('/api/activities/:id/status', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot update activity charter or schedule.`});
    return;
  }
  const projectId = Number(req.params['id']);
  const proj = store.projects.find((p) => p.id === projectId);
  if (!proj) {
    res.status(404).json({error: 'Activity not found.'});
    return;
  }
  const body = req.body as {
    status?: 1 | 2 | 3 | 4 | 5 | 6;
    planned_start?: string;
    planned_end?: string;
    actual_start?: string | null;
    actual_end?: string | null;
  };
  const plannedStart = body.planned_start ?? proj.planned_start;
  const plannedEnd = body.planned_end ?? proj.planned_end;
  const actualStart = body.actual_start !== undefined ? body.actual_start : proj.actual_start;
  const actualEnd = body.actual_end !== undefined ? body.actual_end : proj.actual_end;

  const errors = validateActivitySchedule(store, projectId, plannedStart, plannedEnd, actualStart, actualEnd);
  if (errors.length > 0) {
    res.status(422).json({error: errors[0].message, errors});
    return;
  }

  if (body.status) proj.status = body.status;
  proj.planned_start = plannedStart;
  proj.planned_end = plannedEnd;
  proj.actual_start = actualStart || null;
  proj.actual_end = actualEnd || null;
  res.json(proj);
});

app.put('/api/activities/:id/sectors', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot modify DAC sector allocations.`});
    return;
  }
  const projectId = Number(req.params['id']);
  const proj = store.projects.find((p) => p.id === projectId);
  if (!proj) {
    res.status(404).json({error: 'Activity not found.'});
    return;
  }
  const {sectors} = req.body as {sectors: {code: string; name: string; pct: number}[]};
  const errors = validateDacSectorsSum100(sectors ?? []);
  if (errors.length > 0) {
    res.status(422).json({error: errors[0].message, errors});
    return;
  }

  store.projectSectors = store.projectSectors.filter((s) => s.project_id !== projectId);
  for (const s of sectors) {
    const codelistItem = store.codelists.find((c) => c.list === '1' && c.code === s.code);
    store.projectSectors.push({
      project_id: projectId,
      vocabulary: '1',
      code: s.code,
      name: codelistItem?.name ?? s.name,
      pct: Number(s.pct),
    });
  }
  res.json(store.projectSectors.filter((s) => s.project_id === projectId));
});

app.post('/api/activities/:id/risks', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot log project risks.`});
    return;
  }
  const projectId = Number(req.params['id']);
  const body = req.body as {
    category: string;
    description: string;
    likelihood: number;
    impact: number;
    residual_likelihood?: number;
    residual_impact?: number;
    mitigation: string;
    owner?: string;
    linked_result_id?: number | null;
  };
  if (!body.description?.trim()) {
    res.status(422).json({error: 'Risk description is required.'});
    return;
  }
  const likelihood = Math.min(5, Math.max(1, Math.round(Number(body.likelihood) || 3)));
  const impact = Math.min(5, Math.max(1, Math.round(Number(body.impact) || 3)));
  const residualLikelihood = Math.min(
    5,
    Math.max(1, Math.round(Number(body.residual_likelihood ?? likelihood) || likelihood)),
  );
  const residualImpact = Math.min(
    5,
    Math.max(1, Math.round(Number(body.residual_impact ?? impact) || impact)),
  );
  const seq = store.projectRisks.filter((r) => r.project_id === projectId).length + 1;
  const created = {
    id: ++store.nextId,
    project_id: projectId,
    seq,
    category: body.category || 'Operational',
    description: body.description.trim(),
    likelihood,
    impact,
    residual_likelihood: residualLikelihood,
    residual_impact: residualImpact,
    mitigation: body.mitigation?.trim() || 'Mitigation under review',
    owner: body.owner?.trim() || user.full_name,
    status: 'open' as RiskStatus,
    linked_result_id: body.linked_result_id ? Number(body.linked_result_id) : null,
  };
  store.projectRisks.push(created);
  res.status(201).json(created);
});

app.patch('/api/risks/:id', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot update risk status.`});
    return;
  }
  const risk = store.projectRisks.find((r) => r.id === Number(req.params['id']));
  if (!risk) {
    res.status(404).json({error: 'Risk record not found.'});
    return;
  }
  const body = req.body as {
    status?: RiskStatus;
    mitigation?: string;
    category?: string;
    description?: string;
    owner?: string;
    likelihood?: number;
    impact?: number;
    residual_likelihood?: number;
    residual_impact?: number;
    linked_result_id?: number | null;
  };
  if (body.status) risk.status = body.status;
  if (body.mitigation !== undefined) risk.mitigation = body.mitigation.trim() || risk.mitigation;
  if (body.category) risk.category = body.category;
  if (body.description !== undefined && body.description.trim()) risk.description = body.description.trim();
  if (body.owner !== undefined && body.owner.trim()) risk.owner = body.owner.trim();
  if (body.likelihood !== undefined) {
    risk.likelihood = Math.min(5, Math.max(1, Math.round(Number(body.likelihood) || risk.likelihood)));
  }
  if (body.impact !== undefined) {
    risk.impact = Math.min(5, Math.max(1, Math.round(Number(body.impact) || risk.impact)));
  }
  if (body.residual_likelihood !== undefined) {
    risk.residual_likelihood = Math.min(
      5,
      Math.max(1, Math.round(Number(body.residual_likelihood) || risk.residual_likelihood)),
    );
  }
  if (body.residual_impact !== undefined) {
    risk.residual_impact = Math.min(
      5,
      Math.max(1, Math.round(Number(body.residual_impact) || risk.residual_impact)),
    );
  }
  if (body.linked_result_id !== undefined) {
    risk.linked_result_id = body.linked_result_id ? Number(body.linked_result_id) : null;
  }
  res.json(risk);
});

// 3. Module 2: Results, Logframes, Assumptions, Periods & Matrix Entry
app.get('/api/logframes', (req, res) => {
  const {user, region} = getReqContext(req);
  const projects = getScopedProjects(store, user, region);
  const projectIds = new Set(projects.map((p) => p.id));
  const {datapoints} = getScopedDatapoints(store, user, projectIds);
  const disaggMap = new Map(store.disaggSets.map((d) => [d.id, d]));
  const periodMap = new Map(store.periods.map((p) => [p.id, p]));

  const logframes = projects.map((proj) => {
    const results = store.results
      .filter((r) => r.project_id === proj.id)
      .map((r) => {
        const assumptions = store.resultAssumptions.filter((a) => a.result_id === r.id);
        const indicators = store.indicators
          .filter((i) => i.result_id === r.id)
          .map((ind) => {
            const indDps = datapoints
              .filter((d) => d.indicator_id === ind.id)
              .map((dp) => ({
                ...dp,
                disagg_label: disaggMap.get(dp.disagg_set_id)?.labels.join(' · ') ?? 'Total',
                period_label: periodMap.get(dp.period_id)?.label ?? '',
              }));
            const dims = store.indicatorDimensions
              .filter((d) => d.indicator_id === ind.id)
              .map((d) => ({
                ...d,
                name: store.dimCategories.find((c) => c.id === d.category_id)?.label ?? '',
              }));
            const agg = store.indicatorAggregations.find((a) => a.indicator_id === ind.id) ?? null;
            const rules = store.indicatorValidationRules.filter((vr) => vr.indicator_id === ind.id);
            const periods = store.periods.filter((p) => p.indicator_id === ind.id);
            return {...ind, datapoints: indDps, dimensions: dims, aggregation: agg, validationRules: rules, periods};
          });
        return {...r, assumptions, indicators};
      });

    const risks = store.projectRisks.filter((rk) => rk.project_id === proj.id);
    const sectors = store.projectSectors.filter((s) => s.project_id === proj.id);
    const markers = store.projectMarkers.filter((m) => m.project_id === proj.id);
    const tags = store.projectTags.filter((t) => t.project_id === proj.id);

    return {project: proj, results, risks, sectors, markers, tags};
  });

  res.json({
    logframes,
    templates: store.indicatorTemplates,
    disaggSets: store.disaggSets,
    locations: store.locations,
    canEdit: user.role === 'admin' || user.role === 'project_manager',
    canSubmitMatrix: user.role === 'admin' || user.role === 'project_manager' || user.role === 'data_entry',
  });
});

// 3B. Module 2B: Theory of Change (Causal Pathways, Assumptions & Evidence Strength)
app.get('/api/theory-of-change', (req, res) => {
  const {user, region} = getReqContext(req);
  const projects = getScopedProjects(store, user, region);
  const projectIds = new Set(projects.map((p) => p.id));
  const {datapoints} = getScopedDatapoints(store, user, projectIds);
  const indicatorVariance = computeIndicatorVariance(store, projects, datapoints);

  const resultMap = new Map(store.results.map((r) => [r.id, r]));
  const assumptionMap = new Map(store.resultAssumptions.map((a) => [a.id, a]));

  const bundles = projects.map((proj) => {
    const projResults = store.results.filter((r) => r.project_id === proj.id);
    const projAssumptions = store.resultAssumptions.filter((a) =>
      projResults.some((r) => r.id === a.result_id),
    );
    const projRisks = store.projectRisks.filter((rk) => rk.project_id === proj.id);

    const nodes = store.tocNodes
      .filter((n) => n.project_id === proj.id)
      .map((n) => {
        const linkedResult = n.linked_result_id ? resultMap.get(n.linked_result_id) ?? null : null;
        const resultIndIds = linkedResult
          ? store.indicators.filter((i) => i.result_id === linkedResult.id).map((i) => i.id)
          : [];
        const indMetrics = indicatorVariance.filter((iv) => resultIndIds.includes(iv.indicator_id));
        const attainmentPct =
          indMetrics.length > 0
            ? Number((indMetrics.reduce((s, m) => s + Math.min(m.pct_achieved, 120), 0) / indMetrics.length).toFixed(1))
            : null;
        const linkedRisks = linkedResult
          ? projRisks.filter((rk) => rk.linked_result_id === linkedResult.id)
          : [];
        return {
          ...n,
          linked_result_code: linkedResult?.code ?? null,
          linked_result_title: linkedResult?.title ?? null,
          indicator_count: resultIndIds.length,
          attainment_pct: attainmentPct,
          risk_count: linkedRisks.length,
        };
      });

    const edges = store.tocEdges
      .filter((e) => e.project_id === proj.id)
      .map((e) => {
        const assumption = e.assumption_id ? assumptionMap.get(e.assumption_id) ?? null : null;
        return {
          ...e,
          assumption_statement: assumption?.statement ?? null,
          assumption_holds: assumption ? assumption.holds : null,
        };
      });

    return {
      project: proj,
      nodes,
      edges,
      results: projResults.map((r) => ({id: r.id, code: r.code, type: r.type, title: r.title})),
      assumptions: projAssumptions,
      risks: projRisks,
    };
  });

  res.json({
    canEdit: user.role === 'admin' || user.role === 'project_manager',
    projects: bundles,
  });
});

app.post('/api/theory-of-change/nodes', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot modify Theory of Change pathways.`});
    return;
  }
  const body = req.body as {
    project_id: number;
    stage: TocStage;
    sphere: TocSphere;
    code: string;
    title: string;
    narrative: string;
    linked_result_id?: number | null;
  };
  const projectId = Number(body.project_id);
  const proj = store.projects.find((p) => p.id === projectId);
  if (!proj) {
    res.status(404).json({error: 'Project not found.'});
    return;
  }
  if (!body.code?.trim() || !body.title?.trim()) {
    res.status(422).json({error: 'ToC node code and title are required.'});
    return;
  }
  const stage: TocStage = body.stage || 'output';
  const sphere: TocSphere =
    body.sphere || (stage === 'outcome' ? 'influence' : stage === 'impact' ? 'interest' : 'control');

  const created = {
    id: ++store.nextId,
    project_id: projectId,
    stage,
    sphere,
    code: body.code.trim().toUpperCase(),
    title: body.title.trim(),
    narrative: body.narrative?.trim() || body.title.trim(),
    linked_result_id: body.linked_result_id ? Number(body.linked_result_id) : null,
  };
  store.tocNodes.push(created);
  res.status(201).json(created);
});

app.post('/api/theory-of-change/edges', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot link Theory of Change nodes.`});
    return;
  }
  const body = req.body as {
    project_id: number;
    from_node_id: number;
    to_node_id: number;
    mechanism: string;
    evidence_strength: TocEvidenceStrength;
    assumption_id?: number | null;
  };
  const projectId = Number(body.project_id);
  const fromId = Number(body.from_node_id);
  const toId = Number(body.to_node_id);
  if (fromId === toId) {
    res.status(422).json({error: 'Causal link cannot connect a ToC node to itself.'});
    return;
  }
  const fromNode = store.tocNodes.find((n) => n.id === fromId && n.project_id === projectId);
  const toNode = store.tocNodes.find((n) => n.id === toId && n.project_id === projectId);
  if (!fromNode || !toNode) {
    res.status(422).json({error: 'Both source and target ToC nodes must belong to the same project.'});
    return;
  }
  if (!body.mechanism?.trim()) {
    res.status(422).json({error: 'Causal mechanism rationale is required.'});
    return;
  }

  // Acyclic check: verify toId cannot already reach fromId
  const visited = new Set<number>([toId]);
  const queue: number[] = [toId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === fromId) {
      res.status(422).json({error: 'toc_no_cycle() constraint triggered: causal link creates a circular loop.'});
      return;
    }
    for (const edge of store.tocEdges) {
      if (edge.project_id === projectId && edge.from_node_id === curr && !visited.has(edge.to_node_id)) {
        visited.add(edge.to_node_id);
        queue.push(edge.to_node_id);
      }
    }
  }

  const created = {
    id: ++store.nextId,
    project_id: projectId,
    from_node_id: fromId,
    to_node_id: toId,
    mechanism: body.mechanism.trim(),
    evidence_strength: body.evidence_strength || 'moderate',
    assumption_id: body.assumption_id ? Number(body.assumption_id) : null,
  };
  store.tocEdges.push(created);
  res.status(201).json(created);
});

app.delete('/api/theory-of-change/edges/:id', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot remove causal links.`});
    return;
  }
  const id = Number(req.params['id']);
  const idx = store.tocEdges.findIndex((e) => e.id === id);
  if (idx === -1) {
    res.status(404).json({error: 'Causal link not found.'});
    return;
  }
  store.tocEdges.splice(idx, 1);
  res.json({ok: true, deletedId: id});
});

app.delete('/api/theory-of-change/nodes/:id', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot delete ToC nodes.`});
    return;
  }
  const id = Number(req.params['id']);
  const idx = store.tocNodes.findIndex((n) => n.id === id);
  if (idx === -1) {
    res.status(404).json({error: 'ToC node not found.'});
    return;
  }
  store.tocNodes.splice(idx, 1);
  store.tocEdges = store.tocEdges.filter((e) => e.from_node_id !== id && e.to_node_id !== id);
  res.json({ok: true, deletedId: id});
});

app.post('/api/results', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot modify results chains.`});
    return;
  }
  const {project_id, parent_result_id, code, type, title} = req.body as {
    project_id: number;
    parent_result_id: number | null;
    code: string;
    type: 1 | 2 | 3 | 9;
    title: string;
  };
  if (!title?.trim() || !code?.trim()) {
    res.status(422).json({error: 'Result code and title are required.'});
    return;
  }
  const errors = validateResultParentAcyclic(store, Number(project_id), null, parent_result_id ? Number(parent_result_id) : null);
  if (errors.length > 0) {
    res.status(422).json({error: errors[0].message, errors});
    return;
  }
  const created = {
    id: ++store.nextId,
    project_id: Number(project_id),
    parent_result_id: parent_result_id ? Number(parent_result_id) : null,
    code: code.trim().toUpperCase(),
    type: Number(type) as 1 | 2 | 3 | 9,
    title: title.trim(),
  };
  store.results.push(created);
  res.status(201).json(created);
});

app.patch('/api/assumptions/:id', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot verify result assumptions.`});
    return;
  }
  const assumption = store.resultAssumptions.find((a) => a.id === Number(req.params['id']));
  if (!assumption) {
    res.status(404).json({error: 'Result assumption not found.'});
    return;
  }
  const {holds} = req.body as {holds: boolean};
  assumption.holds = Boolean(holds);
  assumption.verified_at = new Date().toISOString().slice(0, 10);
  res.json(assumption);
});

app.post('/api/indicators/instantiate', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot modify results frameworks.`});
    return;
  }
  const {resultId, templateId} = req.body as {resultId: number; templateId: number};
  const tpl = store.indicatorTemplates.find((t) => t.id === templateId);
  const resObj = store.results.find((r) => r.id === resultId);
  if (!tpl || !resObj) {
    res.status(404).json({error: 'Result or indicator template not found.'});
    return;
  }
  const suffix = store.indicators.filter((i) => i.result_id === resultId).length + 1;
  const existingCode = store.indicators.some((i) => i.result_id === resultId && i.code === tpl.code);
  const code = existingCode ? `${tpl.code}_${suffix}` : tpl.code;
  const newId = ++store.nextId;
  const created = {
    id: newId,
    result_id: resultId,
    code,
    title: tpl.title,
    definition: `Instantiated from template ${tpl.code}`,
    measure: tpl.measure,
    unit: tpl.unit,
    numerator_def: tpl.numerator_def,
    denominator_def: tpl.denominator_def,
    method: 'Standard template protocol',
    ascending: tpl.ascending,
    aggregation_status: true,
    frequency: tpl.frequency,
    data_source: 'Collection Round',
    responsible_person: user.full_name,
    sdg_indicator: tpl.sdg_target ? `${tpl.sdg_target}.1` : null,
  };
  store.indicators.push(created);
  for (const dimName of tpl.required_dimensions) {
    const cat = store.dimCategories.find((c) => c.name === dimName);
    if (cat) {
      store.indicatorDimensions.push({indicator_id: newId, category_id: cat.id, required: true});
    }
  }
  res.status(201).json(created);
});

app.post('/api/periods', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot create reporting periods.`});
    return;
  }
  const {indicator_id, start_date, end_date, label} = req.body as {
    indicator_id: number;
    start_date: string;
    end_date: string;
    label: string;
  };
  const errors = validatePeriodBounds(store, Number(indicator_id), start_date, end_date);
  if (errors.length > 0) {
    res.status(422).json({error: errors[0].message, errors});
    return;
  }
  const created = {
    id: store.periods.reduce((m, p) => Math.max(m, p.id), 1) + 1,
    indicator_id: Number(indicator_id),
    start_date,
    end_date,
    label: label?.trim() || `${start_date.slice(0, 7)}..${end_date.slice(0, 7)}`,
  };
  store.periods.push(created);
  res.status(201).json(created);
});

app.post('/api/datapoints/matrix', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager' && user.role !== 'data_entry') {
    res.status(403).json({error: `Role '${user.role}' cannot enter matrix datapoints.`});
    return;
  }
  const body = req.body as {
    indicator_id: number;
    period_id: number;
    kind: DatapointKind;
    disagg_set_id: number;
    location_id: number | null;
    value_num: number | null;
    value_text: string | null;
    comment: string | null;
  };
  const parsedInput = {
    indicator_id: Number(body.indicator_id),
    period_id: Number(body.period_id),
    kind: body.kind,
    disagg_set_id: Number(body.disagg_set_id) || 1,
    location_id: body.location_id ? Number(body.location_id) : null,
    value_num: body.value_num !== null && body.value_num !== undefined ? Number(body.value_num) : null,
    value_text: body.value_text || null,
  };
  const errors = validateDatapointRules(store, parsedInput);
  if (errors.length > 0) {
    res.status(422).json({error: errors[0].message, errors});
    return;
  }

  const nowIso = new Date().toISOString();
  const period = store.periods.find((p) => p.id === parsedInput.period_id);
  const dpId = ++store.nextId;
  const created = {
    id: dpId,
    ...parsedInput,
    comment: body.comment?.trim() || 'Direct period matrix submission',
    baseline_year: parsedInput.kind === 'baseline' && period ? Number(period.start_date.slice(0, 4)) : null,
    dqa_status: 'submitted' as DqaStatus,
    verified_by: null,
    verified_at: null,
    recorded_by: user.full_name,
    created_at: nowIso,
    updated_at: nowIso,
    evidence_document_ids: [],
  };
  store.datapoints.push(created);
  store.datapointAudits.unshift({
    id: store.datapointAudits.length + 1,
    datapoint_id: dpId,
    op: 'I',
    changed_at: nowIso,
    changed_by: user.email,
    old_row: null,
    new_row: {kind: created.kind, value_num: created.value_num, dqa_status: 'submitted'},
  });
  res.status(201).json(created);
});

// 4. Module 3: Data Operations, Collection Rounds, Multi-NGO Normalization & DQA
app.get('/api/data-tables/presets', (req, res) => {
  const {user, region} = getReqContext(req);
  const projects = getScopedProjects(store, user, region);
  const projectIds = new Set(projects.map((p) => p.id));
  const canIngest = user.role === 'admin' || user.role === 'project_manager' || user.role === 'data_entry';
  const availableDocs = store.documents.filter((d) => d.access !== 'confidential' || user.role === 'admin');
  res.json({
    canIngest,
    activeRole: user.role,
    presets: PARTNER_PRESETS,
    indicators: store.indicators.map((i) => ({id: i.id, code: i.code, title: i.title, unit: i.unit, measure: i.measure})),
    collectionRounds: store.collectionRounds.filter((r) => projectIds.has(r.project_id)),
    documents: availableDocs.map((d) => ({id: d.id, title: d.title, access: d.access, category: d.category})),
  });
});

app.patch('/api/data-ops/rounds/:id', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager' && user.role !== 'data_entry') {
    res.status(403).json({error: `Role '${user.role}' cannot update field collection rounds.`});
    return;
  }
  const round = store.collectionRounds.find((r) => r.id === Number(req.params['id']));
  if (!round) {
    res.status(404).json({error: 'Collection round not found.'});
    return;
  }
  const {achieved_n, status} = req.body as {achieved_n?: number; status?: string};
  if (achieved_n !== undefined) {
    const val = Math.max(0, Number(achieved_n));
    round.achieved_n = val;
    round.response_rate = round.target_n > 0 ? Number(((100 * val) / round.target_n).toFixed(1)) : 0;
  }
  if (status) round.status = status;
  res.json(round);
});

app.post('/api/data-tables/preview', (req, res) => {
  const {indicatorId, rawPayload, mapping} = req.body as {
    indicatorId: number;
    rawPayload: string;
    mapping: (typeof PARTNER_PRESETS)[number]['default_mapping'];
  };
  const result = previewNormalization(store, {indicatorId, rawPayload, mapping});
  res.json(result);
});

app.post('/api/data-tables/commit', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager' && user.role !== 'data_entry') {
    res.status(403).json({error: `Role '${user.role}' is read-only and cannot commit normalized datapoints.`});
    return;
  }
  const {indicatorId, sourceSystemCode, rawPayload, mapping} = req.body as {
    indicatorId: number;
    sourceSystemCode: string;
    rawPayload: string;
    mapping: (typeof PARTNER_PRESETS)[number]['default_mapping'];
  };
  const preview = previewNormalization(store, {indicatorId, rawPayload, mapping});
  const committed = commitNormalizedRows(store, {
    indicatorId,
    sourceSystemCode,
    recordedBy: user.full_name,
    rows: preview.previewRows,
  });
  res.status(201).json({
    ...committed,
    skippedErrors: preview.summary.error,
  });
});

app.post('/api/datapoints/:id/dqa', (req, res) => {
  const {user} = getReqContext(req);
  const id = Number(req.params['id']);
  const dp = store.datapoints.find((d) => d.id === id);
  if (!dp) {
    res.status(404).json({error: 'Datapoint not found'});
    return;
  }
  const {status, evidenceDocumentId, comment} = req.body as {
    status: DqaStatus;
    evidenceDocumentId?: number | null;
    comment?: string;
  };
  const errors = validateDqaTransition(user.role, dp, status, evidenceDocumentId ? Number(evidenceDocumentId) : null);
  if (errors.length > 0) {
    const code = errors[0].code === 'DQA_FORBIDDEN_ROLE' ? 403 : 422;
    res.status(code).json({error: errors[0].message, errors});
    return;
  }

  const prev = dp.dqa_status;
  const now = new Date().toISOString();
  if (evidenceDocumentId && !dp.evidence_document_ids.includes(Number(evidenceDocumentId))) {
    dp.evidence_document_ids.push(Number(evidenceDocumentId));
  }
  if (comment?.trim()) {
    dp.comment = comment.trim();
  }
  dp.dqa_status = status;
  dp.updated_at = now;
  if (status === 'verified' || status === 'approved') {
    dp.verified_by = user.full_name;
    dp.verified_at = now;
  }
  store.datapointAudits.unshift({
    id: store.datapointAudits.length + 1,
    datapoint_id: dp.id,
    op: 'U',
    changed_at: now,
    changed_by: user.email,
    old_row: {dqa_status: prev},
    new_row: {dqa_status: status, verified_by: dp.verified_by, evidence_document_ids: dp.evidence_document_ids},
  });
  res.json(dp);
});

// 5. Module 4: Finance, Transactions Ledger & Dynamic 5Es Value for Money
app.get('/api/finance', (req, res) => {
  const {user, region, currency} = getReqContext(req);
  if (user.role === 'data_entry') {
    res.json({
      restricted: true,
      message: 'Financial budgets, transactions, and 5Es VfM ratios are hidden from Field Staff (data_entry) for separation of duties.',
      funding: [],
      donorFinancials: [],
      budgets: [],
      budgetLines: [],
      transactions: [],
      vfmIndicators: [],
      projects: [],
      organisations: [],
      canEdit: false,
    });
    return;
  }

  const projects = getScopedProjects(store, user, region);
  const projectIds = new Set(projects.map((p) => p.id));
  const orgMap = new Map(store.organisations.map((o) => [o.id, o]));
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const lineMap = new Map(store.budgetLines.map((l) => [l.id, l]));

  const funding = computeFundingSummary(store, projects, currency);
  const isViewer = user.role === 'viewer';
  const donorFinancials = isViewer ? [] : computeDonorFinancialReport(store, projects, currency);
  const budgets = isViewer
    ? []
    : store.budgets
        .filter((b) => projectIds.has(b.project_id))
        .map((b) => ({...b, project_code: projectMap.get(b.project_id)?.code ?? ''}));
  const budgetLines = isViewer ? [] : store.budgetLines.filter((l) => projectIds.has(l.project_id));
  const transactions = isViewer
    ? []
    : store.transactions
        .filter((t) => projectIds.has(t.project_id))
        .slice()
        .sort((a, b) => (a.txn_date < b.txn_date ? 1 : -1))
        .map((t) => ({
          ...t,
          project_code: projectMap.get(t.project_id)?.code ?? '',
          provider_name: t.provider_org_id ? orgMap.get(t.provider_org_id)?.name ?? '' : 'Local Vendor',
          receiver_name: t.receiver_org_id ? orgMap.get(t.receiver_org_id)?.name ?? '' : 'Direct Delivery',
          budget_line_ref: t.budget_line_id ? lineMap.get(t.budget_line_id)?.ref ?? null : null,
        }));
  const vfmIndicators = isViewer ? [] : computeDynamic5EsVfm(store, projectIds, currency);

  res.json({
    restricted: false,
    viewerSummaryOnly: isViewer,
    funding,
    donorFinancials,
    budgets,
    budgetLines,
    transactions,
    vfmIndicators,
    projects: projects.map((p) => ({id: p.id, code: p.code, title: p.title, default_currency: p.default_currency})),
    organisations: store.organisations,
    canEdit: user.role === 'admin' || user.role === 'finance' || user.role === 'project_manager',
  });
});

app.post('/api/finance/transactions', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'finance' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot record IATI financial transactions.`});
    return;
  }
  const body = req.body as {
    project_id: number;
    type: number;
    txn_date: string;
    currency: string;
    value: number;
    budget_line_id: number | null;
    description: string;
  };
  const projectId = Number(body.project_id);
  const proj = store.projects.find((p) => p.id === projectId);
  if (!proj) {
    res.status(404).json({error: 'Project not found.'});
    return;
  }
  const val = Number(body.value);
  const txnType = Number(body.type);
  if (Number.isNaN(val) || val <= 0) {
    res.status(422).json({error: 'Transaction value must be strictly positive.'});
    return;
  }
  if (txnType < 1 || txnType > 13) {
    res.status(422).json({error: 'IATI transaction-type code must be between 1 and 13.'});
    return;
  }
  const newId = store.transactions.reduce((m, t) => Math.max(m, t.id), 0) + 1;
  const created = {
    id: newId,
    project_id: projectId,
    ref: `TX-${proj.code.slice(0, 2)}-${String(newId).padStart(2, '0')}`,
    type: txnType,
    txn_date: body.txn_date || new Date().toISOString().slice(0, 10),
    currency: (body.currency || proj.default_currency).toUpperCase(),
    value_date: body.txn_date || new Date().toISOString().slice(0, 10),
    value: val,
    provider_org_id: 1,
    receiver_org_id: null,
    flow_type: '10',
    finance_type: '110',
    aid_type: proj.default_aid_type,
    budget_line_id: body.budget_line_id ? Number(body.budget_line_id) : null,
    humanitarian: proj.humanitarian,
    description: body.description?.trim() || 'Recorded IATI transaction',
  };
  store.transactions.unshift(created);
  res.status(201).json(created);
});

app.post('/api/finance/budgets', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'finance') {
    res.status(403).json({error: `Only Admin or Finance Controller can submit budget revisions (active: ${user.role}).`});
    return;
  }
  const body = req.body as {
    project_id: number;
    period_start: string;
    period_end: string;
    currency: string;
    value: number;
  };
  const val = Number(body.value);
  if (Number.isNaN(val) || val <= 0) {
    res.status(422).json({error: 'Revised budget value must be strictly positive.'});
    return;
  }
  if (body.period_end < body.period_start) {
    res.status(422).json({error: 'Budget period_end must be >= period_start.'});
    return;
  }
  const created = {
    id: store.budgets.reduce((m, b) => Math.max(m, b.id), 0) + 1,
    project_id: Number(body.project_id),
    type: 2 as const,
    period_start: body.period_start,
    period_end: body.period_end,
    currency: (body.currency || 'USD').toUpperCase(),
    value_date: new Date().toISOString().slice(0, 10),
    value: val,
  };
  store.budgets.push(created);
  res.status(201).json(created);
});

// 5B. Module 4B: Activity-Based Costing (ABC) & Unit Cost Table
app.get('/api/finance/abc', (req, res) => {
  const {user, region, currency} = getReqContext(req);
  if (user.role === 'data_entry') {
    res.json({
      restricted: true,
      viewerSummaryOnly: false,
      canEdit: false,
      canEditRates: false,
      message: 'Activity-Based Costing ledgers and unit-cost budgets are hidden from Field Staff (data_entry) for separation of duties.',
      currency,
      projects: [],
      activities: [],
      unitCostRates: [],
      summary: {
        totalNeededFx: 0,
        totalSecuredFx: 0,
        totalActualFx: 0,
        totalGapFx: 0,
        portfolioBudgetFx: 0,
        meSharePct: 0,
        fundedPct: 0,
        categoryBreakdown: [],
        projectRollup: [],
      },
    });
    return;
  }

  const projects = getScopedProjects(store, user, region);
  const isViewer = user.role === 'viewer';
  const plan = computeAbcPlan(store, projects, currency);

  const enrichedProjects = projects.map((p) => ({
    id: p.id,
    code: p.code,
    title: p.title,
    default_currency: p.default_currency,
    region: p.region,
    results: store.results.filter((r) => r.project_id === p.id).map((r) => ({id: r.id, code: r.code, title: r.title})),
    budgetLines: store.budgetLines.filter((l) => l.project_id === p.id).map((l) => ({id: l.id, ref: l.ref, name: l.name})),
  }));

  res.json({
    restricted: false,
    viewerSummaryOnly: isViewer,
    canEdit: user.role === 'admin' || user.role === 'finance' || user.role === 'project_manager',
    canEditRates: user.role === 'admin' || user.role === 'finance',
    currency: plan.currency,
    projects: enrichedProjects,
    activities: isViewer ? [] : plan.activities,
    unitCostRates: isViewer ? [] : plan.unitCostRates,
    summary: plan.summary,
  });
});

app.post('/api/finance/abc/activities', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'finance' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot create ABC work-plan activities.`});
    return;
  }
  const body = req.body as {
    project_id: number;
    code: string;
    title: string;
    me_component?: string;
    linked_result_id?: number | null;
    linked_budget_line_id?: number | null;
    responsible_owner?: string;
    fiscal_quarter?: string;
    currency?: string;
    secured_funding?: number;
    actual_spent?: number;
    status?: AbcActivityStatus;
    notes?: string;
  };
  const projectId = Number(body.project_id);
  const proj = store.projects.find((p) => p.id === projectId);
  if (!proj) {
    res.status(404).json({error: 'Project not found.'});
    return;
  }
  if (!body.title?.trim()) {
    res.status(422).json({error: 'Activity title is required.'});
    return;
  }
  const secured = Math.max(0, Number(body.secured_funding ?? 0) || 0);
  const spent = Math.max(0, Number(body.actual_spent ?? 0) || 0);
  const seq = store.abcActivities.filter((a) => a.project_id === projectId).length + 1;
  const code = body.code?.trim().toUpperCase() || `ABC-${proj.code.slice(0, 2)}-${String(seq).padStart(2, '0')}`;

  const created = {
    id: ++store.nextId,
    project_id: projectId,
    code,
    title: body.title.trim(),
    me_component: body.me_component?.trim() || 'Component 5: Costed M&E Work Plans',
    linked_result_id: body.linked_result_id ? Number(body.linked_result_id) : null,
    linked_budget_line_id: body.linked_budget_line_id ? Number(body.linked_budget_line_id) : null,
    responsible_owner: body.responsible_owner?.trim() || user.full_name,
    fiscal_quarter: body.fiscal_quarter?.trim() || '2026-Q4',
    currency: (body.currency || proj.default_currency).toUpperCase(),
    secured_funding: secured,
    actual_spent: spent,
    status: (body.status || 'planned') as AbcActivityStatus,
    notes: body.notes?.trim() || '',
  };
  store.abcActivities.push(created);
  res.status(201).json(created);
});

app.patch('/api/finance/abc/activities/:id', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'finance' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot update ABC activity funding or status.`});
    return;
  }
  const act = store.abcActivities.find((a) => a.id === Number(req.params['id']));
  if (!act) {
    res.status(404).json({error: 'ABC activity not found.'});
    return;
  }
  const body = req.body as {
    secured_funding?: number;
    actual_spent?: number;
    status?: AbcActivityStatus;
    notes?: string;
  };
  if (body.secured_funding !== undefined) {
    const val = Number(body.secured_funding);
    if (Number.isNaN(val) || val < 0) {
      res.status(422).json({error: 'Secured funding cannot be negative.'});
      return;
    }
    act.secured_funding = val;
  }
  if (body.actual_spent !== undefined) {
    const val = Number(body.actual_spent);
    if (Number.isNaN(val) || val < 0) {
      res.status(422).json({error: 'Actual spent cannot be negative.'});
      return;
    }
    act.actual_spent = val;
  }
  if (body.status) act.status = body.status;
  if (body.notes !== undefined) act.notes = body.notes.trim();
  res.json(act);
});

app.post('/api/finance/abc/activities/:id/items', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'finance' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot add ABC cost-driver items.`});
    return;
  }
  const activityId = Number(req.params['id']);
  const act = store.abcActivities.find((a) => a.id === activityId);
  if (!act) {
    res.status(404).json({error: 'ABC activity not found.'});
    return;
  }
  const body = req.body as {
    rate_id?: number | null;
    category: AbcCostCategory;
    resource_name: string;
    unit_label: string;
    quantity: number;
    frequency: number;
    unit_cost: number;
    currency?: string;
  };
  if (!body.resource_name?.trim() || !body.unit_label?.trim()) {
    res.status(422).json({error: 'Resource name and unit label are required.'});
    return;
  }
  const quantity = Number(body.quantity);
  const frequency = Number(body.frequency);
  const unitCost = Number(body.unit_cost);
  if (
    Number.isNaN(quantity) ||
    quantity <= 0 ||
    Number.isNaN(frequency) ||
    frequency <= 0 ||
    Number.isNaN(unitCost) ||
    unitCost <= 0
  ) {
    res.status(422).json({error: 'Quantity, frequency, and unit cost must all be strictly positive (> 0).'});
    return;
  }

  const created = {
    id: ++store.nextId,
    abc_activity_id: activityId,
    rate_id: body.rate_id ? Number(body.rate_id) : null,
    category: body.category || 'human_resources',
    resource_name: body.resource_name.trim(),
    unit_label: body.unit_label.trim(),
    quantity,
    frequency,
    unit_cost: unitCost,
    currency: (body.currency || act.currency).toUpperCase(),
  };
  store.abcCostDrivers.push(created);
  res.status(201).json(created);
});

app.delete('/api/finance/abc/items/:id', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'finance' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot remove ABC cost-driver items.`});
    return;
  }
  const id = Number(req.params['id']);
  const idx = store.abcCostDrivers.findIndex((d) => d.id === id);
  if (idx === -1) {
    res.status(404).json({error: 'ABC cost-driver item not found.'});
    return;
  }
  store.abcCostDrivers.splice(idx, 1);
  res.json({ok: true, deletedId: id});
});

app.post('/api/finance/abc/rates', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'finance') {
    res.status(403).json({error: `Only Admin or Finance Controller can update standard Unit Cost Rates.`});
    return;
  }
  const body = req.body as {
    code: string;
    category: AbcCostCategory;
    name: string;
    unit_label: string;
    default_unit_cost: number;
    currency: string;
  };
  const cost = Number(body.default_unit_cost);
  if (!body.code?.trim() || !body.name?.trim() || !body.unit_label?.trim() || Number.isNaN(cost) || cost <= 0) {
    res.status(422).json({error: 'Valid code, resource name, unit label, and positive default unit cost are required.'});
    return;
  }
  const created = {
    id: ++store.nextId,
    code: body.code.trim().toUpperCase(),
    category: body.category || 'human_resources',
    name: body.name.trim(),
    unit_label: body.unit_label.trim(),
    default_unit_cost: cost,
    currency: (body.currency || 'USD').toUpperCase(),
  };
  store.abcUnitCostRates.push(created);
  res.status(201).json(created);
});

// 6. Module 5: Causal Impact Evaluations, OECD-DAC & Adaptive Learning
app.get('/api/evaluations', (req, res) => {
  const {user, region} = getReqContext(req);
  if (user.role === 'finance' || user.role === 'data_entry') {
    res.json({
      restricted: true,
      message: `Role '${user.role}' does not hold clearance for causal impact evaluations or evaluation datasets.`,
      evaluations: [],
      learningLogs: [],
      canEditStudies: false,
      canRespond: false,
      availableDatapoints: [],
    });
    return;
  }
  const projects = getScopedProjects(store, user, region);
  const projectIds = new Set(projects.map((p) => p.id));
  const {datapoints} = getScopedDatapoints(store, user, projectIds);
  const indMap = new Map(store.indicators.map((i) => [i.id, i]));
  const resMap = new Map(store.results.map((r) => [r.id, r]));

  const evaluations = store.evaluations
    .filter((ev) => ev.project_ids.some((id) => projectIds.has(id)))
    .map((ev) => {
      const samples = store.evaluationSamples.filter((s) => s.evaluation_id === ev.id);
      const ratings = store.evaluationRatings.filter((r) => r.evaluation_id === ev.id);
      const ethics = store.evaluationEthics.find((et) => et.evaluation_id === ev.id) ?? null;
      const datasets = store.evaluationDatasets
        .filter((ds) => ds.evaluation_id === ev.id)
        .map((ds) => ({
          ...ds,
          pii_notice: ds.contains_pii && user.role !== 'admin' ? 'PII columns anonymized for stakeholder view' : null,
        }));
      const findings = store.findings.filter((f) => f.evaluation_id === ev.id);
      const recommendations = store.recommendations
        .filter((rc) => rc.evaluation_id === ev.id)
        .map((rc) => ({
          ...rc,
          actions: store.actions.filter((a) => a.recommendation_id === rc.id),
        }));
      return {...ev, samples, ratings, ethics, datasets, findings, recommendations};
    });

  const learningLogs = store.learningLogs.filter((l) => projectIds.has(l.project_id));
  res.json({
    restricted: false,
    evaluations,
    learningLogs,
    projects: projects.map((p) => ({id: p.id, code: p.code, title: p.title})),
    canEditStudies: user.role === 'admin' || user.role === 'evaluator' || user.role === 'project_manager',
    canRespond: user.role === 'admin' || user.role === 'project_manager',
    availableDatapoints: datapoints.map((dp) => {
      const ind = indMap.get(dp.indicator_id);
      const result = ind ? resMap.get(ind.result_id) : null;
      return {
        id: dp.id,
        project_id: result?.project_id ?? 0,
        label: `#${dp.id} ${ind?.code ?? ''} (${dp.kind}: ${dp.value_num ?? dp.value_text ?? ''})`,
      };
    }),
  });
});

app.patch('/api/evaluations/:id/status', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'evaluator' && user.role !== 'project_manager') {
    res.status(403).json({error: `Role '${user.role}' cannot update evaluation status.`});
    return;
  }
  const ev = store.evaluations.find((e) => e.id === Number(req.params['id']));
  if (!ev) {
    res.status(404).json({error: 'Evaluation study not found.'});
    return;
  }
  const {status, ethics_approved} = req.body as {status?: EvaluationStatus; ethics_approved?: boolean};
  if (status === 'published' && !(ethics_approved ?? ev.ethics_approved)) {
    res.status(422).json({error: 'Ethics/IRB approval must be confirmed before publishing an impact evaluation.'});
    return;
  }
  if (status) ev.status = status;
  if (ethics_approved !== undefined) ev.ethics_approved = Boolean(ethics_approved);
  res.json(ev);
});

app.post('/api/evaluations/:id/ratings', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'evaluator') {
    res.status(403).json({error: `Only Admin or Independent Evaluator can score OECD-DAC criteria.`});
    return;
  }
  const evalId = Number(req.params['id']);
  const {criterion, rating, rationale} = req.body as {criterion: DacCriterion; rating: number; rationale: string};
  const score = Math.min(4, Math.max(1, Number(rating) || 3));
  const existing = store.evaluationRatings.find((r) => r.evaluation_id === evalId && r.criterion === criterion);
  if (existing) {
    existing.rating = score;
    existing.rationale = rationale?.trim() || existing.rationale;
    res.json(existing);
    return;
  }
  const created = {
    evaluation_id: evalId,
    criterion,
    rating: score,
    scale_max: 4 as const,
    rationale: rationale?.trim() || 'Scored via evaluation synthesis',
  };
  store.evaluationRatings.push(created);
  res.status(201).json(created);
});

app.post('/api/evaluations/:id/findings', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'evaluator') {
    res.status(403).json({error: `Only Admin or Independent Evaluator can add evaluation findings.`});
    return;
  }
  const evalId = Number(req.params['id']);
  const ev = store.evaluations.find((e) => e.id === evalId);
  if (!ev) {
    res.status(404).json({error: 'Evaluation not found.'});
    return;
  }
  const body = req.body as {
    kind: FindingKind;
    criterion: DacCriterion;
    certainty: EvidenceCertainty;
    statement: string;
    limitations: string;
    cited_datapoint_ids: number[];
  };
  if (!body.statement?.trim()) {
    res.status(422).json({error: 'Finding statement is required.'});
    return;
  }
  // Enforce finding_datapoint_scope(): cited datapoints must belong to projects linked to this evaluation
  const indToProj = new Map(
    store.indicators.map((i) => [i.id, store.results.find((r) => r.id === i.result_id)?.project_id ?? 0]),
  );
  for (const dpId of body.cited_datapoint_ids ?? []) {
    const dp = store.datapoints.find((d) => d.id === Number(dpId));
    const dpProjId = dp ? indToProj.get(dp.indicator_id) ?? 0 : 0;
    if (!dp || !ev.project_ids.includes(dpProjId)) {
      res.status(422).json({
        error: `finding_datapoint_scope() violation: Datapoint #${dpId} does not belong to any project covered by ${ev.code}.`,
      });
      return;
    }
  }

  const created = {
    id: ++store.nextId,
    evaluation_id: evalId,
    seq: store.findings.filter((f) => f.evaluation_id === evalId).length + 1,
    kind: body.kind || 'finding',
    statement: body.statement.trim(),
    criterion: body.criterion || 'effectiveness',
    certainty: body.certainty || 'moderate',
    limitations: body.limitations?.trim() || 'None declared',
    cited_datapoint_ids: (body.cited_datapoint_ids ?? []).map(Number),
  };
  store.findings.push(created);
  res.status(201).json(created);
});

app.patch('/api/recommendations/:id/response', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Only Admin or Project Manager can submit management responses.`});
    return;
  }
  const rec = store.recommendations.find((r) => r.id === Number(req.params['id']));
  if (!rec) {
    res.status(404).json({error: 'Recommendation not found.'});
    return;
  }
  const {response_status, response_rationale} = req.body as {
    response_status: ResponseStatus;
    response_rationale: string | null;
  };
  rec.response_status = response_status;
  rec.response_rationale = response_rationale?.trim() || null;
  rec.responded_by = user.full_name;
  rec.responded_at = new Date().toISOString().slice(0, 10);
  res.json(rec);
});

app.patch('/api/actions/:id', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Only Admin or Project Manager can update follow-up action items.`});
    return;
  }
  const act = store.actions.find((a) => a.id === Number(req.params['id']));
  if (!act) {
    res.status(404).json({error: 'Follow-up action not found.'});
    return;
  }
  const {status} = req.body as {status: ActionStatus};
  act.status = status;
  act.completed_date = status === 'completed' ? new Date().toISOString().slice(0, 10) : null;
  res.json(act);
});

app.post('/api/learning-logs', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager' && user.role !== 'evaluator') {
    res.status(403).json({error: `Role '${user.role}' cannot record adaptive learning entries.`});
    return;
  }
  const body = req.body as {
    project_id: number;
    entry_type: 'after_action_review' | 'lesson' | 'adaptation' | 'decision';
    statement: string;
    context: string;
    decision_made: string;
    implemented: boolean;
  };
  if (!body.statement?.trim()) {
    res.status(422).json({error: 'Learning statement is required.'});
    return;
  }
  const created = {
    id: ++store.nextId,
    project_id: Number(body.project_id),
    log_date: new Date().toISOString().slice(0, 10),
    entry_type: body.entry_type || 'adaptation',
    statement: body.statement.trim(),
    context: body.context?.trim() || '',
    decision_made: body.decision_made?.trim() || '',
    decided_by: user.full_name,
    implemented: Boolean(body.implemented),
    evaluation_id: null,
    source_finding_id: null,
  };
  store.learningLogs.unshift(created);
  res.status(201).json(created);
});

// 7. Module 6: Governance, Consent Auto-Masking, AAP Complaints & Reports
app.get('/api/governance', (req, res) => {
  const {user} = getReqContext(req);
  res.json(getGovernanceViewForUser(store, user));
});

app.get('/api/governance/access-audit', (req, res) => {
  const {user} = getReqContext(req);
  const roleEntries = store.accessAuditLogs.filter((entry) => entry.role === user.role);
  const reads = roleEntries.filter((e) => e.action === 'READ').length;
  const modifications = roleEntries.filter((e) => e.action === 'CREATE' || e.action === 'UPDATE').length;
  const exports = roleEntries.filter((e) => e.action === 'EXPORT').length;
  const denied = roleEntries.filter((e) => e.action === 'DENIED').length;

  res.json({
    activeRole: user.role,
    actor: {
      full_name: user.full_name,
      email: user.email,
      title: user.title,
      org_name: user.org_name,
      scope_summary: user.scope_summary,
    },
    summary: {
      total: roleEntries.length,
      reads,
      modifications,
      exports,
      denied,
      lastActivityAt: roleEntries[0]?.timestamp ?? null,
    },
    entries: roleEntries,
  });
});

app.patch('/api/governance/pii-masking', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Only Admin or Project Manager can toggle global PII auto-masking policy.`});
    return;
  }
  const {enabled} = req.body as {enabled: boolean};
  store.strictPiiAutoMasking = Boolean(enabled);
  res.json({strictPiiAutoMasking: store.strictPiiAutoMasking});
});

app.get('/api/iati/schema-mapper', (req, res) => {
  const {user, region, currency} = getReqContext(req);
  const projects = getScopedProjects(store, user, region);
  const sampleProj = projects[0] ?? store.projects[0];
  const sampleSectors = store.projectSectors.filter((s) => s.project_id === sampleProj?.id);
  const sampleOrg = store.projectOrgs.find((po) => po.project_id === sampleProj?.id && po.role === 1);
  const fundingOrgName = sampleOrg
    ? (store.organisations.find((o) => o.id === sampleOrg.org_id)?.name ?? 'FCDO')
    : 'FCDO';
  const sampleLoc = store.locations.find((l) => l.region === sampleProj?.region) ?? store.locations[0];
  const sampleBudget = store.budgets
    .filter((b) => b.project_id === sampleProj?.id)
    .sort((a, b) => b.type - a.type)[0];
  const sampleTxn = store.transactions.find((t) => t.project_id === sampleProj?.id && t.type === 4);
  const sampleRes = store.results.find((r) => r.project_id === sampleProj?.id);
  const sampleInd = sampleRes ? store.indicators.find((i) => i.result_id === sampleRes.id) : store.indicators[0];
  const sampleDp = sampleInd
    ? store.datapoints.find((d) => d.indicator_id === sampleInd.id && d.kind === 'actual')
    : store.datapoints[0];
  const sampleDoc = store.documents[0];

  const internalFields = [
    {key: 'project.iati_identifier', table: 'project', column: 'iati_identifier', type: 'TEXT', group: 'Activity Core', sample: sampleProj?.iati_identifier ?? 'GB-GOV-1-TURKANA-01'},
    {key: 'project.title', table: 'project', column: 'title', type: 'TEXT', group: 'Activity Core', sample: sampleProj?.title ?? 'Turkana Climate-Resilient WASH'},
    {key: 'project.status', table: 'project', column: 'status', type: 'SMALLINT (1..6)', group: 'Activity Core', sample: String(sampleProj?.status ?? 2)},
    {key: 'project.default_currency', table: 'project', column: 'default_currency', type: 'CHAR(3)', group: 'Activity Core', sample: sampleProj?.default_currency ?? currency},
    {key: 'project.planned_start', table: 'project', column: 'planned_start', type: 'DATE', group: 'Activity Core', sample: sampleProj?.planned_start ?? '2025-01-01'},
    {key: 'project.planned_end', table: 'project', column: 'planned_end', type: 'DATE', group: 'Activity Core', sample: sampleProj?.planned_end ?? '2027-12-31'},
    {key: 'project_org.funding_org', table: 'project_org', column: 'org_id (role=1)', type: 'FK → organisation', group: 'Organisations & Sectors', sample: fundingOrgName},
    {key: 'project_sector.dac_code', table: 'project_sector', column: 'code', type: 'CHAR(5)', group: 'Organisations & Sectors', sample: sampleSectors[0]?.code ?? '14030'},
    {key: 'project_sector.pct', table: 'project_sector', column: 'pct', type: 'NUMERIC(5,2)', group: 'Organisations & Sectors', sample: String(sampleSectors[0]?.pct ?? 70)},
    {key: 'location.lat_lon', table: 'location', column: 'lat, lon', type: 'DOUBLE PRECISION', group: 'Locations & Geography', sample: sampleLoc ? `${sampleLoc.lat} ${sampleLoc.lon}` : '3.1190 35.5970'},
    {key: 'location.name', table: 'location', column: 'name', type: 'TEXT', group: 'Locations & Geography', sample: sampleLoc?.name ?? 'Turkana Basin'},
    {key: 'budget.effective_value', table: 'v_effective_budget', column: 'value', type: 'NUMERIC(16,2)', group: 'Budgets & Finance', sample: String(sampleBudget?.value ?? 2100000)},
    {key: 'transaction.value_fx', table: 'transaction', column: 'fx_convert(value)', type: 'NUMERIC(16,2)', group: 'Budgets & Finance', sample: String(sampleTxn?.value ?? 420000)},
    {key: 'transaction.type', table: 'transaction', column: 'type', type: 'SMALLINT (1..13)', group: 'Budgets & Finance', sample: String(sampleTxn?.type ?? 4)},
    {key: 'result.title', table: 'result', column: 'title', type: 'TEXT', group: 'Results & Indicators', sample: sampleRes?.title ?? 'Expanded safe climate-resilient water access'},
    {key: 'indicator.code', table: 'indicator', column: 'code', type: 'TEXT', group: 'Results & Indicators', sample: sampleInd?.code ?? 'WASH-IND-01'},
    {key: 'datapoint.actual_value', table: 'datapoint', column: 'value_num', type: 'NUMERIC(16,4)', group: 'Results & Indicators', sample: String(sampleDp?.value_num ?? 25400)},
    {key: 'document.url', table: 'document', column: 'url', type: 'TEXT', group: 'Documents & Evidence', sample: sampleDoc?.url ?? 'https://meridian-iati.org/docs/dqa-audit-2026.pdf'},
  ];

  const iatiElements = [
    {xpath: 'iati-activity/iati-identifier', elementName: 'iati-identifier', group: 'Identification', cardinality: '1..1', required: true, codelist: 'None (Org + Activity ID)', description: 'Globally unique IATI activity identifier prefixed by reporting organisation ref.'},
    {xpath: 'iati-activity/title/narrative', elementName: 'title / narrative', group: 'Identification', cardinality: '1..1', required: true, codelist: 'ISO 639-1 Language', description: 'Human-readable project title describing intervention scope.'},
    {xpath: 'iati-activity/activity-status/@code', elementName: 'activity-status/@code', group: 'Identification', cardinality: '1..1', required: true, codelist: 'ActivityStatus (1–6)', description: 'Lifecycle status (1=Pipeline, 2=Implementation, 3=Finalisation, 4=Closed).'},
    {xpath: 'iati-activity/activity-date[@type="1"]/@iso-date', elementName: 'activity-date (Planned Start)', group: 'Dates & Locations', cardinality: '1..*', required: true, codelist: 'ActivityDateType (1)', description: 'ISO-8601 planned start date bounded by project schedule.'},
    {xpath: 'iati-activity/activity-date[@type="3"]/@iso-date', elementName: 'activity-date (Planned End)', group: 'Dates & Locations', cardinality: '0..*', required: false, codelist: 'ActivityDateType (3)', description: 'ISO-8601 planned end date; must be >= planned start.'},
    {xpath: 'iati-activity/participating-org[@role="1"]', elementName: 'participating-org (Funding)', group: 'Organisations & Sectors', cardinality: '1..*', required: true, codelist: 'OrganisationRole (1–4)', description: 'Institutional donor or funding organisation backing the activity.'},
    {xpath: 'iati-activity/sector/@code', elementName: 'sector/@code', group: 'Organisations & Sectors', cardinality: '1..*', required: true, codelist: 'OECD-DAC 5-digit Sector', description: '5-digit OECD-DAC sector classification code.'},
    {xpath: 'iati-activity/sector/@percentage', elementName: 'sector/@percentage', group: 'Organisations & Sectors', cardinality: '0..*', required: false, codelist: 'Sum = 100.0%', description: 'Percentage split across DAC sectors; must total exactly 100%.'},
    {xpath: 'iati-activity/location/point/pos', elementName: 'location / point / pos', group: 'Dates & Locations', cardinality: '0..*', required: false, codelist: 'WGS84 Lat Lon', description: 'Sub-national geographic coordinates for geo-disaggregated impact.'},
    {xpath: 'iati-activity/budget/value', elementName: 'budget / value', group: 'Budgets & Transactions', cardinality: '0..*', required: false, codelist: 'BudgetType (1=Orig, 2=Rev)', description: 'Effective financial budget amount with currency and value-date.'},
    {xpath: 'iati-activity/transaction/value', elementName: 'transaction / value', group: 'Budgets & Transactions', cardinality: '0..*', required: false, codelist: 'TransactionType (1–13)', description: 'Incoming funds, commitments, disbursements, or expenditure value.'},
    {xpath: 'iati-activity/result/title/narrative', elementName: 'result / title', group: 'Results & Indicators', cardinality: '0..*', required: false, codelist: 'ResultType (1–3, 9)', description: 'Logframe Impact, Outcome, or Output statement.'},
    {xpath: 'iati-activity/result/indicator/period/actual/@value', elementName: 'indicator / period / actual', group: 'Results & Indicators', cardinality: '0..*', required: false, codelist: 'IndicatorMeasure (1–5)', description: 'DQA-approved actual measurement value linked to reporting period.'},
    {xpath: 'iati-activity/document-link/@url', elementName: 'document-link / @url', group: 'Documents & Conditions', cardinality: '0..*', required: false, codelist: 'DocumentCategory', description: 'Publicly cleared evidence or evaluation report URL.'},
  ];

  res.json({
    canEdit: user.role === 'admin' || user.role === 'project_manager' || user.role === 'data_entry',
    sampleProject: sampleProj
      ? {id: sampleProj.id, code: sampleProj.code, iati_identifier: sampleProj.iati_identifier, title: sampleProj.title}
      : null,
    internalFields,
    iatiElements,
    mappings: store.iatiFieldMappings,
  });
});

app.put('/api/iati/schema-mapper', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager' && user.role !== 'data_entry') {
    res.status(403).json({error: `Role '${user.role}' is read-only and cannot modify IATI schema mappings.`});
    return;
  }
  const {mappings} = req.body as {mappings: {iatiXpath: string; internalFieldKey: string}[]};
  if (!Array.isArray(mappings)) {
    res.status(422).json({error: 'Mappings array is required.'});
    return;
  }
  store.iatiFieldMappings = mappings.filter((m) => m.iatiXpath && m.internalFieldKey);
  res.json({mappings: store.iatiFieldMappings});
});

app.patch('/api/beneficiaries/:id/consent', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Only Admin or Project Manager can update beneficiary consent records.`});
    return;
  }
  const ben = store.beneficiaries.find((b) => b.id === Number(req.params['id']));
  if (!ben) {
    res.status(404).json({error: 'Beneficiary record not found.'});
    return;
  }
  const {consent_status} = req.body as {consent_status: ConsentStatus};
  ben.consent_status = consent_status;
  ben.consent_granted_at = consent_status === 'granted' ? new Date().toISOString().slice(0, 10) : null;
  res.json(ben);
});

app.post('/api/complaints', (req, res) => {
  const {user} = getReqContext(req);
  const body = req.body as {
    project_id: number;
    category: ComplaintCategory;
    severity: ComplaintSeverity;
    channel: FeedbackChannel;
    description: string;
    consent_to_share: boolean;
  };
  if (!body.description?.trim()) {
    res.status(422).json({error: 'Feedback description is required.'});
    return;
  }
  const isSg = body.category === 'safeguarding';
  const newId = store.complaints.reduce((m, c) => Math.max(m, c.id), 0) + 1;
  const created = {
    id: newId,
    ref: `AAP-2026-${String(newId + 100).padStart(3, '0')}`,
    project_id: Number(body.project_id) || 1,
    category: body.category || 'feedback',
    severity: body.severity || 'low',
    channel: body.channel || 'digital',
    received_at: new Date().toISOString().slice(0, 10),
    received_by: user.full_name,
    description: body.description.trim(),
    consent_to_share: Boolean(body.consent_to_share),
    beneficiary_id: null,
    status: 'received' as ComplaintStatus,
    resolution: null,
    resolved_at: null,
    is_safeguarding: isSg,
  };
  store.complaints.unshift(created);
  res.status(201).json(created);
});

app.patch('/api/complaints/:id', (req, res) => {
  const {user} = getReqContext(req);
  if (user.role !== 'admin' && user.role !== 'project_manager') {
    res.status(403).json({error: `Only Admin or Project Manager can resolve AAP complaints.`});
    return;
  }
  const comp = store.complaints.find((c) => c.id === Number(req.params['id']));
  if (!comp) {
    res.status(404).json({error: 'Complaint ticket not found.'});
    return;
  }
  const {status, resolution} = req.body as {status: ComplaintStatus; resolution?: string};
  comp.status = status;
  if (resolution?.trim()) comp.resolution = resolution.trim();
  if (status === 'resolved' || status === 'closed') {
    comp.resolved_at = new Date().toISOString().slice(0, 10);
  }
  res.json(comp);
});

app.get('/api/reports/generate', (req, res) => {
  const {user, region, currency} = getReqContext(req);
  const requestedTemplateRole = ((req.query['templateRole'] as string) || user.role) as UserRole;
  if (user.role !== 'admin' && requestedTemplateRole !== user.role) {
    res.status(403).json({
      error: `Role '${user.role}' cannot generate '${requestedTemplateRole}' reports. Switch to Admin or generate your own role report.`,
    });
    return;
  }
  const report = composeStakeholderReport(store, requestedTemplateRole, region, currency);
  res.json(report);
});

// 8. IATI v2.03 XML Export
app.get('/api/iati/export', (req, res) => {
  const {user, region, currency} = getReqContext(req);
  const projects = getScopedProjects(store, user, region);
  const projectIds = new Set(projects.map((p) => p.id));
  const {datapoints, suppressedCount} = getScopedDatapoints(store, user, projectIds);
  const includeBudgets = user.role !== 'data_entry';
  const includeTransactions = user.role !== 'data_entry' && user.role !== 'viewer';
  const xml = generateIatiXml(store, projects, datapoints, {includeBudgets, includeTransactions});
  if (req.query['format'] === 'json') {
    const events = [];
    if (suppressedCount > 0) {
      events.push({
        domain: 'datapoint',
        rule: `DQA visibility gate for '${user.role}'`,
        affected_count: suppressedCount,
        action: 'filtered' as const,
      });
    }
    if (!includeBudgets) {
      events.push({
        domain: 'budget & transaction',
        rule: `Financial blocks omitted from IATI XML for '${user.role}'`,
        affected_count: projects.length,
        action: 'suppressed' as const,
      });
    } else if (!includeTransactions) {
      events.push({
        domain: 'transaction',
        rule: `Detailed transactions omitted from public '${user.role}' IATI XML`,
        affected_count: projects.length,
        action: 'suppressed' as const,
      });
    }
    res.json({
      version: '2.03',
      activityCount: projects.length,
      datapointCount: datapoints.length,
      suppressedDatapoints: suppressedCount,
      includeBudgets,
      includeTransactions,
      role: user.role,
      region,
      currency,
      redactionManifest: buildRedactionManifest(store, user, events),
      xml,
    });
    return;
  }
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="meridian-iati-v203-${user.role}.xml"`);
  res.send(xml);
});

// 9. PostgreSQL, IATI & .NET 11 Technical Spec Catalog
app.get('/api/spec/catalog', (_req, res) => {
  res.json({
    enumsAndDomains: SCHEMA_ENUMS_AND_DOMAINS,
    triggersAndViews: SCHEMA_TRIGGERS_AND_VIEWS,
    tables: SCHEMA_TABLES,
    dotnet11Files: DOTNET_11_SPEC_FILES,
    modularMonolithModules: MODULAR_MONOLITH_MODULES,
  });
});

app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }
    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

export const reqHandler = createNodeRequestHandler(app);
