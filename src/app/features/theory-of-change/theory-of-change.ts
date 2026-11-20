import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {DecimalPipe} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';

export type TocStage = 'input' | 'activity' | 'output' | 'outcome' | 'impact';
export type TocSphere = 'control' | 'influence' | 'interest';
export type TocEvidenceStrength = 'strong' | 'moderate' | 'emerging' | 'untested';

export interface TocNodeView {
  id: number;
  project_id: number;
  stage: TocStage;
  sphere: TocSphere;
  code: string;
  title: string;
  narrative: string;
  linked_result_id: number | null;
  linked_result_code: string | null;
  linked_result_title: string | null;
  indicator_count: number;
  attainment_pct: number | null;
  risk_count: number;
}

export interface TocEdgeView {
  id: number;
  project_id: number;
  from_node_id: number;
  to_node_id: number;
  mechanism: string;
  evidence_strength: TocEvidenceStrength;
  assumption_id: number | null;
  assumption_statement: string | null;
  assumption_holds: boolean | null;
}

export interface TocProjectBundle {
  project: {
    id: number;
    code: string;
    iati_identifier: string;
    title: string;
    region: string;
    planned_start: string;
    planned_end: string;
  };
  nodes: TocNodeView[];
  edges: TocEdgeView[];
  results: {id: number; code: string; type: number; title: string}[];
  assumptions: {
    id: number;
    result_id: number;
    statement: string;
    holds: boolean | null;
    verified_at: string | null;
  }[];
  risks: {
    id: number;
    description: string;
    likelihood: number;
    impact: number;
    status: string;
    linked_result_id: number | null;
  }[];
}

