import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, computed, effect, inject, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {RedactionManifest, WorkspaceState} from '../../core/workspace-state';
import {DataTablesComponent} from '../data-tables/data-tables';
import {IatiSchemaMapperComponent} from '../iati-mapper/iati-mapper';

interface CollectionRoundItem {
  id: number;
  project_id: number;
  round: string;
  instrument_name: string;
  mode: string;
  enumerator: string;
  target_n: number;
  achieved_n: number;
  response_rate: number;
  status: string;
}

interface DqaQueueItem {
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
  evidence_document_ids?: number[];
  evidence_verified?: boolean;
  evidence_titles?: string[];
}

interface BeneficiaryConsentItem {
  id: number;
  external_ref: string;
  btype: string;
  country: string;
  admin1: string;
  consent_status: 'granted' | 'withdrawn' | 'refused';
  legal_basis: string;
  safeguarding_concern: boolean;
}

interface AuditEntry {
  id: number;
  datapoint_id: number;
  op: string;
  changed_at: string;
  changed_by: string;
  old_row: Record<string, unknown> | null;
  new_row: Record<string, unknown> | null;
}

interface EvidenceDoc {
  id: number;
  title: string;
  access: string;
  category?: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-data-ops',
  imports: [DecimalPipe, MatIconModule, DataTablesComponent, IatiSchemaMapperComponent],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
            Data Operations, DQA &amp; IATI Mapping
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Field survey rounds, multi-NGO normalization, document-verified DQA &amp; PII auto-masking compliance, and drag-and-drop IATI v2.03 schema mapping
          </p>
        </div>

