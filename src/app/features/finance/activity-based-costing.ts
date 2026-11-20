import {DecimalPipe} from '@angular/common';
import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';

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

export interface AbcUnitCostRateDto {
  id: number;
  code: string;
  category: AbcCostCategory;
  category_label: string;
  name: string;
  unit_label: string;
  default_unit_cost: number;
  currency: string;
  unit_cost_fx: number;
  display_currency: string;
}

export interface AbcCostDriverDto {
  id: number;
  abc_activity_id: number;
  rate_id: number | null;
  category: AbcCostCategory;
  category_label: string;
  resource_name: string;
  unit_label: string;
  quantity: number;
  frequency: number;
  unit_cost: number;
  currency: string;
  line_total_native: number;
  unit_cost_fx: number;
  line_total_fx: number;
}

export interface AbcActivityDto {
  id: number;
  project_id: number;
  project_code: string;
  project_title: string;
  region: string;
  code: string;
  title: string;
  me_component: string;
  linked_result_id: number | null;
  linked_result_code: string | null;
  linked_result_title: string | null;
  linked_budget_line_id: number | null;
  linked_budget_line_ref: string | null;
  linked_budget_line_name: string | null;
  responsible_owner: string;
  fiscal_quarter: string;
  currency: string;
  display_currency: string;
  secured_funding: number;
  actual_spent: number;
  status: AbcActivityStatus;
  notes: string;
  items: AbcCostDriverDto[];
  total_needed_fx: number;
  secured_funding_fx: number;
  actual_spent_fx: number;
  resource_gap_fx: number;
  variance_fx: number;
  adherence_pct: number;
}

export interface AbcProjectOption {
  id: number;
  code: string;
  title: string;
  default_currency: string;
  region: string;
  results: {id: number; code: string; title: string}[];
  budgetLines: {id: number; ref: string; name: string}[];
}

export interface AbcCategoryBreakdownRow {
  category: AbcCostCategory;
  label: string;
  amountFx: number;
  sharePct: number;
}

export interface AbcProjectRollupRow {
  project_id: number;
  code: string;
  title: string;
  region: string;
  activityCount: number;
  effectiveBudgetFx: number;
  neededFx: number;
  securedFx: number;
  actualFx: number;
  gapFx: number;
  meSharePct: number;
}

export interface AbcPlanPayload {
  restricted: boolean;
  viewerSummaryOnly: boolean;
  canEdit: boolean;
  canEditRates: boolean;
  message?: string;
  currency: string;
  projects: AbcProjectOption[];
  activities: AbcActivityDto[];
  unitCostRates: AbcUnitCostRateDto[];
  summary: {
    totalNeededFx: number;
    totalSecuredFx: number;
    totalActualFx: number;
    totalGapFx: number;
    portfolioBudgetFx: number;
    meSharePct: number;
    fundedPct: number;
    categoryBreakdown: AbcCategoryBreakdownRow[];
    projectRollup: AbcProjectRollupRow[];
  };
}

export function computeDriverLineTotal(quantity: number, frequency: number, unitCost: number): number {
  const q = Math.max(0, Number(quantity) || 0);
  const f = Math.max(0, Number(frequency) || 0);
  const u = Math.max(0, Number(unitCost) || 0);
  return Number((q * f * u).toFixed(2));
}

export function computeResourceGap(totalNeeded: number, securedFunding: number): number {
  return Number(((Number(totalNeeded) || 0) - (Number(securedFunding) || 0)).toFixed(2));
}

export function classifyGapState(gap: number): 'deficit' | 'balanced' | 'surplus' {
  if (gap > 0.01) return 'deficit';
  if (gap < -0.01) return 'surplus';
  return 'balanced';
}

const COST_CATEGORIES: {key: AbcCostCategory; label: string}[] = [
  {key: 'human_resources', label: 'Human Resources & Enumerators'},
  {key: 'transport_logistics', label: 'Transport & Field Logistics'},
  {key: 'equipment_tech', label: 'Equipment & Telemetry Tech'},
  {key: 'training_workshops', label: 'Training & DQA Workshops'},
  {key: 'field_surveys', label: 'Surveys & Lab Assays'},
  {key: 'printing_comms', label: 'Printing & Community Comms'},
  {key: 'evaluation_qa', label: 'Evaluation & QA Consultants'},
  {key: 'overhead', label: 'Operations & Hotline Overhead'},
];

