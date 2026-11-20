// Exact domain enums & relational types mirroring the consolidated PostgreSQL M&E + IATI schema

export type OrgRole = 'reporting' | 'donor' | 'implementing' | 'government' | 'other';
export type DatapointKind = 'baseline' | 'target' | 'actual';
export type DqaStatus = 'draft' | 'submitted' | 'verified' | 'approved' | 'rejected';
export type FreqCode = 'A' | 'S' | 'Q' | 'M' | 'W' | 'D' | 'B' | 'N';
export type ProjectType =
  | 'service_delivery'
  | 'infrastructure'
  | 'capacity_building'
  | 'policy_advocacy'
  | 'research'
  | 'humanitarian_response'
  | 'grant_making'
  | 'behaviour_change'
  | 'other';
export type EvaluationType =
  | 'baseline'
  | 'midline'
  | 'endline'
  | 'midterm_review'
  | 'final_evaluation'
  | 'ex_post'
  | 'impact'
  | 'process'
  | 'thematic'
  | 'real_time'
  | 'meta_evaluation'
  | 'synthesis';
export type EvaluationStatus =
  | 'planned'
  | 'commissioned'
  | 'inception'
  | 'fieldwork'
  | 'draft_report'
  | 'final_report'
  | 'management_response'
  | 'published'
  | 'cancelled';
export type DacCriterion =
  | 'relevance'
  | 'coherence'
  | 'effectiveness'
  | 'efficiency'
  | 'impact'
  | 'sustainability';
export type StudyDesign =
  | 'rct'
  | 'quasi_experimental'
  | 'observational'
  | 'qualitative'
  | 'mixed_methods'
  | 'case_study'
  | 'contribution_analysis'
  | 'outcome_harvesting'
  | 'most_significant_change'
  | 'process_tracing'
  | 'systematic_review';
export type EvidenceCertainty = 'high' | 'moderate' | 'low' | 'very_low';
export type FindingKind = 'finding' | 'conclusion' | 'lesson';
export type ResponseStatus = 'accepted' | 'partially_accepted' | 'rejected';
export type ActionStatus = 'not_started' | 'in_progress' | 'completed' | 'overdue' | 'cancelled';
export type AccessLevel = 'public' | 'internal' | 'restricted' | 'confidential';
export type TeamRole = 'team_leader' | 'evaluator' | 'methodologist' | 'qa_reviewer' | 'translator' | 'enumerator';
export type BeneficiaryType = 'individual' | 'household' | 'group' | 'organisation';
export type ConsentStatus = 'not_sought' | 'granted' | 'withdrawn' | 'refused';
export type FeedbackChannel = 'hotline' | 'helpdesk' | 'community_meeting' | 'written' | 'digital' | 'staff' | 'other';
export type ComplaintCategory = 'feedback' | 'complaint' | 'sensitive' | 'safeguarding';
export type ComplaintStatus = 'received' | 'acknowledged' | 'under_review' | 'referred' | 'resolved' | 'closed' | 'withdrawn';
export type ComplaintSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentStatus = 'reported' | 'under_investigation' | 'referred' | 'closed' | 'unsubstantiated';
export type RiskStatus = 'open' | 'mitigating' | 'closed' | 'accepted' | 'materialized';
export type AggregationMethod = 'sum' | 'mean' | 'weighted_mean' | 'median' | 'max' | 'min' | 'last' | 'ratio' | 'narrative';
export type CollectionMode = 'survey' | 'kii' | 'fgd' | 'routine' | 'census' | 'register';
export type GovernanceBasis =
  | 'consent'
  | 'contract'
  | 'legal_obligation'
  | 'vital_interest'
  | 'public_task'
  | 'legitimate_interest';
export type BreachStatus = 'suspected' | 'confirmed' | 'contained' | 'reported' | 'closed';
export type UserRole = 'admin' | 'project_manager' | 'evaluator' | 'data_entry' | 'finance' | 'donor' | 'viewer';
export type VfmDimension = 'economy' | 'efficiency' | 'effectiveness' | 'equity' | 'cost_effectiveness';
export type RegionKey = 'ALL' | 'EAST_AFRICA' | 'SOUTH_ASIA' | 'LATIN_AMERICA' | 'MENA';

