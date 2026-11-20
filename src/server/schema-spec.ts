export interface SchemaTableSpec {
  name: string;
  domain: string;
  description: string;
  iatiPath: string;
  columns: {name: string; type: string; constraints: string; notes: string}[];
  triggers: string[];
  rlsPolicy: string;
  ddl: string;
}

export interface DotNetSpecFile {
  id: string;
  title: string;
  layer: string;
  filename: string;
  summary: string;
  code: string;
}

export const SCHEMA_ENUMS_AND_DOMAINS = [
  {name: 'user_role', kind: 'ENUM', values: 'admin, project_manager, evaluator, data_entry, finance, donor, viewer', domain: 'Auth & RBAC'},
  {name: 'access_level', kind: 'ENUM', values: 'public, internal, restricted, confidential', domain: 'Governance'},
  {name: 'dqa_status', kind: 'ENUM', values: 'draft, submitted, verified, approved, rejected', domain: 'Measurement Facts'},
  {name: 'datapoint_kind', kind: 'ENUM', values: 'baseline, target, actual', domain: 'Measurement Facts'},
  {name: 'org_role', kind: 'ENUM', values: 'reporting, donor, implementing, government, other', domain: 'Reference'},
  {name: 'project_type', kind: 'ENUM', values: 'service_delivery, infrastructure, capacity_building, policy_advocacy, research, humanitarian_response, grant_making, behaviour_change, other', domain: 'Projects'},
  {name: 'study_design', kind: 'ENUM', values: 'rct, quasi_experimental, observational, qualitative, mixed_methods, case_study, contribution_analysis, outcome_harvesting, most_significant_change, process_tracing, systematic_review', domain: 'Evaluation'},
  {name: 'dac_criterion', kind: 'ENUM', values: 'relevance, coherence, effectiveness, efficiency, impact, sustainability', domain: 'Evaluation'},
  {name: 'evidence_certainty', kind: 'ENUM', values: 'high, moderate, low, very_low', domain: 'Evaluation'},
  {name: 'consent_status', kind: 'ENUM', values: 'not_sought, granted, withdrawn, refused', domain: 'AAP & Privacy'},
  {name: 'complaint_category', kind: 'ENUM', values: 'feedback, complaint, sensitive, safeguarding', domain: 'AAP & Privacy'},
  {name: 'aggregation_method', kind: 'ENUM', values: 'sum, mean, weighted_mean, median, max, min, last, ratio, narrative', domain: 'Design & Governance'},
  {name: 'governance_basis', kind: 'ENUM', values: 'consent, contract, legal_obligation, vital_interest, public_task, legitimate_interest', domain: 'Data Governance'},
  {name: 'iso_country', kind: 'DOMAIN', values: "char(2) CHECK (VALUE ~ '^[A-Z]{2}$')", domain: 'Reference'},
  {name: 'mime_type', kind: 'DOMAIN', values: "text CHECK (VALUE ~ '^[\\w.+-]+/[\\w.+-]+$')", domain: 'Reference'},
];

export const SCHEMA_TRIGGERS_AND_VIEWS = [
  {
    name: 'validate_datapoint()',
    kind: 'TRIGGER FUNCTION',
    target: 'datapoint (BEFORE INSERT OR UPDATE)',
    purpose: 'Enforces qualitative measure=5 text-only, quantitative non-null value_num, percentage [0,100] bounds, declared/required indicator_dimension checks, and calendar-year baseline period checks.',
  },
  {
    name: 'guard_disagg_set() + maintain_canonical_key()',
    kind: 'TRIGGER FUNCTIONS',
    target: 'disagg_set_option',
    purpose: 'Prevents mutation of total disagg_set (id=1) or any set referenced by datapoints; maintains deterministic sorted option_id canonical keys.',
  },
  {
    name: 'result_no_cycle()',
    kind: 'TRIGGER FUNCTION',
    target: 'result (BEFORE INSERT/UPDATE parent_result_id)',
    purpose: 'Walks parent_result_id chain to prevent cyclic logframe hierarchies.',
  },
  {
    name: 'finding_datapoint_scope()',
    kind: 'TRIGGER FUNCTION',
    target: 'finding_datapoint',
    purpose: 'Blocks evaluation findings from citing datapoints belonging to out-of-scope projects not linked via evaluation_project.',
  },
  {
    name: 'fx_convert(amount, from, to, date)',
    kind: 'SQL FUNCTION (STABLE)',
    target: 'fx_rate',
    purpose: 'Resolves most recent historical exchange rate on or prior to value_date.',
  },
  {
    name: 'v_funding_summary & v_donor_financial_report',
    kind: 'SQL VIEWS',
    target: 'project, v_effective_budget, budget_line_amount, transaction',
    purpose: 'Computes FX-normalized incoming funds, commitments, disbursements, expenditures, burn_rate_pct, and line-item utilization variance.',
  },
  {
    name: 'v_indicator_variance & v_evaluation_followup',
    kind: 'SQL VIEWS',
    target: 'datapoint, period, indicator, evaluation, action',
    purpose: 'Aggregates target vs. actual variance status (achieved / on_track / off_track) and overdue management response action completion.',
  },
];

