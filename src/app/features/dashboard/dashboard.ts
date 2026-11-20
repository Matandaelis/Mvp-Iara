import {HttpClient} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, computed, effect, inject, input, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {RedactionManifest, RegionKey, UserRole, WorkspaceState} from '../../core/workspace-state';

interface DashboardPayload {
  kpis: {
    projectsCount: number;
    totalBudget: number;
    totalSpent: number;
    burnRatePct: number;
    avgAttainmentPct: number;
    achievedIndicators: number;
    totalIndicators: number;
    pendingDqa: number;
  };
  projects: {
    id: number;
    code: string;
    iati_identifier: string;
    title: string;
    region: Exclude<RegionKey, 'ALL'>;
    default_currency: string;
    humanitarian: boolean;
    status: number;
  }[];
  locations: {
    id: number;
    ref: string;
    name: string;
    country: string;
    admin1: string;
    region: Exclude<RegionKey, 'ALL'>;
    lat: number;
    lon: number;
    project_count: number;
    datapoint_count: number;
    measured_sum: number;
  }[];
  funding: {
    project_id: number;
    code: string;
    title: string;
    ccy: string;
    budget_total: number;
    incoming_funds: number;
    committed: number;
    disbursed: number;
    spent: number;
    burn_rate_pct: number;
    disbursement_rate_pct: number;
  }[];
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
  indicatorVariance: {
    indicator_id: number;
    indicator_code: string;
    indicator_name: string;
    project_code: string;
    region: string;
    unit: string;
    sdg_indicator: string | null;
    period_label: string;
    baseline_value: number | null;
    target_value: number | null;
    actual_value: number | null;
    absolute_variance: number;
    pct_achieved: number;
    status: 'achieved' | 'on_track' | 'off_track' | 'no_target' | 'no_actual';
    disagg_breakdown: {label: string; kind: string; value: number; dqa_status: string}[];
  }[];
  scheduleVariance: {
    project_id: number;
    code: string;
    title: string;
    region: string;
    planned_start: string;
    planned_end: string;
    actual_start: string | null;
    actual_end: string | null;
    start_delay_days: number | null;
    end_delay_days: number | null;
    schedule_status: string;
    elapsed_pct: number;
  }[];
  beneficiaryReach: {
    totalPeopleReached: number;
    femaleReached: number;
    maleReached: number;
    youthReached: number;
    disabilityReached: number;
    regionalBars: {region: Exclude<RegionKey, 'ALL'>; reached: number; targeted: number}[];
  };
  outcomeTiers: {
    type: 1 | 2 | 3;
    label: string;
    count: number;
    avgPct: number;
    achieved: number;
  }[];
  aapSummary: {
    totalFeedback: number;
    resolvedFeedback: number;
  };
  vfmIndicators: {
    id: number;
    dimension: string;
    name: string;
    unit_cost: number;
    unit: string;
    currency: string;
    note: string;
  }[];
  redactionManifest: RedactionManifest;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-dashboard',
  imports: [DecimalPipe, MatIconModule],
  template: `
    <div class="space-y-6">
      <!-- Page Title, Stakeholder Quick Switch & Clearance Summary -->
      <div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        @if (!embedded()) {
          <div>
            <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
              Global Impact &amp; Finance Command
            </h1>
            <p class="mt-1 text-sm text-slate-600">
              Real-time IATI v2.03 project timelines, budget adherence, beneficiary reach, and outcome achievement
              · Scoped for <span class="font-medium text-slate-900">{{ state.activeUser()?.title ?? state.activeRole() }}</span>
            </p>
          </div>
        } @else {
          <div class="text-xs text-slate-600">
            Real-time IATI v2.03 impact, timelines &amp; budget adherence · Scoped for
            <span class="font-medium text-slate-900">{{ state.activeUser()?.title ?? state.activeRole() }}</span>
          </div>
        }

        <div class="flex flex-col sm:flex-row sm:items-center gap-3">
          <div class="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            @for (view of primaryStakeholderViews; track view.role) {
              <button
                type="button"
                (click)="setStakeholderView(view.role)"
                class="px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
                [class]="state.activeRole() === view.role
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'"
              >
                {{ view.label }}
              </button>
            }
          </div>

          @if (data()) {
            <div class="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
              Clearance: {{ data()!.redactionManifest.max_access_level }} · {{ data()!.redactionManifest.dqa_gate }}
            </div>
          }
        </div>
      </div>

      @if (error()) {
        <div class="rounded-xl border border-red-200 bg-red-50/70 p-6 flex items-center justify-between gap-4">
          <div class="text-sm text-red-800">{{ error() }}</div>
          <button
            type="button"
            (click)="load()"
            class="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap shrink-0"
          >
            <mat-icon class="!text-base !w-4 !h-4">refresh</mat-icon>
            Retry
          </button>
        </div>
      } @else if (loading()) {
        <!-- Skeleton Matching Exact Layout Geometry -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          @for (item of [1, 2, 3, 4]; track item) {
            <div class="h-24 rounded-xl border border-slate-200 bg-white p-5 animate-pulse">
              <div class="h-3 w-24 bg-slate-200 rounded"></div>
              <div class="mt-4 h-6 w-32 bg-slate-200 rounded"></div>
            </div>
          }
        </div>
        <div class="h-72 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
      } @else if (data()) {
        <!-- 4-Column KPI Strip (Single-Elevation) -->
        <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Portfolio summary">
          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Scoped Portfolio Budget</div>
            <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              @if (state.activeRole() === 'data_entry') {
                Restricted
              } @else {
                {{ state.activeCurrency() }} {{ data()!.kpis.totalBudget | number }}
              }
            </div>
            <div class="mt-1.5 text-xs text-slate-500 tabular-nums">
              @if (state.activeRole() === 'data_entry') {
                Hidden for field staff role
              } @else {
                Spent {{ state.activeCurrency() }} {{ data()!.kpis.totalSpent | number }} · {{ data()!.kpis.burnRatePct }}% burn
              }
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Beneficiary Reach (People)</div>
            <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {{ data()!.beneficiaryReach.totalPeopleReached | number }}
            </div>
            <div class="mt-1.5 text-xs text-slate-500 tabular-nums">
              {{ data()!.beneficiaryReach.femaleReached | number }} female · {{ data()!.beneficiaryReach.youthReached | number }} youth (15-24)
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-5">
            <div class="text-xs font-medium text-slate-500">Outcome &amp; Target Attainment</div>
            <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {{ data()!.kpis.avgAttainmentPct }}%
            </div>
            <div class="mt-1.5 text-xs text-slate-500 tabular-nums">
              {{ data()!.kpis.achievedIndicators }} of {{ data()!.kpis.totalIndicators }} indicators achieved · {{ data()!.kpis.projectsCount }} projects
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 bg-white p-5">
            @if (state.activeRole() === 'viewer') {
              <div class="text-xs font-medium text-slate-500">Community AAP Resolution</div>
              <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {{ data()!.aapSummary.resolvedFeedback }} / {{ data()!.aapSummary.totalFeedback }}
              </div>
              <div class="mt-1.5 text-xs text-slate-500">
                Feedback cases resolved · PII anonymized
              </div>
            } @else {
              <div class="text-xs font-medium text-slate-500">DQA Queue in Scope</div>
              <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {{ data()!.kpis.pendingDqa }}
              </div>
              <div class="mt-1.5 text-xs text-slate-500">
                {{ data()!.redactionManifest.pii_visibility }}
              </div>
            }
          </div>
        </section>

        <!-- Project Timelines + Outcome Achievement by Results Tier -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <!-- Project Timelines (v_schedule_variance) -->
          <div class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between gap-4 mb-4">
                <div>
                  <h2 class="text-base font-semibold text-slate-900">
                    Project Timelines &amp; Schedule Adherence (v_schedule_variance)
                  </h2>
                  <p class="text-xs text-slate-500 mt-0.5">
                    IATI activity-date planned vs. actual execution windows and elapsed schedule progress
                  </p>
                </div>
                <span class="text-xs font-mono text-slate-500 shrink-0">{{ data()!.scheduleVariance.length }} activities</span>
              </div>

              <div class="space-y-4">
                @for (sched of data()!.scheduleVariance; track sched.project_id) {
                  <div class="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 space-y-2">
                    <div class="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                      <div class="text-xs font-medium text-slate-900 truncate">
                        <span class="font-mono text-teal-800">{{ sched.code }}</span> · {{ sched.title }}
                      </div>
                      <span
                        class="text-xs font-mono shrink-0"
                        [class]="sched.schedule_status === 'delayed' || sched.schedule_status === 'delayed_start'
                          ? 'text-amber-700 font-medium'
                          : 'text-emerald-700 font-medium'"
                      >
                        {{ formatScheduleStatus(sched.schedule_status) }}
                        @if (sched.start_delay_days !== null && sched.start_delay_days > 0) {
                          (+{{ sched.start_delay_days }}d start)
                        }
                      </span>
                    </div>

                    <div class="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        class="h-full rounded-full transition-all duration-150"
                        [class]="sched.schedule_status === 'delayed_start' ? 'bg-amber-600' : 'bg-teal-700'"
                        [style.width.%]="sched.elapsed_pct"
                      ></div>
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                      <span>Planned: {{ sched.planned_start }} → {{ sched.planned_end }}</span>
                      <span>
                        Actual Start: {{ sched.actual_start ?? 'Pending' }} · {{ sched.elapsed_pct }}% elapsed
                      </span>
                    </div>
                  </div>
                }
              </div>
            </div>
          </div>

          <!-- Outcome Achievement by Results Tier + AAP Responsiveness -->
          <div class="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between">
            <div>
              <h2 class="text-base font-semibold text-slate-900">
                Outcome Achievement by Results Tier
              </h2>
              <p class="text-xs text-slate-500 mt-0.5">
                IATI result.type hierarchy rollup across Impact, Outcome, and Output indicators
              </p>

              <div class="mt-5 space-y-4">
                @for (tier of data()!.outcomeTiers; track tier.type) {
                  <div class="space-y-1.5">
                    <div class="flex items-baseline justify-between gap-3 text-xs">
                      <span class="font-medium text-slate-900">{{ tier.label }}</span>
                      <span class="font-mono tabular-nums text-slate-700">
                        {{ tier.avgPct }}% · {{ tier.achieved }}/{{ tier.count }} achieved
                      </span>
                    </div>
                    <div class="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        class="h-full bg-teal-700 rounded-full transition-all duration-150"
                        [style.width.%]="tier.avgPct > 100 ? 100 : tier.avgPct"
                      ></div>
                    </div>
                  </div>
                }
              </div>
            </div>

            <div class="mt-6 pt-4 border-t border-slate-200 space-y-2">
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold text-slate-900">Community Accountability (AAP)</span>
                <span class="font-mono tabular-nums text-teal-800 font-medium">
                  {{ data()!.aapSummary.resolvedFeedback }} / {{ data()!.aapSummary.totalFeedback }} resolved
                </span>
              </div>
              <p class="text-xs text-slate-500">
                Non-safeguarding feedback channels tracked across active NGO programs; safeguarding tickets remain isolated to Admin/DPO.
              </p>
            </div>
          </div>
        </section>

        <!-- Regional Geographic Map + Beneficiary Reach Breakdown -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <!-- Geographic Region Visualization -->
          <div class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between">
            <div class="flex items-center justify-between gap-4 mb-4">
              <div>
                <h2 class="text-base font-semibold text-slate-900">Geographic Impact Footprint</h2>
                <p class="text-xs text-slate-500 mt-0.5">
                  Click any regional hub to filter portfolio timelines, budgets, and indicator rollups
                </p>
              </div>
              @if (state.activeRegion() !== 'ALL') {
                <button
                  type="button"
                  (click)="state.setRegion('ALL')"
                  class="text-xs font-medium text-teal-700 hover:text-teal-900 underline whitespace-nowrap shrink-0"
                >
                  Reset to All Regions
                </button>
              }
            </div>

            <!-- Crisp Schematic SVG Map -->
            <div class="relative rounded-lg border border-slate-200 bg-slate-50 overflow-hidden p-3">
              <svg viewBox="0 0 800 340" class="w-full h-56" role="img" aria-label="Global NGO regional footprint map">
                <g stroke="#E2E8F0" stroke-width="1" stroke-dasharray="3 3">
                  <line x1="0" y1="85" x2="800" y2="85" />
                  <line x1="0" y1="170" x2="800" y2="170" />
                  <line x1="0" y1="255" x2="800" y2="255" />
                  <line x1="200" y1="0" x2="200" y2="340" />
                  <line x1="400" y1="0" x2="400" y2="340" />
                  <line x1="600" y1="0" x2="600" y2="340" />
                </g>

                <g fill="#E2E8F0" stroke="#CBD5E1" stroke-width="1">
                  <path d="M120,45 L210,45 L235,95 L195,140 L255,195 L235,290 L195,305 L180,220 L145,155 L110,95 Z" />
                  <path d="M365,40 L455,35 L475,85 L430,105 L475,135 L515,175 L485,280 L435,295 L410,210 L370,170 L360,115 Z" />
                  <path d="M460,85 L580,65 L695,85 L715,155 L645,205 L590,190 L555,150 L495,140 Z" />
                </g>

                @for (hub of regionalHubs(); track hub.region) {
                  <g
                    class="cursor-pointer transition-opacity"
                    (click)="toggleRegion(hub.region)"
                    [attr.opacity]="state.activeRegion() === 'ALL' || state.activeRegion() === hub.region ? 1 : 0.4"
                  >
                    <circle
                      [attr.cx]="hub.x"
                      [attr.cy]="hub.y"
                      [attr.r]="state.activeRegion() === hub.region ? 24 : 18"
                      fill="#0F766E"
                      fill-opacity="0.14"
                    />
                    <circle
                      [attr.cx]="hub.x"
                      [attr.cy]="hub.y"
                      r="7"
                      [attr.fill]="state.activeRegion() === hub.region ? '#0F766E' : '#0F172A'"
                      stroke="#FFFFFF"
                      stroke-width="2"
                    />
                    <text [attr.x]="hub.x + 12" [attr.y]="hub.y - 4" class="fill-slate-900 text-[11px] font-semibold">
                      {{ hub.label }}
                    </text>
                    <text [attr.x]="hub.x + 12" [attr.y]="hub.y + 11" class="fill-slate-600 text-[10px] font-mono">
                      {{ hub.countries }} · {{ hub.projects }} proj
                    </text>
                  </g>
                }
              </svg>
            </div>

            <!-- Location Geo Rollup Strip -->
            <div class="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-100">
              @for (loc of data()!.locations; track loc.id) {
                <button
                  type="button"
                  (click)="toggleRegion(loc.region)"
                  class="text-left rounded-lg px-3 py-2 border transition-colors"
                  [class]="state.activeRegion() === loc.region
                    ? 'border-teal-600 bg-teal-50/50'
                    : 'border-slate-200 hover:bg-slate-50'"
                >
                  <div class="text-xs font-medium text-slate-900 truncate">{{ loc.name }}</div>
                  <div class="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    {{ loc.country }} · {{ loc.measured_sum | number }} reached
                  </div>
                </button>
              }
            </div>
          </div>

          <!-- Beneficiary Reach & Disaggregated Equity -->
          <div class="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between">
            <div>
              <h2 class="text-base font-semibold text-slate-900">
                Beneficiary Reach &amp; Equity Disaggregation
              </h2>
              <p class="text-xs text-slate-500 mt-0.5">
                Aggregated across <span class="font-mono">unit='people'</span> indicators and <span class="font-mono">disagg_set</span> dimensions
              </p>

              <div class="mt-4 grid grid-cols-2 gap-3">
                <div class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div class="text-[11px] text-slate-500">Female Reached</div>
                  <div class="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {{ data()!.beneficiaryReach.femaleReached | number }}
                  </div>
                </div>
                <div class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div class="text-[11px] text-slate-500">Male Reached</div>
                  <div class="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {{ data()!.beneficiaryReach.maleReached | number }}
                  </div>
                </div>
                <div class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div class="text-[11px] text-slate-500">Youth (15-24 yrs)</div>
                  <div class="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {{ data()!.beneficiaryReach.youthReached | number }}
                  </div>
                </div>
                <div class="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div class="text-[11px] text-slate-500">Persons with Disability</div>
                  <div class="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {{ data()!.beneficiaryReach.disabilityReached | number }}
                  </div>
                </div>
              </div>

              <div class="mt-5 space-y-3">
                <div class="text-xs font-semibold text-slate-900">Regional Reached vs. Target</div>
                @for (bar of data()!.beneficiaryReach.regionalBars; track bar.region) {
                  <button
                    type="button"
                    (click)="toggleRegion(bar.region)"
                    class="w-full text-left space-y-1 hover:bg-slate-50 p-1.5 -mx-1.5 rounded-lg transition-colors"
                  >
                    <div class="flex items-baseline justify-between text-xs">
                      <span class="font-medium text-slate-800">{{ formatRegionName(bar.region) }}</span>
                      <span class="font-mono tabular-nums text-slate-600">
                        {{ bar.reached | number }} / {{ bar.targeted | number }}
                      </span>
                    </div>
                    <div class="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        class="h-full bg-teal-700 rounded-full"
                        [style.width.%]="bar.targeted > 0 ? MathMin100((bar.reached / bar.targeted) * 100) : 0"
                      ></div>
                    </div>
                  </button>
                }
              </div>
            </div>
          </div>
        </section>

        <!-- Budget Adherence & FX-Normalized Burn Rate -->
        <section class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <!-- Funding Burn Rate & 5Es VfM -->
          <div class="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between">
            <div>
              <h2 class="text-base font-semibold text-slate-900">
                FX-Normalized Funding Burn (v_funding_summary)
              </h2>
              <p class="text-xs text-slate-500 mt-0.5">
                Converted to {{ state.activeCurrency() }} via historical fx_convert()
              </p>

              @if (state.activeRole() === 'data_entry') {
                <div class="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
                  Financial budgets and donor transactions are suppressed for the <span class="font-medium text-slate-900">Field Staff (data_entry)</span> role to maintain operational separation of duties.
                </div>
              } @else if (data()!.funding.length === 0) {
                <div class="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
                  No funding summaries in the selected regional filter.
                </div>
              } @else {
                <div class="mt-4 space-y-4">
                  @for (f of data()!.funding; track f.project_id) {
                    <div class="space-y-1.5">
                      <div class="flex items-baseline justify-between gap-3">
                        <span class="text-xs font-medium text-slate-900 truncate">{{ f.code }} · {{ f.title }}</span>
                        <span class="text-xs font-mono tabular-nums text-slate-700 shrink-0">
                          {{ f.burn_rate_pct }}%
                        </span>
                      </div>
                      <div class="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          class="h-full bg-teal-700 rounded-full transition-all duration-150"
                          [style.width.%]="f.burn_rate_pct > 100 ? 100 : f.burn_rate_pct"
                        ></div>
                      </div>
                      <div class="flex justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                        <span>Spent: {{ f.ccy }} {{ f.spent | number }}</span>
                        <span>Budget: {{ f.ccy }} {{ f.budget_total | number }}</span>
                      </div>
                    </div>
                  }
                </div>
              }
            </div>

            @if (data()!.vfmIndicators.length > 0) {
              <div class="mt-6 pt-4 border-t border-slate-200">
                <div class="text-xs font-semibold text-slate-900 mb-2.5">
                  5Es Value for Money Benchmarks
                </div>
                <div class="space-y-2">
                  @for (vfm of data()!.vfmIndicators.slice(0, 3); track vfm.id) {
                    <div class="flex items-baseline justify-between gap-3 text-xs">
                      <span class="text-slate-600 truncate">
                        <span class="font-medium text-slate-900 capitalize">{{ formatDimension(vfm.dimension) }}</span>
                        · {{ vfm.name }}
                      </span>
                      <span class="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                        {{ vfm.currency }} {{ vfm.unit_cost | number:'1.0-2' }}
                      </span>
                    </div>
                  }
                </div>
              </div>
            }
          </div>

          <!-- Budget Adherence Line-Item Variance (v_donor_financial_report) -->
          <div class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6">
            <div class="flex items-center justify-between gap-4 mb-4">
              <div>
                <h2 class="text-base font-semibold text-slate-900">
                  Budget Adherence &amp; Line Variance (v_donor_financial_report)
                </h2>
                <p class="text-xs text-slate-500 mt-0.5">
                  Planned budget_line_amount vs. actual type=4 expenditures in {{ state.activeCurrency() }}
                </p>
              </div>
            </div>

            @if (data()!.donorFinancials.length === 0) {
              <div class="rounded-lg border border-slate-200 bg-slate-50 p-6 text-xs text-slate-600">
                Internal donor budget-line ledger breakdowns are withheld for the <span class="font-medium text-slate-900">{{ state.activeUser()?.title ?? state.activeRole() }}</span> stakeholder view. Switch to Project Manager, Donor, Finance, or Admin to inspect line-item budget variance.
              </div>
            } @else {
              <div class="overflow-x-auto rounded-lg border border-slate-200">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                      <th class="py-2.5 px-3">Project &amp; Budget Line</th>
                      <th class="py-2.5 px-3 text-right">Planned</th>
                      <th class="py-2.5 px-3 text-right">Actual</th>
                      <th class="py-2.5 px-3 text-right">Remaining Variance</th>
                      <th class="py-2.5 px-3 text-right">Utilization</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-200">
                    @for (df of data()!.donorFinancials; track df.project_code + df.line_ref) {
                      <tr>
                        <td class="py-2.5 px-3 text-slate-900">
                          <span class="font-mono text-teal-800">{{ df.project_code }}</span> · {{ df.line_ref }} {{ df.line_name }}
                        </td>
                        <td class="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {{ df.ccy }} {{ df.planned | number }}
                        </td>
                        <td class="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                          {{ df.ccy }} {{ df.actual | number }}
                        </td>
                        <td
                          class="py-2.5 px-3 text-right font-mono tabular-nums"
                          [class]="df.variance < 0 ? 'text-red-700 font-semibold' : 'text-emerald-700'"
                        >
                          {{ df.ccy }} {{ df.variance | number }}
                        </td>
                        <td class="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {{ df.utilization_pct }}%
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </div>
        </section>

        <!-- High-Density Indicator Variance Table (v_indicator_variance) -->
        <section class="rounded-xl border border-slate-200 bg-white">
          <div class="p-5 border-b border-slate-200 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 class="text-base font-semibold text-slate-900">
                Indicator Target vs. Actual Variance (v_indicator_variance)
              </h2>
              <p class="text-xs text-slate-500 mt-0.5">
                Click any indicator row to inspect disagg_set sex, age, and disability splits
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-3">
              <input
                type="search"
                [value]="searchQuery()"
                (input)="onSearch($event)"
                placeholder="Filter by code, indicator, or SDG..."
                class="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none w-56"
              />
              <div class="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                @for (tab of statusTabs; track tab.key) {
                  <button
                    type="button"
                    (click)="statusFilter.set(tab.key)"
                    class="px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
                    [class]="statusFilter() === tab.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'"
                  >
                    {{ tab.label }}
                  </button>
                }
              </div>
            </div>
          </div>

          @if (filteredIndicators().length === 0) {
            <div class="p-10 text-center">
              <p class="text-sm font-medium text-slate-900">No indicators match your current role &amp; filters</p>
              <p class="mt-1 text-xs text-slate-500">
                Try clearing the search query or switching regional filters.
              </p>
              <button
                type="button"
                (click)="resetFilters()"
                class="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Reset Filters
              </button>
            </div>
          } @else {
            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse">
                <thead>
                  <tr class="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500">
                    <th class="py-2.5 px-4">Indicator &amp; Project</th>
                    <th class="py-2.5 px-3">Period</th>
                    <th class="py-2.5 px-3 text-right">Baseline</th>
                    <th class="py-2.5 px-3 text-right">Target</th>
                    <th class="py-2.5 px-3 text-right">Actual</th>
                    <th class="py-2.5 px-3 text-right">Attainment</th>
                    <th class="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 text-xs">
                  @for (row of filteredIndicators(); track row.indicator_id) {
                    <tr
                      class="hover:bg-slate-50 cursor-pointer transition-colors"
                      (click)="toggleExpanded(row.indicator_id)"
                    >
                      <td class="py-3 px-4">
                        <div class="font-medium text-slate-900">{{ row.indicator_name }}</div>
                        <div class="mt-0.5 text-[11px] text-slate-500 font-mono">
                          {{ row.project_code }} · {{ row.indicator_code }}
                          @if (row.sdg_indicator) {
                            · SDG {{ row.sdg_indicator }}
                          }
                        </div>
                      </td>
                      <td class="py-3 px-3 text-slate-600 whitespace-nowrap">{{ row.period_label }}</td>
                      <td class="py-3 px-3 text-right font-mono tabular-nums text-slate-500">
                        {{ row.baseline_value !== null ? (row.baseline_value | number) : '—' }}
                      </td>
                      <td class="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {{ row.target_value !== null ? (row.target_value | number) : '—' }}
                      </td>
                      <td class="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {{ row.actual_value !== null ? (row.actual_value | number) : '—' }}
                        <span class="text-[10px] font-normal text-slate-500">{{ row.unit }}</span>
                      </td>
                      <td class="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                        {{ row.pct_achieved }}%
                      </td>
                      <td class="py-3 px-4 whitespace-nowrap">
                        @switch (row.status) {
                          @case ('achieved') {
                            <span class="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <mat-icon class="!text-sm !w-3.5 !h-3.5">check_circle</mat-icon>
                              Achieved
                            </span>
                          }
                          @case ('on_track') {
                            <span class="inline-flex items-center gap-1 font-medium text-amber-700">
                              <mat-icon class="!text-sm !w-3.5 !h-3.5">schedule</mat-icon>
                              On Track
                            </span>
                          }
                          @default {
                            <span class="inline-flex items-center gap-1 font-medium text-red-700">
                              <mat-icon class="!text-sm !w-3.5 !h-3.5">warning</mat-icon>
                              Off Track
                            </span>
                          }
                        }
                      </td>
                    </tr>
                    @if (expandedIndicatorId() === row.indicator_id) {
                      <tr class="bg-slate-50/90">
                        <td colspan="7" class="px-6 py-3">
                          <div class="text-[11px] font-medium text-slate-600 mb-2">
                            Disaggregated Datapoints (disagg_set breakdown)
                          </div>
                          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            @for (slice of row.disagg_breakdown; track $index) {
                              <div class="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                                <span class="text-slate-700 truncate">
                                  <span class="font-medium text-slate-900">{{ slice.kind }}</span> · {{ slice.label }}
                                </span>
                                <span class="font-mono tabular-nums text-slate-900 shrink-0 ml-2">
                                  {{ slice.value | number }} · {{ slice.dqa_status }}
                                </span>
                              </div>
                            }
                          </div>
                        </td>
                      </tr>
                    }
                  }
                </tbody>
              </table>
            </div>
          }
        </section>

        <!-- Redaction & Governance Notice Footer -->
        @if (data()!.redactionManifest.events.length > 0) {
          <section class="rounded-xl border border-slate-200 bg-white p-4">
            <div class="text-xs font-semibold text-slate-900 mb-2">
              Active Privacy &amp; Access Enforcement Log ({{ data()!.redactionManifest.active_role }})
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-600">
              @for (ev of data()!.redactionManifest.events; track $index) {
                <div class="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 border border-slate-200">
                  <span><span class="font-mono text-slate-900">{{ ev.domain }}</span> · {{ ev.rule }}</span>
                  <span class="font-mono tabular-nums text-slate-500 shrink-0 ml-2">
                    {{ ev.action }} ({{ ev.affected_count }})
                  </span>
                </div>
              }
            </div>
          </section>
        }
      }
    </div>
  `,
})
export class DashboardComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);
  readonly embedded = input<boolean>(false);

  readonly loading = signal<boolean>(true);
  readonly error = signal<string | null>(null);
  readonly data = signal<DashboardPayload | null>(null);
  readonly searchQuery = signal<string>('');
  readonly statusFilter = signal<'all' | 'achieved' | 'on_track' | 'off_track'>('all');
  readonly expandedIndicatorId = signal<number | null>(null);

  readonly primaryStakeholderViews: {role: UserRole; label: string}[] = [
    {role: 'project_manager', label: 'Project Manager'},
    {role: 'donor', label: 'Donor'},
    {role: 'viewer', label: 'Beneficiary & Community'},
  ];

  readonly statusTabs: {key: 'all' | 'achieved' | 'on_track' | 'off_track'; label: string}[] = [
    {key: 'all', label: 'All'},
    {key: 'achieved', label: 'Achieved'},
    {key: 'on_track', label: 'On Track'},
    {key: 'off_track', label: 'Off Track'},
  ];

  readonly regionalHubs = computed(() => {
    const projs = this.data()?.projects ?? [];
    const countFor = (r: Exclude<RegionKey, 'ALL'>) => projs.filter((p) => p.region === r).length;
    return [
      {region: 'LATIN_AMERICA' as const, label: 'Latin America', countries: 'CO', x: 215, y: 205, projects: countFor('LATIN_AMERICA')},
      {region: 'EAST_AFRICA' as const, label: 'East Africa', countries: 'KE · UG', x: 465, y: 195, projects: countFor('EAST_AFRICA')},
      {region: 'MENA' as const, label: 'MENA', countries: 'JO', x: 485, y: 120, projects: countFor('MENA')},
      {region: 'SOUTH_ASIA' as const, label: 'South Asia', countries: 'BD', x: 615, y: 150, projects: countFor('SOUTH_ASIA')},
    ];
  });

  readonly filteredIndicators = computed(() => {
    const rows = this.data()?.indicatorVariance ?? [];
    const q = this.searchQuery().trim().toLowerCase();
    const st = this.statusFilter();
    return rows.filter((r) => {
      if (st !== 'all' && r.status !== st) return false;
      if (!q) return true;
      return (
        r.indicator_name.toLowerCase().includes(q) ||
        r.indicator_code.toLowerCase().includes(q) ||
        r.project_code.toLowerCase().includes(q) ||
        (r.sdg_indicator ?? '').toLowerCase().includes(q)
      );
    });
  });

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      this.state.activeCurrency();
      void this.load();
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const payload = await firstValueFrom(
        this.http.get<DashboardPayload>('/api/dashboard', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.data.set(payload);
    } catch {
      this.error.set('Failed to fetch role-scoped dashboard data.');
    } finally {
      this.loading.set(false);
    }
  }

  setStakeholderView(role: UserRole): void {
    this.state.setRole(role);
  }

  toggleRegion(region: Exclude<RegionKey, 'ALL'>): void {
    this.state.setRegion(this.state.activeRegion() === region ? 'ALL' : region);
  }

  toggleExpanded(id: number): void {
    this.expandedIndicatorId.set(this.expandedIndicatorId() === id ? null : id);
  }

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchQuery.set(input.value);
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.statusFilter.set('all');
    this.state.setRegion('ALL');
  }

  formatScheduleStatus(status: string): string {
    switch (status) {
      case 'delayed_start':
        return 'Delayed Start';
      case 'delayed':
        return 'Delayed';
      case 'ahead':
        return 'Ahead of Schedule';
      case 'on_time':
        return 'On Time';
      default:
        return 'In Progress';
    }
  }

  formatRegionName(region: Exclude<RegionKey, 'ALL'>): string {
    switch (region) {
      case 'EAST_AFRICA':
        return 'East Africa';
      case 'SOUTH_ASIA':
        return 'South Asia';
      case 'LATIN_AMERICA':
        return 'Latin America';
      case 'MENA':
        return 'MENA';
    }
  }

  formatDimension(dim: string): string {
    return dim.split('_').join('-');
  }

  MathMin100(val: number): number {
    return Math.min(100, Math.max(0, Math.round(val)));
  }
}