// 1. Reference
export interface CodelistItem {
  list: string;
  code: string;
  name: string;
  category?: string;
}

export interface Organisation {
  id: number;
  iati_org_id: string;
  name: string;
  role: OrgRole;
}

export interface DimCategory {
  id: number;
  name: string;
  sdmx_concept: string | null;
  label: string;
}

export interface DimOption {
  id: number;
  category_id: number;
  code: string;
  label: string;
  sort_order: number;
}

export interface LocationItem {
  id: number;
  ref: string;
  name: string;
  country: string;
  admin1: string;
  admin2?: string;
  region: Exclude<RegionKey, 'ALL'>;
  lat: number;
  lon: number;
}

export interface GeoRollup {
  child_location_id: number;
  parent_location_id: number;
}

export interface FxRate {
  from_currency: string;
  to_currency: string;
  rate_date: string;
  rate: number;
}

export interface SourceSystem {
  id: number;
  code: string;
  name: string;
  system_type: string;
  endpoint_url?: string;
}

export interface DocumentItem {
  id: number;
  url: string;
  title: string;
  format: string;
  category: string;
  doc_date: string;
  language: string;
  access: AccessLevel;
  sha256: string;
}

// 2. Projects & Classification
export interface Project {
  id: number;
  org_id: number;
  code: string;
  iati_identifier: string;
  title: string;
  status: 1 | 2 | 3 | 4 | 5 | 6; // IATI ActivityStatus
  planned_start: string;
  planned_end: string;
  actual_start: string | null;
  actual_end: string | null;
  humanitarian: boolean;
  activity_scope: number;
  internal_type: ProjectType;
  default_aid_type: string;
  default_currency: string;
  hierarchy: 1 | 2;
  capital_spend: number;
  region: Exclude<RegionKey, 'ALL'>;
}

export interface ProjectOrg {
  project_id: number;
  org_id: number;
  role: 1 | 2 | 3 | 4; // 1=Funding, 2=Accountable, 3=Extending, 4=Implementing
}

export interface ProjectCountry {
  project_id: number;
  country: string;
  pct: number;
}

export interface ProjectSector {
  project_id: number;
  vocabulary: string;
  code: string;
  name: string;
  pct: number;
}

export interface ProjectMarker {
  project_id: number;
  marker: number;
  name: string;
  significance: 0 | 1 | 2 | 3;
}

export interface ProjectTag {
  project_id: number;
  vocabulary: number;
  code: string;
  label: string;
}

// 3. Results Framework
export interface ResultItem {
  id: number;
  project_id: number;
  parent_result_id: number | null;
  code: string;
  type: 1 | 2 | 3 | 9; // 1=Output, 2=Outcome, 3=Impact, 9=Other
  title: string;
}

export interface ResultAssumption {
  id: number;
  result_id: number;
  statement: string;
  holds: boolean | null;
  verified_at: string | null;
  evidence_document_id: number | null;
}

export interface ProjectRisk {
  id: number;
  project_id: number;
  seq: number;
  category: string;
  description: string;
  likelihood: number;
  impact: number;
  residual_likelihood: number;
  residual_impact: number;
  mitigation: string;
  owner: string;
  status: RiskStatus;
  linked_result_id: number | null;
}

export interface Indicator {
  id: number;
  result_id: number;
  code: string;
  title: string;
  definition: string;
  measure: 1 | 2 | 3 | 4 | 5 | 9;
  unit: string | null;
  numerator_def: string | null;
  denominator_def: string | null;
  method: string;
  ascending: boolean;
  aggregation_status: boolean;
  frequency: FreqCode;
  data_source: string;
  responsible_person: string;
  sdg_indicator: string | null;
}

export interface IndicatorDimension {
  indicator_id: number;
  category_id: number;
  required: boolean;
}