export const SCHEMA_TABLES: SchemaTableSpec[] = [
  {
    name: 'project',
    domain: '2. IATI Activity Core',
    description: 'Core IATI activity record storing identifier, activity status (1–6), scope (1–8), default currency, and planned/actual schedule.',
    iatiPath: 'iati-activities/iati-activity',
    columns: [
      {name: 'id', type: 'bigint GENERATED ALWAYS AS IDENTITY', constraints: 'PRIMARY KEY', notes: 'Surrogate project key'},
      {name: 'org_id', type: 'bigint', constraints: 'NOT NULL REFERENCES organisation', notes: 'Reporting organisation'},
      {name: 'iati_identifier', type: 'text', constraints: 'UNIQUE', notes: '<iati-identifier>'},
      {name: 'status', type: 'smallint', constraints: 'CHECK (status BETWEEN 1 AND 6)', notes: '<activity-status/@code>'},
      {name: 'default_currency', type: 'char(3)', constraints: 'FK codelist(Currency)', notes: '@default-currency'},
      {name: 'capital_spend', type: 'numeric(5,2)', constraints: 'CHECK (0..100)', notes: '<capital-spend/@percentage>'},
    ],
    triggers: ['project_touch (touch_updated_at)'],
    rlsPolicy: "CREATE POLICY project_role_scope ON project FOR SELECT USING (current_setting('app.role') = 'admin' OR EXISTS (SELECT 1 FROM project_org po WHERE po.project_id = project.id AND po.org_id = current_setting('app.org_id')::bigint));",
    ddl: `CREATE TABLE project (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id bigint NOT NULL REFERENCES organisation,
  code text NOT NULL, iati_identifier text UNIQUE, title text NOT NULL,
  status smallint NOT NULL DEFAULT 2 CHECK (status BETWEEN 1 AND 6),
  planned_start date, planned_end date, actual_start date, actual_end date,
  humanitarian boolean NOT NULL DEFAULT false,
  activity_scope smallint CHECK (activity_scope BETWEEN 1 AND 8),
  internal_type project_type,
  default_currency char(3),
  hierarchy smallint NOT NULL DEFAULT 1 CHECK (hierarchy IN (1,2)),
  capital_spend numeric(5,2) CHECK (capital_spend BETWEEN 0 AND 100)
);`,
  },
  {
    name: 'result & indicator',
    domain: '3. Theory of Change & Results',
    description: 'Acyclic logframe hierarchy (Impact/Outcome/Output) linked to versioned quantitative/qualitative indicators and SDG targets.',
    iatiPath: 'iati-activity/result & iati-activity/result/indicator',
    columns: [
      {name: 'result.type', type: 'smallint', constraints: 'CHECK (type IN (1,2,3,9))', notes: '1=Output, 2=Outcome, 3=Impact, 9=Other'},
      {name: 'result.parent_result_id', type: 'bigint', constraints: 'DEFERRABLE FK', notes: 'Acyclic parent link guarded by result_no_cycle()'},
      {name: 'indicator.measure', type: 'smallint', constraints: 'CHECK (measure IN (1,2,3,4,5,9))', notes: '1=Unit, 2=%, 3=Nominal, 4=Ordinal, 5=Qualitative'},
      {name: 'indicator.sdg_indicator', type: 'text', constraints: "CHECK (~ '^[0-9]+\\.[0-9a-z]+\\.[0-9]+$')", notes: 'SDG indicator reference'},
    ],
    triggers: ['result_cycle_guard', 'indicator_touch', 'indicator_snapshot'],
    rlsPolicy: "CREATE POLICY indicator_read ON indicator FOR SELECT USING (EXISTS (SELECT 1 FROM result r JOIN project p ON p.id = r.project_id WHERE r.id = indicator.result_id));",
    ddl: `CREATE TABLE indicator (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  result_id bigint NOT NULL REFERENCES result ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9_]+$'),
  title text NOT NULL, measure smallint NOT NULL CHECK (measure IN (1,2,3,4,5,9)),
  unit text, ascending boolean NOT NULL DEFAULT true,
  frequency freq_code NOT NULL DEFAULT 'A',
  sdg_indicator text CHECK (sdg_indicator ~ '^[0-9]+\\.[0-9a-z]+\\.[0-9]+$')
);`,
  },
  {
    name: 'disagg_set & datapoint',
    domain: '4. Measurement Facts & DQA',
    description: 'Immutable combination of dim_option categories (sex, age, disability) paired with GiST-non-overlapping periods and DQA approval workflow.',
    iatiPath: 'result/indicator/period/(target|actual)/dimension',
    columns: [
      {name: 'disagg_set.canonical_key', type: 'text', constraints: 'UNIQUE', notes: 'Sorted comma-separated option_id list; id=1 is empty total'},
      {name: 'datapoint.kind', type: 'datapoint_kind', constraints: 'NOT NULL', notes: 'baseline | target | actual'},
      {name: 'datapoint.dqa_status', type: 'dqa_status', constraints: 'NOT NULL DEFAULT draft', notes: 'Gated per user_role'},
      {name: 'datapoint.verified_by', type: 'text', constraints: 'Required for verified/approved', notes: 'DQA reviewer attribution'},
    ],
    triggers: ['disagg_set_guard', 'disagg_set_key', 'datapoint_validate', 'datapoint_rules', 'datapoint_audit'],
    rlsPolicy: "CREATE POLICY dp_donor_gate ON datapoint FOR SELECT USING (current_setting('app.role') NOT IN ('donor','viewer','finance') OR dqa_status = 'approved');",
    ddl: `CREATE TABLE datapoint (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  indicator_id bigint NOT NULL, period_id bigint NOT NULL,
  kind datapoint_kind NOT NULL,
  disagg_set_id bigint NOT NULL DEFAULT 1 REFERENCES disagg_set,
  location_id bigint REFERENCES location,
  value_num numeric(20,4) CHECK (value_num >= 0),
  value_text text, dqa_status dqa_status NOT NULL DEFAULT 'draft',
  UNIQUE NULLS NOT DISTINCT (indicator_id, period_id, kind, location_id, disagg_set_id)
);`,
  },
  {
    name: 'budget, transaction & vfm_indicator',
    domain: '6. Finance & Value for Money (5Es)',
    description: 'IATI budget revisions, multi-currency transactions (1–13), and 5Es Value for Money unit-cost metrics.',
    iatiPath: 'iati-activity/budget & iati-activity/transaction',
    columns: [
      {name: 'budget.type', type: 'smallint', constraints: 'CHECK (type IN (1,2))', notes: '1=Original, 2=Revised'},
      {name: 'transaction.type', type: 'smallint', constraints: 'CHECK (type BETWEEN 1 AND 13)', notes: '1=Incoming, 2=Committed, 3=Disbursed, 4=Spent'},
      {name: 'vfm_indicator.dimension', type: 'text', constraints: 'economy|efficiency|effectiveness|equity|cost_effectiveness', notes: '5Es VfM Framework'},
    ],
    triggers: ['fx_convert() in v_funding_summary & v_donor_financial_report'],
    rlsPolicy: "CREATE POLICY finance_deny_field ON transaction FOR SELECT USING (current_setting('app.role') <> 'data_entry');",
    ddl: `CREATE TABLE vfm_indicator (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id bigint NOT NULL REFERENCES project ON DELETE CASCADE,
  dimension text NOT NULL CHECK (dimension IN ('economy','efficiency','effectiveness','equity','cost_effectiveness')),
  name text NOT NULL, unit_cost numeric(20,4), unit text,
  denominator_indicator_id bigint REFERENCES indicator
);`,
  },
  {
    name: 'evaluation, sample, finding & action',
    domain: '7. Causal Impact Evaluation',
    description: 'RCT/QED/Contribution Analysis studies, Maryland SMS rigor (1–5), treatment/control samples, OECD-DAC ratings, GRADE-CERQual findings, and management follow-up.',
    iatiPath: 'iati-activity/document-link[@category=A07]',
    columns: [
      {name: 'evaluation.design', type: 'study_design', constraints: 'ENUM', notes: 'rct, quasi_experimental, contribution_analysis, outcome_harvesting, etc.'},
      {name: 'evaluation.sms_level', type: 'smallint', constraints: 'CHECK (1..5)', notes: 'Maryland Scientific Methods Scale'},
      {name: 'evaluation_sample.arm', type: 'text', constraints: 'NOT NULL', notes: 'Treatment vs Control arm'},
      {name: 'finding.certainty', type: 'evidence_certainty', constraints: 'high|moderate|low|very_low', notes: 'GRADE-CERQual evidence confidence'},
    ],
    triggers: ['finding_question_scope', 'recommendation_finding_scope', 'finding_datapoint_scope'],
    rlsPolicy: "CREATE POLICY eval_scope ON evaluation FOR SELECT USING (current_setting('app.role') IN ('admin','project_manager','donor','viewer') OR EXISTS (SELECT 1 FROM evaluation_team et WHERE et.evaluation_id = evaluation.id));",
    ddl: `CREATE TABLE evaluation (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL UNIQUE, title text NOT NULL,
  type evaluation_type NOT NULL, design study_design,
  sms_level smallint CHECK (sms_level BETWEEN 1 AND 5),
  ethics_approved boolean NOT NULL DEFAULT false,
  independence_declared boolean NOT NULL DEFAULT false
);`,
  },
  {
    name: 'beneficiary, consent, complaint & safeguarding_incident',
    domain: '8. AAP, Consent & Safeguarding',
    description: 'Beneficiary consent ledger, Accountability to Affected Populations feedback/complaints, and isolated safeguarding incident governance.',
    iatiPath: 'Internal Governance (Non-IATI Public)',
    columns: [
      {name: 'beneficiary.external_ref', type: 'text', constraints: 'UNIQUE', notes: 'Masked unless consent=granted & DPO-reviewed'},
      {name: 'consent.status', type: 'consent_status', constraints: 'CHECK granted/withdrawn dates', notes: 'not_sought | granted | withdrawn | refused'},
      {name: 'complaint.is_safeguarding', type: 'boolean', constraints: 'CHECK sensitive/safeguarding', notes: 'Suppressed from non-admin reports'},
      {name: 'safeguarding_incident.victim_ref', type: 'text', constraints: 'Confidential', notes: 'Admin/Safeguarding Focal Point only'},
    ],
    triggers: ['complaint_touch'],
    rlsPolicy: "CREATE POLICY safeguarding_admin_only ON safeguarding_incident FOR ALL USING (current_setting('app.role') = 'admin');",
    ddl: `CREATE TABLE safeguarding_incident (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref text NOT NULL UNIQUE, project_id bigint NOT NULL REFERENCES project,
  reported_at date NOT NULL, anonymous boolean NOT NULL DEFAULT false,
  category text NOT NULL, severity complaint_severity NOT NULL DEFAULT 'medium',
  victim_ref text, status incident_status NOT NULL DEFAULT 'reported'
);`,
  },
  {
    name: 'app_user, pii_register & data_sharing_agreement',
    domain: '10. Data Governance & 7-Role RBAC',
    description: '7-role institutional access control, GDPR/DPO PII inventory, retention schedules, DSAs, and breach logs.',
    iatiPath: 'Platform Security & Governance',
    columns: [
      {name: 'app_user.role', type: 'user_role', constraints: 'NOT NULL', notes: 'admin, project_manager, evaluator, data_entry, finance, donor, viewer'},
      {name: 'pii_register.dpo_reviewed', type: 'boolean', constraints: 'NOT NULL DEFAULT false', notes: 'Required before unmasked access'},
      {name: 'document.access', type: 'access_level', constraints: 'public|internal|restricted|confidential', notes: 'Controls deliverable & evidence visibility'},
    ],
    triggers: ['app_user_touch'],
    rlsPolicy: "CREATE POLICY pii_admin_pm ON pii_register FOR SELECT USING (current_setting('app.role') IN ('admin','project_manager'));",
    ddl: `CREATE TABLE app_user (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  hashed_password text NOT NULL,
  full_name text NOT NULL,
  org_id bigint REFERENCES organisation,
  role user_role NOT NULL DEFAULT 'viewer',
  is_active boolean NOT NULL DEFAULT true
);`,
  },
];

