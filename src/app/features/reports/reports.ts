import {HttpClient} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, effect, inject, input, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {RedactionManifest, UserRole, WorkspaceState} from '../../core/workspace-state';

interface CustomizedReportPayload {
  generated_at: string;
  role: UserRole;
  persona: {full_name: string; org_name: string; title: string; scope_summary: string};
  meta: {title: string; subtitle: string; purpose: string};
  currency: string;
  region: string;
  projects: {id: number; code: string; iati_identifier: string; title: string}[];
  funding: {code: string; title: string; ccy: string; budget_total: number; spent: number; burn_rate_pct: number}[];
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
  indicators: {
    indicator_code: string;
    indicator_name: string;
    project_code: string;
    unit: string;
    target_value: number | null;
    actual_value: number | null;
    pct_achieved: number;
    status: string;
  }[];
  vfm: {dimension: string; name: string; unit_cost: number; unit: string; currency: string}[];
  evaluations: {id: number; code: string; title: string; design: string; sms_level: number; status: string}[];
  collectionRounds: {round: string; instrument_name: string; mode: string; target_n: number; achieved_n: number; response_rate: number; status: string}[];
  documents: {id: number; title: string; access: string; doc_date: string; url: string}[];
  safeguardingIncidents: {ref: string; category: string; severity: string; status: string; victim_ref: string}[];
  piiRegister: {data_class: string; lawful_basis: string; dpo_reviewed: boolean; note: string}[];
  dataBreaches: {ref: string; detected_at: string; affected_records: number; status: string; mitigation: string}[];
  redactionManifest: RedactionManifest;
}

