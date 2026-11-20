import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, effect, inject, signal, viewChild} from '@angular/core';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {RedactionManifest, WorkspaceState} from '../../core/workspace-state';
import {AccessAuditLogComponent} from './access-audit-log';
import {GenerateReportComponent} from './generate-report';
import {ReportsComponent} from '../reports/reports';
import {SpecExplorerComponent} from '../spec-explorer/spec-explorer';

interface GovernancePayload {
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
    resolution?: string | null;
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
  dataBreaches: {id: number; ref: string; detected_at: string; affected_records: number; status: string; mitigation: string}[];
  redactionManifest: RedactionManifest;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-governance',
  imports: [
    ReactiveFormsModule,
    MatIconModule,
    AccessAuditLogComponent,
    GenerateReportComponent,
    ReportsComponent,
    SpecExplorerComponent,
  ],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between no-print">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
            Accountability, Reports &amp; Architecture
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Consent withdrawal auto-masking, role-scoped Access Audit Log, AAP feedback desk, stakeholder reports, and PostgreSQL/.NET 11 specification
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
        <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3 no-print">
          <span>{{ ruleError() }}</span>
          <button type="button" (click)="ruleError.set(null)" class="text-red-700 hover:text-red-900 font-medium">Dismiss</button>
        </div>
      }

      @switch (activeTab()) {
        @case ('aap') {
          @if (gov(); as g) {
            <div class="space-y-6">
              <!-- Beneficiary Consent & Live Auto-Masking -->
              <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div>
                  <h2 class="text-base font-semibold text-slate-900">
                    Beneficiary Registry &amp; Consent Withdrawal Auto-Masking
                  </h2>
                  <p class="text-xs text-slate-500 mt-0.5">
                    Active policy: {{ g.redactionManifest.pii_visibility }} — Withdrawing consent immediately masks identifiers to BEN-TOKEN-XXXX across all views
                  </p>
                </div>

                @if (g.beneficiaries.length === 0) {
                  <div class="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                    Beneficiary records are suppressed for the <span class="font-medium text-slate-900">{{ state.activeRole() }}</span> role.
                  </div>
                } @else {
                  <div class="overflow-x-auto rounded-lg border border-slate-200">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th class="py-2 px-3">External Ref (Masked on Withdrawal)</th>
                          <th class="py-2 px-3">Type &amp; Location</th>
                          <th class="py-2 px-3">Legal Basis</th>
                          <th class="py-2 px-3">Consent Status</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200">
                        @for (b of g.beneficiaries; track b.id) {
                          <tr>
                            <td class="py-2.5 px-3 font-mono font-semibold text-slate-900">{{ b.external_ref }}</td>
                            <td class="py-2.5 px-3 text-slate-700">{{ b.btype }} · {{ b.admin1 }}, {{ b.country }}</td>
                            <td class="py-2.5 px-3 text-slate-600">{{ b.legal_basis }}</td>
                            <td class="py-2.5 px-3">
                              @if (state.activeRole() === 'admin' || state.activeRole() === 'project_manager') {
                                <select
                                  [attr.aria-label]="'Consent status for ' + b.external_ref"
                                  [value]="b.consent_status"
                                  (change)="updateConsent(b.id, $event)"
                                  class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs text-slate-900"
                                >
                                  <option value="granted">granted</option>
                                  <option value="withdrawn">withdrawn</option>
                                  <option value="refused">refused</option>
                                </select>
                              } @else {
                                <span class="font-mono" [class]="b.consent_status === 'granted' ? 'text-emerald-700' : 'text-red-700'">
                                  {{ b.consent_status }}
                                </span>
                              }
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              </section>

              <!-- AAP Complaints & New Feedback Submission -->
              <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                  <h2 class="text-base font-semibold text-slate-900">Accountability to Affected Populations (complaint)</h2>
                  <div class="space-y-2.5 text-xs">
                    @for (c of g.complaints; track c.id) {
                      <div class="rounded-lg border border-slate-200 p-3.5 space-y-2">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <span class="font-mono font-semibold text-slate-900">
                            {{ c.ref }} · {{ c.category }} · {{ c.channel }} · {{ c.received_at }}
                          </span>
                          @if (state.activeRole() === 'admin' || state.activeRole() === 'project_manager') {
                            <select
                              [attr.aria-label]="'Complaint status for ' + c.ref"
                              [value]="c.status"
                              (change)="updateComplaintStatus(c.id, $event)"
                              class="h-7 rounded border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900"
                            >
                              <option value="received">received</option>
                              <option value="triaged">triaged</option>
                              <option value="investigating">investigating</option>
                              <option value="resolved">resolved</option>
                              <option value="closed">closed</option>
                            </select>
                          } @else {
                            <span class="font-mono text-slate-700">{{ c.status }} ({{ c.severity }})</span>
                          }
                        </div>
                        <p class="text-slate-700">{{ c.description }}</p>
                        @if (c.resolution) {
                          <p class="text-emerald-800">Resolution: {{ c.resolution }}</p>
                        }
                      </div>
                    }
                  </div>
                </section>

                <section class="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                  <h2 class="text-base font-semibold text-slate-900">Submit Community Feedback / Grievance</h2>
                  <form [formGroup]="complaintForm" (ngSubmit)="submitComplaint()" class="space-y-3 text-xs">
                    <div class="grid grid-cols-2 gap-2">
                      <div>
                        <label for="aap-cat" class="block text-slate-600 mb-1">Category</label>
                        <select id="aap-cat" formControlName="category" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                          <option value="feedback">feedback</option>
                          <option value="service_quality">service_quality</option>
                          <option value="eligibility">eligibility</option>
                          <option value="access">access</option>
                          <option value="safeguarding">safeguarding (isolated)</option>
                        </select>
                      </div>
                      <div>
                        <label for="aap-chan" class="block text-slate-600 mb-1">Channel</label>
                        <select id="aap-chan" formControlName="channel" class="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900">
                          <option value="digital">digital</option>
                          <option value="hotline">hotline</option>
                          <option value="sms">sms</option>
                          <option value="community_desk">community_desk</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label for="aap-desc" class="block text-slate-600 mb-1">Feedback / Grievance Description</label>
                      <textarea id="aap-desc" rows="3" formControlName="description" class="w-full rounded-lg border border-slate-300 p-2.5 text-slate-900"></textarea>
                    </div>
                    <button
                      type="submit"
                      [disabled]="submittingComplaint()"
                      class="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      <mat-icon class="!text-base !w-4 !h-4">forum</mat-icon>
                      Log AAP Ticket
                    </button>
                  </form>
                </section>
              </div>

              <!-- Admin-Only Safeguarding & DPO Vault -->
              <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <h2 class="text-base font-semibold text-slate-900">
                  Safeguarding Incidents &amp; Data Protection Vault (Admin / DPO Only)
                </h2>
                @if (state.activeRole() !== 'admin') {
                  <div class="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                    Safeguarding incidents (<span class="font-mono">victim_ref</span>), PII registers, and data breach logs are strictly restricted to the <span class="font-medium text-slate-900">Admin / DPO</span> role.
                  </div>
                } @else {
                  <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                    <div class="rounded-lg border border-slate-200 p-4 space-y-2">
                      <div class="font-semibold text-slate-900">Safeguarding Incidents</div>
                      @for (sg of g.safeguardingIncidents; track sg.id) {
                        <div class="border-t border-slate-100 pt-2">
                          <div class="font-mono text-red-700 font-semibold">{{ sg.ref }} · {{ sg.severity }} · {{ sg.status }}</div>
                          <div class="text-slate-800">{{ sg.category }}</div>
                          <div class="font-mono text-slate-500">Victim Ref: {{ sg.victim_ref }} · Referred: {{ sg.referred_to }}</div>
                        </div>
                      }
                    </div>
                    <div class="rounded-lg border border-slate-200 p-4 space-y-2">
                      <div class="font-semibold text-slate-900">PII Register &amp; Data Breaches</div>
                      @for (pii of g.piiRegister; track pii.id) {
                        <div class="border-t border-slate-100 pt-2">
                          <div class="font-medium text-slate-900">{{ pii.data_class }} · {{ pii.lawful_basis }}</div>
                          <div class="font-mono text-slate-500">DPO Reviewed: {{ pii.dpo_reviewed ? 'Yes' : 'Pending' }} — {{ pii.note }}</div>
                        </div>
                      }
                      @for (br of g.dataBreaches; track br.id) {
                        <div class="border-t border-slate-100 pt-2 text-amber-800">
                          Breach {{ br.ref }} ({{ br.detected_at }}): {{ br.affected_records }} records · {{ br.status }} — {{ br.mitigation }}
                        </div>
                      }
                    </div>
                  </div>
                }
              </section>

              <!-- Role-Filtered Generate Report Utility (IATI v2.03 XML & PDF Summary) -->
              <app-generate-report (exported)="onReportExported()" />

              <!-- Active Role Access Audit Log Widget -->
              <app-access-audit-log />
            </div>
          }
        }

        @case ('reports') {
          <app-reports [embedded]="true" />
        }

        @case ('spec') {
          <app-spec-explorer [embedded]="true" />
        }
      }
    </div>
  `,
})
export class GovernanceComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);
  private readonly auditLog = viewChild(AccessAuditLogComponent);

  readonly activeTab = signal<'aap' | 'reports' | 'spec'>('aap');
  readonly gov = signal<GovernancePayload | null>(null);
  readonly ruleError = signal<string | null>(null);
  readonly submittingComplaint = signal<boolean>(false);

  readonly tabs: {key: 'aap' | 'reports' | 'spec'; label: string}[] = [
    {key: 'aap', label: 'Consent & AAP Desk'},
    {key: 'reports', label: 'Stakeholder Reports & IATI'},
    {key: 'spec', label: 'PostgreSQL & .NET 11 Spec'},
  ];

  readonly complaintForm = new FormGroup({
    category: new FormControl<string>('feedback', {nonNullable: true}),
    channel: new FormControl<string>('digital', {nonNullable: true}),
    description: new FormControl<string>('', {nonNullable: true, validators: [Validators.required]}),
  });

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      void this.loadGov();
    });
  }

  async loadGov(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<GovernancePayload>('/api/governance', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.gov.set(res);
    } catch {
      this.state.notify('Failed to load governance controls.', 'error');
    }
  }

  async updateConsent(benId: number, event: Event): Promise<void> {
    const consent_status = (event.target as HTMLSelectElement).value;
    try {
      await firstValueFrom(
        this.http.patch(`/api/beneficiaries/${benId}/consent`, {consent_status}, {headers: this.state.headers()}),
      );
      this.state.notify(`Beneficiary #${benId} consent set to ${consent_status}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to update beneficiary consent.');
    }
  }

  async submitComplaint(): Promise<void> {
    if (this.complaintForm.invalid) return;
    this.submittingComplaint.set(true);
    try {
      const v = this.complaintForm.getRawValue();
      await firstValueFrom(
        this.http.post(
          '/api/complaints',
          {
            project_id: 1,
            category: v.category,
            severity: v.category === 'safeguarding' ? 'critical' : 'medium',
            channel: v.channel,
            description: v.description,
            consent_to_share: v.category !== 'safeguarding',
          },
          {headers: this.state.headers()},
        ),
      );
      this.complaintForm.patchValue({description: ''});
      this.state.notify('Logged AAP feedback ticket.');
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Failed to submit AAP feedback.');
    } finally {
      this.submittingComplaint.set(false);
    }
  }

  async updateComplaintStatus(compId: number, event: Event): Promise<void> {
    const status = (event.target as HTMLSelectElement).value;
    try {
      await firstValueFrom(
        this.http.patch(
          `/api/complaints/${compId}`,
          {status, resolution: status === 'resolved' || status === 'closed' ? 'Resolved with field follow-up' : undefined},
          {headers: this.state.headers()},
        ),
      );
      this.state.notify(`Updated AAP ticket status to ${status}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to update complaint ticket.');
    }
  }

  onReportExported(): void {
    void this.auditLog()?.loadAudit();
  }

  private handleError(err: unknown, fallback: string): void {
    const httpErr = err as HttpErrorResponse;
    const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? fallback;
    this.ruleError.set(msg);
    this.state.notify(msg, 'error');
  }
}