export interface IndicatorValidationRule {
  id: number;
  indicator_id: number;
  rule: string;
  min_value: number | null;
  max_value: number | null;
  severity: 'error' | 'warning';
}

export interface IndicatorAggregation {
  indicator_id: number;
  method: AggregationMethod;
  weight_source: string | null;
  formula: string | null;
  rollup_from: string;
  rollup_to: string;
  note: string;
}

export interface IndicatorTemplate {
  id: number;
  project_type: ProjectType;
  code: string;
  title: string;
  measure: 1 | 2 | 3 | 4 | 5 | 9;
  unit: string | null;
  numerator_def: string | null;
  denominator_def: string | null;
  ascending: boolean;
  frequency: FreqCode;
  result_type: 1 | 2 | 3 | 9;
  sdg_target: string | null;
  required_dimensions: string[];
}

export interface PeriodItem {
  id: number;
  indicator_id: number;
  start_date: string;
  end_date: string;
  label: string;
}

// 4. Measurement Facts
export interface DisaggSet {
  id: number;
  canonical_key: string;
  option_ids: number[];
  labels: string[]; // e.g. ['Female', '15–24'] or ['Total']
}

export interface Datapoint {
  id: number;
  indicator_id: number;
  period_id: number;
  kind: DatapointKind;
  disagg_set_id: number;
  location_id: number | null;
  value_num: number | null;
  value_text: string | null;
  comment: string | null;
  baseline_year: number | null;
  dqa_status: DqaStatus;
  verified_by: string | null;
  verified_at: string | null;
  recorded_by: string;
  created_at: string;
  updated_at: string;
  evidence_document_ids: number[];
}

export interface DatapointLineage {
  datapoint_id: number;
  source_system_id: number;
  source_ref: string;
  collected_at: string;
  ingested_at: string;
  transformed: boolean;
  transformation_note: string;
  etl_run_id: string;
}

export interface DatapointAudit {
  id: number;
  datapoint_id: number;
  op: 'I' | 'U' | 'D';
  changed_at: string;
  changed_by: string;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
}

// 5. Funding & 5Es VfM
export interface Budget {
  id: number;
  project_id: number;
  type: 1 | 2; // 1=Original, 2=Revised
  period_start: string;
  period_end: string;
  currency: string;
  value_date: string;
  value: number;
}

export interface BudgetLine {
  id: number;
  project_id: number;
  ref: string;
  name: string;
}

export interface BudgetLineAmount {
  budget_id: number;
  line_id: number;
  value: number;
}

export interface PlannedDisbursement {
  id: number;
  project_id: number;
  period_start: string;
  period_end: string;
  currency: string;
  value_date: string;
  value: number;
}

export interface TransactionItem {
  id: number;
  project_id: number;
  ref: string;
  type: number; // 1=Incoming Funds, 2=Commitment, 3=Disbursement, 4=Expenditure
  txn_date: string;
  currency: string;
  value_date: string;
  value: number;
  provider_org_id: number | null;
  receiver_org_id: number | null;
  flow_type: string;
  finance_type: string;
  aid_type: string;
  budget_line_id: number | null;
  humanitarian: boolean;
  description: string;
}

export interface VfmIndicator {
  id: number;
  project_id: number;
  dimension: VfmDimension;
  name: string;
  unit_cost: number;
  unit: string;
  denominator_indicator_id: number | null;
  period_start: string;
  period_end: string;
  currency: string;
  note: string;
}

// 6. Impact Evaluation & Evidence Synthesis
export interface Evaluation {
  id: number;
  code: string;
  title: string;
  project_ids: number[];
  type: EvaluationType;
  status: EvaluationStatus;
  purpose: string;
  scope: string;
  commissioner_org_id: number;
  lead_evaluator_org_id: number;
  design: StudyDesign;
  methodology: string;
  limitations: string;
  sampling_approach: string;
  reporting_standard: string;
  sms_level: 1 | 2 | 3 | 4 | 5;
  ethics_approved: boolean;
  independence_declared: boolean;
  start_date: string;
  end_date: string;
  report_document_id: number | null;
  published_at: string | null;
}

