import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, computed, effect, inject, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';
import {TheoryOfChangeComponent} from '../theory-of-change/theory-of-change';

interface LogframeBundle {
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
      definition: string;
      measure: number;
      unit: string | null;
      numerator_def: string | null;
      denominator_def: string | null;
      frequency: string;
      sdg_indicator: string | null;
      dimensions: {category_id: number; name: string; required: boolean}[];
      aggregation: {method: string; formula: string | null; rollup_from: string; rollup_to: string} | null;
      validationRules: {id: number; min_value: number | null; max_value: number | null; allow_negative: boolean}[];
      periods: {id: number; start_date: string; end_date: string; label: string}[];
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
  sectors: {code: string; name: string; pct: number}[];
  markers: {marker: number; name: string; significance: number}[];
}

interface IndicatorTemplateItem {
  id: number;
  project_type: string;
  code: string;
  title: string;
  measure: number;
  unit: string | null;
  frequency: string;
  sdg_target: string | null;
  required_dimensions: string[];
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-results',
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule, TheoryOfChangeComponent],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
            Results Frameworks &amp; Indicator Matrix
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Hierarchical Impact/Outcome/Output chains, result assumptions, standard indicator templates, GiST reporting periods, and direct matrix entry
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
          <span><span class="font-semibold">Validation Guardrail:</span> {{ ruleError() }}</span>
          <button type="button" (click)="ruleError.set(null)" class="text-red-700 hover:text-red-900 font-medium">Dismiss</button>
        </div>
      }

      @if (loading()) {
        <div class="h-72 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
      } @else {
        @switch (activeTab()) {
          @case ('toc') {
            <app-theory-of-change [embedded]="true" />
          }
          @case ('chain') {
            <div class="space-y-6">
              @for (bundle of logframes(); track bundle.project.id) {
                <article class="rounded-xl border border-slate-200 bg-white">
                  <div class="p-5 border-b border-slate-200 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div>
                      <div class="text-xs font-mono text-slate-500">
                        {{ bundle.project.iati_identifier }} · {{ bundle.project.planned_start }}..{{ bundle.project.planned_end }}
                      </div>
                      <h2 class="mt-1 text-base font-semibold text-slate-900">{{ bundle.project.title }}</h2>
                    </div>
                    @if (canEdit()) {
                      <div class="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          (click)="openResultModal(bundle)"
                          class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                        >
                          <mat-icon class="!text-base !w-4 !h-4">account_tree</mat-icon>
                          Add Result Node
                        </button>
                        <button
                          type="button"
                          (click)="openInstantiateModal(bundle)"
                          class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800"
                        >
                          <mat-icon class="!text-base !w-4 !h-4">add</mat-icon>
                          Instantiate Indicator
                        </button>
                      </div>
                    }
                  </div>

                  <div class="divide-y divide-slate-200">
                    @for (res of bundle.results; track res.id) {
                      <div class="p-5" [class.pl-10]="res.type === 2" [class.pl-14]="res.type === 1">
                        <div class="flex flex-wrap items-baseline justify-between gap-2">
                          <div class="flex items-baseline gap-2">
                            <span class="text-xs font-mono font-semibold text-teal-800">
                              {{ resultTypeLabel(res.type) }} · {{ res.code }}
                            </span>
                            <span class="text-sm font-semibold text-slate-900">{{ res.title }}</span>
                          </div>
                          <span class="text-xs font-mono text-slate-500">{{ res.indicators.length }} indicator(s)</span>
                        </div>

                        @if (res.assumptions.length > 0) {
                          <div class="mt-2.5 space-y-1.5">
                            @for (a of res.assumptions; track a.id) {
                              <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs">
                                <div class="flex items-center gap-2">
                                  <span class="font-semibold" [class]="a.holds ? 'text-emerald-700' : 'text-red-700'">
                                    {{ a.holds ? 'Holds' : 'Broken' }}
                                  </span>
                                  <span class="text-slate-700">{{ a.statement }}</span>
                                  @if (a.verified_at) {
                                    <span class="text-[11px] font-mono text-slate-400">Verified {{ a.verified_at }}</span>
                                  }
                                </div>
                                @if (canEdit()) {
                                  <button
                                    type="button"
                                    (click)="toggleAssumption(a.id, !a.holds)"
                                    class="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    Mark {{ a.holds ? 'Broken' : 'Holds' }}
                                  </button>
                                }
                              </div>
                            }
                          </div>
                        }

                        @if (res.indicators.length > 0) {
                          <div class="mt-3 space-y-2.5">
                            @for (ind of res.indicators; track ind.id) {
                              <div class="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <span class="font-mono text-slate-500">{{ ind.code }} · {{ ind.frequency }}</span>
                                    <div class="font-medium text-slate-900 mt-0.5">{{ ind.title }}</div>
                                  </div>
                                  <span class="font-mono text-slate-600">
                                    {{ ind.datapoints.length }} datapoint(s) · {{ ind.periods.length }} period(s)
                                  </span>
                                </div>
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

          @case ('registry') {
            <div class="space-y-6">
              <!-- Indicator Definitions & Validation Rules -->
              <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div>
                  <h2 class="text-base font-semibold text-slate-900">Scoped Indicator Registry &amp; Validation Rules</h2>
                  <p class="text-xs text-slate-500 mt-0.5">
                    Definitions, aggregation formulas, required dimensions, and min/max validation bounds enforced on entry
                  </p>
                </div>

                <div class="overflow-x-auto rounded-lg border border-slate-200">
                  <table class="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                        <th class="py-2 px-3">Project &amp; Code</th>
                        <th class="py-2 px-3">Title &amp; Numerator / Denominator</th>
                        <th class="py-2 px-3">Aggregation</th>
                        <th class="py-2 px-3">Required Dimensions</th>
                        <th class="py-2 px-3">Bounds (indicator_validation_rule)</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-200">
                      @for (row of allIndicators(); track row.ind.id) {
                        <tr>
                          <td class="py-2.5 px-3 align-top font-mono">
                            <div class="font-semibold text-slate-900">{{ row.ind.code }}</div>
                            <div class="text-[11px] text-slate-500">{{ row.projectCode }} · {{ row.ind.frequency }}</div>
                          </td>
                          <td class="py-2.5 px-3 align-top">
                            <div class="font-medium text-slate-900">{{ row.ind.title }}</div>
                            @if (row.ind.numerator_def) {
                              <div class="text-[11px] text-slate-500 mt-0.5">
                                Num: {{ row.ind.numerator_def }}
                                @if (row.ind.denominator_def) {
                                  · Den: {{ row.ind.denominator_def }}
                                }
                              </div>
                            }
                          </td>
                          <td class="py-2.5 px-3 align-top font-mono text-slate-700">
                            {{ row.ind.aggregation ? row.ind.aggregation.method + ' (' + row.ind.aggregation.rollup_from + '→' + row.ind.aggregation.rollup_to + ')' : 'sum (direct)' }}
                          </td>
                          <td class="py-2.5 px-3 align-top font-mono text-slate-700">
                            @if (row.ind.dimensions.length === 0) {
                              Total only
                            } @else {
                              @for (d of row.ind.dimensions; track d.category_id; let last = $last) {
                                {{ d.name }}{{ d.required ? '*' : '' }}{{ last ? '' : ', ' }}
                              }
                            }
                          </td>
                          <td class="py-2.5 px-3 align-top font-mono text-slate-700">
                            @if (row.ind.validationRules.length === 0) {
                              Non-negative (&gt;= 0)
                            } @else {
                              @for (vr of row.ind.validationRules; track vr.id) {
                                <div>[{{ vr.min_value ?? '−∞' }} .. {{ vr.max_value ?? '+∞' }}]</div>
                              }
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </section>

              <!-- Standard Indicator Template Library -->
              <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                <h2 class="text-base font-semibold text-slate-900">Standard Indicator Templates (indicator_template)</h2>
                <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  @for (t of templates(); track t.id) {
                    <div class="rounded-lg border border-slate-200 p-4 space-y-1.5">
                      <div class="font-mono text-teal-800 font-semibold">{{ t.code }} · {{ t.project_type }} · {{ t.frequency }}</div>
                      <div class="font-medium text-slate-900">{{ t.title }}</div>
                      <div class="text-slate-500">
                        Unit: {{ t.unit ?? 'Narrative' }} · Dims: {{ t.required_dimensions.join(', ') || 'None' }}
                      </div>
                    </div>
                  }
                </div>
              </section>
            </div>
          }

          @case ('matrix') {
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <!-- Period Matrix Table -->
              <section class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 class="text-base font-semibold text-slate-900">Reporting Period &amp; Datapoint Matrix</h2>
                    <p class="text-xs text-slate-500">Inspect period windows, baseline, target, and actual entries</p>
                  </div>
                  <select
                    aria-label="Select indicator for period matrix"
                    [value]="selectedMatrixIndicatorId()"
                    (change)="onMatrixIndicatorChange($event)"
                    class="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 max-w-xs"
                  >
                    @for (row of allIndicators(); track row.ind.id) {
                      <option [value]="row.ind.id">{{ row.projectCode }} · {{ row.ind.code }} — {{ row.ind.title }}</option>
                    }
                  </select>
                </div>

                @if (selectedMatrixRow(); as mr) {
                  <div class="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 flex flex-wrap justify-between gap-2">
                    <span>Activity Window: <span class="font-mono text-slate-900">{{ mr.plannedStart }}..{{ mr.plannedEnd }}</span></span>
                    <span>Measure: <span class="font-mono text-slate-900">{{ mr.ind.measure === 2 ? 'Percentage' : 'Unit' }} ({{ mr.ind.unit }})</span></span>
                  </div>

                  <div class="overflow-x-auto rounded-lg border border-slate-200">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th class="py-2 px-3">Period</th>
                          <th class="py-2 px-3">Kind</th>
                          <th class="py-2 px-3">Disaggregation</th>
                          <th class="py-2 px-3 text-right">Value</th>
                          <th class="py-2 px-3">DQA</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200">
                        @for (dp of mr.ind.datapoints; track dp.id) {
                          <tr>
                            <td class="py-2 px-3 text-slate-700">{{ dp.period_label }}</td>
                            <td class="py-2 px-3 font-mono text-slate-800">{{ dp.kind }}</td>
                            <td class="py-2 px-3 text-slate-600">{{ dp.disagg_label }}</td>
                            <td class="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {{ dp.value_num !== null ? (dp.value_num | number) : dp.value_text }}
                            </td>
                            <td class="py-2 px-3 font-mono text-slate-700">{{ dp.dqa_status }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              </section>

              <!-- Period Creation + Direct Matrix Entry Forms -->
              <div class="lg:col-span-5 space-y-6">
                <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 class="text-sm font-semibold text-slate-900">1. Add Non-Overlapping Period (GiST)</h3>
                  <form [formGroup]="periodForm" (ngSubmit)="createPeriod()" class="space-y-3 text-xs">
                    <div>
                      <label for="per-label" class="block text-slate-600 mb-1">Period Label</label>
                      <input id="per-label" type="text" formControlName="label" placeholder="e.g. Q3 2026" class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900" />
                    </div>
                    <div class="grid grid-cols-2 gap-3">
                      <div>
                        <label for="per-start" class="block text-slate-600 mb-1">Start Date</label>
                        <input id="per-start" type="date" formControlName="start_date" class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900" />
                      </div>
                      <div>
                        <label for="per-end" class="block text-slate-600 mb-1">End Date</label>
                        <input id="per-end" type="date" formControlName="end_date" class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900" />
                      </div>
                    </div>
                    <button
                      type="submit"
                      [disabled]="!canEdit() || submittingPeriod()"
                      class="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <mat-icon class="!text-base !w-4 !h-4">date_range</mat-icon>
                      Create Period
                    </button>
                  </form>
                </section>

                <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 class="text-sm font-semibold text-slate-900">2. Submit Matrix Datapoint (Bounds &amp; Disagg Guard)</h3>
                  <form [formGroup]="matrixForm" (ngSubmit)="submitMatrixDatapoint()" class="space-y-3 text-xs">
                    <div class="grid grid-cols-2 gap-3">
                      <div>
                        <label for="mx-period" class="block text-slate-600 mb-1">Period</label>
                        <select id="mx-period" formControlName="period_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                          @for (p of selectedMatrixPeriods(); track p.id) {
                            <option [value]="p.id">{{ p.label }} ({{ p.start_date }})</option>
                          }
                        </select>
                      </div>
                      <div>
                        <label for="mx-kind" class="block text-slate-600 mb-1">Kind</label>
                        <select id="mx-kind" formControlName="kind" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                          <option value="actual">actual</option>
                          <option value="target">target</option>
                          <option value="baseline">baseline</option>
                        </select>
                      </div>
                    </div>

                    <div class="grid grid-cols-2 gap-3">
                      <div>
                        <label for="mx-disagg" class="block text-slate-600 mb-1">Disaggregation Slice</label>
                        <select id="mx-disagg" formControlName="disagg_set_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                          @for (ds of disaggSets(); track ds.id) {
                            <option [value]="ds.id">{{ ds.labels.join(' · ') }}</option>
                          }
                        </select>
                      </div>
                      <div>
                        <label for="mx-val" class="block text-slate-600 mb-1">Numeric Value</label>
                        <input id="mx-val" type="number" step="0.01" formControlName="value_num" class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900" />
                      </div>
                    </div>

                    <div>
                      <label for="mx-loc" class="block text-slate-600 mb-1">Location</label>
                      <select id="mx-loc" formControlName="location_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                        @for (loc of locations(); track loc.id) {
                          <option [value]="loc.id">{{ loc.name }} ({{ loc.country }})</option>
                        }
                      </select>
                    </div>

                    <div>
                      <label for="mx-comment" class="block text-slate-600 mb-1">Verification Note</label>
                      <input id="mx-comment" type="text" formControlName="comment" class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900" />
                    </div>

                    <button
                      type="submit"
                      [disabled]="!canSubmitMatrix() || submittingMatrix()"
                      class="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
                    >
                      <mat-icon class="!text-base !w-4 !h-4">send</mat-icon>
                      Submit for DQA Review
                    </button>
                  </form>
                </section>
              </div>
            </div>
          }
        }
      }

      <!-- Add Result Node Modal -->
      @if (resultModalOpen()) {
        <div class="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div class="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 class="text-base font-semibold text-slate-900">Add Logframe Result Node (result_no_cycle)</h3>
            <form [formGroup]="resultForm" (ngSubmit)="submitResultNode()" class="mt-4 space-y-3 text-xs">
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label for="res-type" class="block text-slate-600 mb-1">Result Level</label>
                  <select id="res-type" formControlName="type" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                    <option value="3">3 · Impact</option>
                    <option value="2">2 · Outcome</option>
                    <option value="1">1 · Output</option>
                  </select>
                </div>
                <div>
                  <label for="res-code" class="block text-slate-600 mb-1">Code</label>
                  <input id="res-code" type="text" formControlName="code" placeholder="OUT-1.3" class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900" />
                </div>
              </div>
              <div>
                <label for="res-parent" class="block text-slate-600 mb-1">Parent Result Node</label>
                <select id="res-parent" formControlName="parent_result_id" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                  <option value="">Root (Top-level Impact)</option>
                  @for (r of selectedBundleResults(); track r.id) {
                    <option [value]="r.id">{{ r.code }} — {{ r.title }}</option>
                  }
                </select>
              </div>
              <div>
                <label for="res-title" class="block text-slate-600 mb-1">Result Statement</label>
                <input id="res-title" type="text" formControlName="title" class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900" />
              </div>
              <div class="flex justify-end gap-2 pt-2">
                <button type="button" (click)="resultModalOpen.set(false)" class="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  Cancel
                </button>
                <button type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800">
                  Create Result
                </button>
              </div>
            </form>
          </div>
        </div>
      }

      <!-- Instantiate Indicator Modal -->
      @if (instantiateModalOpen()) {
        <div class="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div class="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 class="text-base font-semibold text-slate-900">Instantiate Indicator from Standard Template</h3>
            <form [formGroup]="instantiateForm" (ngSubmit)="submitInstantiate()" class="mt-4 space-y-4 text-xs">
              <div>
                <label for="inst-res" class="block text-slate-700 mb-1">Target Logframe Result</label>
                <select id="inst-res" formControlName="resultId" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-slate-900">
                  @for (r of selectedBundleResults(); track r.id) {
                    <option [value]="r.id">{{ r.code }} — {{ r.title }}</option>
                  }
                </select>
              </div>
              <div>
                <label for="inst-tpl" class="block text-slate-700 mb-1">Standardized Indicator Template</label>
                <select id="inst-tpl" formControlName="templateId" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-slate-900">
                  @for (t of templates(); track t.id) {
                    <option [value]="t.id">{{ t.code }} — {{ t.title }} ({{ t.project_type }})</option>
                  }
                </select>
              </div>
              <div class="flex justify-end gap-2 pt-2">
                <button type="button" (click)="instantiateModalOpen.set(false)" class="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  Cancel
                </button>
                <button type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800">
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
export class ResultsComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);

  readonly activeTab = signal<'toc' | 'chain' | 'registry' | 'matrix'>('toc');
  readonly loading = signal<boolean>(true);
  readonly logframes = signal<LogframeBundle[]>([]);
  readonly templates = signal<IndicatorTemplateItem[]>([]);
  readonly disaggSets = signal<{id: number; canonical_key: string; labels: string[]}[]>([]);
  readonly locations = signal<{id: number; name: string; country: string}[]>([]);
  readonly canEdit = signal<boolean>(false);
  readonly canSubmitMatrix = signal<boolean>(false);
  readonly ruleError = signal<string | null>(null);

  readonly selectedMatrixIndicatorId = signal<number>(101);
  readonly selectedProjectId = signal<number>(1);
  readonly selectedBundleResults = signal<LogframeBundle['results']>([]);
  readonly resultModalOpen = signal<boolean>(false);
  readonly instantiateModalOpen = signal<boolean>(false);
  readonly submittingPeriod = signal<boolean>(false);
  readonly submittingMatrix = signal<boolean>(false);

  readonly allIndicators = computed(() => {
    const out: {
      projectCode: string;
      plannedStart: string;
      plannedEnd: string;
      ind: LogframeBundle['results'][number]['indicators'][number];
    }[] = [];
    for (const lf of this.logframes()) {
      for (const r of lf.results) {
        for (const ind of r.indicators) {
          out.push({
            projectCode: lf.project.code,
            plannedStart: lf.project.planned_start,
            plannedEnd: lf.project.planned_end,
            ind,
          });
        }
      }
    }
    return out;
  });

  readonly selectedMatrixRow = computed(() => {
    const list = this.allIndicators();
    return list.find((r) => r.ind.id === this.selectedMatrixIndicatorId()) ?? list[0] ?? null;
  });

  readonly selectedMatrixPeriods = computed(() => this.selectedMatrixRow()?.ind.periods ?? []);

  readonly resultForm = new FormGroup({
    type: new FormControl<number>(1, {nonNullable: true}),
    code: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    parent_result_id: new FormControl<string>('', {nonNullable: true}),
    title: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
  });

  readonly instantiateForm = new FormGroup({
    resultId: new FormControl<number>(0, {nonNullable: true}),
    templateId: new FormControl<number>(1, {nonNullable: true}),
  });

  readonly periodForm = new FormGroup({
    label: new FormControl<string>('Q3 2026', {nonNullable: true, validators: [Validators.required]}),
    start_date: new FormControl<string>('2026-07-01', {nonNullable: true, validators: [Validators.required]}),
    end_date: new FormControl<string>('2026-09-30', {nonNullable: true, validators: [Validators.required]}),
  });

  readonly matrixForm = new FormGroup({
    period_id: new FormControl<number>(1, {nonNullable: true}),
    kind: new FormControl<'baseline' | 'target' | 'actual'>('actual', {nonNullable: true}),
    disagg_set_id: new FormControl<number>(1, {nonNullable: true}),
    location_id: new FormControl<number>(1, {nonNullable: true}),
    value_num: new FormControl<number>(100, {nonNullable: true}),
    comment: new FormControl<string>('Verified quarterly tally', {nonNullable: true}),
  });

  readonly tabs: {key: 'toc' | 'chain' | 'registry' | 'matrix'; label: string}[] = [
    {key: 'toc', label: 'Theory of Change'},
    {key: 'chain', label: 'Hierarchical Results Chain'},
    {key: 'registry', label: 'Indicator Registry & Templates'},
    {key: 'matrix', label: 'Period Matrix & Entry'},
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
      const res = await firstValueFrom(
        this.http.get<{
          logframes: LogframeBundle[];
          templates: IndicatorTemplateItem[];
          disaggSets: {id: number; canonical_key: string; labels: string[]}[];
          locations: {id: number; name: string; country: string}[];
          canEdit: boolean;
          canSubmitMatrix: boolean;
        }>('/api/logframes', {headers: this.state.headers(), params: this.state.queryParams()}),
      );
      this.logframes.set(res.logframes);
      this.templates.set(res.templates);
      this.disaggSets.set(res.disaggSets);
      this.locations.set(res.locations);
      this.canEdit.set(res.canEdit);
      this.canSubmitMatrix.set(res.canSubmitMatrix);

      const firstInd = this.allIndicators()[0]?.ind;
      if (firstInd) {
        const currentExists = this.allIndicators().some((r) => r.ind.id === this.selectedMatrixIndicatorId());
        if (!currentExists) this.selectedMatrixIndicatorId.set(firstInd.id);
        const periods = this.selectedMatrixPeriods();
        if (periods.length > 0 && !periods.some((p) => p.id === this.matrixForm.controls.period_id.value)) {
          this.matrixForm.patchValue({period_id: periods[0].id});
        }
      }
      if (res.locations.length > 0 && !res.locations.some((l) => l.id === this.matrixForm.controls.location_id.value)) {
        this.matrixForm.patchValue({location_id: res.locations[0].id});
      }
    } catch {
      this.state.notify('Failed to load results frameworks.', 'error');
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

  openResultModal(bundle: LogframeBundle): void {
    this.selectedProjectId.set(bundle.project.id);
    this.selectedBundleResults.set(bundle.results);
    this.resultForm.setValue({
      type: 1,
      code: '',
      parent_result_id: bundle.results[0] ? String(bundle.results[0].id) : '',
      title: '',
    });
    this.resultModalOpen.set(true);
  }

  async submitResultNode(): Promise<void> {
    if (this.resultForm.invalid) return;
    this.ruleError.set(null);
    try {
      const v = this.resultForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/results',
          {
            project_id: this.selectedProjectId(),
            parent_result_id: v.parent_result_id ? Number(v.parent_result_id) : null,
            code: v.code,
            type: Number(v.type),
            title: v.title,
          },
          {headers: this.state.headers()},
        ),
      );
      this.resultModalOpen.set(false);
      this.state.notify(`Added result node ${v.code.toUpperCase()}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to add result node.');
    }
  }

  async toggleAssumption(id: number, holds: boolean): Promise<void> {
    try {
      await firstValueFrom(
        this.http.patch(`/api/assumptions/${id}`, {holds}, {headers: this.state.headers()}),
      );
      this.state.notify(`Marked assumption as ${holds ? 'Holds' : 'Broken'}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to update assumption.');
    }
  }

  openInstantiateModal(bundle: LogframeBundle): void {
    this.selectedBundleResults.set(bundle.results);
    this.instantiateForm.setValue({
      resultId: bundle.results[0]?.id ?? 0,
      templateId: this.templates()[0]?.id ?? 1,
    });
    this.instantiateModalOpen.set(true);
  }

  async submitInstantiate(): Promise<void> {
    try {
      const {resultId, templateId} = this.instantiateForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/indicators/instantiate',
          {resultId: Number(resultId), templateId: Number(templateId)},
          {headers: this.state.headers()},
        ),
      );
      this.instantiateModalOpen.set(false);
      this.state.notify('Instantiated indicator from template.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to instantiate indicator.');
    }
  }

  onMatrixIndicatorChange(event: Event): void {
    const id = Number((event.target as HTMLSelectElement).value);
    this.selectedMatrixIndicatorId.set(id);
    const periods = this.selectedMatrixPeriods();
    if (periods.length > 0) {
      this.matrixForm.patchValue({period_id: periods[0].id});
    }
  }

  async createPeriod(): Promise<void> {
    const row = this.selectedMatrixRow();
    if (!row || this.periodForm.invalid) return;
    this.submittingPeriod.set(true);
    this.ruleError.set(null);
    try {
      const v = this.periodForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/periods',
          {indicator_id: row.ind.id, ...v},
          {headers: this.state.headers()},
        ),
      );
      this.state.notify(`Created reporting period '${v.label}'.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Reporting period guardrail rejected interval.');
    } finally {
      this.submittingPeriod.set(false);
    }
  }

  async submitMatrixDatapoint(): Promise<void> {
    const row = this.selectedMatrixRow();
    if (!row) return;
    this.submittingMatrix.set(true);
    this.ruleError.set(null);
    try {
      const v = this.matrixForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/datapoints/matrix',
          {
            indicator_id: row.ind.id,
            period_id: Number(v.period_id),
            kind: v.kind,
            disagg_set_id: Number(v.disagg_set_id),
            location_id: Number(v.location_id),
            value_num: Number(v.value_num),
            value_text: null,
            comment: v.comment,
          },
          {headers: this.state.headers()},
        ),
      );
      this.state.notify('Datapoint recorded and queued for DQA verification.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Datapoint validation guardrail rejected submission.');
    } finally {
      this.submittingMatrix.set(false);
    }
  }

  private handleError(err: unknown, fallback: string): void {
    const httpErr = err as HttpErrorResponse;
    const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? fallback;
    this.ruleError.set(msg);
    this.state.notify(msg, 'error');
  }
}
