import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {DecimalPipe} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom, map} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';

export type RiskStatus = 'open' | 'mitigating' | 'closed' | 'accepted' | 'materialized';
export type RiskSeverityBand = 'Low' | 'Medium' | 'High' | 'Critical';

export interface MatrixRiskItem {
  id: number;
  project_id: number;
  seq: number;
  category: string;
  description: string;
  likelihood: number;
  impact: number;
  residual_likelihood?: number;
  residual_impact?: number;
  mitigation: string;
  owner: string;
  status: RiskStatus;
  linked_result_id: number | null;
  linked_result_code: string | null;
}

export interface RiskActivityBundle {
  project: {
    id: number;
    code: string;
    title: string;
  };
  risks: MatrixRiskItem[];
  results: {id: number; code: string; title: string}[];
}

export interface EnrichedMatrixRisk extends MatrixRiskItem {
  project_code: string;
  inherent_score: number;
  inherent_band: RiskSeverityBand;
  effective_residual_likelihood: number;
  effective_residual_impact: number;
  residual_score: number;
  residual_band: RiskSeverityBand;
  reduction_pct: number;
}

export function classifyRiskBand(score: number): RiskSeverityBand {
  if (score >= 15) return 'Critical';
  if (score >= 10) return 'High';
  if (score >= 5) return 'Medium';
  return 'Low';
}

