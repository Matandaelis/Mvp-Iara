import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, computed, effect, inject, signal} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';
import {DashboardComponent} from '../dashboard/dashboard';
import {RiskMitigationMatrixComponent, RiskStatus} from './risk-mitigation-matrix';

interface ActivityProject {
  id: number;
  code: string;
  iati_identifier: string;
  title: string;
  region: string;
  internal_type: string;
  default_currency: string;
  status: 1 | 2 | 3 | 4 | 5 | 6;
  planned_start: string;
  planned_end: string;
  actual_start: string | null;
  actual_end: string | null;
  humanitarian: boolean;
}

interface ActivityRisk {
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

interface ActivityBundle {
  project: ActivityProject;
  schedule: {
    schedule_status: string;
    start_delay_days: number | null;
    end_delay_days: number | null;
    elapsed_pct: number;
  } | null;
  orgs: {role: number; org_id: number; name: string; iati_org_id: string}[];
  sectors: {code: string; name: string; pct: number}[];
  markers: {marker: number; name: string; significance: number}[];
  countries: {country: string; pct: number}[];
  risks: ActivityRisk[];
  results: {id: number; code: string; title: string}[];
}

interface DacOption {
  code: string;
  name: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-portfolio',
  imports: [ReactiveFormsModule, MatIconModule, DashboardComponent, RiskMitigationMatrixComponent],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
            Portfolio &amp; Activity Command
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Real-time IATI v2.03 portfolio impact, activity status lifecycle, exact 100% DAC sector splits, schedule guardrails, and risk register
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
          <span><span class="font-semibold">Rule Guardrail:</span> {{ ruleError() }}</span>
          <button type="button" (click)="ruleError.set(null)" class="text-red-700 hover:text-red-900 font-medium">Dismiss</button>
        </div>
      }

