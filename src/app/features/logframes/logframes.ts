import {HttpClient} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, effect, inject, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';

interface LogframeProjectBundle {
  project: {
    id: number;
    code: string;
    iati_identifier: string;
    title: string;
    internal_type: string;
    default_currency: string;
    planned_start: string;
    planned_end: string;
  };
  results: {
    id: number;
    parent_result_id: number | null;
    code: string;
    type: 1 | 2 | 3 | 9;
    title: string;
    assumptions: {id: number; statement: string; holds: boolean | null; verified_at: string | null}[];
    indicators: {
      id: number;
      code: string;
      title: string;
      measure: number;
      unit: string | null;
      frequency: string;
      sdg_indicator: string | null;
      dimensions: {category_id: number; name: string; required: boolean}[];
      aggregation: {method: string; formula: string | null; rollup_from: string; rollup_to: string} | null;
      datapoints: {
        id: number;
        kind: string;
        value_num: number | null;
        value_text: string | null;
        disagg_label: string;
        period_label: string;
        dqa_status: string;
      }[];
    }[];
  }[];
  risks: {
    id: number;
    seq: number;
    category: string;
    description: string;
    likelihood: number;
    impact: number;
    mitigation: string;
    owner: string;
    status: string;
  }[];
  sectors: {code: string; name: string; pct: number}[];
  markers: {marker: number; name: string; significance: number}[];
}

interface IndicatorTemplateItem {
  id: number;
  project_type: string;
  code: string;
  title: string;
  unit: string | null;
  frequency: string;
  sdg_target: string | null;
  required_dimensions: string[];
}

interface EvaluationItem {
  id: number;
  code: string;
  title: string;
  type: string;
  status: string;
  purpose: string;
  scope: string;
  design: string;
  methodology: string;
  limitations: string;
  reporting_standard: string;
  sms_level: number;
  ethics_approved: boolean;
  independence_declared: boolean;
  samples: {
    id: number;
    arm: string;
    stratum: string | null;
    target_n: number;
    achieved_n: number;
    attrition_n: number;
    power_calculation: string;
  }[];
  ratings: {criterion: string; rating: number; scale_max: number; rationale: string}[];
  ethics: {
    approval_ref: string;
    approval_body: string;
    consent_approach: string;
    do_no_harm_assessment: string;
  } | null;
  datasets: {
    id: number;
    code: string;
    title: string;
    n_records: number;
    contains_pii: boolean;
    access: string;
    pii_notice: string | null;
  }[];
  findings: {
    id: number;
    seq: number;
    kind: string;
    statement: string;
    criterion: string;
    certainty: string;
    limitations: string;
    cited_datapoint_ids: number[];
  }[];
  recommendations: {
    id: number;
    seq: number;
    statement: string;
    priority: number;
    response_status: string | null;
    response_rationale: string | null;
    actions: {
      id: number;
      description: string;
      owner_name: string;
      due_date: string;
      status: string;
    }[];
  }[];
}

interface LearningLogItem {
  id: number;
  project_id: number;
  log_date: string;
  entry_type: string;
  statement: string;
  context: string;
  decision_made: string;
  decided_by: string;
  implemented: boolean;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-logframes',
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
            Logframes, Indicators &amp; Causal Impact Studies
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            TolaData-style hierarchical results frameworks, disaggregated indicator tracking, RCT/QED counterfactuals, and OECD-DAC evaluations
          </p>
        </div>