interface GovernancePayload {
  dqaQueue: {
    id: number;
    indicator_code: string;
    indicator_title: string;
    period_label: string;
    disagg_label: string;
    location_name: string;
    kind: string;
    value_num: number | null;
    unit: string;
    dqa_status: string;
    recorded_by: string;
    verified_by: string | null;
    source_system: string;
    etl_run_id: string | null;
  }[];
  documents: {id: number; title: string; access: string; doc_date: string; format: string}[];
  beneficiaries: {
    id: number;
    external_ref: string;
    btype: string;
    country: string;
    admin1: string;
    consent_status: string;
    legal_basis: string;
    safeguarding_concern: boolean;
  }[];
  complaints: {
    id: number;
    ref: string;
    category: string;
    severity: string;
    channel: string;
    received_at: string;
    description: string;
    status: string;
    is_safeguarding: boolean;
  }[];
  safeguardingIncidents: {
    id: number;
    ref: string;
    reported_at: string;
    category: string;
    severity: string;
    victim_ref: string;
    status: string;
    referred_to: string | null;
  }[];
  piiRegister: {id: number; data_class: string; contains_pii: boolean; lawful_basis: string; dpo_reviewed: boolean; note: string}[];
  dataSharingAgreements: {id: number; ref: string; purpose: string; legal_basis: string; expires: string}[];
  retentionSchedules: {id: number; data_class: string; retention_period: string; disposal_method: string}[];
  dataBreaches: {id: number; ref: string; detected_at: string; affected_records: number; status: string; mitigation: string}[];
  audits: {id: number; datapoint_id: number; op: string; changed_at: string; changed_by: string}[];
  redactionManifest: RedactionManifest;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-reports',
  imports: [DecimalPipe, MatIconModule],
  template: `
    <div class="space-y-6">
      @if (!embedded()) {
        <div class="flex flex-col gap-3 md:flex-row md:items-end md:justify-between no-print">
          <div>
            <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
              Customized Stakeholder Reports &amp; Privacy Governance
            </h1>
            <p class="mt-1 text-sm text-slate-600">
              Role-scoped impact reports with server-enforced PII/consent redaction, DQA sign-off queue, and AAP safeguarding controls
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
      }

      @switch (activeTab()) {
        @case ('studio') {
          <!-- Report Role Template Picker & Actions -->
          <section class="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between no-print">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-medium text-slate-600 mr-1">Report Template:</span>
              @for (opt of roleTemplates; track opt.role) {
                <button
                  type="button"
                  (click)="selectReportRole(opt.role)"
                  [disabled]="state.activeRole() !== 'admin' && opt.role !== state.activeRole()"
                  class="px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                  [class]="targetReportRole() === opt.role
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'"
                >
                  {{ opt.label }}
                </button>
              }
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                (click)="exportJsonReport()"
                [disabled]="!report()"
                class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <mat-icon class="!text-base !w-4 !h-4">data_object</mat-icon>
                Export Redacted JSON
              </button>
              <button
                type="button"
                (click)="exportCsvReport()"
                [disabled]="!report()"
                class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <mat-icon class="!text-base !w-4 !h-4">table_view</mat-icon>
                Export CSV
              </button>
              <button
                type="button"
                (click)="printReport()"
                class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800"
              >
                <mat-icon class="!text-base !w-4 !h-4">print</mat-icon>
                Print Report
              </button>
            </div>
          </section>

          @if (report()) {
            <!-- Live Customized Report Document -->
            <article class="rounded-xl border border-slate-200 bg-white p-6 md:p-8 space-y-6">
              <header class="border-b border-slate-200 pb-5 flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                <div>
                  <div class="text-xs font-mono text-teal-800 uppercase tracking-wider">
                    Meridian IATI · Role Report Pack ({{ report()!.role }})
                  </div>
                  <h2 class="mt-1 text-xl font-semibold text-slate-900">{{ report()!.meta.title }}</h2>
                  <p class="mt-1 text-xs text-slate-600">{{ report()!.meta.subtitle }}</p>
                  <p class="mt-2 text-xs text-slate-500 max-w-3xl">{{ report()!.meta.purpose }}</p>
                </div>
                <div class="text-xs font-mono text-slate-500 text-left md:text-right shrink-0">
                  <div>{{ report()!.persona.full_name }}</div>
                  <div>{{ report()!.persona.org_name }}</div>
                  <div>Currency: {{ report()!.currency }} · Region: {{ report()!.region }}</div>
                </div>
              </header>

              <!-- Privacy & Redaction Manifest inside Report -->
              <div class="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span class="font-semibold text-slate-900">Privacy &amp; Access Redaction Manifest</span>
                  <span class="font-mono text-slate-600">
                    Max Clearance: {{ report()!.redactionManifest.max_access_level }} · {{ report()!.redactionManifest.dqa_gate }}
                  </span>
                </div>
                <div class="text-slate-600">
                  PII Policy: {{ report()!.redactionManifest.pii_visibility }} · Safeguarding Policy: {{ report()!.redactionManifest.safeguarding_visibility }}
                </div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                  @for (ev of report()!.redactionManifest.events; track $index) {
                    <div class="flex items-center justify-between bg-white rounded border border-slate-200 px-2.5 py-1.5">
                      <span class="text-slate-700"><span class="font-mono text-slate-900">{{ ev.domain }}</span> · {{ ev.rule }}</span>
                      <span class="font-mono tabular-nums text-slate-500 shrink-0 ml-2">{{ ev.action }} ({{ ev.affected_count }})</span>
                    </div>
                  }
                </div>
              </div>

              <!-- Role-Tailored Sections -->
              @if (report()!.funding.length > 0) {
                <section class="space-y-2">
                  <h3 class="text-sm font-semibold text-slate-900">Financial Summary (v_funding_summary · {{ report()!.currency }})</h3>
                  <div class="overflow-x-auto rounded-lg border border-slate-200">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th class="py-2 px-3">Project</th>
                          <th class="py-2 px-3 text-right">Effective Budget</th>
                          <th class="py-2 px-3 text-right">Expenditure</th>
                          <th class="py-2 px-3 text-right">Burn Rate</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200">
                        @for (f of report()!.funding; track f.code) {
                          <tr>
                            <td class="py-2 px-3 font-medium text-slate-900">{{ f.code }} · {{ f.title }}</td>
                            <td class="py-2 px-3 text-right font-mono tabular-nums">{{ f.ccy }} {{ f.budget_total | number }}</td>
                            <td class="py-2 px-3 text-right font-mono tabular-nums">{{ f.ccy }} {{ f.spent | number }}</td>
                            <td class="py-2 px-3 text-right font-mono tabular-nums font-semibold">{{ f.burn_rate_pct }}%</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                </section>
              }

              @if (report()!.donorFinancials.length > 0) {
                <section class="space-y-2">
                  <h3 class="text-sm font-semibold text-slate-900">Budget Line Utilization (v_donor_financial_report)</h3>
                  <div class="overflow-x-auto rounded-lg border border-slate-200">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th class="py-2 px-3">Line</th>
                          <th class="py-2 px-3 text-right">Planned</th>
                          <th class="py-2 px-3 text-right">Actual</th>
                          <th class="py-2 px-3 text-right">Variance</th>
                          <th class="py-2 px-3 text-right">Utilization</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200">
                        @for (df of report()!.donorFinancials; track df.line_ref) {
                          <tr>
                            <td class="py-2 px-3 text-slate-900">{{ df.project_code }} · {{ df.line_ref }} {{ df.line_name }}</td>
                            <td class="py-2 px-3 text-right font-mono tabular-nums">{{ df.ccy }} {{ df.planned | number }}</td>
                            <td class="py-2 px-3 text-right font-mono tabular-nums">{{ df.ccy }} {{ df.actual | number }}</td>
                            <td class="py-2 px-3 text-right font-mono tabular-nums">{{ df.ccy }} {{ df.variance | number }}</td>
                            <td class="py-2 px-3 text-right font-mono tabular-nums font-medium">{{ df.utilization_pct }}%</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                </section>
              }

              <section class="space-y-2">
                <h3 class="text-sm font-semibold text-slate-900">Indicator Variance Results ({{ report()!.indicators.length }} in scope)</h3>
                <div class="overflow-x-auto rounded-lg border border-slate-200">
                  <table class="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                        <th class="py-2 px-3">Indicator</th>
                        <th class="py-2 px-3 text-right">Target</th>
                        <th class="py-2 px-3 text-right">Actual</th>
                        <th class="py-2 px-3 text-right">Achieved</th>
                        <th class="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-200">
                      @for (ind of report()!.indicators; track ind.indicator_code) {
                        <tr>
                          <td class="py-2 px-3 text-slate-900">{{ ind.project_code }} · {{ ind.indicator_name }}</td>
                          <td class="py-2 px-3 text-right font-mono tabular-nums">{{ ind.target_value !== null ? (ind.target_value | number) : '—' }}</td>
                          <td class="py-2 px-3 text-right font-mono tabular-nums font-semibold">{{ ind.actual_value !== null ? (ind.actual_value | number) : '—' }}</td>
                          <td class="py-2 px-3 text-right font-mono tabular-nums">{{ ind.pct_achieved }}%</td>
                          <td class="py-2 px-3 font-mono text-slate-700">{{ ind.status }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </section>

              @if (report()!.collectionRounds.length > 0) {
                <section class="space-y-2">
                  <h3 class="text-sm font-semibold text-slate-900">Assigned Field Collection Rounds (collection_round)</h3>
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    @for (cr of report()!.collectionRounds; track cr.round) {
                      <div class="rounded-lg border border-slate-200 p-3">
                        <div class="font-medium text-slate-900">{{ cr.instrument_name }} ({{ cr.round }})</div>
                        <div class="mt-1 font-mono text-slate-600 tabular-nums">
                          Mode: {{ cr.mode }} · {{ cr.achieved_n }}/{{ cr.target_n }} ({{ cr.response_rate }}%) · Status: {{ cr.status }}
                        </div>
                      </div>
                    }
                  </div>
                </section>
              }

              @if (report()!.documents.length > 0) {
                <section class="space-y-2">
                  <h3 class="text-sm font-semibold text-slate-900">Cleared Evidence &amp; Evaluation Documents</h3>
                  <div class="space-y-1.5 text-xs">
                    @for (doc of report()!.documents; track doc.id) {
                      <div class="flex items-center justify-between border-b border-slate-100 pb-1.5">
                        <span class="text-slate-800">{{ doc.title }}</span>
                        <span class="font-mono text-slate-500 shrink-0 ml-2">{{ doc.access }} · {{ doc.doc_date }}</span>
                      </div>
                    }
                  </div>
                </section>
              }
            </article>
          }
        }

        @case ('dqa') {
          @if (gov()) {
            <div class="space-y-6">
              <section class="rounded-xl border border-slate-200 bg-white">
                <div class="p-5 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h2 class="text-base font-semibold text-slate-900">DQA Verification &amp; Approval Queue</h2>
                    <p class="text-xs text-slate-500 mt-0.5">
                      Admin and Project Managers verify/approve submitted datapoints; every transition writes an immutable datapoint_audit record
                    </p>
                  </div>
                  <span class="text-xs font-mono text-slate-500">{{ gov()!.dqaQueue.length }} visible datapoints</span>
                </div>

                <div class="overflow-x-auto">
                  <table class="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                        <th class="py-2.5 px-4">Indicator &amp; Lineage</th>
                        <th class="py-2.5 px-3">Disaggregation</th>
                        <th class="py-2.5 px-3 text-right">Value</th>
                        <th class="py-2.5 px-3">DQA Status</th>
                        <th class="py-2.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-200">
                      @for (dp of gov()!.dqaQueue; track dp.id) {
                        <tr>
                          <td class="py-2.5 px-4">
                            <div class="font-medium text-slate-900">{{ dp.indicator_title }}</div>
                            <div class="text-[11px] font-mono text-slate-500">
                              #{{ dp.id }} · {{ dp.kind }} · {{ dp.period_label }} · {{ dp.source_system }}
                            </div>
                          </td>
                          <td class="py-2.5 px-3 text-slate-700">{{ dp.disagg_label }} · {{ dp.location_name }}</td>
                          <td class="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {{ dp.value_num !== null ? (dp.value_num | number) : '—' }}
                          </td>
                          <td class="py-2.5 px-3 font-mono">
                            <span
                              [class]="dp.dqa_status === 'approved' ? 'text-emerald-700 font-semibold' : dp.dqa_status === 'rejected' ? 'text-red-700 font-semibold' : 'text-amber-700 font-medium'"
                            >
                              {{ dp.dqa_status }}
                            </span>
                          </td>
                          <td class="py-2.5 px-4 text-right whitespace-nowrap">
                            @if (state.activeRole() === 'admin' || state.activeRole() === 'project_manager') {
                              <div class="inline-flex items-center gap-1.5">
                                @if (dp.dqa_status !== 'approved') {
                                  <button
                                    type="button"
                                    (click)="updateDqa(dp.id, 'approved')"
                                    class="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                                  >
                                    Approve
                                  </button>
                                }
                                @if (dp.dqa_status !== 'rejected') {
                                  <button
                                    type="button"
                                    (click)="updateDqa(dp.id, 'rejected')"
                                    class="rounded border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-medium text-red-800 hover:bg-red-100"
                                  >
                                    Reject
                                  </button>
                                }
                              </div>
                            } @else {
                              <span class="text-[11px] text-slate-400">Read-only</span>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </section>

              @if (gov()!.audits.length > 0) {
                <section class="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 class="text-sm font-semibold text-slate-900 mb-3">Immutable Datapoint Audit Log (datapoint_audit)</h3>
                  <div class="space-y-2 text-xs font-mono">
                    @for (a of gov()!.audits; track a.id) {
                      <div class="flex items-center justify-between border-b border-slate-100 pb-1.5 text-slate-600">
                        <span>op={{ a.op }} · datapoint #{{ a.datapoint_id }} · by {{ a.changed_by }}</span>
                        <span>{{ a.changed_at.slice(0, 19) }}</span>
                      </div>
                    }
                  </div>
                </section>
              }
            </div>
          }
        }

        @case ('privacy') {
          @if (gov()) {
            <div class="space-y-6">
              <!-- Beneficiaries & Consent Masking -->
              <section class="rounded-xl border border-slate-200 bg-white p-5">
                <h2 class="text-base font-semibold text-slate-900">Beneficiary Registry &amp; Consent Enforcement</h2>
                <p class="text-xs text-slate-500 mt-0.5 mb-4">
                  Active policy: {{ gov()!.redactionManifest.pii_visibility }}
                </p>

                @if (gov()!.beneficiaries.length === 0) {
                  <div class="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                    Beneficiary records are fully suppressed for the <span class="font-medium text-slate-900">{{ state.activeRole() }}</span> role.
                  </div>
                } @else {
                  <div class="overflow-x-auto rounded-lg border border-slate-200">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th class="py-2 px-3">External Ref (PII Masked Check)</th>
                          <th class="py-2 px-3">Type &amp; Location</th>
                          <th class="py-2 px-3">Consent Status</th>
                          <th class="py-2 px-3">Legal Basis</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200">
                        @for (b of gov()!.beneficiaries; track b.id) {
                          <tr>
                            <td class="py-2 px-3 font-mono font-medium text-slate-900">{{ b.external_ref }}</td>
                            <td class="py-2 px-3 text-slate-700">{{ b.btype }} · {{ b.admin1 }}, {{ b.country }}</td>
                            <td class="py-2 px-3 font-mono" [class]="b.consent_status === 'granted' ? 'text-emerald-700' : 'text-red-700'">
                              {{ b.consent_status }}
                            </td>
                            <td class="py-2 px-3 text-slate-600">{{ b.legal_basis }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              </section>

              <!-- AAP Complaints -->
              <section class="rounded-xl border border-slate-200 bg-white p-5">
                <h2 class="text-base font-semibold text-slate-900">Accountability to Affected Populations (complaint)</h2>
                <div class="mt-3 space-y-2 text-xs">
                  @for (c of gov()!.complaints; track c.id) {
                    <div class="rounded-lg border border-slate-200 p-3 flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
                      <div>
                        <span class="font-mono font-semibold text-slate-900">{{ c.ref }}</span>
                        <span class="text-slate-500"> · {{ c.category }} · {{ c.channel }} · {{ c.received_at }}</span>
                        <p class="mt-1 text-slate-700">{{ c.description }}</p>
                      </div>
                      <span class="font-mono text-slate-700 shrink-0">{{ c.status }} ({{ c.severity }})</span>
                    </div>
                  }
                </div>
              </section>

              <!-- Admin-Only Safeguarding & DPO Registers -->
              <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <h2 class="text-base font-semibold text-slate-900">
                  Safeguarding Incidents &amp; Data Protection Registers
                </h2>
                @if (state.activeRole() !== 'admin') {
                  <div class="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                    Safeguarding incidents (<span class="font-mono">victim_ref</span>), data breach logs, and retention schedules are strictly restricted to the <span class="font-medium text-slate-900">Admin / Data Protection Officer</span> role.
                  </div>
                } @else {
                  <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                    <div class="rounded-lg border border-slate-200 p-4 space-y-2">
                      <div class="font-semibold text-slate-900">Safeguarding Incidents (Admin Only)</div>
                      @for (sg of gov()!.safeguardingIncidents; track sg.id) {
                        <div class="border-t border-slate-100 pt-2">
                          <div class="font-mono text-red-700 font-semibold">{{ sg.ref }} · {{ sg.severity }} · {{ sg.status }}</div>
                          <div class="text-slate-800">{{ sg.category }}</div>
                          <div class="font-mono text-slate-500">Victim Ref: {{ sg.victim_ref }} · Referred: {{ sg.referred_to }}</div>
                        </div>
                      }
                    </div>
                    <div class="rounded-lg border border-slate-200 p-4 space-y-2">
                      <div class="font-semibold text-slate-900">PII Register &amp; Data Breaches</div>
                      @for (pii of gov()!.piiRegister; track pii.id) {
                        <div class="border-t border-slate-100 pt-2">
                          <div class="font-medium text-slate-900">{{ pii.data_class }} · {{ pii.lawful_basis }}</div>
                          <div class="font-mono text-slate-500">DPO Reviewed: {{ pii.dpo_reviewed ? 'Yes' : 'Pending' }} — {{ pii.note }}</div>
                        </div>
                      }
                      @for (br of gov()!.dataBreaches; track br.id) {
                        <div class="border-t border-slate-100 pt-2 text-amber-800">
                          Breach {{ br.ref }} ({{ br.detected_at }}): {{ br.affected_records }} records · {{ br.status }} — {{ br.mitigation }}
                        </div>
                      }
                    </div>
                  </div>
                }
              </section>
            </div>
          }
        }
      }
    </div>
  `,
})
export class ReportsComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);
  readonly embedded = input<boolean>(false);

  readonly activeTab = signal<'studio' | 'dqa' | 'privacy'>('studio');
  readonly targetReportRole = signal<UserRole>('project_manager');
  readonly report = signal<CustomizedReportPayload | null>(null);
  readonly gov = signal<GovernancePayload | null>(null);

  readonly tabs: {key: 'studio' | 'dqa' | 'privacy'; label: string}[] = [
    {key: 'studio', label: 'Stakeholder Report Studio'},
    {key: 'dqa', label: 'DQA & Audit Queue'},
    {key: 'privacy', label: 'AAP, Consent & Safeguarding'},
  ];

  readonly roleTemplates: {role: UserRole; label: string}[] = [
    {role: 'donor', label: 'Donor'},
    {role: 'project_manager', label: 'Project Manager'},
    {role: 'data_entry', label: 'Field Staff'},
    {role: 'finance', label: 'Finance'},
    {role: 'evaluator', label: 'Evaluator'},
    {role: 'admin', label: 'Admin'},
    {role: 'viewer', label: 'Beneficiary & Community'},
  ];

  constructor() {
    effect(() => {
      this.state.dataVersion();
      const role = this.state.activeRole();
      this.state.activeRegion();
      this.state.activeCurrency();
      if (role !== 'admin') {
        this.targetReportRole.set(role);
      }
      void this.loadAll();
    });
  }

  async loadAll(): Promise<void> {
    try {
      const [rep, govRes] = await Promise.all([
        firstValueFrom(
          this.http.get<CustomizedReportPayload>('/api/reports/generate', {
            headers: this.state.headers(),
            params: this.state.queryParams({templateRole: this.targetReportRole()}),
          }),
        ),
        firstValueFrom(
          this.http.get<GovernancePayload>('/api/governance', {
            headers: this.state.headers(),
            params: this.state.queryParams(),
          }),
        ),
      ]);
      this.report.set(rep);
      this.gov.set(govRes);
    } catch {
      this.state.notify('Failed to compile stakeholder report or governance view.', 'error');
    }
  }

  selectReportRole(role: UserRole): void {
    this.targetReportRole.set(role);
    void this.loadAll();
  }

  async updateDqa(id: number, status: 'approved' | 'rejected'): Promise<void> {
    try {
      await firstValueFrom(
        this.http.post(`/api/datapoints/${id}/dqa`, {status}, {headers: this.state.headers()}),
      );
      this.state.notify(`Datapoint #${id} transitioned to ${status}.`);
      this.state.bumpVersion();
    } catch {
      this.state.notify('Permission denied for DQA transition.', 'error');
    }
  }

  exportJsonReport(): void {
    const r = this.report();
    if (!r) return;
    const blob = new Blob([JSON.stringify(r, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meridian-report-${r.role}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.state.notify(`Downloaded redacted JSON report for ${r.role}.`);
  }

  exportCsvReport(): void {
    const r = this.report();
    if (!r) return;
    const header = 'Project,IndicatorCode,IndicatorName,Target,Actual,PctAchieved,Status';
    const lines = r.indicators.map(
      (i) =>
        `"${i.project_code}","${i.indicator_code}","${i.indicator_name}",${i.target_value ?? ''},${i.actual_value ?? ''},${i.pct_achieved},"${i.status}"`,
    );
    const csv = [header, ...lines].join('\n');
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meridian-report-${r.role}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.state.notify(`Downloaded CSV indicator report for ${r.role}.`);
  }

  printReport(): void {
    window.print();
  }
}