      @switch (activeTab()) {
        @case ('dashboard') {
          <app-dashboard [embedded]="true" />
        }

        @case ('charter') {
          @if (loading()) {
            <div class="h-64 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
          } @else {
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <!-- Activity Selector Rail -->
              <aside class="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                <div class="text-xs font-semibold text-slate-900 px-1">Scoped Activities ({{ activities().length }})</div>
                @for (item of activities(); track item.project.id) {
                  <button
                    type="button"
                    (click)="selectActivity(item)"
                    class="w-full text-left rounded-lg border p-3 transition-colors"
                    [class]="selectedActivity()?.project?.id === item.project.id
                      ? 'border-teal-700 bg-teal-50/40'
                      : 'border-slate-200 hover:bg-slate-50'"
                  >
                    <div class="flex items-center justify-between text-[11px] font-mono text-slate-500">
                      <span>{{ item.project.code }} · {{ item.project.region }}</span>
                      <span>IATI Status {{ item.project.status }}</span>
                    </div>
                    <div class="mt-1 text-xs font-semibold text-slate-900">{{ item.project.title }}</div>
                    <div class="mt-1 text-[11px] text-slate-500 font-mono">
                      {{ item.project.iati_identifier }}
                    </div>
                  </button>
                }
              </aside>

              <!-- Charter & DAC 100% Editor -->
              @if (selectedActivity(); as act) {
                <div class="lg:col-span-8 space-y-6">
                  <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div class="text-xs font-mono text-teal-800">
                          {{ act.project.iati_identifier }} · {{ act.project.internal_type }} · {{ act.project.default_currency }}
                        </div>
                        <h2 class="mt-1 text-lg font-semibold text-slate-900">{{ act.project.title }}</h2>
                        <div class="mt-1 text-xs text-slate-500">
                          Countries:
                          @for (c of act.countries; track c.country; let last = $last) {
                            <span class="font-mono">{{ c.country }} ({{ c.pct }}%){{ last ? '' : ', ' }}</span>
                          }
                          @for (mk of act.markers; track mk.marker) {
                            <span> · {{ mk.name }} (Sig {{ mk.significance }})</span>
                          }
                        </div>
                      </div>

                      <div class="flex items-center gap-2 shrink-0">
                        <label for="charterStatusSelect" class="text-xs font-medium text-slate-700">IATI Status:</label>
                        <select
                          id="charterStatusSelect"
                          [value]="act.project.status"
                          [disabled]="!canEdit()"
                          (change)="onStatusChange(act.project.id, $event)"
                          class="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 disabled:opacity-50"
                        >
                          <option value="1">1 · Pipeline / Identification</option>
                          <option value="2">2 · Implementation</option>
                          <option value="3">3 · Finalisation</option>
                          <option value="4">4 · Closed</option>
                          <option value="5">5 · Cancelled</option>
                          <option value="6">6 · Suspended</option>
                        </select>
                      </div>
                    </div>

                    <!-- Participating Organisations -->
                    <div>
                      <h3 class="text-xs font-semibold text-slate-900 mb-2">Participating Organisations (project_org)</h3>
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        @for (org of act.orgs; track $index) {
                          <div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between">
                            <div>
                              <div class="font-medium text-slate-900">{{ org.name }}</div>
                              <div class="text-[11px] font-mono text-slate-500">{{ org.iati_org_id }}</div>
                            </div>
                            <span class="font-mono text-slate-700 shrink-0">{{ orgRoleLabel(org.role) }}</span>
                          </div>
                        }
                      </div>
                    </div>
                  </section>

                  <!-- DAC Sector Allocation Editor (Enforces Exact 100% Sum) -->
                  <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                    <div class="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 class="text-base font-semibold text-slate-900">OECD-DAC Sector Splits (project_sector)</h3>
                        <p class="text-xs text-slate-500 mt-0.5">
                          IATI rule &amp; PostgreSQL constraint: DAC sector percentages must sum strictly to 100.0%
                        </p>
                      </div>
                      <div
                        class="font-mono text-xs font-semibold px-2.5 py-1 rounded border tabular-nums"
                        [class]="isSectorSum100() ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-red-300 bg-red-50 text-red-800'"
                      >
                        Total: {{ sectorTotalPct() }}% / 100%
                      </div>
                    </div>

                    <div class="space-y-2.5">
                      @for (row of sectorDraft(); track $index; let idx = $index) {
                        <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <div class="sm:col-span-7">
                            <label [for]="'dac-code-' + idx" class="sr-only">DAC Sector Code</label>
                            <select
                              [id]="'dac-code-' + idx"
                              [value]="row.code"
                              [disabled]="!canEdit()"
                              (change)="updateSectorCode(idx, $event)"
                              class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 disabled:opacity-50"
                            >
                              @for (opt of dacCodelist(); track opt.code) {
                                <option [value]="opt.code">{{ opt.code }} — {{ opt.name }}</option>
                              }
                            </select>
                          </div>
                          <div class="sm:col-span-3">
                            <label [for]="'dac-pct-' + idx" class="sr-only">Sector Percentage</label>
                            <input
                              [id]="'dac-pct-' + idx"
                              type="number"
                              step="0.5"
                              min="0"
                              max="100"
                              [value]="row.pct"
                              [disabled]="!canEdit()"
                              (input)="updateSectorPct(idx, $event)"
                              class="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono tabular-nums text-right text-slate-900 disabled:opacity-50"
                            />
                          </div>
                          <div class="sm:col-span-2 flex justify-end">
                            <button
                              type="button"
                              [disabled]="!canEdit() || sectorDraft().length <= 1"
                              (click)="removeSectorRow(idx)"
                              class="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                              <mat-icon class="!text-sm !w-4 !h-4">delete</mat-icon>
                              Remove
                            </button>
                          </div>
                        </div>
                      }
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                      <button
                        type="button"
                        [disabled]="!canEdit()"
                        (click)="addSectorRow()"
                        class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                      >
                        <mat-icon class="!text-base !w-4 !h-4">add</mat-icon>
                        Add DAC Sector
                      </button>
                      <button
                        type="button"
                        [disabled]="!canEdit() || savingSectors()"
                        (click)="saveSectors(act.project.id)"
                        class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
                      >
                        <mat-icon class="!text-base !w-4 !h-4">save</mat-icon>
                        Save DAC Allocation
                      </button>
                    </div>
                  </section>
                </div>
              }
            </div>
          }
        }

        @case ('risks') {
          @if (selectedActivity(); as act) {
            <div class="space-y-6">
              <!-- Activity Selection Bar -->
              <div class="flex flex-wrap items-center gap-2">
                @for (item of activities(); track item.project.id) {
                  <button
                    type="button"
                    (click)="selectActivity(item)"
                    class="px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors"
                    [class]="act.project.id === item.project.id
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'"
                  >
                    {{ item.project.code }}
                  </button>
                }
              </div>

              <!-- Schedule Guardrail Editor -->
              <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div class="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
                  <div>
                    <h2 class="text-base font-semibold text-slate-900">
                      Activity Schedule &amp; Reporting Period Guardrails ({{ act.project.code }})
                    </h2>
                    <p class="text-xs text-slate-500">
                      Enforces planned_end &gt;= planned_start and prevents shrinking planned dates inside existing indicator reporting periods
                    </p>
                  </div>
                  @if (act.schedule) {
                    <span class="text-xs font-mono text-slate-700">
                      {{ act.schedule.schedule_status }} · Elapsed {{ act.schedule.elapsed_pct }}%
                    </span>
                  }
                </div>

                <form [formGroup]="scheduleForm" (ngSubmit)="saveSchedule(act.project.id)" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div>
                    <label for="sched-ps" class="block text-slate-600 mb-1">Planned Start (ISO)</label>
                    <input id="sched-ps" type="date" formControlName="planned_start" class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900" />
                  </div>
                  <div>
                    <label for="sched-pe" class="block text-slate-600 mb-1">Planned End (ISO)</label>
                    <input id="sched-pe" type="date" formControlName="planned_end" class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900" />
                  </div>
                  <div>
                    <label for="sched-as" class="block text-slate-600 mb-1">Actual Start (ISO)</label>
                    <input id="sched-as" type="date" formControlName="actual_start" class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900" />
                  </div>
                  <div>
                    <label for="sched-ae" class="block text-slate-600 mb-1">Actual End (ISO)</label>
                    <input id="sched-ae" type="date" formControlName="actual_end" class="w-full h-9 rounded-lg border border-slate-300 px-3 font-mono text-slate-900" />
                  </div>
                  <div class="sm:col-span-2 lg:col-span-4 flex justify-end">
                    <button
                      type="submit"
                      [disabled]="!canEdit() || savingSchedule()"
                      class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
                    >
                      <mat-icon class="!text-base !w-4 !h-4">event_available</mat-icon>
                      Validate &amp; Save Schedule
                    </button>
                  </div>
                </form>
              </section>

              <!-- Interactive Risk & Mitigation Matrix -->
              <app-risk-mitigation-matrix
                [activities]="activities()"
                [selectedProjectId]="act.project.id"
                [canEdit]="canEdit()"
                (errorOccurred)="ruleError.set($event)"
              />
            </div>
          }
        }
      }
    </div>
  `,
})
export class PortfolioComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);

  readonly activeTab = signal<'dashboard' | 'charter' | 'risks'>('dashboard');
  readonly loading = signal<boolean>(true);
  readonly activities = signal<ActivityBundle[]>([]);
  readonly selectedActivityId = signal<number | null>(null);
  readonly dacCodelist = signal<DacOption[]>([]);
  readonly canEdit = signal<boolean>(false);
  readonly ruleError = signal<string | null>(null);

  readonly sectorDraft = signal<{code: string; name: string; pct: number}[]>([]);
  readonly savingSectors = signal<boolean>(false);
  readonly savingSchedule = signal<boolean>(false);

  readonly selectedActivity = computed(() => {
    const list = this.activities();
    return list.find((a) => a.project.id === this.selectedActivityId()) ?? list[0] ?? null;
  });

  readonly sectorTotalPct = computed(() =>
    Number(this.sectorDraft().reduce((s, r) => s + (Number(r.pct) || 0), 0).toFixed(2)),
  );

  readonly isSectorSum100 = computed(() => Math.abs(this.sectorTotalPct() - 100) <= 0.01);

  readonly scheduleForm = new FormGroup({
    planned_start: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    planned_end: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
    actual_start: new FormControl<string>('', {nonNullable: true}),
    actual_end: new FormControl<string>('', {nonNullable: true}),
  });

  readonly tabs: {key: 'dashboard' | 'charter' | 'risks'; label: string}[] = [
    {key: 'dashboard', label: 'Impact & Schedule Dashboard'},
    {key: 'charter', label: 'Activity Charter & DAC 100%'},
    {key: 'risks', label: 'Timelines & Risk Matrix'},
  ];

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      void this.loadActivities();
    });
  }

  async loadActivities(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await firstValueFrom(
        this.http.get<{activities: ActivityBundle[]; dacCodelist: DacOption[]; canEdit: boolean}>('/api/activities', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.activities.set(res.activities);
      this.dacCodelist.set(res.dacCodelist);
      this.canEdit.set(res.canEdit);
      const active =
        res.activities.find((a) => a.project.id === this.selectedActivityId()) ?? res.activities[0] ?? null;
      if (active) {
        this.syncDrafts(active);
      }
    } catch {
      this.state.notify('Failed to load activity charters.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  selectActivity(item: ActivityBundle): void {
    this.selectedActivityId.set(item.project.id);
    this.ruleError.set(null);
    this.syncDrafts(item);
  }

  private syncDrafts(item: ActivityBundle): void {
    this.selectedActivityId.set(item.project.id);
    this.sectorDraft.set(item.sectors.map((s) => ({code: s.code, name: s.name, pct: s.pct})));
    this.scheduleForm.setValue({
      planned_start: item.project.planned_start,
      planned_end: item.project.planned_end,
      actual_start: item.project.actual_start ?? '',
      actual_end: item.project.actual_end ?? '',
    });
  }

  orgRoleLabel(role: number): string {
    switch (role) {
      case 1:
        return 'Funding (1)';
      case 2:
        return 'Accountable (2)';
      case 3:
        return 'Extending (3)';
      default:
        return 'Implementing (4)';
    }
  }

  async onStatusChange(projectId: number, event: Event): Promise<void> {
    const status = Number((event.target as HTMLSelectElement).value);
    this.ruleError.set(null);
    try {
      await firstValueFrom(
        this.http.patch(`/api/activities/${projectId}/status`, {status}, {headers: this.state.headers()}),
      );
      this.state.notify(`Updated activity IATI status to ${status}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleHttpError(err, 'Failed to update activity status.');
    }
  }

  updateSectorCode(idx: number, event: Event): void {
    const code = (event.target as HTMLSelectElement).value;
    const match = this.dacCodelist().find((d) => d.code === code);
    this.sectorDraft.update((rows) =>
      rows.map((r, i) => (i === idx ? {...r, code, name: match?.name ?? r.name} : r)),
    );
  }

  updateSectorPct(idx: number, event: Event): void {
    const pct = Number((event.target as HTMLInputElement).value);
    this.sectorDraft.update((rows) => rows.map((r, i) => (i === idx ? {...r, pct} : r)));
  }

  addSectorRow(): void {
    const first = this.dacCodelist()[0] ?? {code: '11220', name: 'Primary education'};
    const remaining = Math.max(0, Number((100 - this.sectorTotalPct()).toFixed(1)));
    this.sectorDraft.update((rows) => [...rows, {code: first.code, name: first.name, pct: remaining}]);
  }

  removeSectorRow(idx: number): void {
    this.sectorDraft.update((rows) => rows.filter((_, i) => i !== idx));
  }

  async saveSectors(projectId: number): Promise<void> {
    this.savingSectors.set(true);
    this.ruleError.set(null);
    try {
      await firstValueFrom(
        this.http.put(
          `/api/activities/${projectId}/sectors`,
          {sectors: this.sectorDraft()},
          {headers: this.state.headers()},
        ),
      );
      this.state.notify('Saved OECD-DAC sector split (sum = 100%).');
      this.state.bumpVersion();
    } catch (err) {
      this.handleHttpError(err, 'Unable to save DAC sector allocation.');
    } finally {
      this.savingSectors.set(false);
    }
  }

  async saveSchedule(projectId: number): Promise<void> {
    if (this.scheduleForm.invalid) return;
    this.savingSchedule.set(true);
    this.ruleError.set(null);
    try {
      const val = this.scheduleForm.getRawValue();
      await firstValueFrom(
        this.http.patch(
          `/api/activities/${projectId}/status`,
          {
            planned_start: val.planned_start,
            planned_end: val.planned_end,
            actual_start: val.actual_start || null,
            actual_end: val.actual_end || null,
          },
          {headers: this.state.headers()},
        ),
      );
      this.state.notify('Activity timeline validated and updated.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleHttpError(err, 'Schedule guardrail rejected update.');
    } finally {
      this.savingSchedule.set(false);
    }
  }

  private handleHttpError(err: unknown, fallback: string): void {
    const httpErr = err as HttpErrorResponse;
    const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? fallback;
    this.ruleError.set(msg);
    this.state.notify(msg, 'error');
  }
}