const ME_COMPONENTS = [
  'Component 5: Costed M&E Work Plans',
  'Component 6: Routine Monitoring & DQA',
  'Component 8: Surveys & Surveillance',
  'Component 10: Evaluations & Research',
  'Component 11: Data Dissemination & Use',
  'Direct Programme Delivery',
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-activity-based-costing',
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule],
  template: `
    <div class="space-y-6">
      @if (!embedded()) {
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
              Activity-Based Costing (ABC) &amp; Resource Gap Planner
            </h1>
            <p class="mt-1 text-sm text-slate-600">
              Bottom-up M&amp;E work-plan costing via standardized Unit Cost Tables (Quantity × Frequency × Unit Cost) and resource gap analysis
            </p>
          </div>
        </div>
      }

      @if (ruleError()) {
        <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3">
          <span><span class="font-semibold">ABC Costing Control:</span> {{ ruleError() }}</span>
          <button type="button" (click)="ruleError.set(null)" class="text-red-700 hover:text-red-900 font-medium whitespace-nowrap">
            Dismiss
          </button>
        </div>
      }

      @if (loading()) {
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          @for (s of [1, 2, 3, 4]; track s) {
            <div class="h-24 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
          }
        </div>
        <div class="h-80 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
      } @else if (data()?.restricted) {
        <div class="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <p class="text-sm font-semibold text-slate-900">Financial Separation of Duties Active</p>
          <p class="mt-1 text-xs text-slate-600 max-w-lg mx-auto">{{ data()!.message }}</p>
        </div>
      } @else if (data(); as plan) {
        <!-- 4-Column ABC Financial Summary Strip -->
        <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Activity-based costing summary">
          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Total ABC Work-Plan Needed</div>
            <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {{ plan.currency }} {{ scopedTotals().needed | number }}
            </div>
            <div class="mt-1.5 text-xs text-slate-500 tabular-nums">
              Across {{ filteredActivities().length }} costed activity line(s)
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Secured Funding</div>
            <div class="mt-2 text-2xl font-semibold text-teal-800 font-mono tabular-nums">
              {{ plan.currency }} {{ scopedTotals().secured | number }}
            </div>
            <div class="mt-1.5 text-xs text-slate-500 tabular-nums">
              {{ scopedTotals().fundedPct }}% covered · Spent {{ plan.currency }} {{ scopedTotals().actual | number }}
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Net Resource Gap (Needed − Secured)</div>
            <div
              class="mt-2 text-2xl font-semibold font-mono tabular-nums"
              [class]="scopedTotals().gap > 0 ? 'text-amber-700' : 'text-emerald-700'"
            >
              {{ plan.currency }} {{ scopedTotals().gap | number }}
            </div>
            <div class="mt-1.5 text-xs text-slate-500">
              @if (scopedTotals().gap > 0) {
                Mobilization deficit required to close plan
              } @else {
                Work plan fully funded / buffer available
              }
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">M&amp;E Cost Share of Effective Budget</div>
            <div
              class="mt-2 text-2xl font-semibold font-mono tabular-nums"
              [class]="plan.summary.meSharePct >= 5 && plan.summary.meSharePct <= 12 ? 'text-emerald-700' : 'text-slate-900'"
            >
              {{ plan.summary.meSharePct }}%
            </div>
            <div class="mt-1.5 text-xs text-slate-500 tabular-nums">
              Benchmark corridor 5%–10% of {{ plan.currency }} {{ plan.summary.portfolioBudgetFx | number }}
            </div>
          </div>
        </section>

        <!-- Cost Pool Breakdown & Project Rollup -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section class="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3.5">
            <div>
              <h2 class="text-base font-semibold text-slate-900">Cost Pool Distribution ({{ plan.currency }})</h2>
              <p class="text-xs text-slate-500 mt-0.5">
                Aggregated from driver formulas (Quantity × Frequency × Unit Cost)
              </p>
            </div>
            @if (plan.summary.categoryBreakdown.length === 0) {
              <p class="text-xs text-slate-500 py-6 text-center">No cost-driver pools recorded for current scope.</p>
            } @else {
              <div class="space-y-2.5">
                @for (pool of plan.summary.categoryBreakdown; track pool.category) {
                  <div class="space-y-1">
                    <div class="flex items-center justify-between text-xs gap-2">
                      <span class="font-medium text-slate-800 truncate">{{ pool.label }}</span>
                      <span class="font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {{ plan.currency }} {{ pool.amountFx | number }} · {{ pool.sharePct }}%
                      </span>
                    </div>
                    <div class="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        class="h-full bg-teal-700 rounded-full transition-all"
                        [style.width.%]="barWidth(pool.sharePct)"
                      ></div>
                    </div>
                  </div>
                }
              </div>
            }
          </section>

          <section class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div>
              <h2 class="text-base font-semibold text-slate-900">Project M&amp;E Allocation &amp; Resource Gap Roll-Up</h2>
              <p class="text-xs text-slate-500 mt-0.5">
                Identifies unfunded M&amp;E capacity gaps and compares ABC requirements against effective project budgets
              </p>
            </div>
            <div class="overflow-x-auto rounded-lg border border-slate-200">
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                    <th class="py-2 px-3">Project</th>
                    <th class="py-2 px-3 text-right">ABC Needed</th>
                    <th class="py-2 px-3 text-right">Secured</th>
                    <th class="py-2 px-3 text-right">Resource Gap</th>
                    <th class="py-2 px-3 text-right">M&amp;E Share</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-200">
                  @for (row of plan.summary.projectRollup; track row.project_id) {
                    <tr class="hover:bg-slate-50/70">
                      <td class="py-2 px-3">
                        <div class="font-medium text-slate-900">{{ row.code }}</div>
                        <div class="text-[11px] text-slate-500">{{ row.activityCount }} activity(ies)</div>
                      </td>
                      <td class="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                        {{ plan.currency }} {{ row.neededFx | number }}
                      </td>
                      <td class="py-2 px-3 text-right font-mono tabular-nums text-teal-800">
                        {{ plan.currency }} {{ row.securedFx | number }}
                      </td>
                      <td
                        class="py-2 px-3 text-right font-mono tabular-nums font-semibold"
                        [class]="row.gapFx > 0 ? 'text-amber-700' : 'text-emerald-700'"
                      >
                        {{ plan.currency }} {{ row.gapFx | number }}
                      </td>
                      <td class="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                        {{ row.meSharePct }}%
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        </div>

        @if (plan.viewerSummaryOnly) {
          <div class="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-600">
            Granular ABC unit-cost line items and vendor unit rates are restricted to operational, finance, evaluation, and donor oversight roles.
          </div>
        } @else {
          <!-- Filter Toolbar & Primary Actions -->
          <section class="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-3">
              <div class="flex items-center gap-2">
                <label for="abc-proj-filter" class="text-xs text-slate-600 whitespace-nowrap">Project:</label>
                <select
                  id="abc-proj-filter"
                  [value]="projectFilter()"
                  (change)="onProjectFilterChange($event)"
                  class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                >
                  <option value="ALL">All Scoped Projects</option>
                  @for (p of plan.projects; track p.id) {
                    <option [value]="p.code">{{ p.code }} — {{ p.title }}</option>
                  }
                </select>
              </div>

              <div class="flex items-center gap-2">
                <label for="abc-status-filter" class="text-xs text-slate-600 whitespace-nowrap">Status:</label>
                <select
                  id="abc-status-filter"
                  [value]="statusFilter()"
                  (change)="onStatusFilterChange($event)"
                  class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                >
                  <option value="all">All Statuses</option>
                  <option value="planned">Planned</option>
                  <option value="funded">Funded</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                (click)="showRatesTable.set(!showRatesTable())"
                class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <mat-icon class="!text-base !w-4 !h-4">price_change</mat-icon>
                {{ showRatesTable() ? 'Hide Unit Cost Table' : 'Standard Unit Cost Table' }}
              </button>

              @if (plan.canEdit) {
                <button
                  type="button"
                  (click)="showCreateActivity.set(!showCreateActivity())"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
                >
                  <mat-icon class="!text-base !w-4 !h-4">add_circle_outline</mat-icon>
                  {{ showCreateActivity() ? 'Close Activity Form' : 'New Costed Activity' }}
                </button>
              }
            </div>
          </section>

          <!-- Collapsible Standardized Unit Cost Table -->
          @if (showRatesTable()) {
            <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 class="text-base font-semibold text-slate-900">Standardized Organizational Unit Cost Table</h2>
                  <p class="text-xs text-slate-500">
                    Approved reference rates used to standardize bottom-up budgeting across regions and M&amp;E rounds
                  </p>
                </div>
                <span class="text-xs font-mono text-slate-500">{{ plan.unitCostRates.length }} standard rate(s)</span>
              </div>

              <div class="overflow-x-auto rounded-lg border border-slate-200">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                      <th class="py-2 px-3">Code</th>
                      <th class="py-2 px-3">Resource &amp; Cost Pool</th>
                      <th class="py-2 px-3">Unit Basis</th>
                      <th class="py-2 px-3 text-right">Native Rate</th>
                      <th class="py-2 px-3 text-right">Normalized ({{ plan.currency }})</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-200">
                    @for (rate of plan.unitCostRates; track rate.id) {
                      <tr>
                        <td class="py-2 px-3 font-mono font-semibold text-slate-900">{{ rate.code }}</td>
                        <td class="py-2 px-3">
                          <div class="font-medium text-slate-900">{{ rate.name }}</div>
                          <div class="text-[11px] text-slate-500">{{ rate.category_label }}</div>
                        </td>
                        <td class="py-2 px-3 font-mono text-slate-600">{{ rate.unit_label }}</td>
                        <td class="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                          {{ rate.currency }} {{ rate.default_unit_cost | number }}
                        </td>
                        <td class="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {{ plan.currency }} {{ rate.unit_cost_fx | number }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>

              @if (plan.canEditRates) {
                <form [formGroup]="rateForm" (ngSubmit)="submitRate()" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-200 text-xs items-end">
                  <div>
                    <label for="ucr-code" class="block text-slate-600 mb-1">Rate Code</label>
                    <input id="ucr-code" type="text" formControlName="code" placeholder="UCR-SMS-MSG" class="w-full h-8 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                  </div>
                  <div class="lg:col-span-2">
                    <label for="ucr-name" class="block text-slate-600 mb-1">Resource Name</label>
                    <input id="ucr-name" type="text" formControlName="name" class="w-full h-8 rounded-lg border border-slate-300 px-2.5 text-slate-900" />
                  </div>
                  <div>
                    <label for="ucr-cat" class="block text-slate-600 mb-1">Cost Pool</label>
                    <select id="ucr-cat" formControlName="category" class="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-slate-900">
                      @for (cat of costCategories; track cat.key) {
                        <option [value]="cat.key">{{ cat.label }}</option>
                      }
                    </select>
                  </div>
                  <div class="grid grid-cols-2 gap-2">
                    <div>
                      <label for="ucr-unit" class="block text-slate-600 mb-1">Unit</label>
                      <input id="ucr-unit" type="text" formControlName="unit_label" class="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono text-slate-900" />
                    </div>
                    <div>
                      <label for="ucr-cost" class="block text-slate-600 mb-1">Cost (USD)</label>
                      <input id="ucr-cost" type="number" min="0.01" step="0.01" formControlName="default_unit_cost" class="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono text-slate-900" />
                    </div>
                  </div>
                  <button
                    type="submit"
                    [disabled]="savingRate()"
                    class="h-8 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <mat-icon class="!text-sm !w-4 !h-4">add</mat-icon>
                    Register Rate
                  </button>
                </form>
              }
            </section>
          }

          <!-- Collapsible New Costed Activity Form -->
          @if (showCreateActivity() && plan.canEdit) {
            <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h2 class="text-base font-semibold text-slate-900">Create Costed M&amp;E / Programme Activity</h2>
                <p class="text-xs text-slate-500">
                  Link an activity directly to a Logframe Result and IATI Budget Line before adding unit-cost drivers
                </p>
              </div>
              <form [formGroup]="activityForm" (ngSubmit)="submitNewActivity()" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label for="act-proj" class="block text-slate-600 mb-1">Project</label>
                  <select id="act-proj" formControlName="project_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                    @for (p of plan.projects; track p.id) {
                      <option [value]="p.id">{{ p.code }} — {{ p.title }}</option>
                    }
                  </select>
                </div>
                <div>
                  <label for="act-code" class="block text-slate-600 mb-1">Activity Code</label>
                  <input id="act-code" type="text" formControlName="code" placeholder="ABC-KE-03" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                </div>
                <div class="lg:col-span-2">
                  <label for="act-title" class="block text-slate-600 mb-1">Activity Title</label>
                  <input id="act-title" type="text" formControlName="title" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-slate-900" />
                </div>
                <div>
                  <label for="act-comp" class="block text-slate-600 mb-1">12-Component Domain</label>
                  <select id="act-comp" formControlName="me_component" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                    @for (comp of meComponents; track comp) {
                      <option [value]="comp">{{ comp }}</option>
                    }
                  </select>
                </div>
                <div>
                  <label for="act-res" class="block text-slate-600 mb-1">Linked Logframe Result</label>
                  <select id="act-res" formControlName="linked_result_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                    <option value="">None / Cross-cutting</option>
                    @for (r of selectedFormProject()?.results ?? []; track r.id) {
                      <option [value]="r.id">{{ r.code }} — {{ r.title }}</option>
                    }
                  </select>
                </div>
                <div>
                  <label for="act-bl" class="block text-slate-600 mb-1">IATI Budget Line</label>
                  <select id="act-bl" formControlName="linked_budget_line_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                    <option value="">Unassigned</option>
                    @for (bl of selectedFormProject()?.budgetLines ?? []; track bl.id) {
                      <option [value]="bl.id">{{ bl.ref }} — {{ bl.name }}</option>
                    }
                  </select>
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <div>
                    <label for="act-qtr" class="block text-slate-600 mb-1">Quarter</label>
                    <input id="act-qtr" type="text" formControlName="fiscal_quarter" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                  </div>
                  <div>
                    <label for="act-sec" class="block text-slate-600 mb-1">Secured ({{ selectedFormProject()?.default_currency || 'USD' }})</label>
                    <input id="act-sec" type="number" min="0" formControlName="secured_funding" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                  </div>
                </div>
                <div class="sm:col-span-2 lg:col-span-3">
                  <label for="act-notes" class="block text-slate-600 mb-1">Costing Basis / Scope Notes</label>
                  <input id="act-notes" type="text" formControlName="notes" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-slate-900" />
                </div>
                <div class="flex items-end">
                  <button
                    type="submit"
                    [disabled]="savingActivity()"
                    class="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <mat-icon class="!text-base !w-4 !h-4">save</mat-icon>
                    Create ABC Activity
                  </button>
                </div>
              </form>
            </section>
          }

          <!-- Main Interactive ABC Master-Detail Workspace -->
          @if (filteredActivities().length === 0) {
            <section class="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-2">
              <p class="text-sm font-semibold text-slate-900">No Costed Activities Match Filter</p>
              <p class="text-xs text-slate-500">
                Adjust the project or status filters, or create a new costed M&amp;E activity to model unit cost drivers.
              </p>
            </section>
          } @else {
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <!-- Activity Cost Ledger List -->
              <section class="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div class="p-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h2 class="text-sm font-semibold text-slate-900">Costed Activities ({{ filteredActivities().length }})</h2>
                    <p class="text-[11px] text-slate-500">Select an activity to inspect or model cost drivers</p>
                  </div>
                </div>
                <div class="divide-y divide-slate-200">
                  @for (act of filteredActivities(); track act.id) {
                    <button
                      type="button"
                      (click)="selectActivity(act.id)"
                      class="w-full text-left p-4 transition-colors hover:bg-slate-50 space-y-2"
                      [class]="selectedActivity()?.id === act.id ? 'bg-teal-50/70' : 'bg-white'"
                    >
                      <div class="flex items-center justify-between gap-2 text-[11px]">
                        <span class="font-mono text-slate-500">
                          {{ act.code }} · {{ act.project_code }} · {{ act.fiscal_quarter }}
                        </span>
                        <span class="font-medium whitespace-nowrap" [class]="statusClass(act.status)">
                          {{ statusLabel(act.status) }}
                        </span>
                      </div>
                      <div class="text-xs font-semibold text-slate-900 leading-snug">
                        {{ act.title }}
                      </div>
                      <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums pt-1">
                        <span class="text-slate-700">
                          Needed: {{ plan.currency }} {{ act.total_needed_fx | number }}
                        </span>
                        <span [class]="act.resource_gap_fx > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'">
                          @if (act.resource_gap_fx > 0) {
                            Gap: {{ plan.currency }} {{ act.resource_gap_fx | number }}
                          } @else {
                            Funded (+{{ plan.currency }} {{ -act.resource_gap_fx | number }})
                          }
                        </span>
                      </div>
                    </button>
                  }
                </div>
              </section>

              <!-- Selected Activity Cost-Driver Breakdown & Calculator -->
              @if (selectedActivity(); as act) {
                <section class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-5">
                  <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between border-b border-slate-200 pb-4">
                    <div class="space-y-1">
                      <div class="text-xs text-slate-500 font-mono">
                        {{ act.code }} · {{ act.me_component }}
                        @if (act.linked_result_code) {
                          · Result {{ act.linked_result_code }}
                        }
                        @if (act.linked_budget_line_ref) {
                          · Line {{ act.linked_budget_line_ref }}
                        }
                      </div>
                      <h3 class="text-base font-semibold text-slate-900">{{ act.title }}</h3>
                      <p class="text-xs text-slate-600">{{ act.notes || 'Standardized bottom-up activity costing sheet.' }}</p>
                    </div>
                    <div class="text-right shrink-0">
                      <div class="text-[11px] text-slate-500">Activity Needed ({{ plan.currency }})</div>
                      <div class="text-xl font-semibold font-mono tabular-nums text-slate-900">
                        {{ plan.currency }} {{ act.total_needed_fx | number }}
                      </div>
                      <div class="text-[11px] font-mono text-slate-500">
                        Owner: {{ act.responsible_owner }}
                      </div>
                    </div>
                  </div>

                  <!-- 3-Metric Equation Strip: Needed - Secured = Resource Gap -->
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div class="text-slate-500">Secured Funding</div>
                      <div class="mt-1 text-base font-semibold font-mono tabular-nums text-teal-800">
                        {{ plan.currency }} {{ act.secured_funding_fx | number }}
                      </div>
                    </div>
                    <div class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div class="text-slate-500">Resource Gap</div>
                      <div
                        class="mt-1 text-base font-semibold font-mono tabular-nums"
                        [class]="act.resource_gap_fx > 0 ? 'text-amber-700' : 'text-emerald-700'"
                      >
                        {{ plan.currency }} {{ act.resource_gap_fx | number }}
                      </div>
                    </div>
                    <div class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div class="text-slate-500">Actual Spend &amp; Adherence</div>
                      <div class="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900">
                        {{ plan.currency }} {{ act.actual_spent_fx | number }} ({{ act.adherence_pct }}%)
                      </div>
                    </div>
                  </div>

                  <!-- Cost-Driver Line Items Table -->
                  <div class="space-y-2">
                    <div class="flex items-center justify-between">
                      <h4 class="text-xs font-semibold text-slate-900">
                        Cost-Driver Line Items (Quantity × Frequency × Unit Cost)
                      </h4>
                      <span class="text-[11px] font-mono text-slate-500">
                        Native currency: {{ act.currency }}
                      </span>
                    </div>

                    @if (act.items.length === 0) {
                      <div class="rounded-lg border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">
                        No cost drivers attached yet. Add a resource line item below using the Unit Cost Table or custom rates.
                      </div>
                    } @else {
                      <div class="overflow-x-auto rounded-lg border border-slate-200">
                        <table class="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                              <th class="py-2 px-3">Resource &amp; Pool</th>
                              <th class="py-2 px-3 text-right">Qty</th>
                              <th class="py-2 px-3 text-right">Freq</th>
                              <th class="py-2 px-3 text-right">Unit Cost</th>
                              <th class="py-2 px-3 text-right">Total ({{ plan.currency }})</th>
                              @if (plan.canEdit) {
                                <th class="py-2 px-2 text-right">Action</th>
                              }
                            </tr>
                          </thead>
                          <tbody class="divide-y divide-slate-200">
                            @for (item of act.items; track item.id) {
                              <tr>
                                <td class="py-2 px-3">
                                  <div class="font-medium text-slate-900">{{ item.resource_name }}</div>
                                  <div class="text-[11px] text-slate-500">{{ item.category_label }} · per {{ item.unit_label }}</div>
                                </td>
                                <td class="py-2 px-3 text-right font-mono tabular-nums text-slate-700">{{ item.quantity }}</td>
                                <td class="py-2 px-3 text-right font-mono tabular-nums text-slate-700">{{ item.frequency }}</td>
                                <td class="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                  {{ item.currency }} {{ item.unit_cost | number }}
                                </td>
                                <td class="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                                  {{ plan.currency }} {{ item.line_total_fx | number }}
                                </td>
                                @if (plan.canEdit) {
                                  <td class="py-2 px-2 text-right">
                                    <button
                                      type="button"
                                      (click)="deleteDriver(item.id)"
                                      [disabled]="deletingDriverId() === item.id"
                                      aria-label="Remove cost driver"
                                      class="inline-flex items-center justify-center rounded-md p-1 text-slate-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-40"
                                    >
                                      <mat-icon class="!text-base !w-4 !h-4">delete_outline</mat-icon>
                                    </button>
                                  </td>
                                }
                              </tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    }
                  </div>

                  @if (plan.canEdit) {
                    <!-- Add Cost Driver Form with Unit Cost Preset & Live Calculation -->
                    <form [formGroup]="driverForm" (ngSubmit)="submitDriver(act)" class="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <h4 class="font-semibold text-slate-900">Add Cost-Driver Resource</h4>
                        <div class="font-mono tabular-nums text-slate-700">
                          Formula Preview: <span class="font-semibold text-teal-800">{{ act.currency }} {{ liveDriverPreview() | number }}</span>
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label for="drv-preset" class="block text-slate-600 mb-1">Apply Standard Rate (Optional)</label>
                          <select
                            id="drv-preset"
                            [value]="selectedPresetId()"
                            (change)="applyRatePreset($event)"
                            class="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-slate-900"
                          >
                            <option value="">Custom resource input...</option>
                            @for (r of plan.unitCostRates; track r.id) {
                              <option [value]="r.id">{{ r.code }} — {{ r.name }} ({{ r.currency }} {{ r.default_unit_cost }}/{{ r.unit_label }})</option>
                            }
                          </select>
                        </div>
                        <div>
                          <label for="drv-cat" class="block text-slate-600 mb-1">Cost Pool</label>
                          <select id="drv-cat" formControlName="category" class="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-slate-900">
                            @for (cat of costCategories; track cat.key) {
                              <option [value]="cat.key">{{ cat.label }}</option>
                            }
                          </select>
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end">
                        <div class="sm:col-span-2">
                          <label for="drv-name" class="block text-slate-600 mb-1">Resource Name</label>
                          <input id="drv-name" type="text" formControlName="resource_name" class="w-full h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900" />
                        </div>
                        <div>
                          <label for="drv-unit" class="block text-slate-600 mb-1">Unit</label>
                          <input id="drv-unit" type="text" formControlName="unit_label" class="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 font-mono text-slate-900" />
                        </div>
                        <div>
                          <label for="drv-qty" class="block text-slate-600 mb-1">Quantity</label>
                          <input id="drv-qty" type="number" min="1" step="1" formControlName="quantity" class="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 font-mono text-slate-900" />
                        </div>
                        <div>
                          <label for="drv-freq" class="block text-slate-600 mb-1">Freq</label>
                          <input id="drv-freq" type="number" min="1" step="1" formControlName="frequency" class="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 font-mono text-slate-900" />
                        </div>
                        <div>
                          <label for="drv-cost" class="block text-slate-600 mb-1">Unit Cost ({{ act.currency }})</label>
                          <input id="drv-cost" type="number" min="0.01" step="0.01" formControlName="unit_cost" class="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 font-mono text-slate-900" />
                        </div>
                      </div>

                      <div class="flex justify-end">
                        <button
                          type="submit"
                          [disabled]="savingDriver()"
                          class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          <mat-icon class="!text-base !w-4 !h-4">add_task</mat-icon>
                          Add Cost Driver
                        </button>
                      </div>
                    </form>

                    <!-- Update Secured Funding & Actual Spend -->
                    <form [formGroup]="executionForm" (ngSubmit)="saveActivityExecution(act.id)" class="rounded-lg border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end text-xs">
                      <div>
                        <label for="ex-sec" class="block text-slate-600 mb-1">Secured ({{ act.currency }})</label>
                        <input id="ex-sec" type="number" min="0" formControlName="secured_funding" class="w-full h-8 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                      </div>
                      <div>
                        <label for="ex-act" class="block text-slate-600 mb-1">Actual Spent ({{ act.currency }})</label>
                        <input id="ex-act" type="number" min="0" formControlName="actual_spent" class="w-full h-8 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                      </div>
                      <div>
                        <label for="ex-stat" class="block text-slate-600 mb-1">Lifecycle Status</label>
                        <select id="ex-stat" formControlName="status" class="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 text-slate-900">
                          <option value="planned">Planned</option>
                          <option value="funded">Funded</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        [disabled]="savingExecution()"
                        class="h-8 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <mat-icon class="!text-sm !w-4 !h-4">sync</mat-icon>
                        Update Funding
                      </button>
                    </form>
                  }
                </section>
              }
            </div>
          }
        }
      }
    </div>
  `,
})
export class AbcCostingComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);

  readonly embedded = input<boolean>(false);

  readonly costCategories = COST_CATEGORIES;
  readonly meComponents = ME_COMPONENTS;

  readonly loading = signal<boolean>(true);
  readonly data = signal<AbcPlanPayload | null>(null);
  readonly ruleError = signal<string | null>(null);
  readonly projectFilter = signal<string>('ALL');
  readonly statusFilter = signal<string>('all');
  readonly selectedActivityId = signal<number | null>(null);
  readonly selectedPresetId = signal<string>('');
  readonly showRatesTable = signal<boolean>(false);
  readonly showCreateActivity = signal<boolean>(false);

  readonly savingActivity = signal<boolean>(false);
  readonly savingDriver = signal<boolean>(false);
  readonly deletingDriverId = signal<number | null>(null);
  readonly savingExecution = signal<boolean>(false);
  readonly savingRate = signal<boolean>(false);

  readonly activityForm = new FormGroup({
    project_id: new FormControl<number>(1, {nonNullable: true}),
    code: new FormControl<string>('', {nonNullable: true}),
    title: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    me_component: new FormControl<string>(ME_COMPONENTS[0], {nonNullable: true}),
    linked_result_id: new FormControl<string>('', {nonNullable: true}),
    linked_budget_line_id: new FormControl<string>('', {nonNullable: true}),
    fiscal_quarter: new FormControl<string>('2026-Q4', {nonNullable: true}),
    secured_funding: new FormControl<number>(15000, {nonNullable: true}),
    notes: new FormControl<string>('', {nonNullable: true}),
  });

  readonly driverForm = new FormGroup({
    rate_id: new FormControl<number | null>(null),
    category: new FormControl<AbcCostCategory>('human_resources', {nonNullable: true}),
    resource_name: new FormControl<string>('Field Enumerator Stipend & Per Diem', {nonNullable: true, validators: [Validators.required]}),
    unit_label: new FormControl<string>('person-day', {nonNullable: true, validators: [Validators.required]}),
    quantity: new FormControl<number>(10, {nonNullable: true, validators: [Validators.required]}),
    frequency: new FormControl<number>(5, {nonNullable: true, validators: [Validators.required]}),
    unit_cost: new FormControl<number>(55, {nonNullable: true, validators: [Validators.required]}),
  });

  readonly executionForm = new FormGroup({
    secured_funding: new FormControl<number>(0, {nonNullable: true}),
    actual_spent: new FormControl<number>(0, {nonNullable: true}),
    status: new FormControl<AbcActivityStatus>('planned', {nonNullable: true}),
  });

  readonly rateForm = new FormGroup({
    code: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    category: new FormControl<AbcCostCategory>('field_surveys', {nonNullable: true}),
    name: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    unit_label: new FormControl<string>('sample', {nonNullable: true, validators: [Validators.required]}),
    default_unit_cost: new FormControl<number>(45, {nonNullable: true, validators: [Validators.required]}),
  });

  private readonly driverFormValues = toSignal(this.driverForm.valueChanges, {
    initialValue: this.driverForm.getRawValue(),
  });

  private readonly activityProjValue = toSignal(this.activityForm.controls.project_id.valueChanges, {
    initialValue: this.activityForm.controls.project_id.value,
  });

  readonly liveDriverPreview = computed(() => {
    const val = this.driverFormValues();
    return computeDriverLineTotal(
      Number(val.quantity ?? 0),
      Number(val.frequency ?? 0),
      Number(val.unit_cost ?? 0),
    );
  });

  readonly selectedFormProject = computed(() => {
    const pid = Number(this.activityProjValue());
    return (this.data()?.projects ?? []).find((p) => p.id === pid) ?? null;
  });

  readonly filteredActivities = computed(() => {
    const items = this.data()?.activities ?? [];
    const pf = this.projectFilter();
    const sf = this.statusFilter();
    return items.filter((a) => {
      if (pf !== 'ALL' && a.project_code !== pf) return false;
      if (sf !== 'all' && a.status !== sf) return false;
      return true;
    });
  });

  readonly scopedTotals = computed(() => {
    const list = this.filteredActivities();
    if (list.length === 0 && this.data()?.viewerSummaryOnly) {
      const s = this.data()!.summary;
      return {
        needed: s.totalNeededFx,
        secured: s.totalSecuredFx,
        actual: s.totalActualFx,
        gap: s.totalGapFx,
        fundedPct: s.fundedPct,
      };
    }
    const needed = list.reduce((s, a) => s + a.total_needed_fx, 0);
    const secured = list.reduce((s, a) => s + a.secured_funding_fx, 0);
    const actual = list.reduce((s, a) => s + a.actual_spent_fx, 0);
    const gap = computeResourceGap(needed, secured);
    return {
      needed,
      secured,
      actual,
      gap,
      fundedPct: needed > 0 ? Number(((100 * secured) / needed).toFixed(1)) : 0,
    };
  });

  readonly selectedActivity = computed(() => {
    const list = this.filteredActivities();
    if (list.length === 0) return null;
    const id = this.selectedActivityId();
    return list.find((a) => a.id === id) ?? list[0];
  });

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      this.state.activeCurrency();
      void this.loadAbcPlan();
    });
  }

  async loadAbcPlan(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await firstValueFrom(
        this.http.get<AbcPlanPayload>('/api/finance/abc', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.data.set(res);
      if (res.projects.length > 0 && !res.projects.some((p) => p.id === Number(this.activityForm.controls.project_id.value))) {
        this.activityForm.patchValue({project_id: res.projects[0].id});
      }
      if (this.projectFilter() !== 'ALL' && !res.projects.some((p) => p.code === this.projectFilter())) {
        this.projectFilter.set('ALL');
      }
      const current = res.activities.find((a) => a.id === this.selectedActivityId()) ?? res.activities[0] ?? null;
      if (current) {
        this.selectedActivityId.set(current.id);
        this.syncExecutionForm(current);
      } else {
        this.selectedActivityId.set(null);
      }
    } catch {
      this.ruleError.set('Unable to load Activity-Based Costing ledger.');
    } finally {
      this.loading.set(false);
    }
  }

  selectActivity(id: number): void {
    this.selectedActivityId.set(id);
    const found = (this.data()?.activities ?? []).find((a) => a.id === id);
    if (found) {
      this.syncExecutionForm(found);
    }
  }

  private syncExecutionForm(act: AbcActivityDto): void {
    this.executionForm.patchValue(
      {
        secured_funding: act.secured_funding,
        actual_spent: act.actual_spent,
        status: act.status,
      },
      {emitEvent: false},
    );
  }

  onProjectFilterChange(event: Event): void {
    this.projectFilter.set((event.target as HTMLSelectElement).value);
  }

  onStatusFilterChange(event: Event): void {
    this.statusFilter.set((event.target as HTMLSelectElement).value);
  }

  applyRatePreset(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.selectedPresetId.set(val);
    if (!val) {
      this.driverForm.patchValue({rate_id: null});
      return;
    }
    const rate = (this.data()?.unitCostRates ?? []).find((r) => r.id === Number(val));
    if (rate) {
      this.driverForm.patchValue({
        rate_id: rate.id,
        category: rate.category,
        resource_name: rate.name,
        unit_label: rate.unit_label,
        unit_cost: rate.default_unit_cost,
      });
    }
  }

  barWidth(pct: number): number {
    return Math.min(100, Math.max(0, pct));
  }

  statusLabel(status: AbcActivityStatus): string {
    switch (status) {
      case 'completed':
        return 'Completed';
      case 'in_progress':
        return 'In Progress';
      case 'funded':
        return 'Funded';
      default:
        return 'Planned';
    }
  }

  statusClass(status: AbcActivityStatus): string {
    switch (status) {
      case 'completed':
        return 'text-emerald-700';
      case 'in_progress':
        return 'text-teal-700';
      case 'funded':
        return 'text-slate-800';
      default:
        return 'text-amber-700';
    }
  }

  async submitNewActivity(): Promise<void> {
    if (this.activityForm.invalid) {
      this.ruleError.set('Please enter an Activity Title.');
      return;
    }
    this.savingActivity.set(true);
    this.ruleError.set(null);
    try {
      const v = this.activityForm.getRawValue();
      const proj = this.selectedFormProject();
      const created = await firstValueFrom(
        this.http.post<AbcActivityDto>(
          '/api/finance/abc/activities',
          {
            project_id: Number(v.project_id),
            code: v.code,
            title: v.title,
            me_component: v.me_component,
            linked_result_id: v.linked_result_id ? Number(v.linked_result_id) : null,
            linked_budget_line_id: v.linked_budget_line_id ? Number(v.linked_budget_line_id) : null,
            fiscal_quarter: v.fiscal_quarter,
            currency: proj?.default_currency ?? 'USD',
            secured_funding: Number(v.secured_funding) || 0,
            notes: v.notes,
          },
          {headers: this.state.headers()},
        ),
      );
      this.selectedActivityId.set(created.id);
      this.showCreateActivity.set(false);
      this.activityForm.patchValue({code: '', title: '', notes: ''});
      this.state.notify(`Created costed activity ${created.code}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to create ABC activity.');
    } finally {
      this.savingActivity.set(false);
    }
  }

  async submitDriver(act: AbcActivityDto): Promise<void> {
    if (this.driverForm.invalid) {
      this.ruleError.set('Resource name, unit, quantity, frequency, and unit cost are required.');
      return;
    }
    this.savingDriver.set(true);
    this.ruleError.set(null);
    try {
      const v = this.driverForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          `/api/finance/abc/activities/${act.id}/items`,
          {
            rate_id: v.rate_id,
            category: v.category,
            resource_name: v.resource_name,
            unit_label: v.unit_label,
            quantity: Number(v.quantity),
            frequency: Number(v.frequency),
            unit_cost: Number(v.unit_cost),
            currency: act.currency,
          },
          {headers: this.state.headers()},
        ),
      );
      this.state.notify(`Added cost driver to ${act.code}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to add cost-driver resource.');
    } finally {
      this.savingDriver.set(false);
    }
  }

  async deleteDriver(driverId: number): Promise<void> {
    this.deletingDriverId.set(driverId);
    this.ruleError.set(null);
    try {
      await firstValueFrom(
        this.http.delete(`/api/finance/abc/items/${driverId}`, {
          headers: this.state.headers(),
        }),
      );
      this.state.notify('Removed cost-driver line item.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to delete cost-driver item.');
    } finally {
      this.deletingDriverId.set(null);
    }
  }

  async saveActivityExecution(activityId: number): Promise<void> {
    this.savingExecution.set(true);
    this.ruleError.set(null);
    try {
      const v = this.executionForm.getRawValue();
      await firstValueFrom(
        this.http.patch(
          `/api/finance/abc/activities/${activityId}`,
          {
            secured_funding: Number(v.secured_funding),
            actual_spent: Number(v.actual_spent),
            status: v.status,
          },
          {headers: this.state.headers()},
        ),
      );
      this.state.notify('Updated activity funding and actual spend.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to update activity funding.');
    } finally {
      this.savingExecution.set(false);
    }
  }

  async submitRate(): Promise<void> {
    if (this.rateForm.invalid) {
      this.ruleError.set('Enter valid rate code, resource name, unit, and positive unit cost.');
      return;
    }
    this.savingRate.set(true);
    this.ruleError.set(null);
    try {
      const v = this.rateForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/finance/abc/rates',
          {
            code: v.code,
            category: v.category,
            name: v.name,
            unit_label: v.unit_label,
            default_unit_cost: Number(v.default_unit_cost),
            currency: 'USD',
          },
          {headers: this.state.headers()},
        ),
      );
      this.rateForm.patchValue({code: '', name: ''});
      this.state.notify('Registered standardized unit cost rate.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to register unit cost rate.');
    } finally {
      this.savingRate.set(false);
    }
  }

  private handleError(err: unknown, fallback: string): void {
    const httpErr = err as HttpErrorResponse;
    const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? fallback;
    this.ruleError.set(msg);
    this.state.notify(msg, 'error');
  }
}