export interface ModularMonolithBoundary {
  moduleName: string;
  pgSchema: string;
  ownedTables: string[];
  publicContract: string;
  subscribedEvents: string[];
  responsibility: string;
}

export const MODULAR_MONOLITH_MODULES: ModularMonolithBoundary[] = [
  {
    moduleName: 'Meridian.Modules.Activities',
    pgSchema: 'activities',
    ownedTables: ['project', 'project_org', 'project_country', 'project_sector', 'project_marker', 'project_tag', 'project_risk', 'location', 'geo_rollup'],
    publicContract: 'IActivitiesModuleApi (GetCommandDashboard, UpdateCharterAndDates, SaveDacSectors100Pct, UpsertRisk)',
    subscribedEvents: ['BudgetRevisedDomainEvent', 'ConsentStatusChangedDomainEvent'],
    responsibility: 'Module 1 (Portfolio & Command): Impact Dashboard, Activity Charter & DAC 100% Sum Guardrail, and Timelines & Risk Register.',
  },
  {
    moduleName: 'Meridian.Modules.Results',
    pgSchema: 'results',
    ownedTables: ['result', 'result_assumption', 'indicator', 'indicator_template', 'indicator_dimension', 'indicator_validation_rule', 'indicator_aggregation', 'period'],
    publicContract: 'IResultsModuleApi (CreateAcyclicResult, VerifyAssumption, InstantiateTemplate, CreateGuardedPeriod, SubmitMatrixDatapoint)',
    subscribedEvents: ['ActivityScheduleUpdatedDomainEvent'],
    responsibility: 'Module 2 (Results & Logframes): Hierarchical ToC (result_no_cycle), Indicator Registry & Templates, and Period Matrix with bounds/disagg checks.',
  },
  {
    moduleName: 'Meridian.Modules.DataOps',
    pgSchema: 'dataops',
    ownedTables: ['collection_round', 'source_system', 'disagg_set', 'datapoint', 'datapoint_lineage', 'datapoint_audit', 'document'],
    publicContract: 'IDataOpsModuleApi (TrackCollectionRounds, PreviewNormalization, CommitNormalizedRows, TransitionDqaWithEvidenceGate)',
    subscribedEvents: ['IndicatorValidationRuleChangedDomainEvent'],
    responsibility: 'Module 3 (Data Operations & DQA): Field Collection Rounds, Multi-NGO Normalization (Disagg Sum = Total), and Evidence-Gated DQA Verification.',
  },
  {
    moduleName: 'Meridian.Modules.Finance',
    pgSchema: 'finance',
    ownedTables: [
      'budget',
      'budget_line',
      'budget_line_amount',
      'planned_disbursement',
      'transaction',
      'fx_rate',
      'vfm_indicator',
      'abc_unit_cost_rate',
      'abc_activity',
      'abc_cost_driver',
    ],
    publicContract:
      'IFinanceVfmModuleApi (GetDonorLineVariance, RecordIatiTransaction, AddBudgetRevision, GetActivityBasedCostingPlan, AddAbcCostDriver, ComputeDynamic5EsVfm)',
    subscribedEvents: ['DatapointApprovedDomainEvent', 'ResultHierarchyUpdatedDomainEvent'],
    responsibility:
      'Module 4 (Finance, ABC & 5Es VfM): Budget Revisions & Variance, IATI FX Transactions, Activity-Based Costing Work Plans & Resource Gaps, and Live 5Es VfM.',
  },
  {
    moduleName: 'Meridian.Modules.Evaluations',
    pgSchema: 'eval',
    ownedTables: ['evaluation', 'evaluation_sample', 'evaluation_criterion_rating', 'evaluation_ethics', 'evaluation_dataset', 'finding', 'recommendation', 'action', 'learning_log'],
    publicContract: 'IEvaluationsModuleApi (AdvanceStudyLifecycle, UpsertDacRating, RecordScopedFinding, SubmitManagementResponse, LogAdaptation)',
    subscribedEvents: ['DatapointApprovedDomainEvent'],
    responsibility: 'Module 5 (Impact Evaluation & Learning): Commissioning & IRB Ethics Gate, OECD-DAC Scorecard & Scoped Findings, Management Response & Learning Log.',
  },
  {
    moduleName: 'Meridian.Modules.Governance',
    pgSchema: 'gov',
    ownedTables: ['app_user', 'beneficiary', 'consent', 'complaint', 'safeguarding_incident', 'data_sharing_agreement', 'retention_schedule', 'pii_register', 'data_breach'],
    publicContract: 'IGovernanceModuleApi (UpdateConsentWithAutoMask, TriageAapComplaint, ComposeRoleReport, ExportIatiXmlV203)',
    subscribedEvents: ['DatapointIngestedDomainEvent', 'EvaluationPublishedDomainEvent'],
    responsibility: 'Module 6 (Accountability, Reports & Architecture): Consent-Driven PII Auto-Masking, AAP Case Desk, Stakeholder Report Studio, and IATI Export.',
  },
];

