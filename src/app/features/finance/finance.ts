import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, computed, effect, inject, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';
import {AbcCostingComponent} from './activity-based-costing';

export interface FundingSummaryRow {
  project_id: number;
  code: string;
  title: string;
  region: string;
  ccy: string;
  budget_total: number;
  incoming_funds: number;
  committed: number;
  disbursed: number;
  spent: number;
  burn_rate_pct: number;
  disbursement_rate_pct: number;
}

export interface VfmIndicatorRow {
  id: number;
  project_id: number;
  project_code: string;
  project_title: string;
  region: string;
  dimension: string;
  name: string;
  unit_cost: number;
  unit: string;
  currency: string;
  display_currency: string;
  live_unit_cost: number;
  spent_fx: number;
  denominator_code: string | null;
  denominator_title: string | null;
  denominator_total: number;
  linked_result_code: string | null;
  note: string;
}

export interface FinancePayload {
  restricted: boolean;
  message?: string;
  viewerSummaryOnly?: boolean;
  canEdit: boolean;
  funding: FundingSummaryRow[];
  donorFinancials: {
    project_code: string;
    line_ref: string;
    line_name: string;
    ccy: string;
    planned: number;
    actual: number;
    variance: number;
    utilization_pct: number;
  }[];
  budgets: {
    id: number;
    project_id: number;
    project_code: string;
    type: 1 | 2;
    period_start: string;
    period_end: string;
    currency: string;
    value_date: string;
    value: number;
  }[];
  budgetLines: {id: number; project_id: number; ref: string; name: string}[];
  transactions: {
    id: number;
    project_id: number;
    project_code: string;
    ref: string;
    type: number;
    txn_date: string;
    currency: string;
    value: number;
    provider_name: string;
    receiver_name: string;
    budget_line_ref: string | null;
    description: string;
  }[];
  vfmIndicators: VfmIndicatorRow[];
  projects: {id: number; code: string; title: string; default_currency: string}[];
}