interface ConnectorLine {
  id: number;
  path: string;
  broken: boolean;
  highlighted: boolean;
  dimmed: boolean;
  evidenceStrength: TocEvidenceStrength;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-theory-of-change',
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule],
  template: `
    <div class="space-y-6">
      @if (!embedded()) {
        <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
              Theory of Change &amp; Causal Pathways
            </h1>
            <p class="mt-1 text-sm text-slate-600">
              Interactive 5-stage causal logic mapping (Inputs to Impact), spheres of control/influence/interest, assumption health, and evidence strength
            </p>
          </div>
        </div>
      }

      @if (ruleError()) {
        <div
          role="alert"
          class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3"
        >
          <span><span class="font-semibold">Pathway Guardrail:</span> {{ ruleError() }}</span>
          <button
            type="button"
            (click)="ruleError.set(null)"
            class="text-red-700 hover:text-red-900 font-medium"
          >
            Dismiss
          </button>
        </div>
      }

      <!-- Controls & Project Selector -->
      <div class="rounded-xl border border-slate-200 bg-white p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex flex-wrap items-center gap-3">
          <label for="toc-project-select" class="text-xs font-medium text-slate-600">
            Active Project Pathway
          </label>
          <select
            id="toc-project-select"
            [value]="selectedProjectId()"
            (change)="onProjectChange($event)"
            class="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 max-w-md"
          >
            @for (b of bundles(); track b.project.id) {
              <option [value]="b.project.id">
                {{ b.project.code }} — {{ b.project.title }}
              </option>
            }
          </select>
          @if (selectedNodeId() !== null) {
            <button
              type="button"
              (click)="selectedNodeId.set(null)"
              class="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100"
            >
              <mat-icon class="!text-sm !w-3.5 !h-3.5">filter_alt_off</mat-icon>
              Clear Causal Trace
            </button>
          }
        </div>

        @if (canEdit() && activeBundle()) {
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              (click)="openNodeModal()"
              class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              <mat-icon class="!text-base !w-4 !h-4">add_box</mat-icon>
              Add ToC Node
            </button>
            <button
              type="button"
              (click)="openEdgeModal()"
              class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800"
            >
              <mat-icon class="!text-base !w-4 !h-4">timeline</mat-icon>
              Add Causal Link
            </button>
          </div>
        }
      </div>

      @if (loading()) {
        <div class="h-80 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
      } @else if (!activeBundle()) {
        <div class="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No Theory of Change pathways found for the active role and region filter.
        </div>
      } @else {
        @let bundle = activeBundle()!;

        <!-- Summary KPI Strip -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="rounded-xl border border-slate-200 bg-white p-4">
            <div class="text-xs text-slate-500">Pathway Nodes</div>
            <div class="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {{ bundle.nodes.length }}
            </div>
            <div class="mt-1 text-[11px] text-slate-500">Across 5 causal stages</div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-4">
            <div class="text-xs text-slate-500">Causal Mechanisms</div>
            <div class="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
              {{ bundle.edges.length }}
            </div>
            <div class="mt-1 text-[11px] text-slate-500">Acyclic verified linkages</div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-4">
            <div class="text-xs text-slate-500">Strong Evidence Links</div>
            <div class="mt-1 text-2xl font-semibold font-mono tabular-nums text-teal-700">
              {{ strongEvidenceCount() }}
            </div>
            <div class="mt-1 text-[11px] text-slate-500">RCT / Quasi-experimental backed</div>
          </div>

          <div
            class="rounded-xl border p-4"
            [class]="brokenAssumptionEdges().length > 0 ? 'border-red-300 bg-red-50/70' : 'border-slate-200 bg-white'"
          >
            <div class="text-xs" [class]="brokenAssumptionEdges().length > 0 ? 'text-red-700 font-medium' : 'text-slate-500'">
              Broken Assumption Alerts
            </div>
            <div
              class="mt-1 text-2xl font-semibold font-mono tabular-nums"
              [class]="brokenAssumptionEdges().length > 0 ? 'text-red-700' : 'text-emerald-700'"
            >
              {{ brokenAssumptionEdges().length }}
            </div>
            <div class="mt-1 text-[11px]" [class]="brokenAssumptionEdges().length > 0 ? 'text-red-700' : 'text-slate-500'">
              {{ brokenAssumptionEdges().length > 0 ? 'Causal hypothesis at risk' : 'All linked assumptions hold' }}
            </div>
          </div>
        </div>

        @if (brokenAssumptionEdges().length > 0) {
          <div
            role="status"
            class="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 space-y-1"
          >
            <div class="font-semibold flex items-center gap-1.5">
              <mat-icon class="!text-base !w-4 !h-4 text-red-700">warning</mat-icon>
              Broken Causal Assumption Warning ({{ brokenAssumptionEdges().length }})
            </div>
            <p class="text-red-800">
              One or more causal links depend on a broken assumption. Red dashed pathways indicate where delivery outputs may not translate into downstream outcomes.
            </p>
          </div>
        }

        <!-- 5-Stage Causal Pathway Canvas -->
        <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div class="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              <div class="text-xs font-mono text-slate-500">
                {{ bundle.project.iati_identifier }} · {{ bundle.project.planned_start }}..{{ bundle.project.planned_end }}
              </div>
              <h2 class="text-base font-semibold text-slate-900">
                5-Stage Causal Pathway Canvas
              </h2>
            </div>
            <div class="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
              <span class="inline-flex items-center gap-1.5">
                <span class="w-3 h-0.5 bg-teal-700 inline-block"></span>
                Active / Verified Path
              </span>
              <span class="inline-flex items-center gap-1.5">
                <span class="w-3 h-0.5 border-t-2 border-dashed border-red-600 inline-block"></span>
                Broken Assumption
              </span>
              <span class="text-slate-400">Click any card to trace upstream &amp; downstream links</span>
            </div>
          </div>

          <div class="overflow-x-auto pb-2">
            <div #canvasRef class="relative min-w-[960px]">
              <!-- SVG Curved Causal Arrows Overlay -->
              <svg
                class="pointer-events-none absolute inset-0 w-full h-full z-10"
                [attr.viewBox]="'0 0 ' + canvasSize().width + ' ' + canvasSize().height"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <marker id="toc-arrow-default" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#94a3b8" />
                  </marker>
                  <marker id="toc-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#0f766e" />
                  </marker>
                  <marker id="toc-arrow-broken" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#dc2626" />
                  </marker>
                </defs>
                @for (line of connectorLines(); track line.id) {
                  <path
                    [attr.d]="line.path"
                    fill="none"
                    [attr.stroke]="line.broken ? '#dc2626' : (line.highlighted ? '#0f766e' : '#94a3b8')"
                    [attr.stroke-width]="line.highlighted ? 2.5 : (line.broken ? 2 : 1.5)"
                    [attr.stroke-dasharray]="line.broken ? '5 4' : null"
                    [attr.opacity]="line.dimmed ? 0.2 : 0.9"
                    [attr.marker-end]="line.broken ? 'url(#toc-arrow-broken)' : (line.highlighted ? 'url(#toc-arrow-active)' : 'url(#toc-arrow-default)')"
                  />
                }
              </svg>

              <!-- 5 Columns -->
              <div class="relative z-20 grid grid-cols-5 gap-6">
                @for (col of stageColumns; track col.key) {
                  <div class="flex flex-col gap-3">
                    <div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                      <div class="flex items-center justify-between gap-1">
                        <span class="text-xs font-semibold text-slate-900">{{ col.label }}</span>
                        <span class="text-[10px] font-mono text-slate-500">{{ nodesForStage(col.key).length }}</span>
                      </div>
                      <div class="text-[10px] text-slate-500 mt-0.5">{{ col.sphereHint }}</div>
                    </div>

                    <div class="space-y-4">
                      @for (node of nodesForStage(col.key); track node.id) {
                        <button
                          type="button"
                          [attr.data-toc-node-id]="node.id"
                          (click)="selectNode(node.id)"
                          class="w-full text-left rounded-xl border p-3.5 transition-all bg-white shadow-2xs hover:border-teal-600 focus-visible:outline-2 focus-visible:outline-teal-700"
                          [class]="nodeCardClass(node.id)"
                        >
                          <div class="flex items-center justify-between gap-2">
                            <span class="text-[11px] font-mono font-semibold text-teal-800">{{ node.code }}</span>
                            <span
                              class="rounded px-1.5 py-0.5 text-[10px] font-medium"
                              [class]="sphereBadgeClass(node.sphere)"
                            >
                              {{ sphereLabel(node.sphere) }}
                            </span>
                          </div>

                          <div class="mt-1.5 text-xs font-semibold text-slate-900 leading-snug">
                            {{ node.title }}
                          </div>

                          <p class="mt-1 text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                            {{ node.narrative }}
                          </p>

                          @if (node.linked_result_code || node.risk_count > 0) {
                            <div class="mt-2.5 pt-2 border-t border-slate-100 space-y-1.5">
                              @if (node.linked_result_code) {
                                <div class="flex items-center justify-between text-[10px] font-mono text-slate-600">
                                  <span>{{ node.linked_result_code }} ({{ node.indicator_count }} ind)</span>
                                  @if (node.attainment_pct !== null) {
                                    <span class="font-semibold text-teal-700">{{ node.attainment_pct | number: '1.0-1' }}%</span>
                                  }
                                </div>
                                @if (node.attainment_pct !== null) {
                                  <div class="h-1.5 w-full rounded-sm bg-slate-100 overflow-hidden">
                                    <div
                                      class="h-full bg-teal-600"
                                      [style.width.%]="node.attainment_pct > 100 ? 100 : node.attainment_pct"
                                    ></div>
                                  </div>
                                }
                              }
                              @if (node.risk_count > 0) {
                                <div class="text-[10px] font-mono text-amber-700 flex items-center gap-1">
                                  <mat-icon class="!text-xs !w-3 !h-3">shield</mat-icon>
                                  {{ node.risk_count }} linked risk(s)
                                </div>
                              }
                            </div>
                          }
                        </button>
                      }
                      @if (nodesForStage(col.key).length === 0) {
                        <div class="rounded-xl border border-dashed border-slate-200 p-4 text-center text-[11px] text-slate-400">
                          No {{ col.label.toLowerCase() }} nodes
                        </div>
                      }
                    </div>
                  </div>
                }
              </div>
            </div>
          </div>
        </section>

        <!-- Inspector & Causal Mechanisms Panel -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <!-- Selected Node Details -->
          <section class="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            @if (selectedNode(); as sn) {
              <div class="flex items-start justify-between gap-3">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="text-xs font-mono font-semibold text-teal-800">{{ sn.code }}</span>
                    <span class="rounded px-1.5 py-0.5 text-[10px] font-medium" [class]="sphereBadgeClass(sn.sphere)">
                      Sphere of {{ sphereLabel(sn.sphere) }}
                    </span>
                  </div>
                  <h3 class="mt-1 text-base font-semibold text-slate-900">{{ sn.title }}</h3>
                </div>
                @if (canEdit()) {
                  <button
                    type="button"
                    (click)="deleteNode(sn.id)"
                    class="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-red-700 hover:bg-red-50 shrink-0"
                  >
                    <mat-icon class="!text-sm !w-3.5 !h-3.5">delete</mat-icon>
                    Delete
                  </button>
                }
              </div>

              <p class="text-xs text-slate-600 leading-relaxed">{{ sn.narrative }}</p>

              <div class="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
                <div class="flex items-center justify-between">
                  <span class="text-slate-500">Trace Summary</span>
                  <span class="font-mono text-slate-900">
                    {{ upstreamNodeIds().size }} upstream · {{ downstreamNodeIds().size }} downstream
                  </span>
                </div>
                <div class="flex items-center justify-between gap-2">
                  <span class="text-slate-500">Logframe Link</span>
                  <span class="font-mono text-slate-900 text-right">
                    {{ sn.linked_result_code ? sn.linked_result_code + ' (' + sn.indicator_count + ' ind)' : 'Unlinked stage node' }}
                  </span>
                </div>
                @if (sn.attainment_pct !== null) {
                  <div class="flex items-center justify-between">
                    <span class="text-slate-500">Live Indicator Attainment</span>
                    <span class="font-mono font-semibold text-teal-700">{{ sn.attainment_pct | number: '1.0-1' }}%</span>
                  </div>
                }
              </div>
            } @else {
              <div class="space-y-2">
                <h3 class="text-base font-semibold text-slate-900">Causal Pathway Inspector</h3>
                <p class="text-xs text-slate-600 leading-relaxed">
                  Select any node in the 5-stage canvas above to inspect its linked Logframe result, live indicator attainment, and trace upstream/downstream causal pathways.
                </p>
                <div class="pt-2 border-t border-slate-100 text-xs text-slate-600 space-y-1">
                  <div><span class="font-semibold text-slate-900">Sphere of Control:</span> Inputs, activities, and direct outputs managed by delivery teams.</div>
                  <div><span class="font-semibold text-slate-900">Sphere of Influence:</span> Behavioral and institutional outcomes shaped with partners.</div>
                  <div><span class="font-semibold text-slate-900">Sphere of Interest:</span> Long-term population impact verified via evaluations.</div>
                </div>
              </div>
            }
          </section>

          <!-- Causal Mechanisms & Assumption Verification -->
          <section class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div class="flex items-center justify-between gap-2">
              <div>
                <h3 class="text-base font-semibold text-slate-900">
                  {{ selectedNode() ? 'Connected Causal Mechanisms & Assumptions' : 'All Project Causal Mechanisms & Assumptions' }}
                </h3>
                <p class="text-xs text-slate-500">
                  Evidence backing each causal link and live assumption verification gates
                </p>
              </div>
              <span class="text-xs font-mono text-slate-500">{{ visibleEdges().length }} link(s)</span>
            </div>

            <div class="space-y-3">
              @for (edge of visibleEdges(); track edge.id) {
                <div
                  class="rounded-lg border p-3.5 text-xs space-y-2"
                  [class]="edge.assumption_holds === false ? 'border-red-300 bg-red-50/50' : 'border-slate-200 bg-slate-50/50'"
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="font-mono font-semibold text-slate-900 flex items-center gap-1.5">
                      <span>{{ nodeCode(edge.from_node_id) }}</span>
                      <mat-icon class="!text-sm !w-3.5 !h-3.5 text-teal-700">arrow_forward</mat-icon>
                      <span>{{ nodeCode(edge.to_node_id) }}</span>
                    </div>
                    <div class="flex items-center gap-2">
                      <span
                        class="rounded px-2 py-0.5 text-[10px] font-mono font-medium"
                        [class]="evidenceBadgeClass(edge.evidence_strength)"
                      >
                        {{ edge.evidence_strength }} evidence
                      </span>
                      @if (canEdit()) {
                        <button
                          type="button"
                          (click)="deleteEdge(edge.id)"
                          class="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:text-red-700 hover:border-red-300"
                        >
                          Remove
                        </button>
                      }
                    </div>
                  </div>

                  <p class="text-slate-700">{{ edge.mechanism }}</p>

                  @if (edge.assumption_id && edge.assumption_statement) {
                    <div class="rounded border border-slate-200 bg-white px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div class="flex items-center gap-2">
                        <span
                          class="font-semibold"
                          [class]="edge.assumption_holds === false ? 'text-red-700' : (edge.assumption_holds ? 'text-emerald-700' : 'text-amber-700')"
                        >
                          {{ edge.assumption_holds === false ? 'Broken' : (edge.assumption_holds ? 'Holds' : 'Unverified') }}
                        </span>
                        <span class="text-slate-700">{{ edge.assumption_statement }}</span>
                      </div>
                      @if (canEdit()) {
                        <button
                          type="button"
                          (click)="toggleAssumption(edge.assumption_id, !edge.assumption_holds)"
                          class="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Mark {{ edge.assumption_holds ? 'Broken' : 'Holds' }}
                        </button>
                      }
                    </div>
                  }
                </div>
              }
              @if (visibleEdges().length === 0) {
                <div class="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  No causal links connected to this selection yet.
                </div>
              }
            </div>
          </section>
        </div>
      }

      <!-- Add ToC Node Modal -->
      @if (nodeModalOpen()) {
        <div class="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div class="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 class="text-base font-semibold text-slate-900">Add Theory of Change Node</h3>
            <form [formGroup]="nodeForm" (ngSubmit)="submitNode()" class="mt-4 space-y-3 text-xs">
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label for="toc-stage" class="block text-slate-600 mb-1">Causal Stage</label>
                  <select
                    id="toc-stage"
                    formControlName="stage"
                    (change)="syncSphereToStage()"
                    class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                  >
                    <option value="input">Input</option>
                    <option value="activity">Activity</option>
                    <option value="output">Output</option>
                    <option value="outcome">Outcome</option>
                    <option value="impact">Impact</option>
                  </select>
                </div>
                <div>
                  <label for="toc-sphere" class="block text-slate-600 mb-1">Sphere</label>
                  <select
                    id="toc-sphere"
                    formControlName="sphere"
                    class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                  >
                    <option value="control">Sphere of Control</option>
                    <option value="influence">Sphere of Influence</option>
                    <option value="interest">Sphere of Interest</option>
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-3 gap-3">
                <div>
                  <label for="toc-code" class="block text-slate-600 mb-1">Code</label>
                  <input
                    id="toc-code"
                    type="text"
                    formControlName="code"
                    placeholder="OUTC-1.2"
                    class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900"
                  />
                </div>
                <div class="col-span-2">
                  <label for="toc-title" class="block text-slate-600 mb-1">Node Statement</label>
                  <input
                    id="toc-title"
                    type="text"
                    formControlName="title"
                    placeholder="Concise pathway milestone"
                    class="w-full h-9 rounded-lg border border-slate-300 px-3 text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label for="toc-narrative" class="block text-slate-600 mb-1">Mechanism &amp; Context Narrative</label>
                <textarea
                  id="toc-narrative"
                  rows="2"
                  formControlName="narrative"
                  placeholder="Describe inputs, behavioral shift, or evidence context"
                  class="w-full rounded-lg border border-slate-300 p-2.5 text-slate-900"
                ></textarea>
              </div>

              <div>
                <label for="toc-result" class="block text-slate-600 mb-1">Linked Logframe Result (Optional)</label>
                <select
                  id="toc-result"
                  formControlName="linked_result_id"
                  class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                >
                  <option value="">None (Stage-only node)</option>
                  @for (r of activeBundle()?.results ?? []; track r.id) {
                    <option [value]="r.id">{{ r.code }} — {{ r.title }}</option>
                  }
                </select>
              </div>

              <div class="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  (click)="nodeModalOpen.set(false)"
                  class="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  [disabled]="submitting()"
                  class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
                >
                  Create Node
                </button>
              </div>
            </form>
          </div>
        </div>
      }

      <!-- Add Causal Link Modal -->
      @if (edgeModalOpen()) {
        <div class="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div class="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 class="text-base font-semibold text-slate-900">Add Causal Link (toc_no_cycle)</h3>
            <form [formGroup]="edgeForm" (ngSubmit)="submitEdge()" class="mt-4 space-y-3 text-xs">
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label for="edge-from" class="block text-slate-600 mb-1">From Node (Cause)</label>
                  <select
                    id="edge-from"
                    formControlName="from_node_id"
                    class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                  >
                    @for (n of activeBundle()?.nodes ?? []; track n.id) {
                      <option [value]="n.id">{{ n.code }} — {{ n.title }}</option>
                    }
                  </select>
                </div>
                <div>
                  <label for="edge-to" class="block text-slate-600 mb-1">To Node (Effect)</label>
                  <select
                    id="edge-to"
                    formControlName="to_node_id"
                    class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                  >
                    @for (n of activeBundle()?.nodes ?? []; track n.id) {
                      <option [value]="n.id">{{ n.code }} — {{ n.title }}</option>
                    }
                  </select>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label for="edge-ev" class="block text-slate-600 mb-1">Evidence Strength</label>
                  <select
                    id="edge-ev"
                    formControlName="evidence_strength"
                    class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                  >
                    <option value="strong">strong</option>
                    <option value="moderate">moderate</option>
                    <option value="emerging">emerging</option>
                    <option value="untested">untested</option>
                  </select>
                </div>
                <div>
                  <label for="edge-assump" class="block text-slate-600 mb-1">Critical Assumption</label>
                  <select
                    id="edge-assump"
                    formControlName="assumption_id"
                    class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900"
                  >
                    <option value="">None</option>
                    @for (a of activeBundle()?.assumptions ?? []; track a.id) {
                      <option [value]="a.id">{{ a.statement }}</option>
                    }
                  </select>
                </div>
              </div>

              <div>
                <label for="edge-mech" class="block text-slate-600 mb-1">Causal Mechanism Rationale</label>
                <textarea
                  id="edge-mech"
                  rows="2"
                  formControlName="mechanism"
                  placeholder="Why does the upstream node drive the downstream change?"
                  class="w-full rounded-lg border border-slate-300 p-2.5 text-slate-900"
                ></textarea>
              </div>

              <div class="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  (click)="edgeModalOpen.set(false)"
                  class="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  [disabled]="submitting()"
                  class="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
                >
                  Link Pathway
                </button>
              </div>
            </form>
          </div>
        </div>
      }
    </div>
  `,
})
export class TheoryOfChangeComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  readonly state = inject(WorkspaceState);

  readonly embedded = input<boolean>(false);
  readonly canvasRef = viewChild<ElementRef<HTMLElement>>('canvasRef');

  readonly loading = signal<boolean>(true);
  readonly canEdit = signal<boolean>(false);
  readonly bundles = signal<TocProjectBundle[]>([]);
  readonly selectedProjectId = signal<number>(1);
  readonly selectedNodeId = signal<number | null>(null);
  readonly ruleError = signal<string | null>(null);
  readonly submitting = signal<boolean>(false);
  readonly nodeModalOpen = signal<boolean>(false);
  readonly edgeModalOpen = signal<boolean>(false);

  readonly canvasSize = signal<{width: number; height: number}>({width: 960, height: 360});
  readonly connectorLines = signal<ConnectorLine[]>([]);

  readonly stageColumns: {key: TocStage; label: string; sphereHint: string}[] = [
    {key: 'input', label: 'Inputs', sphereHint: 'Resources · Control'},
    {key: 'activity', label: 'Activities', sphereHint: 'Delivery · Control'},
    {key: 'output', label: 'Outputs', sphereHint: 'Milestones · Control'},
    {key: 'outcome', label: 'Outcomes', sphereHint: 'Behavior · Influence'},
    {key: 'impact', label: 'Impact', sphereHint: 'Long-term · Interest'},
  ];

  readonly activeBundle = computed<TocProjectBundle | null>(() => {
    const list = this.bundles();
    return list.find((b) => b.project.id === this.selectedProjectId()) ?? list[0] ?? null;
  });

  readonly selectedNode = computed<TocNodeView | null>(() => {
    const id = this.selectedNodeId();
    if (id === null) return null;
    return this.activeBundle()?.nodes.find((n) => n.id === id) ?? null;
  });

  readonly strongEvidenceCount = computed<number>(() => {
    const edges = this.activeBundle()?.edges ?? [];
    return edges.filter((e) => e.evidence_strength === 'strong').length;
  });

  readonly brokenAssumptionEdges = computed<TocEdgeView[]>(() => {
    const edges = this.activeBundle()?.edges ?? [];
    return edges.filter((e) => e.assumption_holds === false);
  });

  readonly upstreamNodeIds = computed<Set<number>>(() => {
    const startId = this.selectedNodeId();
    const edges = this.activeBundle()?.edges ?? [];
    const visited = new Set<number>();
    if (startId === null) return visited;

    const queue: number[] = [startId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const e of edges) {
        if (e.to_node_id === curr && !visited.has(e.from_node_id) && e.from_node_id !== startId) {
          visited.add(e.from_node_id);
          queue.push(e.from_node_id);
        }
      }
    }
    return visited;
  });

  readonly downstreamNodeIds = computed<Set<number>>(() => {
    const startId = this.selectedNodeId();
    const edges = this.activeBundle()?.edges ?? [];
    const visited = new Set<number>();
    if (startId === null) return visited;

    const queue: number[] = [startId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const e of edges) {
        if (e.from_node_id === curr && !visited.has(e.to_node_id) && e.to_node_id !== startId) {
          visited.add(e.to_node_id);
          queue.push(e.to_node_id);
        }
      }
    }
    return visited;
  });

  readonly activeThreadNodeIds = computed<Set<number>>(() => {
    const startId = this.selectedNodeId();
    const thread = new Set<number>();
    if (startId === null) return thread;
    thread.add(startId);
    for (const id of this.upstreamNodeIds()) thread.add(id);
    for (const id of this.downstreamNodeIds()) thread.add(id);
    return thread;
  });

  readonly visibleEdges = computed<TocEdgeView[]>(() => {
    const edges = this.activeBundle()?.edges ?? [];
    const sel = this.selectedNodeId();
    if (sel === null) return edges;
    const thread = this.activeThreadNodeIds();
    return edges.filter((e) => thread.has(e.from_node_id) && thread.has(e.to_node_id));
  });

  readonly nodeForm = new FormGroup({
    stage: new FormControl<TocStage>('output', {nonNullable: true}),
    sphere: new FormControl<TocSphere>('control', {nonNullable: true}),
    code: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    title: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    narrative: new FormControl<string>('', {nonNullable: true}),
    linked_result_id: new FormControl<string>('', {nonNullable: true}),
  });

  readonly edgeForm = new FormGroup({
    from_node_id: new FormControl<number>(0, {nonNullable: true}),
    to_node_id: new FormControl<number>(0, {nonNullable: true}),
    evidence_strength: new FormControl<TocEvidenceStrength>('moderate', {nonNullable: true}),
    assumption_id: new FormControl<string>('', {nonNullable: true}),
    mechanism: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
  });

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      void this.loadAll();
    });

    effect(() => {
      this.activeBundle();
      this.selectedNodeId();
      this.canvasRef();
      this.scheduleConnectorLayout();
    });

    if (typeof window !== 'undefined') {
      const onResize = () => this.recomputeConnectorPaths();
      window.addEventListener('resize', onResize);
      this.destroyRef.onDestroy(() => {
        window.removeEventListener('resize', onResize);
      });
    }
  }

  async loadAll(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await firstValueFrom(
        this.http.get<{canEdit: boolean; projects: TocProjectBundle[]}>('/api/theory-of-change', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.canEdit.set(res.canEdit);
      this.bundles.set(res.projects);
      if (res.projects.length > 0) {
        const exists = res.projects.some((b) => b.project.id === this.selectedProjectId());
        if (!exists) {
          this.selectedProjectId.set(res.projects[0].project.id);
          this.selectedNodeId.set(null);
        } else if (this.selectedNodeId() !== null) {
          const activeNodes = res.projects.find((b) => b.project.id === this.selectedProjectId())?.nodes ?? [];
          if (!activeNodes.some((n) => n.id === this.selectedNodeId())) {
            this.selectedNodeId.set(null);
          }
        }
      }
    } catch {
      this.state.notify('Failed to load Theory of Change pathways.', 'error');
    } finally {
      this.loading.set(false);
      this.scheduleConnectorLayout();
    }
  }

  onProjectChange(event: Event): void {
    const id = Number((event.target as HTMLSelectElement).value);
    this.selectedProjectId.set(id);
    this.selectedNodeId.set(null);
  }

  selectNode(nodeId: number): void {
    this.selectedNodeId.update((curr) => (curr === nodeId ? null : nodeId));
  }

  nodesForStage(stage: TocStage): TocNodeView[] {
    return (this.activeBundle()?.nodes ?? []).filter((n) => n.stage === stage);
  }

  nodeCode(nodeId: number): string {
    return this.activeBundle()?.nodes.find((n) => n.id === nodeId)?.code ?? `#${nodeId}`;
  }

  nodeCardClass(nodeId: number): string {
    const sel = this.selectedNodeId();
    if (sel === null) return 'border-slate-200';
    if (sel === nodeId) return 'border-teal-700 ring-2 ring-teal-700/20 bg-teal-50/40';
    if (this.activeThreadNodeIds().has(nodeId)) return 'border-teal-500';
    return 'border-slate-200 opacity-40';
  }

  sphereLabel(sphere: TocSphere): string {
    switch (sphere) {
      case 'control':
        return 'Control';
      case 'influence':
        return 'Influence';
      case 'interest':
        return 'Interest';
    }
  }

  sphereBadgeClass(sphere: TocSphere): string {
    switch (sphere) {
      case 'control':
        return 'bg-slate-100 text-slate-700';
      case 'influence':
        return 'bg-teal-50 text-teal-800 border border-teal-200';
      case 'interest':
        return 'bg-amber-50 text-amber-800 border border-amber-200';
    }
  }

  evidenceBadgeClass(strength: TocEvidenceStrength): string {
    switch (strength) {
      case 'strong':
        return 'bg-emerald-50 text-emerald-800 border border-emerald-200';
      case 'moderate':
        return 'bg-teal-50 text-teal-800 border border-teal-200';
      case 'emerging':
        return 'bg-amber-50 text-amber-800 border border-amber-200';
      default:
        return 'bg-slate-100 text-slate-700';
    }
  }

  openNodeModal(): void {
    this.ruleError.set(null);
    this.nodeForm.setValue({
      stage: 'output',
      sphere: 'control',
      code: '',
      title: '',
      narrative: '',
      linked_result_id: '',
    });
    this.nodeModalOpen.set(true);
  }

  syncSphereToStage(): void {
    const stage = this.nodeForm.controls.stage.value;
    const sphere: TocSphere = stage === 'outcome' ? 'influence' : stage === 'impact' ? 'interest' : 'control';
    this.nodeForm.patchValue({sphere});
  }

  async submitNode(): Promise<void> {
    const bundle = this.activeBundle();
    if (!bundle || this.nodeForm.invalid) return;
    this.submitting.set(true);
    this.ruleError.set(null);
    try {
      const v = this.nodeForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/theory-of-change/nodes',
          {
            project_id: bundle.project.id,
            stage: v.stage,
            sphere: v.sphere,
            code: v.code,
            title: v.title,
            narrative: v.narrative || v.title,
            linked_result_id: v.linked_result_id ? Number(v.linked_result_id) : null,
          },
          {headers: this.state.headers()},
        ),
      );
      this.nodeModalOpen.set(false);
      this.state.notify(`Added ToC node ${v.code.toUpperCase()}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to create Theory of Change node.');
    } finally {
      this.submitting.set(false);
    }
  }

  openEdgeModal(): void {
    const nodes = this.activeBundle()?.nodes ?? [];
    if (nodes.length < 2) {
      this.ruleError.set('Add at least two ToC nodes before creating a causal link.');
      return;
    }
    this.ruleError.set(null);
    const defaultFrom = this.selectedNodeId() ?? nodes[0].id;
    const defaultTo = nodes.find((n) => n.id !== defaultFrom)?.id ?? nodes[1].id;
    this.edgeForm.setValue({
      from_node_id: defaultFrom,
      to_node_id: defaultTo,
      evidence_strength: 'moderate',
      assumption_id: '',
      mechanism: '',
    });
    this.edgeModalOpen.set(true);
  }

  async submitEdge(): Promise<void> {
    const bundle = this.activeBundle();
    if (!bundle || this.edgeForm.invalid) return;
    this.submitting.set(true);
    this.ruleError.set(null);
    try {
      const v = this.edgeForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/theory-of-change/edges',
          {
            project_id: bundle.project.id,
            from_node_id: Number(v.from_node_id),
            to_node_id: Number(v.to_node_id),
            evidence_strength: v.evidence_strength,
            assumption_id: v.assumption_id ? Number(v.assumption_id) : null,
            mechanism: v.mechanism,
          },
          {headers: this.state.headers()},
        ),
      );
      this.edgeModalOpen.set(false);
      this.state.notify('Added causal link to Theory of Change pathway.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Causal link constraint rejected update.');
    } finally {
      this.submitting.set(false);
    }
  }

  async toggleAssumption(assumptionId: number, holds: boolean): Promise<void> {
    this.ruleError.set(null);
    try {
      await firstValueFrom(
        this.http.patch(`/api/assumptions/${assumptionId}`, {holds}, {headers: this.state.headers()}),
      );
      this.state.notify(`Marked assumption as ${holds ? 'Holds' : 'Broken'}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to update assumption status.');
    }
  }

  async deleteEdge(edgeId: number): Promise<void> {
    this.ruleError.set(null);
    try {
      await firstValueFrom(
        this.http.delete(`/api/theory-of-change/edges/${edgeId}`, {headers: this.state.headers()}),
      );
      this.state.notify('Removed causal link.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to remove causal link.');
    }
  }

  async deleteNode(nodeId: number): Promise<void> {
    this.ruleError.set(null);
    try {
      await firstValueFrom(
        this.http.delete(`/api/theory-of-change/nodes/${nodeId}`, {headers: this.state.headers()}),
      );
      this.selectedNodeId.set(null);
      this.state.notify('Removed ToC node and attached links.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to remove ToC node.');
    }
  }

  private scheduleConnectorLayout(): void {
    if (typeof window === 'undefined') return;
    requestAnimationFrame(() => this.recomputeConnectorPaths());
  }

  private recomputeConnectorPaths(): void {
    if (typeof window === 'undefined') return;
    const container = this.canvasRef()?.nativeElement;
    const bundle = this.activeBundle();
    if (!container || !bundle) {
      this.connectorLines.set([]);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    if (containerRect.width === 0 || containerRect.height === 0) {
      return;
    }

    this.canvasSize.set({
      width: Math.round(containerRect.width),
      height: Math.round(containerRect.height),
    });

    const nodeRects = new Map<number, DOMRect>();
    const elements = container.querySelectorAll<HTMLElement>('[data-toc-node-id]');
    for (const el of Array.from(elements)) {
      const id = Number(el.getAttribute('data-toc-node-id'));
      if (!Number.isNaN(id)) {
        nodeRects.set(id, el.getBoundingClientRect());
      }
    }

    const sel = this.selectedNodeId();
    const thread = this.activeThreadNodeIds();
    const lines: ConnectorLine[] = [];

    for (const edge of bundle.edges) {
      const fromRect = nodeRects.get(edge.from_node_id);
      const toRect = nodeRects.get(edge.to_node_id);
      if (!fromRect || !toRect) continue;

      const x1 = fromRect.right - containerRect.left;
      const y1 = fromRect.top + fromRect.height / 2 - containerRect.top;
      const x2 = toRect.left - containerRect.left;
      const y2 = toRect.top + toRect.height / 2 - containerRect.top;
      const dx = Math.max(24, Math.abs(x2 - x1) * 0.5);
      const cx1 = x1 + dx;
      const cx2 = x2 - dx;

      const inThread = sel !== null && thread.has(edge.from_node_id) && thread.has(edge.to_node_id);
      lines.push({
        id: edge.id,
        path: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${cx1.toFixed(1)} ${y1.toFixed(1)}, ${cx2.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        broken: edge.assumption_holds === false,
        highlighted: inThread,
        dimmed: sel !== null && !inThread,
        evidenceStrength: edge.evidence_strength,
      });
    }

    this.connectorLines.set(lines);
  }

  private handleError(err: unknown, fallback: string): void {
    const httpErr = err as HttpErrorResponse;
    const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? fallback;
    this.ruleError.set(msg);
    this.state.notify(msg, 'error');
  }
}