        <div class="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 self-start">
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
          <span><span class="font-semibold">DQA Gate Violation:</span> {{ ruleError() }}</span>
          <button type="button" (click)="ruleError.set(null)" class="text-red-700 hover:text-red-900 font-medium">Dismiss</button>
        </div>
      }

      @switch (activeTab()) {
        @case ('rounds') {
          <section class="rounded-xl border border-slate-200 bg-white">
            <div class="p-5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 class="text-base font-semibold text-slate-900">Field Collection Rounds (collection_round)</h2>
                <p class="text-xs text-slate-500 mt-0.5">
                  Track enumerator target N vs. achieved N across CAPI/CATI/FGDs and update collection status
                </p>
              </div>
              <span class="text-xs font-mono text-slate-500">{{ rounds().length }} active round(s)</span>
            </div>

            <div class="divide-y divide-slate-200">
              @for (rd of rounds(); track rd.id) {
                <div class="p-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div class="space-y-1">
                    <div class="text-xs font-mono text-teal-800">{{ rd.round }} · {{ rd.mode }} · Lead: {{ rd.enumerator }}</div>
                    <div class="text-sm font-semibold text-slate-900">{{ rd.instrument_name }}</div>
                    <div class="text-xs font-mono tabular-nums text-slate-600">
                      Achieved: {{ rd.achieved_n | number }} / {{ rd.target_n | number }} ({{ rd.response_rate }}% response rate)
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <label [for]="'rd-n-' + rd.id" class="text-xs text-slate-600">Achieved N:</label>
                    <input
                      [id]="'rd-n-' + rd.id"
                      type="number"
                      min="0"
                      [value]="rd.achieved_n"
                      [disabled]="!canIngest()"
                      (change)="updateRoundAchieved(rd.id, $event)"
                      class="w-24 h-8 rounded-lg border border-slate-300 px-2.5 text-xs font-mono tabular-nums text-slate-900 disabled:opacity-50"
                    />
                    <label [for]="'rd-st-' + rd.id" class="sr-only">Round Status</label>
                    <select
                      [id]="'rd-st-' + rd.id"
                      [value]="rd.status"
                      [disabled]="!canIngest()"
                      (change)="updateRoundStatus(rd.id, $event)"
                      class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono text-slate-900 disabled:opacity-50"
                    >
                      <option value="planned">planned</option>
                      <option value="in_progress">in_progress</option>
                      <option value="completed">completed</option>
                    </select>
                  </div>
                </div>
              }
            </div>
          </section>
        }

        @case ('normalize') {
          <app-data-tables [embedded]="true" />
        }

        @case ('dqa') {
          <div class="space-y-6">
            <!-- DQA Validation Summary Strip (Document Verification & PII Compliance) -->
            <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="DQA validation metrics">
              <div class="rounded-xl border border-slate-200 bg-white p-5">
                <div class="text-xs font-medium text-slate-500">Scoped DQA Queue</div>
                <div class="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {{ dqaQueue().length }}
                </div>
                <div class="mt-1.5 text-xs text-slate-500">Datapoints visible for {{ state.activeRole() }}</div>
              </div>

              <div class="rounded-xl border border-slate-200 bg-white p-5">
                <div class="text-xs font-medium text-slate-500">Document Verified</div>
                <div class="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
                  {{ dqaSummary().docVerified }}
                </div>
                <div class="mt-1.5 text-xs text-slate-500">Linked to cleared evidence files</div>
              </div>

              <div class="rounded-xl border border-slate-200 bg-white p-5">
                <div class="text-xs font-medium text-slate-500">Missing Evidence (Blocked)</div>
                <div
                  class="mt-2 text-2xl font-semibold font-mono tabular-nums"
                  [class]="dqaSummary().missingDoc > 0 ? 'text-amber-700' : 'text-slate-900'"
                >
                  {{ dqaSummary().missingDoc }}
                </div>
                <div class="mt-1.5 text-xs text-slate-500">Requires document link before approval</div>
              </div>

              <div class="rounded-xl border border-slate-200 bg-white p-5">
                <div class="text-xs font-medium text-slate-500">PII Auto-Masking Policy</div>
                <div
                  class="mt-2 text-lg font-semibold font-mono"
                  [class]="strictPiiAutoMasking() ? 'text-teal-800' : 'text-slate-900'"
                >
                  {{ strictPiiAutoMasking() ? 'Strict Tokenized' : 'Consent-Gated' }}
                </div>
                <div class="mt-1.5 text-xs text-slate-500 truncate">
                  {{ redactionManifest()?.pii_visibility ?? 'Active policy enforced' }}
                </div>
              </div>
            </section>

            <!-- DQA Validation Panel & PII Auto-Masking Compliance Toggles -->
            <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <h2 class="text-base font-semibold text-slate-900">
                    PII Compliance &amp; Auto-Masking Control Panel
                  </h2>
                  <p class="text-xs text-slate-500 mt-0.5">
                    Toggle global PII tokenization or per-beneficiary consent withdrawal to auto-mask identifiers to BEN-TOKEN-XXXX across DQA and reports
                  </p>
                </div>

                <!-- Global Auto-Masking Toggle Switch -->
                <div class="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2">
                  <span class="text-xs font-medium text-slate-800">Enforce Global PII Auto-Masking</span>
                  <button
                    type="button"
                    role="switch"
                    [attr.aria-checked]="strictPiiAutoMasking()"
                    [disabled]="state.activeRole() !== 'admin' && state.activeRole() !== 'project_manager'"
                    (click)="toggleGlobalPiiMasking()"
                    class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none disabled:opacity-40"
                    [class]="strictPiiAutoMasking() ? 'bg-teal-700' : 'bg-slate-300'"
                  >
                    <span class="sr-only">Toggle Global PII Auto-Masking</span>
                    <span
                      class="pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition"
                      [class]="strictPiiAutoMasking() ? 'translate-x-5' : 'translate-x-0'"
                    ></span>
                  </button>
                </div>
              </div>

              @if (beneficiaries().length === 0) {
                <div class="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  Beneficiary identifiers are completely suppressed for the <span class="font-medium text-slate-900">{{ state.activeRole() }}</span> role (zero PII exposure).
                </div>
              } @else {
                <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  @for (b of beneficiaries(); track b.id) {
                    <div class="rounded-lg border border-slate-200 p-3.5 flex items-start justify-between gap-3">
                      <div class="min-w-0 space-y-1">
                        <div class="font-mono font-semibold text-slate-900 truncate">
                          {{ b.external_ref }}
                        </div>
                        <div class="text-slate-600">
                          {{ b.btype }} · {{ b.admin1 }}, {{ b.country }}
                        </div>
                        <div
                          class="font-mono text-[11px] font-medium"
                          [class]="isBeneficiaryMasked(b) ? 'text-teal-800' : 'text-amber-700'"
                        >
                          {{ isBeneficiaryMasked(b) ? 'Auto-Masked (BEN-TOKEN)' : 'Unmasked (Consent Granted)' }}
                        </div>
                      </div>

                      <div class="flex flex-col items-end gap-1 shrink-0">
                        <button
                          type="button"
                          role="switch"
                          [attr.aria-checked]="b.consent_status !== 'granted'"
                          [disabled]="state.activeRole() !== 'admin' && state.activeRole() !== 'project_manager'"
                          (click)="toggleBeneficiaryMask(b)"
                          [attr.aria-label]="'Toggle PII auto-masking for ' + b.external_ref"
                          class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-40"
                          [class]="b.consent_status !== 'granted' || strictPiiAutoMasking() ? 'bg-teal-700' : 'bg-slate-300'"
                        >
                          <span
                            class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition"
                            [class]="b.consent_status !== 'granted' || strictPiiAutoMasking() ? 'translate-x-4' : 'translate-x-0'"
                          ></span>
                        </button>
                        <span class="text-[10px] font-mono text-slate-500">
                          consent: {{ b.consent_status }}
                        </span>
                      </div>
                    </div>
                  }
                </div>
              }
            </section>

            <!-- DQA Document Verification & Evidence Gate Queue -->
            <section class="rounded-xl border border-slate-200 bg-white">
              <div class="p-5 border-b border-slate-200 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <h2 class="text-base font-semibold text-slate-900">
                    DQA Validation &amp; Document Verification Queue
                  </h2>
                  <p class="text-xs text-slate-500 mt-0.5">
                    Approval strictly requires a verified evidence document link (datapoint_evidence); transitions without evidence are blocked (422)
                  </p>
                </div>

                <div class="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 self-start">
                  @for (f of dqaFilters; track f.key) {
                    <button
                      type="button"
                      (click)="dqaFilter.set(f.key)"
                      class="px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap"
                      [class]="dqaFilter() === f.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'"
                    >
                      {{ f.label }}
                    </button>
                  }
                </div>
              </div>

              <div class="overflow-x-auto">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                      <th class="py-2.5 px-4">Indicator &amp; Lineage</th>
                      <th class="py-2.5 px-3">Disaggregation &amp; Value</th>
                      <th class="py-2.5 px-3">Document Verification</th>
                      <th class="py-2.5 px-3">DQA Status</th>
                      <th class="py-2.5 px-3">Attach Evidence Doc</th>
                      <th class="py-2.5 px-4 text-right">DQA Decision</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-200">
                    @for (dp of filteredDqaQueue(); track dp.id) {
                      <tr>
                        <td class="py-2.5 px-4">
                          <div class="font-medium text-slate-900">{{ dp.indicator_title }}</div>
                          <div class="text-[11px] font-mono text-slate-500">
                            #{{ dp.id }} · {{ dp.kind }} · {{ dp.period_label }} · {{ dp.source_system }}
                          </div>
                        </td>
                        <td class="py-2.5 px-3">
                          <div class="text-slate-700">{{ dp.disagg_label }} · {{ dp.location_name }}</div>
                          <div class="font-mono tabular-nums font-semibold text-slate-900">
                            {{ dp.value_num !== null ? (dp.value_num | number) : '—' }} {{ dp.unit }}
                          </div>
                        </td>
                        <td class="py-2.5 px-3">
                          @if (hasEvidenceLink(dp)) {
                            <div class="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <mat-icon class="!text-sm !w-4 !h-4">verified</mat-icon>
                              Document Verified
                            </div>
                            @if (dp.evidence_titles && dp.evidence_titles.length > 0) {
                              <div class="text-[11px] text-slate-500 truncate max-w-[180px]">
                                {{ dp.evidence_titles[0] }}
                              </div>
                            }
                          } @else {
                            <div class="inline-flex items-center gap-1 font-medium text-amber-700">
                              <mat-icon class="!text-sm !w-4 !h-4">link_off</mat-icon>
                              Unverified (No Doc)
                            </div>
                            <div class="text-[11px] text-slate-500">Approval gated</div>
                          }
                        </td>
                        <td class="py-2.5 px-3 font-mono">
                          <span
                            [class]="dp.dqa_status === 'approved' ? 'text-emerald-700 font-semibold' : dp.dqa_status === 'rejected' ? 'text-red-700 font-semibold' : 'text-amber-700 font-medium'"
                          >
                            {{ dp.dqa_status }}
                          </span>
                        </td>
                        <td class="py-2.5 px-3">
                          <label [for]="'ev-doc-' + dp.id" class="sr-only">Attach evidence document</label>
                          <select
                            [id]="'ev-doc-' + dp.id"
                            [value]="selectedDocFor(dp.id, dp.evidence_document_ids)"
                            (change)="setSelectedDoc(dp.id, $event)"
                            class="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px] text-slate-900 max-w-[190px]"
                          >
                            <option value="">None attached (tests 422 gate)</option>
                            @for (doc of documents(); track doc.id) {
                              <option [value]="doc.id">#{{ doc.id }} {{ doc.title }}</option>
                            }
                          </select>
                        </td>
                        <td class="py-2.5 px-4 text-right whitespace-nowrap">
                          @if (state.activeRole() === 'admin' || state.activeRole() === 'project_manager') {
                            <div class="inline-flex items-center gap-1.5">
                              @if (dp.dqa_status !== 'approved') {
                                <button
                                  type="button"
                                  (click)="transitionDqa(dp.id, 'approved')"
                                  class="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                                >
                                  Approve
                                </button>
                              }
                              @if (dp.dqa_status !== 'rejected') {
                                <button
                                  type="button"
                                  (click)="transitionDqa(dp.id, 'rejected')"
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

            @if (audits().length > 0) {
              <section class="rounded-xl border border-slate-200 bg-white p-5">
                <h3 class="text-sm font-semibold text-slate-900 mb-3">
                  Immutable Datapoint Audit Log (datapoint_audit)
                </h3>
                <div class="space-y-2 text-xs font-mono">
                  @for (a of audits(); track a.id) {
                    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 text-slate-600">
                      <span>op={{ a.op }} · datapoint #{{ a.datapoint_id }} · by {{ a.changed_by }}</span>
                      <span class="text-slate-500">{{ a.changed_at.slice(0, 19) }}</span>
                    </div>
                  }
                </div>
              </section>
            }
          </div>
        }

        @case ('mapper') {
          <app-iati-mapper [embedded]="true" />
        }
      }
    </div>
  `,
})
export class DataOpsComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);

  readonly activeTab = signal<'rounds' | 'normalize' | 'dqa' | 'mapper'>('dqa');
  readonly dqaFilter = signal<'all' | 'missing_doc' | 'pending' | 'approved' | 'rejected'>('all');
  readonly canIngest = signal<boolean>(true);
  readonly rounds = signal<CollectionRoundItem[]>([]);
  readonly documents = signal<EvidenceDoc[]>([]);
  readonly dqaQueue = signal<DqaQueueItem[]>([]);
  readonly beneficiaries = signal<BeneficiaryConsentItem[]>([]);
  readonly strictPiiAutoMasking = signal<boolean>(false);
  readonly redactionManifest = signal<RedactionManifest | null>(null);
  readonly audits = signal<AuditEntry[]>([]);
  readonly selectedDocs = signal<Record<number, number | null>>({});
  readonly ruleError = signal<string | null>(null);

  readonly tabs: {key: 'rounds' | 'normalize' | 'dqa' | 'mapper'; label: string}[] = [
    {key: 'dqa', label: 'DQA Validation & PII'},
    {key: 'mapper', label: 'IATI Schema & Mapper'},
    {key: 'normalize', label: 'Multi-NGO Normalization'},
    {key: 'rounds', label: 'Collection Rounds'},
  ];

  readonly dqaFilters: {key: 'all' | 'missing_doc' | 'pending' | 'approved' | 'rejected'; label: string}[] = [
    {key: 'all', label: 'All'},
    {key: 'missing_doc', label: 'Missing Evidence'},
    {key: 'pending', label: 'Pending DQA'},
    {key: 'approved', label: 'Approved'},
    {key: 'rejected', label: 'Rejected'},
  ];

  readonly dqaSummary = computed(() => {
    const queue = this.dqaQueue();
    let docVerified = 0;
    let missingDoc = 0;
    for (const dp of queue) {
      if (this.hasEvidenceLink(dp)) {
        docVerified++;
      } else {
        missingDoc++;
      }
    }
    return {docVerified, missingDoc};
  });

  readonly filteredDqaQueue = computed(() => {
    const queue = this.dqaQueue();
    switch (this.dqaFilter()) {
      case 'missing_doc':
        return queue.filter((d) => !this.hasEvidenceLink(d));
      case 'pending':
        return queue.filter((d) => d.dqa_status === 'submitted' || d.dqa_status === 'draft' || d.dqa_status === 'verified');
      case 'approved':
        return queue.filter((d) => d.dqa_status === 'approved');
      case 'rejected':
        return queue.filter((d) => d.dqa_status === 'rejected');
      default:
        return queue;
    }
  });

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      void this.loadAll();
    });
  }

  async loadAll(): Promise<void> {
    try {
      const [presetsRes, govRes] = await Promise.all([
        firstValueFrom(
          this.http.get<{
            canIngest: boolean;
            collectionRounds: CollectionRoundItem[];
            documents: EvidenceDoc[];
          }>('/api/data-tables/presets', {
            headers: this.state.headers(),
            params: this.state.queryParams(),
          }),
        ),
        firstValueFrom(
          this.http.get<{
            dqaQueue: DqaQueueItem[];
            beneficiaries: BeneficiaryConsentItem[];
            strictPiiAutoMasking: boolean;
            redactionManifest: RedactionManifest;
            audits: AuditEntry[];
          }>('/api/governance', {
            headers: this.state.headers(),
            params: this.state.queryParams(),
          }),
        ),
      ]);
      this.canIngest.set(presetsRes.canIngest);
      this.rounds.set(presetsRes.collectionRounds);
      this.documents.set(presetsRes.documents);
      this.dqaQueue.set(govRes.dqaQueue);
      this.beneficiaries.set(govRes.beneficiaries);
      this.strictPiiAutoMasking.set(Boolean(govRes.strictPiiAutoMasking));
      this.redactionManifest.set(govRes.redactionManifest);
      this.audits.set(govRes.audits);
    } catch {
      this.state.notify('Failed to load Data Operations workspace.', 'error');
    }
  }

  hasEvidenceLink(dp: DqaQueueItem): boolean {
    return Boolean(dp.evidence_verified || (dp.evidence_document_ids && dp.evidence_document_ids.length > 0));
  }

  isBeneficiaryMasked(b: BeneficiaryConsentItem): boolean {
    return b.external_ref.startsWith('BEN-TOKEN-');
  }

  async toggleGlobalPiiMasking(): Promise<void> {
    const next = !this.strictPiiAutoMasking();
    try {
      await firstValueFrom(
        this.http.patch('/api/governance/pii-masking', {enabled: next}, {headers: this.state.headers()}),
      );
      this.state.notify(
        next ? 'Global PII auto-masking enabled across all views.' : 'Switched to consent-gated PII masking.',
      );
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to update PII auto-masking policy.');
    }
  }

  async toggleBeneficiaryMask(b: BeneficiaryConsentItem): Promise<void> {
    const nextStatus = b.consent_status === 'granted' ? 'withdrawn' : 'granted';
    try {
      await firstValueFrom(
        this.http.patch(
          `/api/beneficiaries/${b.id}/consent`,
          {consent_status: nextStatus},
          {headers: this.state.headers()},
        ),
      );
      this.state.notify(
        nextStatus === 'withdrawn'
          ? `Consent withdrawn for #${b.id}: identifier auto-masked to BEN-TOKEN.`
          : `Consent restored for #${b.id}.`,
      );
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to toggle beneficiary PII mask.');
    }
  }

  async updateRoundAchieved(roundId: number, event: Event): Promise<void> {
    const achieved_n = Number((event.target as HTMLInputElement).value);
    try {
      await firstValueFrom(
        this.http.patch(`/api/data-ops/rounds/${roundId}`, {achieved_n}, {headers: this.state.headers()}),
      );
      this.state.notify(`Updated collection round #${roundId} achieved N to ${achieved_n}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to update collection round.');
    }
  }

  async updateRoundStatus(roundId: number, event: Event): Promise<void> {
    const status = (event.target as HTMLSelectElement).value;
    try {
      await firstValueFrom(
        this.http.patch(`/api/data-ops/rounds/${roundId}`, {status}, {headers: this.state.headers()}),
      );
      this.state.notify(`Updated collection round status to ${status}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'Unable to update round status.');
    }
  }

  selectedDocFor(dpId: number, existingIds?: number[]): string {
    const chosen = this.selectedDocs()[dpId];
    if (chosen !== undefined) return chosen ? String(chosen) : '';
    return existingIds && existingIds.length > 0 ? String(existingIds[0]) : '';
  }

  setSelectedDoc(dpId: number, event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.selectedDocs.update((m) => ({...m, [dpId]: val ? Number(val) : null}));
  }

  async transitionDqa(dpId: number, status: 'approved' | 'rejected'): Promise<void> {
    this.ruleError.set(null);
    const dp = this.dqaQueue().find((d) => d.id === dpId);
    const chosen = this.selectedDocs()[dpId];
    const evidenceDocumentId =
      chosen !== undefined ? chosen : (dp?.evidence_document_ids?.[0] ?? null);
    try {
      await firstValueFrom(
        this.http.post(
          `/api/datapoints/${dpId}/dqa`,
          {status, evidenceDocumentId},
          {headers: this.state.headers()},
        ),
      );
      this.state.notify(`Datapoint #${dpId} transitioned to ${status}.`);
      this.state.bumpVersion();
    } catch (err) {
      this.handleError(err, 'DQA transition blocked.');
    }
  }

  private handleError(err: unknown, fallback: string): void {
    const httpErr = err as HttpErrorResponse;
    const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? fallback;
    this.ruleError.set(msg);
    this.state.notify(msg, 'error');
  }
}