export function computeRiskReductionPct(inherent: number, residual: number): number {
  if (inherent <= 0) return 0;
  return Number((((inherent - residual) / inherent) * 100).toFixed(1));
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-risk-mitigation-matrix',
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule],
  template: `
    <div class="space-y-6">
      <!-- Header & Controls -->
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 class="text-base font-semibold text-slate-900">
            Risk &amp; Mitigation Matrix
          </h2>
          <p class="text-xs text-slate-600 mt-0.5">
            Calculates inherent vs. post-mitigation residual risk scores (Likelihood × Impact) across activity and portfolio scopes
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <!-- Scope Toggle -->
          <div class="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              (click)="scopeMode.set('selected')"
              class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
              [class]="scopeMode() === 'selected' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'"
            >
              Active Project
            </button>
            <button
              type="button"
              (click)="scopeMode.set('portfolio')"
              class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
              [class]="scopeMode() === 'portfolio' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'"
            >
              All Scoped Projects
            </button>
          </div>

          <!-- Heatmap Lens Toggle -->
          <div class="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              (click)="setMatrixLens('residual')"
              class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
              [class]="matrixLens() === 'residual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'"
            >
              Residual Matrix
            </button>
            <button
              type="button"
              (click)="setMatrixLens('inherent')"
              class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
              [class]="matrixLens() === 'inherent' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'"
            >
              Inherent Matrix
            </button>
          </div>
        </div>
      </div>

      <!-- Summary KPI Strip -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="rounded-xl border border-slate-200 bg-white p-4">
          <div class="text-xs text-slate-500">Avg Inherent Score</div>
          <div class="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {{ summaryStats().avgInherent | number: '1.1-1' }}
            <span class="text-xs font-normal text-slate-500">/ 25</span>
          </div>
          <div class="mt-1 text-[11px] text-slate-500">Pre-mitigation baseline</div>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-4">
          <div class="text-xs text-slate-500">Avg Residual Score</div>
          <div class="mt-1 text-2xl font-semibold font-mono tabular-nums text-teal-700">
            {{ summaryStats().avgResidual | number: '1.1-1' }}
            <span class="text-xs font-normal text-slate-500">/ 25</span>
          </div>
          <div class="mt-1 text-[11px] text-slate-500">Post-mitigation exposure</div>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-4">
          <div class="text-xs text-slate-500">Mitigation Reduction</div>
          <div class="mt-1 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            -{{ summaryStats().avgReductionPct | number: '1.1-1' }}%
          </div>
          <div class="mt-1 text-[11px] text-slate-500">Weighted risk reduction</div>
        </div>

        <div
          class="rounded-xl border p-4"
          [class]="summaryStats().highOrCriticalResidual > 0 ? 'border-amber-300 bg-amber-50/50' : 'border-slate-200 bg-white'"
        >
          <div class="text-xs text-slate-600">High / Critical Residual</div>
          <div
            class="mt-1 text-2xl font-semibold font-mono tabular-nums"
            [class]="summaryStats().highOrCriticalResidual > 0 ? 'text-amber-800' : 'text-emerald-700'"
          >
            {{ summaryStats().highOrCriticalResidual }}
          </div>
          <div class="mt-1 text-[11px] text-slate-500">
            Score &ge; 10 across {{ scopedRisks().length }} risk(s)
          </div>
        </div>
      </div>

      <!-- 5x5 Matrix Heatmap + Residual Risk Calculator -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <!-- 5x5 Matrix Heatmap -->
        <section class="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold text-slate-900">
                5×5 {{ matrixLens() === 'residual' ? 'Residual' : 'Inherent' }} Likelihood × Impact Matrix
              </h3>
              <p class="text-xs text-slate-500 mt-0.5">
                Click any cell to filter the register below by Likelihood &amp; Impact coordinates
              </p>
            </div>
            @if (selectedCell(); as cell) {
              <button
                type="button"
                (click)="selectedCell.set(null)"
                class="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100 whitespace-nowrap shrink-0"
              >
                <mat-icon class="!text-sm !w-3.5 !h-3.5">filter_alt_off</mat-icon>
                Clear L{{ cell.likelihood }}×I{{ cell.impact }}
              </button>
            }
          </div>

          <div class="overflow-x-auto">
            <div class="min-w-[520px]">
              <div class="grid grid-cols-6 gap-1.5 text-center text-[11px]">
                <div class="flex items-end justify-end pr-2 pb-1 text-slate-500 font-medium">
                  L / I
                </div>
                @for (imp of impactLevels; track imp.val) {
                  <div class="pb-1 font-medium text-slate-700">
                    <div class="font-mono font-semibold">{{ imp.val }}</div>
                    <div class="text-[10px] text-slate-500 truncate">{{ imp.label }}</div>
                  </div>
                }

                @for (lik of likelihoodLevels; track lik.val) {
                  <div class="flex flex-col justify-center items-end pr-2 text-right">
                    <span class="font-mono font-semibold text-slate-800">L{{ lik.val }}</span>
                    <span class="text-[10px] text-slate-500 truncate max-w-[78px]">{{ lik.label }}</span>
                  </div>
                  @for (imp of impactLevels; track imp.val) {
                    @let score = lik.val * imp.val;
                    @let cellRisks = risksAtCell(lik.val, imp.val);
                    @let isSelected = selectedCell()?.likelihood === lik.val && selectedCell()?.impact === imp.val;
                    <button
                      type="button"
                      (click)="toggleCellFilter(lik.val, imp.val)"
                      [attr.aria-label]="'Likelihood ' + lik.val + ', Impact ' + imp.val + ', Score ' + score + ', ' + cellRisks.length + ' risk(s)'"
                      class="min-h-[60px] rounded-lg border p-1.5 flex flex-col justify-between text-left transition-colors"
                      [class]="cellClass(score, isSelected)"
                    >
                      <div class="flex items-center justify-between w-full">
                        <span class="font-mono text-[11px] font-semibold tabular-nums">{{ score }}</span>
                        <span class="text-[10px] font-medium">{{ bandShortLabel(score) }}</span>
                      </div>
                      @if (cellRisks.length > 0) {
                        <div class="mt-1 flex items-center justify-between w-full">
                          <span class="font-mono text-xs font-bold tabular-nums text-slate-900">
                            {{ cellRisks.length }} risk{{ cellRisks.length === 1 ? '' : 's' }}
                          </span>
                          <span class="font-mono text-[10px] text-slate-700 truncate max-w-[46px]">
                            #{{ cellRisks[0].seq }}
                          </span>
                        </div>
                      } @else {
                        <div class="text-[10px] text-slate-400 font-mono">0</div>
                      }
                    </button>
                  }
                }
              </div>
            </div>
          </div>

          <div class="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
            <span>Low (1–4): Routine monitoring</span>
            <span aria-hidden="true">·</span>
            <span>Medium (5–9): Active mitigation plan</span>
            <span aria-hidden="true">·</span>
            <span>High (10–14): Escalated review</span>
            <span aria-hidden="true">·</span>
            <span>Critical (15–25): Immediate executive intervention</span>
          </div>
        </section>

        <!-- Residual Risk Calculator & Mitigation Editor -->
        <section class="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold text-slate-900">
                {{ editingRiskId() !== null ? 'Tune Risk & Residual Score' : 'Residual Risk Score Calculator' }}
              </h3>
              <p class="text-xs text-slate-500 mt-0.5">
                Adjust inherent and post-mitigation likelihood &amp; impact inputs
              </p>
            </div>
            @if (editingRiskId() !== null) {
              <button
                type="button"
                (click)="resetCalculatorToNew()"
                class="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                New Risk
              </button>
            }
          </div>

          <!-- Live Calculated Score Preview -->
          <div class="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-center">
            <div>
              <div class="text-[11px] text-slate-500">Inherent</div>
              <div class="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {{ liveInherentScore() }}
              </div>
              <div class="text-[11px] font-medium" [class]="bandTextClass(liveInherentBand())">
                {{ liveInherentBand() }}
              </div>
            </div>

            <div class="border-x border-slate-200 px-2">
              <div class="text-[11px] text-slate-500">Residual</div>
              <div class="mt-0.5 text-lg font-semibold font-mono tabular-nums text-teal-800">
                {{ liveResidualScore() }}
              </div>
              <div class="text-[11px] font-medium" [class]="bandTextClass(liveResidualBand())">
                {{ liveResidualBand() }}
              </div>
            </div>

            <div>
              <div class="text-[11px] text-slate-500">Net Change</div>
              <div
                class="mt-0.5 text-lg font-semibold font-mono tabular-nums"
                [class]="liveReductionPct() > 0 ? 'text-emerald-700' : liveReductionPct() < 0 ? 'text-red-700' : 'text-slate-600'"
              >
                {{ liveReductionPct() > 0 ? '-' : liveReductionPct() < 0 ? '+' : '' }}{{ absValue(liveReductionPct()) | number: '1.0-1' }}%
              </div>
              <div class="text-[11px] text-slate-500">
                {{ liveReductionPct() >= 0 ? 'Reduced' : 'Elevated' }}
              </div>
            </div>
          </div>

          <form [formGroup]="assessmentForm" (ngSubmit)="saveAssessment()" class="space-y-3 text-xs">
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label for="rm-project" class="block text-slate-600 mb-1">Project Activity</label>
                <select
                  id="rm-project"
                  formControlName="project_id"
                  class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                >
                  @for (act of activities(); track act.project.id) {
                    <option [value]="act.project.id">{{ act.project.code }} — {{ act.project.title }}</option>
                  }
                </select>
              </div>
              <div>
                <label for="rm-category" class="block text-slate-600 mb-1">Risk Category</label>
                <select
                  id="rm-category"
                  formControlName="category"
                  class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                >
                  <option value="Operational">Operational</option>
                  <option value="Environmental">Environmental</option>
                  <option value="Supply Chain">Supply Chain</option>
                  <option value="Fiduciary">Fiduciary</option>
                  <option value="Governance">Governance</option>
                  <option value="Safeguarding">Safeguarding</option>
                </select>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label for="rm-result" class="block text-slate-600 mb-1">Linked Logframe Result</label>
                <select
                  id="rm-result"
                  formControlName="linked_result_id"
                  class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                >
                  <option value="">None (Project-wide)</option>
                  @for (r of formProjectResults(); track r.id) {
                    <option [value]="r.id">{{ r.code }} — {{ r.title }}</option>
                  }
                </select>
              </div>
              <div>
                <label for="rm-owner" class="block text-slate-600 mb-1">Risk Owner</label>
                <input
                  id="rm-owner"
                  type="text"
                  formControlName="owner"
                  placeholder="e.g. R. Ochieng"
                  class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900"
                />
              </div>
            </div>

            <div>
              <label for="rm-desc" class="block text-slate-600 mb-1">Risk Statement</label>
              <textarea
                id="rm-desc"
                rows="2"
                formControlName="description"
                placeholder="Describe hazard event and operational trigger"
                class="w-full rounded-lg border border-slate-300 p-2.5 text-slate-900"
              ></textarea>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label for="rm-inh-l" class="block text-slate-600 mb-1">Inherent Likelihood (1–5)</label>
                <input
                  id="rm-inh-l"
                  type="number"
                  min="1"
                  max="5"
                  formControlName="likelihood"
                  class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono tabular-nums text-slate-900"
                />
              </div>
              <div>
                <label for="rm-inh-i" class="block text-slate-600 mb-1">Inherent Impact (1–5)</label>
                <input
                  id="rm-inh-i"
                  type="number"
                  min="1"
                  max="5"
                  formControlName="impact"
                  class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono tabular-nums text-slate-900"
                />
              </div>
            </div>

            <div>
              <label for="rm-mitigation" class="block text-slate-600 mb-1">Mitigation Control Action</label>
              <input
                id="rm-mitigation"
                type="text"
                formControlName="mitigation"
                placeholder="Concrete preventive or contingency measure"
                class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900"
              />
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label for="rm-res-l" class="block text-slate-600 mb-1">Residual Likelihood (1–5)</label>
                <input
                  id="rm-res-l"
                  type="number"
                  min="1"
                  max="5"
                  formControlName="residual_likelihood"
                  class="w-full h-9 rounded-lg border border-teal-300 bg-teal-50/30 px-3 font-mono tabular-nums text-slate-900"
                />
              </div>
              <div>
                <label for="rm-res-i" class="block text-slate-600 mb-1">Residual Impact (1–5)</label>
                <input
                  id="rm-res-i"
                  type="number"
                  min="1"
                  max="5"
                  formControlName="residual_impact"
                  class="w-full h-9 rounded-lg border border-teal-300 bg-teal-50/30 px-3 font-mono tabular-nums text-slate-900"
                />
              </div>
            </div>

            <button
              type="submit"
              [disabled]="!canEdit() || saving()"
              class="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40 whitespace-nowrap"
            >
              <mat-icon class="!text-base !w-4 !h-4">{{ editingRiskId() !== null ? 'save' : 'add_alert' }}</mat-icon>
              {{ editingRiskId() !== null ? 'Update Risk & Residual Score' : 'Register Risk to Matrix' }}
            </button>
          </form>
        </section>
      </div>

      <!-- Detailed Risk & Mitigation Register Table -->
      <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 class="text-sm font-semibold text-slate-900">
              Risk &amp; Mitigation Register ({{ filteredRisks().length }})
            </h3>
            <p class="text-xs text-slate-500">
              Side-by-side inherent score, mitigation control, and calculated residual score
            </p>
          </div>
          <div class="flex items-center gap-2">
            <label for="rm-status-filter" class="text-xs text-slate-600">Status:</label>
            <select
              id="rm-status-filter"
              [value]="statusFilter()"
              (change)="onStatusFilterChange($event)"
              class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
            >
              <option value="ALL">All Statuses</option>
              <option value="open">open</option>
              <option value="mitigating">mitigating</option>
              <option value="accepted">accepted</option>
              <option value="closed">closed</option>
              <option value="materialized">materialized</option>
            </select>
          </div>
        </div>

        @if (filteredRisks().length === 0) {
          <div class="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            No risks match the current scope or matrix cell filter.
          </div>
        } @else {
          <div class="overflow-x-auto rounded-lg border border-slate-200">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                  <th class="py-2.5 px-3">Project &amp; Category</th>
                  <th class="py-2.5 px-3">Risk &amp; Mitigation Control</th>
                  <th class="py-2.5 px-3 text-right">Inherent (L×I)</th>
                  <th class="py-2.5 px-3 text-right">Residual (L×I)</th>
                  <th class="py-2.5 px-3 text-right">Reduction</th>
                  <th class="py-2.5 px-3">Status</th>
                  <th class="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200">
                @for (rk of filteredRisks(); track rk.id) {
                  <tr class="hover:bg-slate-50/80">
                    <td class="py-3 px-3 align-top">
                      <div class="font-mono font-semibold text-slate-900">
                        {{ rk.project_code }} · #{{ rk.seq }}
                      </div>
                      <div class="text-[11px] text-slate-500">
                        {{ rk.category }}
                        @if (rk.linked_result_code) {
                          · {{ rk.linked_result_code }}
                        }
                      </div>
                    </td>
                    <td class="py-3 px-3 align-top max-w-md">
                      <div class="font-medium text-slate-900">{{ rk.description }}</div>
                      <div class="text-[11px] text-slate-600 mt-0.5">
                        Mitigation: {{ rk.mitigation }} · Owner: {{ rk.owner }}
                      </div>
                    </td>
                    <td class="py-3 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                      <div class="font-semibold text-slate-900">{{ rk.inherent_score }}</div>
                      <div class="text-[10px]" [class]="bandTextClass(rk.inherent_band)">
                        L{{ rk.likelihood }}×I{{ rk.impact }} · {{ rk.inherent_band }}
                      </div>
                    </td>
                    <td class="py-3 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                      <div class="font-semibold text-teal-800">{{ rk.residual_score }}</div>
                      <div class="text-[10px]" [class]="bandTextClass(rk.residual_band)">
                        L{{ rk.effective_residual_likelihood }}×I{{ rk.effective_residual_impact }} · {{ rk.residual_band }}
                      </div>
                    </td>
                    <td class="py-3 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                      <span [class]="rk.reduction_pct > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-600'">
                        {{ rk.reduction_pct > 0 ? '-' : '' }}{{ rk.reduction_pct | number: '1.0-1' }}%
                      </span>
                    </td>
                    <td class="py-3 px-3 align-top">
                      <select
                        [attr.aria-label]="'Risk status for ' + rk.description"
                        [value]="rk.status"
                        [disabled]="!canEdit()"
                        (change)="updateRiskStatus(rk.id, $event)"
                        class="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px] font-mono text-slate-900 disabled:opacity-50"
                      >
                        <option value="open">open</option>
                        <option value="mitigating">mitigating</option>
                        <option value="accepted">accepted</option>
                        <option value="closed">closed</option>
                        <option value="materialized">materialized</option>
                      </select>
                    </td>
                    <td class="py-3 px-3 align-top text-right whitespace-nowrap">
                      <button
                        type="button"
                        (click)="loadRiskForTuning(rk)"
                        class="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <mat-icon class="!text-sm !w-3.5 !h-3.5">tune</mat-icon>
                        Adjust
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>
  `,
})
export class RiskMitigationMatrixComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);

  readonly activities = input<RiskActivityBundle[]>([]);
  readonly selectedProjectId = input<number | null>(null);
  readonly canEdit = input<boolean>(false);
  readonly errorOccurred = output<string>();

  readonly scopeMode = signal<'selected' | 'portfolio'>('portfolio');
  readonly matrixLens = signal<'residual' | 'inherent'>('residual');
  readonly statusFilter = signal<string>('ALL');
  readonly selectedCell = signal<{likelihood: number; impact: number} | null>(null);
  readonly editingRiskId = signal<number | null>(null);
  readonly saving = signal<boolean>(false);

  readonly likelihoodLevels = [
    {val: 5, label: 'Almost Certain'},
    {val: 4, label: 'Likely'},
    {val: 3, label: 'Possible'},
    {val: 2, label: 'Unlikely'},
    {val: 1, label: 'Rare'},
  ];

  readonly impactLevels = [
    {val: 1, label: 'Insignificant'},
    {val: 2, label: 'Minor'},
    {val: 3, label: 'Moderate'},
    {val: 4, label: 'Major'},
    {val: 5, label: 'Catastrophic'},
  ];

  readonly assessmentForm = new FormGroup({
    project_id: new FormControl<number>(1, {nonNullable: true}),
    category: new FormControl<string>('Operational', {nonNullable: true}),
    linked_result_id: new FormControl<string>('', {nonNullable: true}),
    owner: new FormControl<string>('', {nonNullable: true}),
    description: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    likelihood: new FormControl<number>(4, {nonNullable: true}),
    impact: new FormControl<number>(4, {nonNullable: true}),
    mitigation: new FormControl<string>('', {nonNullable: true}),
    residual_likelihood: new FormControl<number>(2, {nonNullable: true}),
    residual_impact: new FormControl<number>(3, {nonNullable: true}),
  });

  private readonly formSnapshot = toSignal(
    this.assessmentForm.valueChanges.pipe(map(() => this.assessmentForm.getRawValue())),
    {initialValue: this.assessmentForm.getRawValue()},
  );

  readonly liveInherentScore = computed(() => {
    const v = this.formSnapshot();
    const l = this.clampScore(v.likelihood);
    const i = this.clampScore(v.impact);
    return l * i;
  });

  readonly liveInherentBand = computed(() => classifyRiskBand(this.liveInherentScore()));

  readonly liveResidualScore = computed(() => {
    const v = this.formSnapshot();
    const rl = this.clampScore(v.residual_likelihood);
    const ri = this.clampScore(v.residual_impact);
    return rl * ri;
  });

  readonly liveResidualBand = computed(() => classifyRiskBand(this.liveResidualScore()));

  readonly liveReductionPct = computed(() =>
    computeRiskReductionPct(this.liveInherentScore(), this.liveResidualScore()),
  );

  readonly formProjectResults = computed(() => {
    const pid = Number(this.formSnapshot().project_id) || this.selectedProjectId() || this.activities()[0]?.project.id;
    return this.activities().find((a) => a.project.id === pid)?.results ?? [];
  });

  readonly scopedRisks = computed<EnrichedMatrixRisk[]>(() => {
    const acts = this.activities();
    const targetPid = this.selectedProjectId() ?? acts[0]?.project.id ?? null;
    const relevant =
      this.scopeMode() === 'selected' && targetPid !== null
        ? acts.filter((a) => a.project.id === targetPid)
        : acts;

    const list: EnrichedMatrixRisk[] = [];
    for (const act of relevant) {
      for (const rk of act.risks) {
        const l = this.clampScore(rk.likelihood);
        const i = this.clampScore(rk.impact);
        const rl = this.clampScore(rk.residual_likelihood ?? l);
        const ri = this.clampScore(rk.residual_impact ?? i);
        const inherentScore = l * i;
        const residualScore = rl * ri;
        list.push({
          ...rk,
          project_code: act.project.code,
          inherent_score: inherentScore,
          inherent_band: classifyRiskBand(inherentScore),
          effective_residual_likelihood: rl,
          effective_residual_impact: ri,
          residual_score: residualScore,
          residual_band: classifyRiskBand(residualScore),
          reduction_pct: computeRiskReductionPct(inherentScore, residualScore),
        });
      }
    }
    return list.sort((a, b) => b.residual_score - a.residual_score || b.inherent_score - a.inherent_score);
  });

  readonly summaryStats = computed(() => {
    const list = this.scopedRisks();
    if (list.length === 0) {
      return {avgInherent: 0, avgResidual: 0, avgReductionPct: 0, highOrCriticalResidual: 0};
    }
    const sumInherent = list.reduce((s, r) => s + r.inherent_score, 0);
    const sumResidual = list.reduce((s, r) => s + r.residual_score, 0);
    const avgInherent = Number((sumInherent / list.length).toFixed(1));
    const avgResidual = Number((sumResidual / list.length).toFixed(1));
    const avgReductionPct = computeRiskReductionPct(sumInherent, sumResidual);
    const highOrCriticalResidual = list.filter((r) => r.residual_score >= 10).length;
    return {avgInherent, avgResidual, avgReductionPct, highOrCriticalResidual};
  });

  readonly filteredRisks = computed<EnrichedMatrixRisk[]>(() => {
    const cell = this.selectedCell();
    const st = this.statusFilter();
    const lens = this.matrixLens();

    return this.scopedRisks().filter((rk) => {
      if (st !== 'ALL' && rk.status !== st) return false;
      if (cell) {
        const rowL = lens === 'residual' ? rk.effective_residual_likelihood : rk.likelihood;
        const rowI = lens === 'residual' ? rk.effective_residual_impact : rk.impact;
        if (rowL !== cell.likelihood || rowI !== cell.impact) return false;
      }
      return true;
    });
  });

  setMatrixLens(lens: 'residual' | 'inherent'): void {
    this.matrixLens.set(lens);
    this.selectedCell.set(null);
  }

  toggleCellFilter(likelihood: number, impact: number): void {
    const curr = this.selectedCell();
    if (curr && curr.likelihood === likelihood && curr.impact === impact) {
      this.selectedCell.set(null);
    } else {
      this.selectedCell.set({likelihood, impact});
    }
  }

  risksAtCell(likelihood: number, impact: number): EnrichedMatrixRisk[] {
    const lens = this.matrixLens();
    return this.scopedRisks().filter((rk) => {
      const l = lens === 'residual' ? rk.effective_residual_likelihood : rk.likelihood;
      const i = lens === 'residual' ? rk.effective_residual_impact : rk.impact;
      return l === likelihood && i === impact;
    });
  }

  cellClass(score: number, isSelected: boolean): string {
    const ring = isSelected ? 'ring-2 ring-teal-700 border-teal-700' : '';
    if (score >= 15) return `${ring || 'border-red-200'} bg-red-50/90 text-red-900 hover:bg-red-100/80`;
    if (score >= 10) return `${ring || 'border-amber-300'} bg-amber-100/70 text-amber-950 hover:bg-amber-100`;
    if (score >= 5) return `${ring || 'border-amber-200'} bg-amber-50/70 text-amber-900 hover:bg-amber-100/60`;
    return `${ring || 'border-emerald-200'} bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100/70`;
  }

  bandShortLabel(score: number): RiskSeverityBand {
    return classifyRiskBand(score);
  }

  bandTextClass(band: RiskSeverityBand): string {
    switch (band) {
      case 'Critical':
        return 'text-red-700';
      case 'High':
        return 'text-amber-700';
      case 'Medium':
        return 'text-amber-600';
      default:
        return 'text-emerald-700';
    }
  }

  absValue(n: number): number {
    return Math.abs(n);
  }

  onStatusFilterChange(event: Event): void {
    this.statusFilter.set((event.target as HTMLSelectElement).value);
  }

  loadRiskForTuning(rk: EnrichedMatrixRisk): void {
    this.editingRiskId.set(rk.id);
    this.assessmentForm.setValue({
      project_id: rk.project_id,
      category: rk.category,
      linked_result_id: rk.linked_result_id ? String(rk.linked_result_id) : '',
      owner: rk.owner,
      description: rk.description,
      likelihood: rk.likelihood,
      impact: rk.impact,
      mitigation: rk.mitigation,
      residual_likelihood: rk.effective_residual_likelihood,
      residual_impact: rk.effective_residual_impact,
    });
  }

  resetCalculatorToNew(): void {
    this.editingRiskId.set(null);
    const defaultPid = this.selectedProjectId() ?? this.activities()[0]?.project.id ?? 1;
    this.assessmentForm.setValue({
      project_id: defaultPid,
      category: 'Operational',
      linked_result_id: '',
      owner: '',
      description: '',
      likelihood: 4,
      impact: 4,
      mitigation: '',
      residual_likelihood: 2,
      residual_impact: 3,
    });
  }

  async saveAssessment(): Promise<void> {
    if (this.assessmentForm.invalid) return;
    this.saving.set(true);
    try {
      const v = this.assessmentForm.getRawValue();
      const payload = {
        category: v.category,
        linked_result_id: v.linked_result_id ? Number(v.linked_result_id) : null,
        owner: v.owner.trim() || undefined,
        description: v.description.trim(),
        likelihood: this.clampScore(v.likelihood),
        impact: this.clampScore(v.impact),
        mitigation: v.mitigation.trim() || 'Mitigation under review',
        residual_likelihood: this.clampScore(v.residual_likelihood),
        residual_impact: this.clampScore(v.residual_impact),
      };

      const editId = this.editingRiskId();
      if (editId !== null) {
        await firstValueFrom(
          this.http.patch(`/api/risks/${editId}`, payload, {headers: this.state.headers()}),
        );
        this.state.notify(
          `Updated risk residual score to ${payload.residual_likelihood * payload.residual_impact} (L${payload.residual_likelihood}×I${payload.residual_impact}).`,
        );
      } else {
        const pid = Number(v.project_id) || this.selectedProjectId() || this.activities()[0]?.project.id || 1;
        await firstValueFrom(
          this.http.post(`/api/activities/${pid}/risks`, payload, {headers: this.state.headers()}),
        );
        this.state.notify(
          `Registered risk with residual score ${payload.residual_likelihood * payload.residual_impact} (L${payload.residual_likelihood}×I${payload.residual_impact}).`,
        );
        this.resetCalculatorToNew();
      }
      this.state.bumpVersion();
    } catch (err) {
      this.handleHttpError(err, 'Unable to save risk assessment.');
    } finally {
      this.saving.set(false);
    }
  }

  async updateRiskStatus(riskId: number, event: Event): Promise<void> {
    const status = (event.target as HTMLSelectElement).value as RiskStatus;
    try {
      await firstValueFrom(
        this.http.patch(`/api/risks/${riskId}`, {status}, {headers: this.state.headers()}),
      );
      this.state.notify(`Updated risk status to ${status}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleHttpError(err, 'Unable to update risk status.');
    }
  }

  private clampScore(raw: number): number {
    const n = Number(raw);
    if (Number.isNaN(n)) return 1;
    return Math.min(5, Math.max(1, Math.round(n)));
  }

  private handleHttpError(err: unknown, fallback: string): void {
    const httpErr = err as HttpErrorResponse;
    const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? fallback;
    this.errorOccurred.emit(msg);
    this.state.notify(msg, 'error');
  }
}