interface RegionalAdherenceRow {
  region: string;
  regionLabel: string;
  projectCount: number;
  ccy: string;
  budget_total: number;
  committed: number;
  disbursed: number;
  spent: number;
  remaining: number;
  burn_rate_pct: number;
  disbursement_rate_pct: number;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-finance',
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule, AbcCostingComponent],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
            Finance Ledger &amp; 5Es Value for Money
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Track budget adherence against actual spend per project or region, manage IATI transactions with FX conversion, and evaluate 5Es VfM unit economics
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
          <span><span class="font-semibold">Finance Control:</span> {{ ruleError() }}</span>
          <button type="button" (click)="ruleError.set(null)" class="text-red-700 hover:text-red-900 font-medium">Dismiss</button>
        </div>
      }

      @if (loading()) {
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          @for (s of [1, 2, 3, 4]; track s) {
            <div class="h-24 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
          }
        </div>
        <div class="h-72 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
      } @else if (data()?.restricted) {
        <div class="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <p class="text-sm font-semibold text-slate-900">Financial Separation of Duties Active</p>
          <p class="mt-1 text-xs text-slate-600 max-w-lg mx-auto">{{ data()!.message }}</p>
        </div>
      } @else if (data(); as fin) {
        <!-- 4-Column Finance KPI Summary Strip -->
        <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Financial adherence overview">
          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Effective Portfolio Budget</div>
            <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {{ state.activeCurrency() }} {{ portfolioTotals().budget | number }}
            </div>
            <div class="mt-1.5 text-xs text-slate-500 tabular-nums">
              Across {{ fin.funding.length }} scoped project(s)
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Actual Spend (IATI Type 4)</div>
            <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {{ state.activeCurrency() }} {{ portfolioTotals().spent | number }}
            </div>
            <div class="mt-1.5 text-xs text-slate-500 tabular-nums">
              Disbursed {{ state.activeCurrency() }} {{ portfolioTotals().disbursed | number }}
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Budget Adherence (Burn Rate)</div>
            <div
              class="mt-2 text-2xl font-semibold font-mono tabular-nums"
              [class]="portfolioTotals().burnPct > 100 ? 'text-red-700' : portfolioTotals().burnPct >= 60 ? 'text-teal-800' : 'text-amber-700'"
            >
              {{ portfolioTotals().burnPct }}%
            </div>
            <div class="mt-1.5 text-xs text-slate-500 tabular-nums">
              Remaining: {{ state.activeCurrency() }} {{ portfolioTotals().remaining | number }}
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Active 5Es VfM Benchmarks</div>
            <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {{ fin.viewerSummaryOnly ? 'Restricted' : fin.vfmIndicators.length }}
            </div>
            <div class="mt-1.5 text-xs text-slate-500">
              Economy · Efficiency · Effectiveness · Equity · Cost-Eff.
            </div>
          </div>
        </section>

        @switch (activeTab()) {
          @case ('budgets') {
            <div class="space-y-6">
              <!-- Budget Adherence Tracker (Per Project OR Per Region) -->
              <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <h2 class="text-base font-semibold text-slate-900">
                      Budget Adherence vs. Actual Spend ({{ state.activeCurrency() }})
                    </h2>
                    <p class="text-xs text-slate-500 mt-0.5">
                      Compare effective revised budgets against FX-normalized expenditure (Type 4) by project or regional roll-up
                    </p>
                  </div>

                  <div class="flex flex-wrap items-center gap-3">
                    <div class="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
                      <button
                        type="button"
                        (click)="adherenceScope.set('project')"
                        class="px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap"
                        [class]="adherenceScope() === 'project'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'"
                      >
                        By Project
                      </button>
                      <button
                        type="button"
                        (click)="adherenceScope.set('region')"
                        class="px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap"
                        [class]="adherenceScope() === 'region'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'"
                      >
                        By Region
                      </button>
                    </div>

                    <div class="flex items-center gap-2">
                      <label for="adh-filter-proj" class="text-xs text-slate-600 whitespace-nowrap">Filter:</label>
                      <select
                        id="adh-filter-proj"
                        [value]="selectedProjectFilter()"
                        (change)="onProjectFilterChange($event)"
                        class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                      >
                        <option value="ALL">All Scoped Projects</option>
                        @for (f of fin.funding; track f.project_id) {
                          <option [value]="f.code">{{ f.code }} ({{ regionDisplayLabel(f.region) }})</option>
                        }
                      </select>
                    </div>
                  </div>
                </div>

                @if (adherenceScope() === 'project') {
                  <div class="overflow-x-auto rounded-lg border border-slate-200">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th class="py-2.5 px-3">Project &amp; Region</th>
                          <th class="py-2.5 px-3 text-right">Effective Budget</th>
                          <th class="py-2.5 px-3 text-right">Actual Spend</th>
                          <th class="py-2.5 px-3 text-right">Remaining</th>
                          <th class="py-2.5 px-3 min-w-[160px]">Adherence Pace</th>
                          <th class="py-2.5 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200">
                        @for (f of filteredFunding(); track f.project_id) {
                          <tr>
                            <td class="py-2.5 px-3">
                              <div class="font-medium text-slate-900">{{ f.code }} · {{ f.title }}</div>
                              <div class="text-[11px] font-mono text-slate-500">{{ regionDisplayLabel(f.region) }}</div>
                            </td>
                            <td class="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                              {{ f.ccy }} {{ f.budget_total | number }}
                            </td>
                            <td class="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {{ f.ccy }} {{ f.spent | number }}
                            </td>
                            <td
                              class="py-2.5 px-3 text-right font-mono tabular-nums font-medium"
                              [class]="f.budget_total - f.spent < 0 ? 'text-red-700' : 'text-slate-700'"
                            >
                              {{ f.ccy }} {{ f.budget_total - f.spent | number }}
                            </td>
                            <td class="py-2.5 px-3">
                              <div class="flex items-center gap-2">
                                <div class="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    class="h-full rounded-full transition-all"
                                    [class]="f.burn_rate_pct > 100 ? 'bg-red-600' : f.burn_rate_pct >= 55 ? 'bg-teal-700' : 'bg-amber-500'"
                                    [style.width.%]="barWidth(f.burn_rate_pct)"
                                  ></div>
                                </div>
                                <span class="font-mono tabular-nums font-semibold text-slate-900 w-12 text-right">
                                  {{ f.burn_rate_pct }}%
                                </span>
                              </div>
                            </td>
                            <td class="py-2.5 px-3 font-medium whitespace-nowrap">
                              <span [class]="adherenceStatusClass(f.burn_rate_pct)">
                                {{ adherenceStatusLabel(f.burn_rate_pct) }}
                              </span>
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <!-- Regional Rollup Adherence Table -->
                  <div class="overflow-x-auto rounded-lg border border-slate-200">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th class="py-2.5 px-3">Region</th>
                          <th class="py-2.5 px-3 text-right">Projects</th>
                          <th class="py-2.5 px-3 text-right">Regional Budget</th>
                          <th class="py-2.5 px-3 text-right">Actual Spend</th>
                          <th class="py-2.5 px-3 text-right">Remaining</th>
                          <th class="py-2.5 px-3 min-w-[160px]">Regional Burn Rate</th>
                          <th class="py-2.5 px-3">Adherence Status</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200">
                        @for (reg of regionalAdherence(); track reg.region) {
                          <tr>
                            <td class="py-2.5 px-3 font-semibold text-slate-900">{{ reg.regionLabel }}</td>
                            <td class="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">{{ reg.projectCount }}</td>
                            <td class="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                              {{ reg.ccy }} {{ reg.budget_total | number }}
                            </td>
                            <td class="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {{ reg.ccy }} {{ reg.spent | number }}
                            </td>
                            <td
                              class="py-2.5 px-3 text-right font-mono tabular-nums font-medium"
                              [class]="reg.remaining < 0 ? 'text-red-700' : 'text-slate-700'"
                            >
                              {{ reg.ccy }} {{ reg.remaining | number }}
                            </td>
                            <td class="py-2.5 px-3">
                              <div class="flex items-center gap-2">
                                <div class="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    class="h-full rounded-full transition-all"
                                    [class]="reg.burn_rate_pct > 100 ? 'bg-red-600' : reg.burn_rate_pct >= 55 ? 'bg-teal-700' : 'bg-amber-500'"
                                    [style.width.%]="barWidth(reg.burn_rate_pct)"
                                  ></div>
                                </div>
                                <span class="font-mono tabular-nums font-semibold text-slate-900 w-12 text-right">
                                  {{ reg.burn_rate_pct }}%
                                </span>
                              </div>
                            </td>
                            <td class="py-2.5 px-3 font-medium whitespace-nowrap">
                              <span [class]="adherenceStatusClass(reg.burn_rate_pct)">
                                {{ adherenceStatusLabel(reg.burn_rate_pct) }}
                              </span>
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              </section>

              @if (!fin.viewerSummaryOnly) {
                <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <!-- Donor Line Variance -->
                  <section class="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                    <h2 class="text-base font-semibold text-slate-900">
                      Donor Budget Line Variance (v_donor_financial_report)
                    </h2>
                    <div class="overflow-x-auto rounded-lg border border-slate-200">
                      <table class="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                            <th class="py-2 px-3">Project &amp; Line</th>
                            <th class="py-2 px-3 text-right">Planned</th>
                            <th class="py-2 px-3 text-right">Actual</th>
                            <th class="py-2 px-3 text-right">Variance</th>
                            <th class="py-2 px-3 text-right">Utilization</th>
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-200">
                          @for (df of filteredDonorFinancials(); track df.project_code + df.line_ref) {
                            <tr>
                              <td class="py-2 px-3 text-slate-900">{{ df.project_code }} · {{ df.line_ref }} {{ df.line_name }}</td>
                              <td class="py-2 px-3 text-right font-mono tabular-nums">{{ df.ccy }} {{ df.planned | number }}</td>
                              <td class="py-2 px-3 text-right font-mono tabular-nums">{{ df.ccy }} {{ df.actual | number }}</td>
                              <td class="py-2 px-3 text-right font-mono tabular-nums">{{ df.ccy }} {{ df.variance | number }}</td>
                              <td class="py-2 px-3 text-right font-mono tabular-nums font-semibold">{{ df.utilization_pct }}%</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>

                    <div class="pt-3">
                      <h3 class="text-xs font-semibold text-slate-900 mb-2">Budget Revisions Ledger (1=Original, 2=Revised)</h3>
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        @for (b of fin.budgets; track b.id) {
                          <div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between">
                            <div>
                              <span class="font-mono font-semibold text-slate-900">{{ b.project_code }}</span>
                              <span class="text-slate-500"> · {{ b.type === 2 ? 'Revised (2)' : 'Original (1)' }}</span>
                              <div class="text-[11px] font-mono text-slate-500">{{ b.period_start }}..{{ b.period_end }}</div>
                            </div>
                            <span class="font-mono tabular-nums font-semibold text-slate-900">{{ b.currency }} {{ b.value | number }}</span>
                          </div>
                        }
                      </div>
                    </div>
                  </section>

                  <!-- Submit Revised Budget (Admin / Finance Only) -->
                  <section class="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                    <h2 class="text-base font-semibold text-slate-900">Submit Revised Budget (Type 2)</h2>
                    <p class="text-xs text-slate-500">
                      Restricted to Admin &amp; Finance Controller; supersedes Original Budget in v_effective_budget
                    </p>
                    <form [formGroup]="budgetForm" (ngSubmit)="submitBudgetRevision()" class="space-y-3 text-xs">
                      <div>
                        <label for="bud-proj" class="block text-slate-600 mb-1">Project</label>
                        <select id="bud-proj" formControlName="project_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                          @for (p of fin.projects; track p.id) {
                            <option [value]="p.id">{{ p.code }} — {{ p.title }}</option>
                          }
                        </select>
                      </div>
                      <div class="grid grid-cols-2 gap-2">
                        <div>
                          <label for="bud-start" class="block text-slate-600 mb-1">Period Start</label>
                          <input id="bud-start" type="date" formControlName="period_start" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                        </div>
                        <div>
                          <label for="bud-end" class="block text-slate-600 mb-1">Period End</label>
                          <input id="bud-end" type="date" formControlName="period_end" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                        </div>
                      </div>
                      <div class="grid grid-cols-2 gap-2">
                        <div>
                          <label for="bud-ccy" class="block text-slate-600 mb-1">Currency</label>
                          <select id="bud-ccy" formControlName="currency" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-slate-900">
                            <option value="USD">USD</option>
                            <option value="EUR">EUR</option>
                            <option value="GBP">GBP</option>
                          </select>
                        </div>
                        <div>
                          <label for="bud-val" class="block text-slate-600 mb-1">Revised Amount</label>
                          <input id="bud-val" type="number" min="1" formControlName="value" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                        </div>
                      </div>
                      <button
                        type="submit"
                        [disabled]="submittingBudget()"
                        class="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        <mat-icon class="!text-base !w-4 !h-4">request_quote</mat-icon>
                        Record Budget Revision
                      </button>
                    </form>
                  </section>
                </div>
              }
            </div>
          }

          @case ('ledger') {
            @if (fin.viewerSummaryOnly) {
              <div class="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-600">
                Detailed IATI transaction ledger rows are suppressed for the Community / Beneficiary role.
              </div>
            } @else {
              <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section class="lg:col-span-8 rounded-xl border border-slate-200 bg-white">
                  <div class="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 class="text-base font-semibold text-slate-900">IATI Transactions Ledger (transaction)</h2>
                      <p class="text-xs text-slate-500">1=Incoming, 2=Commitment, 3=Disbursement, 4=Expenditure</p>
                    </div>
                    <div class="flex flex-wrap items-center gap-3">
                      <div class="flex items-center gap-2">
                        <label for="txn-proj-filter" class="text-xs text-slate-600">Project:</label>
                        <select
                          id="txn-proj-filter"
                          [value]="selectedProjectFilter()"
                          (change)="onProjectFilterChange($event)"
                          class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                        >
                          <option value="ALL">All Projects</option>
                          @for (p of fin.projects; track p.id) {
                            <option [value]="p.code">{{ p.code }}</option>
                          }
                        </select>
                      </div>
                      <div class="flex items-center gap-2">
                        <label for="txn-filter" class="text-xs text-slate-600">Type:</label>
                        <select
                          id="txn-filter"
                          [value]="txnTypeFilter()"
                          (change)="onTxnFilterChange($event)"
                          class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                        >
                          <option value="all">All Types</option>
                          <option value="1">1 · Incoming</option>
                          <option value="2">2 · Commitment</option>
                          <option value="3">3 · Disbursement</option>
                          <option value="4">4 · Expenditure</option>
                        </select>
                      </div>
                    </div>
                  </div>
                  <div class="overflow-x-auto">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th class="py-2 px-3">Ref &amp; Date</th>
                          <th class="py-2 px-3">Project &amp; Description</th>
                          <th class="py-2 px-3">Type</th>
                          <th class="py-2 px-3">Provider → Receiver</th>
                          <th class="py-2 px-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200">
                        @for (t of filteredTransactions(); track t.id) {
                          <tr>
                            <td class="py-2.5 px-3 font-mono">
                              <div class="font-semibold text-slate-900">{{ t.ref }}</div>
                              <div class="text-[11px] text-slate-500">{{ t.txn_date }}</div>
                            </td>
                            <td class="py-2.5 px-3">
                              <div class="font-medium text-slate-900">{{ t.description }}</div>
                              <div class="text-[11px] font-mono text-slate-500">
                                {{ t.project_code }}
                                @if (t.budget_line_ref) {
                                  · Line {{ t.budget_line_ref }}
                                }
                              </div>
                            </td>
                            <td class="py-2.5 px-3 font-mono text-slate-700">{{ txnTypeLabel(t.type) }}</td>
                            <td class="py-2.5 px-3 text-slate-600">{{ t.provider_name }} → {{ t.receiver_name }}</td>
                            <td class="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {{ t.currency }} {{ t.value | number }}
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                </section>

                <!-- Record Transaction Form -->
                <section class="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h2 class="text-base font-semibold text-slate-900">Record IATI Transaction</h2>
                  <p class="text-xs text-slate-500">Expenditure (Type 4) immediately updates Burn Rate and 5Es VfM Unit Costs</p>
                  <form [formGroup]="txnForm" (ngSubmit)="submitTransaction()" class="space-y-3 text-xs">
                    <div>
                      <label for="tx-proj" class="block text-slate-600 mb-1">Project</label>
                      <select id="tx-proj" formControlName="project_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                        @for (p of fin.projects; track p.id) {
                          <option [value]="p.id">{{ p.code }} — {{ p.title }}</option>
                        }
                      </select>
                    </div>
                    <div class="grid grid-cols-2 gap-2">
                      <div>
                        <label for="tx-type" class="block text-slate-600 mb-1">IATI Type</label>
                        <select id="tx-type" formControlName="type" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                          <option value="4">4 · Expenditure</option>
                          <option value="3">3 · Disbursement</option>
                          <option value="2">2 · Commitment</option>
                          <option value="1">1 · Incoming</option>
                        </select>
                      </div>
                      <div>
                        <label for="tx-date" class="block text-slate-600 mb-1">Value Date</label>
                        <input id="tx-date" type="date" formControlName="txn_date" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                      </div>
                    </div>
                    <div class="grid grid-cols-2 gap-2">
                      <div>
                        <label for="tx-ccy" class="block text-slate-600 mb-1">Currency</label>
                        <select id="tx-ccy" formControlName="currency" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-slate-900">
                          <option value="USD">USD</option>
                          <option value="EUR">EUR</option>
                          <option value="GBP">GBP</option>
                        </select>
                      </div>
                      <div>
                        <label for="tx-val" class="block text-slate-600 mb-1">Value</label>
                        <input id="tx-val" type="number" min="1" formControlName="value" class="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono text-slate-900" />
                      </div>
                    </div>
                    <div>
                      <label for="tx-line" class="block text-slate-600 mb-1">Budget Line (Optional)</label>
                      <select id="tx-line" formControlName="budget_line_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                        <option value="">Unallocated</option>
                        @for (bl of projectBudgetLines(); track bl.id) {
                          <option [value]="bl.id">{{ bl.ref }} — {{ bl.name }}</option>
                        }
                      </select>
                    </div>
                    <div>
                      <label for="tx-desc" class="block text-slate-600 mb-1">Description</label>
                      <input id="tx-desc" type="text" formControlName="description" class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900" />
                    </div>
                    <button
                      type="submit"
                      [disabled]="!fin.canEdit || submittingTxn()"
                      class="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
                    >
                      <mat-icon class="!text-base !w-4 !h-4">payments</mat-icon>
                      Post IATI Transaction
                    </button>
                  </form>
                </section>
              </div>
            }
          }

          @case ('abc') {
            <app-activity-based-costing [embedded]="true" />
          }

          @case ('vfm') {
            @if (fin.viewerSummaryOnly) {
              <div class="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-600">
                Internal 5Es Value for Money ratios are reserved for operational, finance, evaluation, and donor oversight roles.
              </div>
            } @else {
              <div class="space-y-6">
                <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                  <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div>
                      <h2 class="text-base font-semibold text-slate-900">
                        Dynamic 5Es Value for Money Calculator (vfm_indicator)
                      </h2>
                      <p class="text-xs text-slate-500 mt-0.5">
                        Economy, Efficiency, Effectiveness, Equity, and Cost-Effectiveness derived from FX-normalized spend &amp; DQA-approved actuals
                      </p>
                    </div>

                    <div class="flex flex-wrap items-center gap-2">
                      <label for="vfm-dim-filter" class="text-xs text-slate-600">Dimension:</label>
                      <select
                        id="vfm-dim-filter"
                        [value]="vfmDimensionFilter()"
                        (change)="onVfmDimChange($event)"
                        class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                      >
                        <option value="all">All 5Es Dimensions</option>
                        <option value="economy">Economy</option>
                        <option value="efficiency">Efficiency</option>
                        <option value="effectiveness">Effectiveness</option>
                        <option value="equity">Equity</option>
                        <option value="cost_effectiveness">Cost-Effectiveness</option>
                      </select>
                    </div>
                  </div>

                  <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    @for (v of filteredVfm(); track v.id) {
                      <article class="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                        <div class="flex items-center justify-between text-[11px] font-mono">
                          <span class="uppercase font-semibold text-teal-800">{{ v.dimension }}</span>
                          <span class="text-slate-500">{{ v.project_code }} · {{ regionDisplayLabel(v.region) }}</span>
                        </div>
                        <div class="text-sm font-semibold text-slate-900">{{ v.name }}</div>
                        <div class="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                          {{ v.display_currency }} {{ v.live_unit_cost | number }}
                          <span class="text-xs font-normal text-slate-500">/ {{ v.unit }}</span>
                        </div>
                        <div class="pt-2 border-t border-slate-200 text-[11px] font-mono text-slate-600 space-y-1">
                          <div>Formula: {{ vfmFormulaLabel(v.dimension) }}</div>
                          <div>Spent (FX): {{ state.activeCurrency() }} {{ v.spent_fx | number }}</div>
                          @if (v.denominator_code) {
                            <div>
                              Denominator {{ v.denominator_code }}: {{ v.denominator_total | number }} approved
                            </div>
                          }
                        </div>
                        <p class="text-xs text-slate-600">{{ v.note }}</p>
                      </article>
                    }
                  </div>
                </section>

                <!-- Interactive 5Es Marginal Scenario Estimator -->
                <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <div>
                    <h3 class="text-base font-semibold text-slate-900">
                      5Es Scenario &amp; Marginal Unit-Cost Modeler
                    </h3>
                    <p class="text-xs text-slate-500 mt-0.5">
                      Simulate how incremental expenditure or additional beneficiary reach shifts 5Es efficiency and budget adherence before committing revisions
                    </p>
                  </div>

                  <form [formGroup]="scenarioForm" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                    <div>
                      <label for="sc-spend" class="block text-slate-600 mb-1">
                        Planned Spend ({{ state.activeCurrency() }})
                      </label>
                      <input
                        id="sc-spend"
                        type="number"
                        min="1"
                        formControlName="projectedSpend"
                        class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900"
                      />
                    </div>
                    <div>
                      <label for="sc-budget" class="block text-slate-600 mb-1">
                        Budget Cap ({{ state.activeCurrency() }})
                      </label>
                      <input
                        id="sc-budget"
                        type="number"
                        min="1"
                        formControlName="budgetCap"
                        class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900"
                      />
                    </div>
                    <div>
                      <label for="sc-units" class="block text-slate-600 mb-1">
                        Target Output / Reach Units
                      </label>
                      <input
                        id="sc-units"
                        type="number"
                        min="1"
                        formControlName="targetUnits"
                        class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900"
                      />
                    </div>
                    <div>
                      <label for="sc-marg" class="block text-slate-600 mb-1">
                        Equity / Marginalized Units
                      </label>
                      <input
                        id="sc-marg"
                        type="number"
                        min="0"
                        formControlName="equityUnits"
                        class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900"
                      />
                    </div>
                  </form>

                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
                    <div class="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <div class="text-slate-500">Simulated Unit Cost (Efficiency / Cost-Eff.)</div>
                      <div class="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                        {{ state.activeCurrency() }} {{ scenarioMetrics().unitCost | number }} / unit
                      </div>
                    </div>
                    <div class="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <div class="text-slate-500">Simulated Budget Adherence (Effectiveness)</div>
                      <div
                        class="mt-1 text-lg font-semibold font-mono tabular-nums"
                        [class]="scenarioMetrics().adherencePct > 100 ? 'text-red-700' : 'text-teal-800'"
                      >
                        {{ scenarioMetrics().adherencePct }}% of cap
                      </div>
                    </div>
                    <div class="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <div class="text-slate-500">Simulated Equity Share</div>
                      <div class="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                        {{ scenarioMetrics().equityPct }}% marginalized
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            }
          }
        }
      }
    </div>
  `,
})
export class FinanceComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);

  readonly activeTab = signal<'budgets' | 'ledger' | 'abc' | 'vfm'>('budgets');
  readonly adherenceScope = signal<'project' | 'region'>('project');
  readonly selectedProjectFilter = signal<string>('ALL');
  readonly vfmDimensionFilter = signal<string>('all');
  readonly loading = signal<boolean>(true);
  readonly data = signal<FinancePayload | null>(null);
  readonly txnTypeFilter = signal<string>('all');
  readonly ruleError = signal<string | null>(null);
  readonly submittingBudget = signal<boolean>(false);
  readonly submittingTxn = signal<boolean>(false);

  readonly tabs: {key: 'budgets' | 'ledger' | 'abc' | 'vfm'; label: string}[] = [
    {key: 'budgets', label: 'Budget Adherence & Variance'},
    {key: 'ledger', label: 'IATI Transactions Ledger'},
    {key: 'abc', label: 'Activity-Based Costing'},
    {key: 'vfm', label: '5Es VfM Calculator'},
  ];

  readonly budgetForm = new FormGroup({
    project_id: new FormControl<number>(1, {nonNullable: true}),
    period_start: new FormControl<string>('2026-01-01', {nonNullable: true, validators: [Validators.required]}),
    period_end: new FormControl<string>('2026-12-31', {nonNullable: true, validators: [Validators.required]}),
    currency: new FormControl<string>('USD', {nonNullable: true}),
    value: new FormControl<number>(2600000, {nonNullable: true, validators: [Validators.required]}),
  });

  readonly txnForm = new FormGroup({
    project_id: new FormControl<number>(1, {nonNullable: true}),
    type: new FormControl<number>(4, {nonNullable: true}),
    txn_date: new FormControl<string>('2026-06-15', {nonNullable: true, validators: [Validators.required]}),
    currency: new FormControl<string>('USD', {nonNullable: true}),
    value: new FormControl<number>(45000, {nonNullable: true, validators: [Validators.required]}),
    budget_line_id: new FormControl<string>('', {nonNullable: true}),
    description: new FormControl<string>('Solar pump installation milestone', {nonNullable: true}),
  });

  readonly scenarioForm = new FormGroup({
    projectedSpend: new FormControl<number>(500000, {nonNullable: true}),
    budgetCap: new FormControl<number>(750000, {nonNullable: true}),
    targetUnits: new FormControl<number>(12500, {nonNullable: true}),
    equityUnits: new FormControl<number>(6875, {nonNullable: true}),
  });

  readonly scenarioTick = signal<number>(0);

  readonly filteredFunding = computed(() => {
    const rows = this.data()?.funding ?? [];
    const proj = this.selectedProjectFilter();
    if (proj === 'ALL') return rows;
    return rows.filter((r) => r.code === proj);
  });

  readonly regionalAdherence = computed<RegionalAdherenceRow[]>(() => {
    const rows = this.filteredFunding();
    const map = new Map<string, FundingSummaryRow[]>();
    for (const r of rows) {
      const list = map.get(r.region) ?? [];
      list.push(r);
      map.set(r.region, list);
    }
    const out: RegionalAdherenceRow[] = [];
    for (const [region, list] of map.entries()) {
      const budget_total = list.reduce((s, r) => s + r.budget_total, 0);
      const committed = list.reduce((s, r) => s + r.committed, 0);
      const disbursed = list.reduce((s, r) => s + r.disbursed, 0);
      const spent = list.reduce((s, r) => s + r.spent, 0);
      out.push({
        region,
        regionLabel: this.regionDisplayLabel(region),
        projectCount: list.length,
        ccy: list[0]?.ccy ?? this.state.activeCurrency(),
        budget_total,
        committed,
        disbursed,
        spent,
        remaining: budget_total - spent,
        burn_rate_pct: budget_total > 0 ? Number(((100 * spent) / budget_total).toFixed(1)) : 0,
        disbursement_rate_pct: committed > 0 ? Number(((100 * disbursed) / committed).toFixed(1)) : 0,
      });
    }
    return out;
  });

  readonly portfolioTotals = computed(() => {
    const rows = this.filteredFunding();
    const budget = rows.reduce((s, r) => s + r.budget_total, 0);
    const spent = rows.reduce((s, r) => s + r.spent, 0);
    const disbursed = rows.reduce((s, r) => s + r.disbursed, 0);
    return {
      budget,
      spent,
      disbursed,
      remaining: budget - spent,
      burnPct: budget > 0 ? Number(((100 * spent) / budget).toFixed(1)) : 0,
    };
  });

  readonly filteredDonorFinancials = computed(() => {
    const rows = this.data()?.donorFinancials ?? [];
    const proj = this.selectedProjectFilter();
    if (proj === 'ALL') return rows;
    return rows.filter((r) => r.project_code === proj);
  });

  readonly filteredTransactions = computed(() => {
    const txns = this.data()?.transactions ?? [];
    const tFilter = this.txnTypeFilter();
    const pFilter = this.selectedProjectFilter();
    return txns.filter((t) => {
      if (tFilter !== 'all' && String(t.type) !== tFilter) return false;
      if (pFilter !== 'ALL' && t.project_code !== pFilter) return false;
      return true;
    });
  });

  readonly filteredVfm = computed(() => {
    const items = this.data()?.vfmIndicators ?? [];
    const dim = this.vfmDimensionFilter();
    const pFilter = this.selectedProjectFilter();
    return items.filter((v) => {
      if (dim !== 'all' && v.dimension !== dim) return false;
      if (pFilter !== 'ALL' && v.project_code !== pFilter) return false;
      return true;
    });
  });

  readonly projectBudgetLines = computed(() => {
    const pid = Number(this.txnForm.controls.project_id.value);
    return (this.data()?.budgetLines ?? []).filter((l) => l.project_id === pid);
  });

  readonly scenarioMetrics = computed(() => {
    this.scenarioTick();
    const v = this.scenarioForm.getRawValue();
    const spend = Math.max(0, Number(v.projectedSpend) || 0);
    const cap = Math.max(1, Number(v.budgetCap) || 1);
    const units = Math.max(1, Number(v.targetUnits) || 1);
    const eqUnits = Math.max(0, Number(v.equityUnits) || 0);
    return {
      unitCost: Number((spend / units).toFixed(2)),
      adherencePct: Number(((100 * spend) / cap).toFixed(1)),
      equityPct: Number(Math.min(100, (100 * eqUnits) / units).toFixed(1)),
    };
  });

  constructor() {
    this.scenarioForm.valueChanges.subscribe(() => {
      this.scenarioTick.update((n) => n + 1);
    });
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      this.state.activeCurrency();
      void this.loadFinance();
    });
  }

  async loadFinance(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await firstValueFrom(
        this.http.get<FinancePayload>('/api/finance', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.data.set(res);
      if (res.projects.length > 0) {
        const firstId = res.projects[0].id;
        if (!res.projects.some((p) => p.id === Number(this.txnForm.controls.project_id.value))) {
          this.txnForm.patchValue({project_id: firstId});
        }
        if (!res.projects.some((p) => p.id === Number(this.budgetForm.controls.project_id.value))) {
          this.budgetForm.patchValue({project_id: firstId});
        }
      }
      if (this.selectedProjectFilter() !== 'ALL' && !res.funding.some((f) => f.code === this.selectedProjectFilter())) {
        this.selectedProjectFilter.set('ALL');
      }
    } catch {
      this.state.notify('Failed to load Finance & VfM data.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  onProjectFilterChange(event: Event): void {
    this.selectedProjectFilter.set((event.target as HTMLSelectElement).value);
  }

  onTxnFilterChange(event: Event): void {
    this.txnTypeFilter.set((event.target as HTMLSelectElement).value);
  }

  onVfmDimChange(event: Event): void {
    this.vfmDimensionFilter.set((event.target as HTMLSelectElement).value);
  }

  regionDisplayLabel(region: string): string {
    switch (region) {
      case 'EAST_AFRICA':
        return 'East Africa';
      case 'SOUTH_ASIA':
        return 'South Asia';
      case 'LATIN_AMERICA':
        return 'Latin America';
      case 'MENA':
        return 'MENA';
      default:
        return region || 'Global';
    }
  }

  barWidth(pct: number): number {
    return Math.min(100, Math.max(0, pct));
  }

  adherenceStatusLabel(burnPct: number): string {
    if (burnPct > 100) return 'Over Budget';
    if (burnPct >= 85) return 'Near Cap';
    if (burnPct >= 45) return 'On Budget Pace';
    return 'Under-Burn';
  }

  adherenceStatusClass(burnPct: number): string {
    if (burnPct > 100) return 'text-red-700 font-semibold';
    if (burnPct >= 85) return 'text-amber-700 font-semibold';
    if (burnPct >= 45) return 'text-emerald-700 font-semibold';
    return 'text-slate-600';
  }

  vfmFormulaLabel(dim: string): string {
    switch (dim) {
      case 'economy':
      case 'efficiency':
      case 'cost_effectiveness':
        return 'Spent (FX) ÷ Approved Actuals';
      case 'equity':
        return 'Marginalized Reach ÷ Total Reach × 100';
      case 'effectiveness':
        return 'Actual Spend ÷ Effective Budget';
      default:
        return 'Spent ÷ Outcome Units';
    }
  }

  txnTypeLabel(type: number): string {
    switch (type) {
      case 1:
        return '1 · Incoming';
      case 2:
        return '2 · Commitment';
      case 3:
        return '3 · Disbursement';
      case 4:
        return '4 · Expenditure';
      default:
        return `Type ${type}`;
    }
  }

  async submitBudgetRevision(): Promise<void> {
    this.submittingBudget.set(true);
    this.ruleError.set(null);
    try {
      const v = this.budgetForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/finance/budgets',
          {
            project_id: Number(v.project_id),
            period_start: v.period_start,
            period_end: v.period_end,
            currency: v.currency,
            value: Number(v.value),
          },
          {headers: this.state.headers()},
        ),
      );
      this.state.notify('Recorded Revised Budget (Type 2).');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Budget revision rejected.');
    } finally {
      this.submittingBudget.set(false);
    }
  }

  async submitTransaction(): Promise<void> {
    this.submittingTxn.set(true);
    this.ruleError.set(null);
    try {
      const v = this.txnForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/finance/transactions',
          {
            project_id: Number(v.project_id),
            type: Number(v.type),
            txn_date: v.txn_date,
            currency: v.currency,
            value: Number(v.value),
            budget_line_id: v.budget_line_id ? Number(v.budget_line_id) : null,
            description: v.description,
          },
          {headers: this.state.headers()},
        ),
      );
      this.state.notify('Recorded IATI transaction and recalculated 5Es VfM.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to post transaction.');
    } finally {
      this.submittingTxn.set(false);
    }
  }

  private handleError(err: unknown, fallback: string): void {
    const httpErr = err as HttpErrorResponse;
    const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? fallback;
    this.ruleError.set(msg);
    this.state.notify(msg, 'error');
  }
}