export interface EvaluationSample {
  id: number;
  evaluation_id: number;
  arm: string;
  stratum: string | null;
  target_n: number;
  achieved_n: number;
  attrition_n: number;
  power_calculation: string;
}

export interface EvaluationCriterionRating {
  evaluation_id: number;
  criterion: DacCriterion;
  rating: number;
  scale_max: 4 | 5 | 6;
  rationale: string;
}

export interface EvaluationEthics {
  evaluation_id: number;
  approval_ref: string;
  approval_body: string;
  approval_date: string;
  consent_approach: string;
  data_protection_basis: string;
  safeguarding_measures: string;
  do_no_harm_assessment: string;
  anonymisation: boolean;
}

export interface EvaluationDataset {
  id: number;
  evaluation_id: number;
  code: string;
  title: string;
  instrument: string;
  round: string;
  n_records: number;
  unit_of_observation: string;
  contains_pii: boolean;
  access: AccessLevel;
  ddi_document_id: number | null;
}

export interface Finding {
  id: number;
  evaluation_id: number;
  seq: number;
  kind: FindingKind;
  statement: string;
  criterion: DacCriterion;
  certainty: EvidenceCertainty;
  limitations: string;
  cited_datapoint_ids: number[];
}

export interface RecommendationItem {
  id: number;
  evaluation_id: number;
  seq: number;
  statement: string;
  priority: 1 | 2 | 3;
  addressee_org_id: number;
  rationale: string;
  response_status: ResponseStatus | null;
  response_rationale: string | null;
  responded_by: string | null;
  responded_at: string | null;
}

export interface ActionItem {
  id: number;
  recommendation_id: number;
  seq: number;
  description: string;
  owner_org_id: number;
  owner_name: string;
  due_date: string;
  status: ActionStatus;
  completed_date: string | null;
  verification_document_id: number | null;
}

// 7. Data Collection & Learning
export interface CollectionRound {
  id: number;
  project_id: number;
  instrument_code: string;
  instrument_name: string;
  round: string;
  mode: CollectionMode;
  planned_start: string;
  planned_end: string;
  actual_start: string | null;
  target_n: number;
  achieved_n: number;
  response_rate: number;
  status: string;
  enumerator_names: string[];
  indicator_ids: number[];
}

export interface LearningLog {
  id: number;
  project_id: number;
  log_date: string;
  entry_type: 'after_action_review' | 'lesson' | 'adaptation' | 'decision';
  statement: string;
  context: string;
  decision_made: string;
  decided_by: string;
  implemented: boolean;
  evaluation_id: number | null;
  source_finding_id: number | null;
}

// 8. AAP, Privacy & Governance
export interface BeneficiaryRecord {
  id: number;
  external_ref: string;
  btype: BeneficiaryType;
  country: string;
  admin1: string;
  safeguarding_concern: boolean;
  consent_purpose: string;
  consent_status: ConsentStatus;
  consent_granted_at: string | null;
  legal_basis: string;
}

export interface ComplaintRecord {
  id: number;
  ref: string;
  project_id: number;
  category: ComplaintCategory;
  severity: ComplaintSeverity;
  channel: FeedbackChannel;
  received_at: string;
  received_by: string;
  description: string;
  consent_to_share: boolean;
  beneficiary_id: number | null;
  status: ComplaintStatus;
  resolution: string | null;
  resolved_at: string | null;
  is_safeguarding: boolean;
}

export interface SafeguardingIncident {
  id: number;
  ref: string;
  project_id: number;
  reported_at: string;
  reported_by: string | null;
  anonymous: boolean;
  category: string;
  severity: ComplaintSeverity;
  victim_ref: string;
  status: IncidentStatus;
  referred_to: string | null;
  outcome: string | null;
  closed_at: string | null;
}