export const DOTNET_11_SPEC_FILES: DotNetSpecFile[] = [
  {
    id: 'modular-monolith-host',
    title: '.NET 11 Modular Monolith Host — 6 Bounded-Context Modules',
    layer: 'Architecture / Composition Root (.NET 11)',
    filename: 'Meridian.Host/Program.cs',
    summary: 'Single deployable ASP.NET Core 11 Modular Monolith registering all 6 M&E modules (Activities, Results, DataOps, Finance, Evaluations, Governance) with isolated PostgreSQL schemas and strict in-process contracts.',
    code: `using Meridian.Modules.Activities;
using Meridian.Modules.DataOps;
using Meridian.Modules.Evaluations;
using Meridian.Modules.Finance;
using Meridian.Modules.Governance;
using Meridian.Modules.Results;

var builder = WebApplication.CreateBuilder(args);

// 6-Module Modular Monolith: each module owns a dedicated PostgreSQL schema
// (activities, results, dataops, finance, eval, gov) and exposes Minimal API groups.
builder.Services
    .AddActivitiesModule(builder.Configuration)
    .AddResultsModule(builder.Configuration)
    .AddDataOpsModule(builder.Configuration)
    .AddFinanceVfmModule(builder.Configuration)
    .AddEvaluationsModule(builder.Configuration)
    .AddGovernanceModule(builder.Configuration);

builder.Services.AddOpenApi(); // OpenAPI 3.2 in .NET 11
builder.Services.AddAuthorization();

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();

app.MapActivitiesEndpoints();   // Module 1: Dashboard, Charters & DAC 100%, Risks
app.MapResultsEndpoints();      // Module 2: ToC Results, Indicators, Period Matrix
app.MapDataOpsEndpoints();      // Module 3: Collection Rounds, Normalization, DQA
app.MapFinanceVfmEndpoints();   // Module 4: Budgets, Transactions, Live 5Es VfM
app.MapEvaluationsEndpoints();  // Module 5: Studies, OECD-DAC, Mgmt Response
app.MapGovernanceEndpoints();   // Module 6: Consent & AAP Desk, Reports, IATI XML

app.Run();`,
  },
  {
    id: 'cross-module-validators',
    title: 'Cross-Module Business Rule Validators (DAC 100%, Date Bounds, DQA Evidence Gate)',
    layer: 'Domain Invariants (.NET 11 / C# 15)',
    filename: 'Meridian.Modules.DataOps/Domain/CrossModuleValidators.cs',
    summary: 'Authoritative C# 15 invariants enforcing DAC sector 100% splits, activity-to-period date bounds, disagg sum == total, and DQA evidence document requirements.',
    code: `namespace Meridian.Modules.DataOps.Domain;

public sealed record ValidationIssue(string Code, string Field, string Message);

public interface IDacSectorValidator
{
    IReadOnlyList<ValidationIssue> Validate100Pct(IReadOnlyList<(string Code, decimal Pct)> sectors);
}

public interface IDqaEvidenceGate
{
    IReadOnlyList<ValidationIssue> ValidateApproval(
        string callerRole,
        string targetStatus,
        IReadOnlyCollection<long> attachedDocumentIds);
}

public sealed class DqaEvidenceGate : IDqaEvidenceGate
{
    public IReadOnlyList<ValidationIssue> ValidateApproval(
        string callerRole,
        string targetStatus,
        IReadOnlyCollection<long> attachedDocumentIds)
    {
        if (callerRole is not ("admin" or "project_manager"))
            return [new("DQA_FORBIDDEN_ROLE", "role", "Only Admin or PM may transition DQA status.")];

        if (targetStatus == "approved" && attachedDocumentIds.Count == 0)
            return [new("DQA_EVIDENCE_REQUIRED", "evidence_document_ids",
                "DQA approval requires at least one verified evidence document link.")];

        return [];
    }
}`,
  },
  {
    id: 'minimal-api',
    title: 'ASP.NET Core 11 Minimal API + Dynamic 5Es VfM & Async Validation',
    layer: 'Finance & DataOps Endpoints (.NET 11)',
    filename: 'Meridian.Modules.Finance/Endpoints/FinanceVfmEndpoints.cs',
    summary: 'Uses .NET 11 Minimal API IAsyncValidatableObject for IATI transaction recording and computes dynamic 5Es VfM ratios from approved denominator datapoints.',
    code: `using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Http.HttpResults;

namespace Meridian.Modules.Finance.Endpoints;

public sealed class RecordTransactionRequest : IAsyncValidatableObject
{
    public required long ProjectId { get; init; }
    public required int TransactionType { get; init; } // 1=Incoming..4=Expenditure
    public required DateOnly TxnDate { get; init; }
    public required string Currency { get; init; }
    public required decimal Value { get; init; }
    public long? BudgetLineId { get; init; }

    public async IAsyncEnumerable<ValidationResult> ValidateAsync(ValidationContext ctx)
    {
        if (TransactionType is < 1 or > 13)
            yield return new ValidationResult("IATI transaction-type must be 1..13.", [nameof(TransactionType)]);
        if (Value <= 0)
            yield return new ValidationResult("Transaction value must be positive.", [nameof(Value)]);
        await Task.CompletedTask;
    }
}

public static class FinanceVfmEndpoints
{
    public static IEndpointRouteBuilder MapFinanceVfmEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/finance").RequireAuthorization();
        group.MapPost("/transactions", async Task<Results<Created<TransactionDto>, ValidationProblem>> (
            RecordTransactionRequest req,
            IFinanceVfmModuleApi financeApi,
            CancellationToken ct) =>
        {
            var created = await financeApi.RecordTransactionAndRecalculateVfmAsync(req, ct);
            return TypedResults.Created($"/api/finance/transactions/{created.Id}", created);
        }).ProducesOpenApiV32();

        return app;
    }
}`,
  },
  {
    id: 'efcore-11',
    title: 'EF Core 11 RLS Session Interceptor & Consent-Driven PII Auto-Masking',
    layer: 'Persistence & Governance (.NET 11)',
    filename: 'Meridian.Modules.Governance/Persistence/RlsConsentPolicy.cs',
    summary: 'Propagates app.role & app.org_id into PostgreSQL RLS and enforces automatic BEN-TOKEN-XXXX masking whenever beneficiary consent != granted.',
    code: `using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Meridian.Modules.Governance.Persistence;

public sealed class RlsSessionInterceptor(string role, long orgId) : DbConnectionInterceptor
{
    public override async Task ConnectionOpenedAsync(
        DbConnection connection,
        ConnectionEndEventData eventData,
        CancellationToken ct = default)
    {
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = "SELECT set_config('app.role', @r, true), set_config('app.org_id', @o, true);";
        var pR = cmd.CreateParameter(); pR.ParameterName = "r"; pR.Value = role; cmd.Parameters.Add(pR);
        var pO = cmd.CreateParameter(); pO.ParameterName = "o"; pO.Value = orgId.ToString(); cmd.Parameters.Add(pO);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}

public static class BeneficiaryPrivacyProjections
{
    public static IQueryable<BeneficiaryDto> SelectWithConsentAutoMask(
        this IQueryable<BeneficiaryEntity> query,
        string callerRole) =>
        query.Select(b => new BeneficiaryDto(
            b.Id,
            callerRole == "admin" || (callerRole == "project_manager" && b.ConsentStatus == "granted")
                ? b.ExternalRef
                : $"BEN-TOKEN-{b.Id:D4}",
            b.ConsentStatus,
            callerRole == "admin" && b.SafeguardingConcern));
}`,
  },
];
