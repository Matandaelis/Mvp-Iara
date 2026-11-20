import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, effect, inject, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';

interface EvaluationStudy {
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
    responded_by?: string | null;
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
  selector: 'app-evaluations',
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
            Impact Evaluation &amp; Adaptive Learning
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Counterfactual studies with ethics/IRB publication gates, OECD-DAC 6 criteria, GRADE-CERQual findings, management responses, and learning logs
          </p>
        </div>

        <div class="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 self-start">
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

      @if (ruleError()) {
        <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3">
          <span><span class="font-semibold">Evaluation Gate:</span> {{ ruleError() }}</span>
          <button type="button" (click)="ruleError.set(null)" class="text-red-700 hover:text-red-900 font-medium">Dismiss</button>
        </div>
      }

      @if (loading()) {
        <div class="h-72 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
      } @else if (restricted()) {
        <div class="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <p class="text-sm font-semibold text-slate-900">Evaluation Access Restricted</p>
          <p class="mt-1 text-xs text-slate-600 max-w-lg mx-auto">{{ restrictedMsg() }}</p>
        </div>
      } @else {
        @switch (activeTab()) {
          @case ('studies') {
            <div class="space-y-6">
              @for (ev of evaluations(); track ev.id) {
                <article class="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                  <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <div class="text-xs font-mono text-teal-800">
                        {{ ev.code }} · {{ ev.design }} · Maryland SMS Level {{ ev.sms_level }}/5 · {{ ev.reporting_standard }}
                      </div>
                      <h2 class="mt-1 text-lg font-semibold text-slate-900">{{ ev.title }}</h2>
                      <p class="mt-1 text-xs text-slate-600 max-w-3xl">{{ ev.purpose }} — {{ ev.scope }}</p>
                    </div>

                    <!-- Ethics Gate & Status Controls -->
                    <div class="flex flex-wrap items-center gap-3 text-xs shrink-0">
                      <label class="inline-flex items-center gap-1.5 text-slate-700">
                        <input
                          type="checkbox"
                          [checked]="ev.ethics_approved"
                          [disabled]="!canEditStudies()"
                          (change)="toggleEthics(ev.id, $event)"
                          class="rounded border-slate-300 text-teal-700"
                        />
                        IRB Ethics Cleared
                      </label>
                      <select
                        [attr.aria-label]="'Evaluation status for ' + ev.code"
                        [value]="ev.status"
                        [disabled]="!canEditStudies()"
                        (change)="changeEvalStatus(ev.id, $event)"
                        class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-slate-900 disabled:opacity-50"
                      >
                        <option value="planned">planned</option>
                        <option value="inception">inception</option>
                        <option value="data_collection">data_collection</option>
                        <option value="draft_report">draft_report</option>
                        <option value="published">published</option>
                      </select>
                    </div>
                  </div>

                  @if (ev.ethics) {
                    <div class="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
                      <div class="font-semibold text-slate-900">
                        Ethics Board: {{ ev.ethics.approval_body }} ({{ ev.ethics.approval_ref }})
                      </div>
                      <div class="text-slate-600">Consent: {{ ev.ethics.consent_approach }}</div>
                      <div class="text-slate-600">Do No Harm: {{ ev.ethics.do_no_harm_assessment }}</div>
                    </div>
                  }

                  @if (ev.samples.length > 0) {
                    <div>
                      <h3 class="text-xs font-semibold text-slate-900 mb-2">Counterfactual Sample Arms (evaluation_sample)</h3>
                      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        @for (s of ev.samples; track s.id) {
                          <div class="rounded-lg border border-slate-200 p-3">
                            <div class="font-semibold text-slate-900">{{ s.arm }}</div>
                            <div class="text-slate-500 mt-0.5">{{ s.stratum }} · {{ s.power_calculation }}</div>
                            <div class="mt-2 font-mono tabular-nums text-slate-800">
                              Target N: {{ s.target_n | number }} · Achieved: {{ s.achieved_n | number }} · Attrition: {{ s.attrition_n | number }}
                            </div>
                          </div>
                        }
                      </div>
                    </div>
                  }

                  @if (ev.datasets.length > 0) {
                    <div>
                      <h3 class="text-xs font-semibold text-slate-900 mb-2">Evaluation Datasets (evaluation_dataset)</h3>
                      <div class="space-y-1.5 text-xs">
                        @for (ds of ev.datasets; track ds.id) {
                          <div class="flex flex-wrap items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                            <span class="font-medium text-slate-900">{{ ds.code }} · {{ ds.title }}</span>
                            <span class="font-mono text-slate-500">
                              {{ ds.n_records | number }} records · {{ ds.access }}
                              @if (ds.pii_notice) {
                                · {{ ds.pii_notice }}
                              }
                            </span>
                          </div>
                        }
                      </div>
                    </div>
                  }
                </article>
              }
            </div>
          }

          @case ('dac') {
            <div class="space-y-6">
              @for (ev of evaluations(); track ev.id) {
                <article class="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                  <div>
                    <div class="text-xs font-mono text-teal-800">{{ ev.code }}</div>
                    <h2 class="text-base font-semibold text-slate-900">{{ ev.title }}</h2>
                  </div>

                  <!-- OECD-DAC Ratings Grid -->
                  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                    @for (rt of ev.ratings; track rt.criterion) {
                      <div class="rounded-lg border border-slate-200 p-3">
                        <div class="flex items-center justify-between">
                          <span class="font-semibold capitalize text-slate-900">{{ rt.criterion }}</span>
                          <span class="font-mono font-semibold text-teal-800">{{ rt.rating }} / {{ rt.scale_max }}</span>
                        </div>
                        <p class="mt-1 text-slate-600">{{ rt.rationale }}</p>
                      </div>
                    }
                  </div>

                  <!-- Findings List -->
                  <div class="space-y-2 text-xs">
                    <h3 class="font-semibold text-slate-900">GRADE-CERQual Findings (evaluation_finding)</h3>
                    @for (f of ev.findings; track f.id) {
                      <div class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div class="font-mono text-slate-500">
                          #{{ f.seq }} · {{ f.kind }} · DAC {{ f.criterion }} · Certainty: {{ f.certainty }} · Cited datapoints: {{ f.cited_datapoint_ids.join(', ') || 'None' }}
                        </div>
                        <div class="mt-1 font-medium text-slate-900">{{ f.statement }}</div>
                        <div class="mt-0.5 text-slate-500">Limitation: {{ f.limitations }}</div>
                      </div>
                    }
                  </div>

                  @if (state.activeRole() === 'admin' || state.activeRole() === 'evaluator') {
                    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-3 border-t border-slate-200 text-xs">
                      <form [formGroup]="ratingForm" (ngSubmit)="submitRating(ev.id)" class="space-y-3">
                        <h4 class="font-semibold text-slate-900">Score OECD-DAC Criterion</h4>
                        <div class="grid grid-cols-2 gap-2">
                          <div>
                            <label [for]="'dac-crit-' + ev.id" class="block text-slate-600 mb-1">Criterion</label>
                            <select [id]="'dac-crit-' + ev.id" formControlName="criterion" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                              <option value="relevance">relevance</option>
                              <option value="coherence">coherence</option>
                              <option value="effectiveness">effectiveness</option>
                              <option value="efficiency">efficiency</option>
                              <option value="impact">impact</option>
                              <option value="sustainability">sustainability</option>
                            </select>
                          </div>
                          <div>
                            <label [for]="'dac-score-' + ev.id" class="block text-slate-600 mb-1">Rating (1–4)</label>
                            <input [id]="'dac-score-' + ev.id" type="number" min="1" max="4" formControlName="rating" class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900" />
                          </div>
                        </div>
                        <div>
                          <label [for]="'dac-rat-' + ev.id" class="block text-slate-600 mb-1">Rationale</label>
                          <input [id]="'dac-rat-' + ev.id" type="text" formControlName="rationale" class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900" />
                        </div>
                        <button type="submit" class="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-800 hover:bg-slate-50">
                          Save DAC Score
                        </button>
                      </form>

                      <form [formGroup]="findingForm" (ngSubmit)="submitFinding(ev.id)" class="space-y-3">
                        <h4 class="font-semibold text-slate-900">Add Scoped Finding (finding_datapoint_scope)</h4>
                        <div class="grid grid-cols-2 gap-2">
                          <div>
                            <label [for]="'fnd-cert-' + ev.id" class="block text-slate-600 mb-1">GRADE-CERQual Certainty</label>
                            <select [id]="'fnd-cert-' + ev.id" formControlName="certainty" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                              <option value="high">high</option>
                              <option value="moderate">moderate</option>
                              <option value="low">low</option>
                              <option value="very_low">very_low</option>
                            </select>
                          </div>
                          <div>
                            <label [for]="'fnd-dp-' + ev.id" class="block text-slate-600 mb-1">Cited Datapoint</label>
                            <select [id]="'fnd-dp-' + ev.id" formControlName="cited_datapoint_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                              <option value="">None</option>
                              @for (dp of availableDatapoints(); track dp.id) {
                                <option [value]="dp.id">{{ dp.label }}</option>
                              }
                            </select>
                          </div>
                        </div>
                        <div>
                          <label [for]="'fnd-stmt-' + ev.id" class="block text-slate-600 mb-1">Finding Statement</label>
                          <input [id]="'fnd-stmt-' + ev.id" type="text" formControlName="statement" class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900" />
                        </div>
                        <button type="submit" class="rounded-lg bg-teal-700 px-3.5 py-2 font-medium text-white hover:bg-teal-800">
                          Record Finding
                        </button>
                      </form>
                    </div>
                  }
                </article>
              }
            </div>
          }

          @case ('responses') {
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <!-- Recommendations & Follow-Up Actions -->
              <section class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <h2 class="text-base font-semibold text-slate-900">
                  Management Responses &amp; Follow-Up Actions (v_evaluation_followup)
                </h2>
                @for (ev of evaluations(); track ev.id) {
                  @for (rec of ev.recommendations; track rec.id) {
                    <div class="rounded-lg border border-slate-200 p-4 text-xs space-y-3">
                      <div class="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <span class="font-mono text-teal-800">{{ ev.code }} · Rec #{{ rec.seq }} (P{{ rec.priority }})</span>
                          <div class="font-medium text-slate-900 mt-0.5">{{ rec.statement }}</div>
                          @if (rec.response_rationale) {
                            <div class="text-slate-600 mt-1">Rationale: {{ rec.response_rationale }}</div>
                          }
                        </div>
                        <select
                          [attr.aria-label]="'Management response for recommendation ' + rec.seq"
                          [value]="rec.response_status ?? ''"
                          [disabled]="!canRespond()"
                          (change)="updateResponse(rec.id, $event)"
                          class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-slate-900 disabled:opacity-50"
                        >
                          <option value="">pending</option>
                          <option value="accepted">accepted</option>
                          <option value="partially_accepted">partially_accepted</option>
                          <option value="rejected">rejected</option>
                        </select>
                      </div>

                      @for (act of rec.actions; track act.id) {
                        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
                          <span class="text-slate-700">{{ act.description }} · Owner: {{ act.owner_name }} (Due {{ act.due_date }})</span>
                          <select
                            [attr.aria-label]="'Action status for ' + act.description"
                            [value]="act.status"
                            [disabled]="!canRespond()"
                            (change)="updateActionStatus(act.id, $event)"
                            class="h-7 rounded border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900 disabled:opacity-50"
                          >
                            <option value="open">open</option>
                            <option value="in_progress">in_progress</option>
                            <option value="completed">completed</option>
                            <option value="overdue">overdue</option>
                            <option value="cancelled">cancelled</option>
                          </select>
                        </div>
                      }
                    </div>
                  }
                }
              </section>

              <!-- Adaptive Learning Log -->
              <section class="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <h2 class="text-base font-semibold text-slate-900">Adaptive Learning Log (learning_log)</h2>

                <div class="space-y-2.5 text-xs">
                  @for (log of learningLogs(); track log.id) {
                    <div class="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                      <div class="flex items-center justify-between font-mono text-slate-500">
                        <span>{{ log.entry_type }} · {{ log.log_date }}</span>
                        <span [class]="log.implemented ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'">
                          {{ log.implemented ? 'Implemented' : 'In Progress' }}
                        </span>
                      </div>
                      <div class="font-medium text-slate-900">{{ log.statement }}</div>
                      <div class="text-slate-600">Decision: {{ log.decision_made }} · {{ log.decided_by }}</div>
                    </div>
                  }
                </div>

                @if (canEditStudies()) {
                  <form [formGroup]="learningForm" (ngSubmit)="submitLearningLog()" class="pt-3 border-t border-slate-200 space-y-3 text-xs">
                    <h3 class="font-semibold text-slate-900">Log Program Adaptation</h3>
                    <div class="grid grid-cols-2 gap-2">
                      <div>
                        <label for="ll-proj" class="block text-slate-600 mb-1">Project</label>
                        <select id="ll-proj" formControlName="project_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                          @for (p of projects(); track p.id) {
                            <option [value]="p.id">{{ p.code }}</option>
                          }
                        </select>
                      </div>
                      <div>
                        <label for="ll-type" class="block text-slate-600 mb-1">Entry Type</label>
                        <select id="ll-type" formControlName="entry_type" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                          <option value="adaptation">adaptation</option>
                          <option value="after_action_review">after_action_review</option>
                          <option value="lesson">lesson</option>
                          <option value="decision">decision</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label for="ll-stmt" class="block text-slate-600 mb-1">Learning Statement</label>
                      <input id="ll-stmt" type="text" formControlName="statement" class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900" />
                    </div>
                    <div>
                      <label for="ll-dec" class="block text-slate-600 mb-1">Operational Decision</label>
                      <input id="ll-dec" type="text" formControlName="decision_made" class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900" />
                    </div>
                    <button type="submit" class="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800">
                      <mat-icon class="!text-base !w-4 !h-4">psychology</mat-icon>
                      Record Learning Entry
                    </button>
                  </form>
                }
              </section>
            </div>
          }
        }
      }
    </div>
  `,
})
export class EvaluationsComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);

  readonly activeTab = signal<'studies' | 'dac' | 'responses'>('studies');
  readonly loading = signal<boolean>(true);
  readonly restricted = signal<boolean>(false);
  readonly restrictedMsg = signal<string>('');
  readonly evaluations = signal<EvaluationStudy[]>([]);
  readonly learningLogs = signal<LearningLogItem[]>([]);
  readonly projects = signal<{id: number; code: string; title: string}[]>([]);
  readonly availableDatapoints = signal<{id: number; project_id: number; label: string}[]>([]);
  readonly canEditStudies = signal<boolean>(false);
  readonly canRespond = signal<boolean>(false);
  readonly ruleError = signal<string | null>(null);

  readonly tabs: {key: 'studies' | 'dac' | 'responses'; label: string}[] = [
    {key: 'studies', label: 'Studies & Ethics Gate'},
    {key: 'dac', label: 'OECD-DAC & Findings'},
    {key: 'responses', label: 'Management Response & Learning'},
  ];

  readonly ratingForm = new FormGroup({
    criterion: new FormControl<string>('effectiveness', {nonNullable: true}),
    rating: new FormControl<number>(4, {nonNullable: true}),
    rationale: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
  });

  readonly findingForm = new FormGroup({
    certainty: new FormControl<string>('moderate', {nonNullable: true}),
    cited_datapoint_id: new FormControl<string>('', {nonNullable: true}),
    statement: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
  });

  readonly learningForm = new FormGroup({
    project_id: new FormControl<number>(1, {nonNullable: true}),
    entry_type: new FormControl<string>('adaptation', {nonNullable: true}),
    statement: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    decision_made: new FormControl<string>('', {nonNullable: true}),
  });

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
      const res = await firstValueFrom(
        this.http.get<{
          restricted: boolean;
          message?: string;
          evaluations: EvaluationStudy[];
          learningLogs: LearningLogItem[];
          projects?: {id: number; code: string; title: string}[];
          canEditStudies: boolean;
          canRespond: boolean;
          availableDatapoints: {id: number; project_id: number; label: string}[];
        }>('/api/evaluations', {headers: this.state.headers(), params: this.state.queryParams()}),
      );
      this.restricted.set(res.restricted);
      this.restrictedMsg.set(res.message ?? '');
      this.evaluations.set(res.evaluations);
      this.learningLogs.set(res.learningLogs);
      this.projects.set(res.projects ?? []);
      this.canEditStudies.set(res.canEditStudies);
      this.canRespond.set(res.canRespond);
      this.availableDatapoints.set(res.availableDatapoints);
      if (res.projects && res.projects.length > 0) {
        this.learningForm.patchValue({project_id: res.projects[0].id});
      }
    } catch {
      this.state.notify('Failed to load impact evaluations.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  async toggleEthics(evalId: number, event: Event): Promise<void> {
    const ethics_approved = (event.target as HTMLInputElement).checked;
    this.ruleError.set(null);
    try {
      await firstValueFrom(
        this.http.patch(`/api/evaluations/${evalId}/status`, {ethics_approved}, {headers: this.state.headers()}),
      );
      this.state.notify(`IRB Ethics approval set to ${ethics_approved ? 'Cleared' : 'Pending'}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to update ethics flag.');
    }
  }

  async changeEvalStatus(evalId: number, event: Event): Promise<void> {
    const status = (event.target as HTMLSelectElement).value;
    this.ruleError.set(null);
    try {
      await firstValueFrom(
        this.http.patch(`/api/evaluations/${evalId}/status`, {status}, {headers: this.state.headers()}),
      );
      this.state.notify(`Evaluation status transitioned to ${status}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Evaluation publication gate triggered.');
    }
  }

  async submitRating(evalId: number): Promise<void> {
    if (this.ratingForm.invalid) return;
    this.ruleError.set(null);
    try {
      const v = this.ratingForm.getRawValue();
      await firstValueFrom(
        this.http.post(`/api/evaluations/${evalId}/ratings`, v, {headers: this.state.headers()}),
      );
      this.ratingForm.patchValue({rationale: ''});
      this.state.notify(`Saved OECD-DAC '${v.criterion}' rating.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to save OECD-DAC rating.');
    }
  }

  async submitFinding(evalId: number): Promise<void> {
    if (this.findingForm.invalid) return;
    this.ruleError.set(null);
    try {
      const v = this.findingForm.getRawValue();
      const cited = v.cited_datapoint_id ? [Number(v.cited_datapoint_id)] : [];
      await firstValueFrom(
        this.http.post(
          `/api/evaluations/${evalId}/findings`,
          {
            kind: 'finding',
            criterion: 'effectiveness',
            certainty: v.certainty,
            statement: v.statement,
            limitations: 'Captured in synthesis',
            cited_datapoint_ids: cited,
          },
          {headers: this.state.headers()},
        ),
      );
      this.findingForm.patchValue({statement: ''});
      this.state.notify('Recorded GRADE-CERQual evaluation finding.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Finding scope check rejected submission.');
    }
  }

  async updateResponse(recId: number, event: Event): Promise<void> {
    const response_status = (event.target as HTMLSelectElement).value;
    if (!response_status) return;
    try {
      await firstValueFrom(
        this.http.patch(
          `/api/recommendations/${recId}/response`,
          {response_status, response_rationale: `Updated via ${this.state.activeRole()} workspace`},
          {headers: this.state.headers()},
        ),
      );
      this.state.notify(`Submitted management response '${response_status}'.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to submit management response.');
    }
  }

  async updateActionStatus(actId: number, event: Event): Promise<void> {
    const status = (event.target as HTMLSelectElement).value;
    try {
      await firstValueFrom(
        this.http.patch(`/api/actions/${actId}`, {status}, {headers: this.state.headers()}),
      );
      this.state.notify(`Updated follow-up action status to ${status}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to update follow-up action.');
    }
  }

  async submitLearningLog(): Promise<void> {
    if (this.learningForm.invalid) return;
    try {
      const v = this.learningForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/learning-logs',
          {...v, context: 'Quarterly review', implemented: true},
          {headers: this.state.headers()},
        ),
      );
      this.learningForm.patchValue({statement: '', decision_made: ''});
      this.state.notify('Logged adaptive learning entry.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to record learning entry.');
    }
  }

  private handleError(err: unknown, fallback: string): void {
    const httpErr = err as HttpErrorResponse;
    const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? fallback;
    this.ruleError.set(msg);
    this.state.notify(msg, 'error');
  }
}