export interface DataSharingAgreement {
  id: number;
  ref: string;
  counterparty_org_id: number;
  purpose: string;
  legal_basis: GovernanceBasis;
  data_classes: string;
  effective_from: string;
  expires: string;
}

export interface RetentionSchedule {
  id: number;
  data_class: string;
  retention_period: string;
  legal_basis: string;
  disposal_method: string;
  review_date: string;
}

export interface PiiRegisterItem {
  id: number;
  project_id: number;
  data_class: string;
  contains_pii: boolean;
  lawful_basis: GovernanceBasis;
  retention_schedule_id: number;
  dpo_reviewed: boolean;
  note: string;
}

export interface DataBreach {
  id: number;
  ref: string;
  detected_at: string;
  affected_data_class: string;
  affected_records: number;
  severity: ComplaintSeverity;
  status: BreachStatus;
  regulatory_reported: boolean;
  mitigation: string;
}

// 9. Auth & RBAC
export interface AppUser {
  id: number;
  email: string;
  full_name: string;
  org_id: number;
  org_name: string;
  role: UserRole;
  title: string;
  scope_summary: string;
  assigned_round_ids?: number[];
  assigned_evaluation_ids?: number[];
}

export interface RedactionRuleEvent {
  domain: string;
  rule: string;
  affected_count: number;
  action: 'filtered' | 'masked' | 'suppressed' | 'read_only';
}

export interface RedactionManifest {
  active_role: UserRole;
  active_org_name: string;
  max_access_level: AccessLevel;
  dqa_gate: string;
  pii_visibility: string;
  safeguarding_visibility: string;
  events: RedactionRuleEvent[];
}

export type AccessAuditAction = 'READ' | 'CREATE' | 'UPDATE' | 'EXPORT' | 'DENIED';

export interface AccessAuditEntry {
  id: number;
  timestamp: string;
  role: UserRole;
  actor_email: string;
  actor_name: string;
  action: AccessAuditAction;
  resource_domain: string;
  resource_id: string | null;
  endpoint: string;
  http_status: number;
  outcome: 'allowed' | 'redacted' | 'denied';
  summary: string;
}

export type TocStage = 'input' | 'activity' | 'output' | 'outcome' | 'impact';
export type TocSphere = 'control' | 'influence' | 'interest';
export type TocEvidenceStrength = 'strong' | 'moderate' | 'emerging' | 'untested';

export interface TocNode {
  id: number;
  project_id: number;
  stage: TocStage;
  sphere: TocSphere;
  code: string;
  title: string;
  narrative: string;
  linked_result_id: number | null;
}

export interface TocEdge {
  id: number;
  project_id: number;
  from_node_id: number;
  to_node_id: number;
  mechanism: string;
  evidence_strength: TocEvidenceStrength;
  assumption_id: number | null;
}

// 11. Activity-Based Costing (ABC) & Costed M&E Work Plans
export type AbcCostCategory =
  | 'human_resources'
  | 'transport_logistics'
  | 'equipment_tech'
  | 'training_workshops'
  | 'field_surveys'
  | 'printing_comms'
  | 'evaluation_qa'
  | 'overhead';

export type AbcActivityStatus = 'planned' | 'funded' | 'in_progress' | 'completed';

export interface AbcUnitCostRate {
  id: number;
  code: string;
  category: AbcCostCategory;
  name: string;
  unit_label: string;
  default_unit_cost: number;
  currency: string;
}

export interface AbcActivity {
  id: number;
  project_id: number;
  code: string;
  title: string;
  me_component: string;
  linked_result_id: number | null;
  linked_budget_line_id: number | null;
  responsible_owner: string;
  fiscal_quarter: string;
  currency: string;
  secured_funding: number;
  actual_spent: number;
  status: AbcActivityStatus;
  notes: string;
}

export interface AbcCostDriverItem {
  id: number;
  abc_activity_id: number;
  rate_id: number | null;
  category: AbcCostCategory;
  resource_name: string;
  unit_label: string;
  quantity: number;
  frequency: number;
  unit_cost: number;
  currency: string;
}



