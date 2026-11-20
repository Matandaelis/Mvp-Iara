import {DecimalPipe} from '@angular/common';
import {HttpClient} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, computed, effect, inject, output, signal} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';
import type {jsPDF as JsPdfType} from 'jspdf';
import {firstValueFrom} from 'rxjs';
import {RedactionManifest, UserRole, WorkspaceState} from '../../core/workspace-state';

export interface DashboardExportSnapshot {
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
    region: string;
    status: number;
    planned_start: string;
    planned_end: string;
  }[];
  funding: {
    project_id: number;
    code: string;
    title: string;
    ccy: string;
    budget_total: number;
    spent: number;
    burn_rate_pct: number;
  }[];
  indicatorVariance: {
    indicator_code: string;
    indicator_name: string;
    project_code: string;
    unit: string;
    target_value: number | null;
    actual_value: number | null;
    pct_achieved: number;
    status: string;
  }[];
  beneficiaryReach: {
    totalPeopleReached: number;
    femaleReached: number;
    maleReached: number;
    youthReached: number;
    disabilityReached: number;
  };
  vfmIndicators: {
    dimension: string;
    name: string;
    unit_cost: number;
    unit: string;
    currency: string;
  }[];
  redactionManifest: RedactionManifest;
}

export interface IatiXmlExportSnapshot {
  version: string;
  activityCount: number;
  datapointCount: number;
  suppressedDatapoints: number;
  includeBudgets: boolean;
  includeTransactions: boolean;
  role: UserRole;
  region: string;
  currency: string;
  redactionManifest: RedactionManifest;
  xml: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-generate-report',
  imports: [DecimalPipe, MatIconModule],
  template: `
    <section class="rounded-xl border border-slate-200 bg-white" aria-label="Generate Report Utility">
      <div class="p-6 border-b border-slate-200 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <mat-icon class="!text-lg !w-5 !h-5 text-teal-700">summarize</mat-icon>
            <h2 class="text-base font-semibold text-slate-900">Generate Report Utility</h2>
            <span class="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-mono font-semibold text-teal-800">
              {{ state.activeRole() }} · {{ state.activeRegion() }} · {{ state.activeCurrency() }}
            </span>
          </div>
          <p class="text-xs text-slate-500 mt-1">
            Export live dashboard KPIs, indicator outcomes, and activity metadata into IATI v2.03 XML or formatted PDF summaries strictly filtered by your role permissions
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            (click)="refreshPreview()"
            [disabled]="loadingPreview()"
            class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <mat-icon class="!text-base !w-4 !h-4">sync</mat-icon>
            Refresh Snapshot
          </button>
          <button
            type="button"
            (click)="exportIatiXml()"
            [disabled]="exportingXml()"
            class="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-white px-3.5 py-2 text-xs font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-50"
          >
            <mat-icon class="!text-base !w-4 !h-4">code</mat-icon>
            Export IATI v2.03 XML
          </button>
          <button
            type="button"
            (click)="exportPdfSummary()"
            [disabled]="exportingPdf()"
            class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <mat-icon class="!text-base !w-4 !h-4">picture_as_pdf</mat-icon>
            Export PDF Summary
          </button>
        </div>
      </div>

      @if (errorMsg()) {
        <div role="alert" class="m-6 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900">
          {{ errorMsg() }}
        </div>
      }

      @if (dashboard(); as d) {
        <div class="p-6 space-y-5">
          <!-- Role Permission & Export Scope Matrix -->
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div class="lg:col-span-7 rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 text-xs">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-semibold text-slate-900">Role-Filtered Export Clearance</span>
                <span class="font-mono text-[11px] text-slate-600">
                  Max Access: {{ d.redactionManifest.max_access_level }} · {{ d.redactionManifest.dqa_gate }}
                </span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div class="rounded border border-slate-200 bg-white px-3 py-2 flex items-center justify-between">
                  <span class="text-slate-700">Activities &amp; Timelines</span>
                  <span class="font-mono font-semibold text-emerald-700">{{ d.kpis.projectsCount }} included</span>
                </div>
                <div class="rounded border border-slate-200 bg-white px-3 py-2 flex items-center justify-between">
                  <span class="text-slate-700">Indicator Outcomes</span>
                  <span class="font-mono font-semibold text-emerald-700">{{ d.kpis.totalIndicators }} included</span>
                </div>
                <div class="rounded border border-slate-200 bg-white px-3 py-2 flex items-center justify-between">
                  <span class="text-slate-700">Budgets &amp; Transactions</span>
                  <span
                    class="font-mono font-semibold"
                    [class]="roleAllowsFinancials() ? 'text-emerald-700' : 'text-amber-700'"
                  >
                    {{ financialClearanceLabel() }}
                  </span>
                </div>
                <div class="rounded border border-slate-200 bg-white px-3 py-2 flex items-center justify-between">
                  <span class="text-slate-700">Beneficiary PII &amp; Safeguarding</span>
                  <span class="font-mono font-semibold text-teal-800">Masked / Stripped</span>
                </div>
              </div>
            </div>

            <!-- Export Snapshot Metrics & Format Preview Toggle -->
            <div class="lg:col-span-5 rounded-lg border border-slate-200 p-4 flex flex-col justify-between gap-3 text-xs">
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <div class="text-[11px] text-slate-500">Scoped Reach</div>
                  <div class="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {{ d.beneficiaryReach.totalPeopleReached | number }}
                  </div>
                </div>
                <div>
                  <div class="text-[11px] text-slate-500">Avg Outcome Attainment</div>
                  <div class="mt-0.5 text-lg font-semibold font-mono tabular-nums text-teal-800">
                    {{ d.kpis.avgAttainmentPct }}%
                  </div>
                </div>
              </div>

              <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <span class="text-[11px] font-medium text-slate-600">Preview Format:</span>
                <div class="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-md border border-slate-200">
                  <button
                    type="button"
                    (click)="previewMode.set('summary')"
                    class="px-2.5 py-1 text-[11px] font-medium rounded transition-colors"
                    [class]="previewMode() === 'summary' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'"
                  >
                    PDF Summary Data
                  </button>
                  <button
                    type="button"
                    (click)="switchToXmlPreview()"
                    class="px-2.5 py-1 text-[11px] font-medium rounded transition-colors"
                    [class]="previewMode() === 'xml' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'"
                  >
                    IATI v2.03 XML
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- PDF Section Options / XML Preview -->
          @if (previewMode() === 'summary') {
            <div class="rounded-lg border border-slate-200 p-4 space-y-3 text-xs">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-semibold text-slate-900">PDF Summary Sections (Included per {{ state.activeRole() }} clearance)</span>
                @if (lastExportMessage()) {
                  <span class="font-mono text-[11px] text-emerald-700 font-medium">{{ lastExportMessage() }}</span>
                }
              </div>

              <div class="flex flex-wrap items-center gap-4">
                <label for="rep-opt-kpis" class="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    id="rep-opt-kpis"
                    type="checkbox"
                    [checked]="includeKpis()"
                    (change)="onToggleOption('kpis', $event)"
                    class="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  Executive KPIs &amp; Reach
                </label>

                <label for="rep-opt-fin" class="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    id="rep-opt-fin"
                    type="checkbox"
                    [checked]="includeFinancials() && roleAllowsFinancials()"
                    [disabled]="!roleAllowsFinancials()"
                    (change)="onToggleOption('financials', $event)"
                    class="rounded border-slate-300 text-teal-700 focus:ring-teal-700 disabled:opacity-40"
                  />
                  Budget Adherence ({{ state.activeCurrency() }})
                </label>

                <label for="rep-opt-ind" class="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    id="rep-opt-ind"
                    type="checkbox"
                    [checked]="includeIndicators()"
                    (change)="onToggleOption('indicators', $event)"
                    class="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  Indicator Attainment ({{ d.indicatorVariance.length }})
                </label>

                <label for="rep-opt-vfm" class="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    id="rep-opt-vfm"
                    type="checkbox"
                    [checked]="includeVfm() && roleAllowsVfm()"
                    [disabled]="!roleAllowsVfm()"
                    (change)="onToggleOption('vfm', $event)"
                    class="rounded border-slate-300 text-teal-700 focus:ring-teal-700 disabled:opacity-40"
                  />
                  5Es VfM Benchmarks ({{ d.vfmIndicators.length }})
                </label>
              </div>
            </div>
          } @else {
            <div class="rounded-lg border border-slate-200 p-4 space-y-2">
              @if (xmlSnapshot(); as x) {
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span class="font-semibold text-slate-900">
                    IATI Standard v{{ x.version }} XML Preview ({{ x.activityCount }} activities · {{ x.datapointCount }} DQA-cleared datapoints)
                  </span>
                  <span class="font-mono text-[11px] text-slate-500">
                    Budgets: {{ x.includeBudgets ? 'included' : 'redacted' }} · Transactions: {{ x.includeTransactions ? 'included' : 'redacted' }}
                  </span>
                </div>
                <pre class="max-h-64 overflow-auto rounded border border-slate-200 bg-slate-50 p-3 text-[11px] font-mono text-slate-800">{{ x.xml }}</pre>
              } @else {
                <div class="text-xs text-slate-500">Loading IATI v2.03 XML preview...</div>
              }
            </div>
          }
        </div>
      } @else if (loadingPreview()) {
        <div class="p-6">
          <div class="h-36 rounded-lg border border-slate-200 bg-slate-50 animate-pulse"></div>
        </div>
      }
    </section>
  `,
})
export class GenerateReportComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);
  readonly exported = output<void>();

  readonly loadingPreview = signal<boolean>(false);
  readonly exportingXml = signal<boolean>(false);
  readonly exportingPdf = signal<boolean>(false);
  readonly errorMsg = signal<string | null>(null);
  readonly lastExportMessage = signal<string | null>(null);

  readonly dashboard = signal<DashboardExportSnapshot | null>(null);
  readonly xmlSnapshot = signal<IatiXmlExportSnapshot | null>(null);
  readonly previewMode = signal<'summary' | 'xml'>('summary');

  readonly includeKpis = signal<boolean>(true);
  readonly includeFinancials = signal<boolean>(true);
  readonly includeIndicators = signal<boolean>(true);
  readonly includeVfm = signal<boolean>(true);

  readonly roleAllowsFinancials = computed(() => this.state.activeRole() !== 'data_entry');
  readonly roleAllowsVfm = computed(
    () => this.state.activeRole() !== 'data_entry' && this.state.activeRole() !== 'viewer',
  );

  readonly financialClearanceLabel = computed(() => {
    const role = this.state.activeRole();
    if (role === 'data_entry') return 'Redacted (Field Staff)';
    if (role === 'viewer') return 'Budgets Only (No Txns)';
    return 'Full Ledger Cleared';
  });

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      this.state.activeCurrency();
      this.xmlSnapshot.set(null);
      void this.refreshPreview();
    });
  }

  async refreshPreview(): Promise<void> {
    this.loadingPreview.set(true);
    this.errorMsg.set(null);
    try {
      const snap = await firstValueFrom(
        this.http.get<DashboardExportSnapshot>('/api/dashboard', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.dashboard.set(snap);
      if (this.previewMode() === 'xml') {
        await this.loadXmlSnapshot();
      }
    } catch {
      this.errorMsg.set('Unable to load role-scoped dashboard snapshot for export.');
    } finally {
      this.loadingPreview.set(false);
    }
  }

  async switchToXmlPreview(): Promise<void> {
    this.previewMode.set('xml');
    if (!this.xmlSnapshot()) {
      await this.loadXmlSnapshot();
    }
  }

  async loadXmlSnapshot(): Promise<IatiXmlExportSnapshot> {
    const res = await firstValueFrom(
      this.http.get<IatiXmlExportSnapshot>('/api/iati/export', {
        headers: this.state.headers(),
        params: {...this.state.queryParams(), format: 'json'},
      }),
    );
    this.xmlSnapshot.set(res);
    return res;
  }

  onToggleOption(key: 'kpis' | 'financials' | 'indicators' | 'vfm', event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    switch (key) {
      case 'kpis':
        this.includeKpis.set(checked);
        break;
      case 'financials':
        this.includeFinancials.set(checked);
        break;
      case 'indicators':
        this.includeIndicators.set(checked);
        break;
      case 'vfm':
        this.includeVfm.set(checked);
        break;
    }
  }

  async exportIatiXml(): Promise<void> {
    this.exportingXml.set(true);
    this.errorMsg.set(null);
    try {
      const res = await this.loadXmlSnapshot();
      const filename = `meridian-iati-v203-${res.role}-${res.region.toLowerCase()}.xml`;
      this.triggerDownload(new Blob([res.xml], {type: 'application/xml;charset=utf-8'}), filename);
      const msg = `Exported ${filename} (${res.activityCount} activities, ${res.datapointCount} datapoints).`;
      this.lastExportMessage.set(msg);
      this.state.notify(msg);
      this.exported.emit();
    } catch {
      this.errorMsg.set('Failed to export role-filtered IATI v2.03 XML.');
      this.state.notify('Failed to export IATI v2.03 XML.', 'error');
    } finally {
      this.exportingXml.set(false);
    }
  }

  async exportPdfSummary(): Promise<void> {
    this.exportingPdf.set(true);
    this.errorMsg.set(null);
    try {
      const snap = await firstValueFrom(
        this.http.get<DashboardExportSnapshot>('/api/dashboard', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.dashboard.set(snap);
      const doc = await this.buildDashboardPdf(snap);
      const role = this.state.activeRole();
      const region = this.state.activeRegion().toLowerCase();
      const filename = `meridian-dashboard-summary-${role}-${region}.pdf`;
      doc.save(filename);
      const msg = `Generated PDF summary ${filename} (${snap.kpis.projectsCount} activities).`;
      this.lastExportMessage.set(msg);
      this.state.notify(msg);
      this.exported.emit();
    } catch {
      this.errorMsg.set('Failed to generate role-scoped PDF summary.');
      this.state.notify('Failed to generate PDF summary.', 'error');
    } finally {
      this.exportingPdf.set(false);
    }
  }

  async buildDashboardPdf(snap: DashboardExportSnapshot): Promise<JsPdfType> {
    const {jsPDF} = await import('jspdf');
    const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
    const role = this.state.activeRole();
    const region = this.state.activeRegion();
    const currency = this.state.activeCurrency();
    const user = this.state.activeUser();

    let y = 16;
    const ensureSpace = (needed: number) => {
      if (y + needed > 280) {
        doc.addPage();
        y = 16;
      }
    };

    // Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('Meridian IATI — Role-Filtered Executive Dashboard Summary', 14, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(
      `Role: ${role} (${user?.full_name ?? 'Active Stakeholder'})  |  Region: ${region}  |  Currency: ${currency}`,
      14,
      y,
    );
    y += 5;
    doc.text(
      `Clearance: ${snap.redactionManifest.max_access_level}  |  DQA Gate: ${snap.redactionManifest.dqa_gate}  |  PII: ${snap.redactionManifest.pii_visibility}`,
      14,
      y,
    );
    y += 7;

    // KPIs & Reach
    if (this.includeKpis()) {
      ensureSpace(26);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('1. Executive KPIs & Beneficiary Reach', 14, y);
      y += 5;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.text(
        `Projects in Scope: ${snap.kpis.projectsCount}   |   Avg Attainment: ${snap.kpis.avgAttainmentPct}% (${snap.kpis.achievedIndicators}/${snap.kpis.totalIndicators} achieved)   |   Pending DQA: ${snap.kpis.pendingDqa}`,
        14,
        y,
      );
      y += 5;
      doc.text(
        `Beneficiary Reach: ${snap.beneficiaryReach.totalPeopleReached.toLocaleString()} total (Female: ${snap.beneficiaryReach.femaleReached.toLocaleString()}, Male: ${snap.beneficiaryReach.maleReached.toLocaleString()}, Youth: ${snap.beneficiaryReach.youthReached.toLocaleString()}, Disability: ${snap.beneficiaryReach.disabilityReached.toLocaleString()})`,
        14,
        y,
      );
      y += 7;
    }

    // Financials
    if (this.includeFinancials() && this.roleAllowsFinancials()) {
      ensureSpace(22 + snap.funding.length * 5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(`2. Budget Adherence (${currency})`, 14, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.text(
        `Portfolio Budget: ${currency} ${snap.kpis.totalBudget.toLocaleString()}   |   Expenditure: ${currency} ${snap.kpis.totalSpent.toLocaleString()}   |   Burn Rate: ${snap.kpis.burnRatePct}%`,
        14,
        y,
      );
      y += 5;
      for (const f of snap.funding) {
        ensureSpace(6);
        doc.text(
          `- ${f.code}: Budget ${f.ccy} ${f.budget_total.toLocaleString()} | Spent ${f.ccy} ${f.spent.toLocaleString()} (${f.burn_rate_pct}%)`,
          16,
          y,
        );
        y += 4.5;
      }
      y += 3;
    } else if (!this.roleAllowsFinancials()) {
      ensureSpace(12);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.text(`2. Budget Adherence: Redacted per '${role}' separation-of-duties policy.`, 14, y);
      y += 6;
    }

    // Indicator Outcomes
    if (this.includeIndicators() && snap.indicatorVariance.length > 0) {
      ensureSpace(18);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text(`3. Indicator Outcome Attainment (${snap.indicatorVariance.length} in scope)`, 14, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      for (const ind of snap.indicatorVariance) {
        ensureSpace(6);
        const line = `- [${ind.project_code}] ${ind.indicator_code}: Actual ${ind.actual_value ?? '—'} / Target ${ind.target_value ?? '—'} ${ind.unit} (${ind.pct_achieved}% - ${ind.status})`;
        doc.text(line.slice(0, 105), 16, y);
        y += 4.5;
      }
      y += 3;
    }

    // 5Es VfM
    if (this.includeVfm() && this.roleAllowsVfm() && snap.vfmIndicators.length > 0) {
      ensureSpace(18);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('4. 5Es Value for Money Benchmarks', 14, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      for (const v of snap.vfmIndicators) {
        ensureSpace(6);
        doc.text(
          `- [${v.dimension.toUpperCase()}] ${v.name}: ${v.currency} ${v.unit_cost} (${v.unit})`,
          16,
          y,
        );
        y += 4.5;
      }
    }

    return doc;
  }

  private triggerDownload(blob: Blob, filename: string): void {
    if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return;
    }
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}