        <div class="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          @for (tab of tabs; track tab.key) {
            <button
              type="button"
              (click)="activeTab.set(tab.key)"
              class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
              [class]="activeTab() === tab.key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'"
            >
              {{ tab.label }}
            </button>
          }
        </div>
      </div>

      @if (loading()) {
        <div class="space-y-4">
          <div class="h-28 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
          <div class="h-80 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
        </div>
      } @else {
        @switch (activeTab()) {
          @case ('logframes') {
            <div class="space-y-6">
              @for (bundle of logframes(); track bundle.project.id) {
                <article class="rounded-xl border border-slate-200 bg-white">
                  <!-- Project Logframe Header -->
                  <div class="p-5 border-b border-slate-200 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                    <div>
                      <div class="text-xs font-mono text-slate-500">
                        {{ bundle.project.iati_identifier }} · {{ bundle.project.internal_type }} · {{ bundle.project.default_currency }}
                      </div>
                      <h2 class="mt-1 text-base font-semibold text-slate-900">{{ bundle.project.title }}</h2>
                      <div class="mt-1 text-xs text-slate-500">
                        @for (sec of bundle.sectors; track sec.code) {
                          <span>DAC {{ sec.code }} {{ sec.name }} ({{ sec.pct }}%)</span>
                        }
                        @for (mk of bundle.markers; track mk.marker) {
                          <span> · {{ mk.name }} (Sig {{ mk.significance }})</span>
                        }
                      </div>
                    </div>

                    @if (canEdit()) {
                      <button
                        type="button"
                        (click)="openInstantiateModal(bundle)"
                        class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <mat-icon class="!text-base !w-4 !h-4">add</mat-icon>
                        Add Indicator from Template
                      </button>
                    }
                  </div>

                  <!-- Results Hierarchy -->
                  <div class="divide-y divide-slate-200">
                    @for (res of bundle.results; track res.id) {
                      <div class="p-5" [class.pl-10]="res.type === 2" [class.pl-14]="res.type === 1">
                        <div class="flex flex-col gap-1 md:flex-row md:items-baseline md:justify-between">
                          <div class="flex items-baseline gap-2">
                            <span class="text-xs font-mono font-semibold text-teal-800">
                              {{ resultTypeLabel(res.type) }} · {{ res.code }}
                            </span>
                            <span class="text-sm font-semibold text-slate-900">{{ res.title }}</span>
                          </div>
                          <span class="text-xs text-slate-500 font-mono shrink-0">
                            {{ res.indicators.length }} indicator(s)
                          </span>
                        </div>

                        <!-- Result Assumptions -->
                        @if (res.assumptions.length > 0) {
                          <div class="mt-2.5 space-y-1">
                            @for (a of res.assumptions; track a.id) {
                              <div class="text-xs text-slate-600 flex items-center gap-2">
                                <span class="font-medium" [class]="a.holds ? 'text-emerald-700' : 'text-red-700'">
                                  {{ a.holds ? 'Assumption Holds' : 'Assumption Broken' }}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{{ a.statement }}</span>
                              </div>
                            }
                          </div>
                        }

                        <!-- Indicators inside Result -->
                        @if (res.indicators.length > 0) {
                          <div class="mt-4 space-y-3">
                            @for (ind of res.indicators; track ind.id) {
                              <div class="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                                <div class="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                                  <div>
                                    <div class="text-xs font-mono text-slate-500">
                                      {{ ind.code }} · Freq {{ ind.frequency }} · Unit: {{ ind.unit ?? 'Narrative' }}
                                      @if (ind.sdg_indicator) {
                                        · SDG {{ ind.sdg_indicator }}
                                      }
                                      @if (ind.aggregation) {
                                        · Agg: {{ ind.aggregation.method }} ({{ ind.aggregation.rollup_from }}→{{ ind.aggregation.rollup_to }})
                                      }
                                    </div>
                                    <div class="mt-0.5 text-sm font-medium text-slate-900">{{ ind.title }}</div>
                                  </div>
                                  <div class="text-xs text-slate-600">
                                    Dimensions:
                                    @if (ind.dimensions.length === 0) {
                                      <span class="font-mono">Total only</span>
                                    } @else {
                                      @for (d of ind.dimensions; track d.category_id; let last = $last) {
                                        <span class="font-mono">{{ d.name }}{{ d.required ? '*' : '' }}{{ last ? '' : ', ' }}</span>
                                      }
                                    }
                                  </div>
                                </div>

                                @if (ind.datapoints.length > 0) {
                                  <div class="mt-3 overflow-x-auto rounded-md border border-slate-200 bg-white">
                                    <table class="w-full text-left border-collapse text-xs">
                                      <thead>
                                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                                          <th class="py-1.5 px-3">Period</th>
                                          <th class="py-1.5 px-3">Kind</th>
                                          <th class="py-1.5 px-3">Disaggregation (disagg_set)</th>
                                          <th class="py-1.5 px-3 text-right">Value</th>
                                          <th class="py-1.5 px-3">DQA Status</th>
                                        </tr>
                                      </thead>
                                      <tbody class="divide-y divide-slate-100">
                                        @for (dp of ind.datapoints; track dp.id) {
                                          <tr>
                                            <td class="py-2 px-3 text-slate-700">{{ dp.period_label }}</td>
                                            <td class="py-2 px-3 font-mono text-slate-800">{{ dp.kind }}</td>
                                            <td class="py-2 px-3 text-slate-600">{{ dp.disagg_label }}</td>
                                            <td class="py-2 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                                              {{ dp.value_num !== null ? (dp.value_num | number) : dp.value_text }}
                                            </td>
                                            <td class="py-2 px-3 font-mono text-slate-700">{{ dp.dqa_status }}</td>
                                          </tr>
                                        }
                                      </tbody>
                                    </table>
                                  </div>
                                }
                              </div>
                            }
                          </div>
                        }
                      </div>
                    }
                  </div>
                </article>
              }
            </div>
          }

          @case ('evaluations') {
            @if (evalRestricted()) {
              <div class="rounded-xl border border-slate-200 bg-white p-8 text-center">
                <p class="text-sm font-semibold text-slate-900">Evaluation Access Restricted</p>
                <p class="mt-1 text-xs text-slate-600 max-w-lg mx-auto">{{ evalRestrictedMsg() }}</p>
              </div>
            } @else if (evaluations().length === 0) {
              <div class="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
                No impact evaluations match your active role and regional scope.
              </div>
            } @else {
              <div class="space-y-6">
                @for (ev of evaluations(); track ev.id) {
                  <article class="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                    <div class="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                      <div>
                        <div class="text-xs font-mono text-slate-500">
                          {{ ev.code }} · {{ ev.design }} · Maryland SMS Level {{ ev.sms_level }}/5 · {{ ev.reporting_standard }}
                        </div>
                        <h2 class="mt-1 text-lg font-semibold text-slate-900">{{ ev.title }}</h2>
                        <p class="mt-1 text-xs text-slate-600 max-w-3xl">{{ ev.purpose }} — {{ ev.scope }}</p>
                      </div>
                      <div class="text-xs font-mono text-slate-700 shrink-0">
                        Status: {{ ev.status }} · Ethics {{ ev.ethics_approved ? 'Approved' : 'Pending' }}
                      </div>
                    </div>

                    <!-- Counterfactual Sample Arms -->
                    @if (ev.samples.length > 0) {
                      <div>
                        <h3 class="text-xs font-semibold text-slate-900 mb-2">
                          Counterfactual Sample &amp; Attrition (evaluation_sample)
                        </h3>
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                          @for (s of ev.samples; track s.id) {
                            <div class="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                              <div class="font-medium text-slate-900">{{ s.arm }}</div>
                              <div class="text-slate-500 mt-0.5">{{ s.stratum }} · {{ s.power_calculation }}</div>
                              <div class="mt-2 font-mono tabular-nums text-slate-800">
                                Target N: {{ s.target_n | number }} · Achieved N: {{ s.achieved_n | number }} · Attrition: {{ s.attrition_n | number }}
                              </div>
                            </div>
                          }
                        </div>
                      </div>
                    }

                    <!-- OECD-DAC 6 Criteria -->
                    @if (ev.ratings.length > 0) {
                      <div>
                        <h3 class="text-xs font-semibold text-slate-900 mb-2">
                          OECD-DAC Criterion Scorecard (evaluation_criterion_rating)
                        </h3>
                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          @for (rt of ev.ratings; track rt.criterion) {
                            <div class="rounded-lg border border-slate-200 p-3 text-xs">
                              <div class="flex items-center justify-between">
                                <span class="font-semibold capitalize text-slate-900">{{ rt.criterion }}</span>
                                <span class="font-mono tabular-nums font-semibold text-teal-800">
                                  {{ rt.rating }} / {{ rt.scale_max }}
                                </span>
                              </div>
                              <p class="mt-1 text-slate-600">{{ rt.rationale }}</p>
                            </div>
                          }
                        </div>
                      </div>
                    }

                    <!-- Findings & GRADE-CERQual Certainty -->
                    @if (ev.findings.length > 0) {
                      <div>
                        <h3 class="text-xs font-semibold text-slate-900 mb-2">
                          Findings &amp; Evidence Certainty (GRADE-CERQual)
                        </h3>
                        <div class="space-y-2">
                          @for (f of ev.findings; track f.id) {
                            <div class="rounded-lg border border-slate-200 p-3 text-xs">
                              <div class="font-mono text-slate-500">
                                #{{ f.seq }} · {{ f.kind }} · DAC {{ f.criterion }} · Certainty: {{ f.certainty }} · Cited datapoints: {{ f.cited_datapoint_ids.join(', ') }}
                              </div>
                              <p class="mt-1 text-slate-900 font-medium">{{ f.statement }}</p>
                              <p class="mt-0.5 text-slate-500">Limitation: {{ f.limitations }}</p>
                            </div>
                          }
                        </div>
                      </div>
                    }

                    <!-- Management Responses & Follow-Up Actions -->
                    @if (ev.recommendations.length > 0) {
                      <div>
                        <h3 class="text-xs font-semibold text-slate-900 mb-2">
                          Management Responses &amp; Follow-Up Actions (v_evaluation_followup)
                        </h3>
                        <div class="space-y-2">
                          @for (rec of ev.recommendations; track rec.id) {
                            <div class="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2">
                              <div class="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
                                <span class="font-medium text-slate-900">Rec #{{ rec.seq }}: {{ rec.statement }}</span>
                                <span class="font-mono text-slate-700 shrink-0">
                                  Response: {{ rec.response_status ?? 'pending' }}
                                </span>
                              </div>
                              @for (act of rec.actions; track act.id) {
                                <div class="flex items-center justify-between border-t border-slate-200 pt-2 text-slate-600">
                                  <span>{{ act.description }} · Owner: {{ act.owner_name }}</span>
                                  <span class="font-mono shrink-0 ml-2" [class]="act.status === 'overdue' ? 'text-red-700 font-semibold' : act.status === 'completed' ? 'text-emerald-700' : 'text-amber-700'">
                                    {{ act.status }} (Due {{ act.due_date }})
                                  </span>
                                </div>
                              }
                            </div>
                          }
                        </div>
                      </div>
                    }
                  </article>
                }
              </div>
            }
          }

          @case ('learning') {
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <!-- Adaptive Learning Log -->
              <section class="rounded-xl border border-slate-200 bg-white p-6">
                <h2 class="text-base font-semibold text-slate-900">Adaptive Learning &amp; Decisions (learning_log)</h2>
                <p class="text-xs text-slate-500 mt-0.5">Program adaptations traced directly to evaluation findings</p>
                <div class="mt-4 space-y-3">
                  @for (log of learningLogs(); track log.id) {
                    <div class="rounded-lg border border-slate-200 p-4 text-xs space-y-1.5">
                      <div class="flex items-center justify-between font-mono text-slate-500">
                        <span>{{ log.entry_type }} · {{ log.log_date }}</span>
                        <span [class]="log.implemented ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'">
                          {{ log.implemented ? 'Implemented' : 'In Progress' }}
                        </span>
                      </div>
                      <div class="font-medium text-slate-900 text-sm">{{ log.statement }}</div>
                      <p class="text-slate-600">{{ log.context }}</p>
                      <div class="text-slate-700">Decision: {{ log.decision_made }} · {{ log.decided_by }}</div>
                    </div>
                  }
                </div>
              </section>

              <!-- Project Risk Register -->
              <section class="rounded-xl border border-slate-200 bg-white p-6">
                <h2 class="text-base font-semibold text-slate-900">Project Risk Register (project_risk)</h2>
                <p class="text-xs text-slate-500 mt-0.5">Operational risks linked to results chain assumptions</p>
                <div class="mt-4 space-y-3">
                  @for (bundle of logframes(); track bundle.project.id) {
                    @for (rk of bundle.risks; track rk.id) {
                      <div class="rounded-lg border border-slate-200 p-4 text-xs space-y-1.5">
                        <div class="flex items-center justify-between font-mono text-slate-500">
                          <span>{{ bundle.project.code }} · {{ rk.category }}</span>
                          <span class="text-slate-900 font-semibold">
                            L{{ rk.likelihood }} × I{{ rk.impact }} = {{ rk.likelihood * rk.impact }} · {{ rk.status }}
                          </span>
                        </div>
                        <div class="font-medium text-slate-900">{{ rk.description }}</div>
                        <p class="text-slate-600">Mitigation: {{ rk.mitigation }} · Owner: {{ rk.owner }}</p>
                      </div>
                    }
                  }
                </div>
              </section>
            </div>
          }
        }
      }

      <!-- Instantiate Indicator Modal -->
      @if (modalOpen()) {
        <div class="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div class="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 class="text-base font-semibold text-slate-900">
              Instantiate Indicator from Standard Template
            </h3>
            <p class="mt-1 text-xs text-slate-500">
              Executes instantiate_indicator(p_result_id, p_template_id) and attaches required disaggregation dimensions.
            </p>

            <form [formGroup]="instantiateForm" (ngSubmit)="submitInstantiate()" class="mt-4 space-y-4">
              <div>
                <label for="resultSelect" class="block text-xs font-medium text-slate-700 mb-1">
                  Target Logframe Result
                </label>
                <select
                  id="resultSelect"
                  formControlName="resultId"
                  class="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
                >
                  @for (r of selectedBundleResults(); track r.id) {
                    <option [value]="r.id">{{ r.code }} — {{ r.title }}</option>
                  }
                </select>
              </div>

              <div>
                <label for="templateSelect" class="block text-xs font-medium text-slate-700 mb-1">
                  Standardized Indicator Template (indicator_template)
                </label>
                <select
                  id="templateSelect"
                  formControlName="templateId"
                  class="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
                >
                  @for (t of templates(); track t.id) {
                    <option [value]="t.id">
                      {{ t.code }} — {{ t.title }} ({{ t.project_type }}, {{ t.frequency }})
                    </option>
                  }
                </select>
              </div>

              <div class="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  (click)="modalOpen.set(false)"
                  class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  [disabled]="submitting()"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <mat-icon class="!text-base !w-4 !h-4">check</mat-icon>
                  Create Indicator
                </button>
              </div>
            </form>
          </div>
        </div>
      }
    </div>
  `,
})
export class LogframesComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);

  readonly activeTab = signal<'logframes' | 'evaluations' | 'learning'>('logframes');
  readonly loading = signal<boolean>(true);
  readonly logframes = signal<LogframeProjectBundle[]>([]);
  readonly templates = signal<IndicatorTemplateItem[]>([]);
  readonly canEdit = signal<boolean>(false);

  readonly evalRestricted = signal<boolean>(false);
  readonly evalRestrictedMsg = signal<string>('');
  readonly evaluations = signal<EvaluationItem[]>([]);
  readonly learningLogs = signal<LearningLogItem[]>([]);

  readonly modalOpen = signal<boolean>(false);
  readonly submitting = signal<boolean>(false);
  readonly selectedBundleResults = signal<LogframeProjectBundle['results']>([]);

  readonly instantiateForm = new FormGroup({
    resultId: new FormControl<number>(0, {nonNullable: true, validators: [Validators.required]}),
    templateId: new FormControl<number>(1, {nonNullable: true, validators: [Validators.required]}),
  });

  readonly tabs: {key: 'logframes' | 'evaluations' | 'learning'; label: string}[] = [
    {key: 'logframes', label: 'Logframes & Indicators'},
    {key: 'evaluations', label: 'Causal Impact & OECD-DAC'},
    {key: 'learning', label: 'Adaptive Learning & Risks'},
  ];

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      void this.loadAll();
    });
  }

  async loadAll(): Promise<void> {
    this.loading.set(true);
    try {
      const [lfRes, evRes] = await Promise.all([
        firstValueFrom(
          this.http.get<{logframes: LogframeProjectBundle[]; templates: IndicatorTemplateItem[]; canEdit: boolean}>(
            '/api/logframes',
            {headers: this.state.headers(), params: this.state.queryParams()},
          ),
        ),
        firstValueFrom(
          this.http.get<{
            restricted: boolean;
            message?: string;
            evaluations: EvaluationItem[];
            learningLogs: LearningLogItem[];
          }>('/api/evaluations', {headers: this.state.headers(), params: this.state.queryParams()}),
        ),
      ]);
      this.logframes.set(lfRes.logframes);
      this.templates.set(lfRes.templates);
      this.canEdit.set(lfRes.canEdit);
      this.evalRestricted.set(evRes.restricted);
      this.evalRestrictedMsg.set(evRes.message ?? '');
      this.evaluations.set(evRes.evaluations);
      this.learningLogs.set(evRes.learningLogs);
    } catch {
      this.state.notify('Failed to load logframes and evaluations.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  resultTypeLabel(type: number): string {
    switch (type) {
      case 3:
        return 'IMPACT';
      case 2:
        return 'OUTCOME';
      case 1:
        return 'OUTPUT';
      default:
        return 'OTHER';
    }
  }

  openInstantiateModal(bundle: LogframeProjectBundle): void {
    this.selectedBundleResults.set(bundle.results);
    const firstResultId = bundle.results[0]?.id ?? 0;
    const firstTemplateId = this.templates()[0]?.id ?? 1;
    this.instantiateForm.setValue({resultId: firstResultId, templateId: firstTemplateId});
    this.modalOpen.set(true);
  }

  async submitInstantiate(): Promise<void> {
    if (this.instantiateForm.invalid) return;
    this.submitting.set(true);
    try {
      const {resultId, templateId} = this.instantiateForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/indicators/instantiate',
          {resultId: Number(resultId), templateId: Number(templateId)},
          {headers: this.state.headers()},
        ),
      );
      this.modalOpen.set(false);
      this.state.notify('Instantiated indicator from template.');
      this.state.bumpVersion();
    } catch {
      this.state.notify('Permission denied or invalid template selection.', 'error');
    } finally {
      this.submitting.set(false);
    }
  }
}
