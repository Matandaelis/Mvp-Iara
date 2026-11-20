import {HttpClient} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, effect, inject, input, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {FormControl, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';

interface PartnerPreset {
  id: string;
  name: string;
  source_system_code: string;
  project_id: number;
  indicator_id: number;
  format: 'csv' | 'json';
  description: string;
  sample_payload: string;
  default_mapping: {
    sex_col: string;
    age_col: string;
    disability_col: string;
    location_col: string;
    period_start_col: string;
    period_end_col: string;
    value_col: string;
    kind_col: string;
    currency_col: string;
  };
}

interface PreviewRow {
  rowIndex: number;
  raw: Record<string, string>;
  resolved: {
    indicator_id: number;
    indicator_code: string;
    kind: string;
    period_start: string;
    period_end: string;
    location_id: number | null;
    location_name: string;
    disagg_canonical_key: string;
    disagg_labels: string[];
    option_ids: number[];
    value_num: number | null;
    fx_note: string | null;
  };
  status: 'valid' | 'warning' | 'error';
  diagnostics: string[];
}

interface PreviewResult {
  headers: string[];
  previewRows: PreviewRow[];
  summary: {total: number; valid: number; warning: number; error: number};
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-data-tables',
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule],
  template: `
    <div class="space-y-6">
      @if (!embedded()) {
        <div class="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
              Data Tables &amp; Multi-NGO IATI Normalization
            </h1>
            <p class="mt-1 text-sm text-slate-600">
              Ingest disparate partner CSV/JSON workflows, resolve dim_option synonyms into immutable disagg_set keys, validate triggers, and sync to IATI v2.03
            </p>
          </div>
          @if (!canIngest()) {
            <div class="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Read-only role ({{ state.activeRole() }}): Dry-run inspection enabled · Commit locked
            </div>
          }
        </div>
      } @else if (!canIngest()) {
        <div class="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          Read-only role ({{ state.activeRole() }}): Dry-run inspection enabled · Commit locked
        </div>
      }

      <!-- Preset Selector Strip -->
      <section class="grid grid-cols-1 md:grid-cols-3 gap-4">
        @for (preset of presets(); track preset.id) {
          <button
            type="button"
            (click)="selectPreset(preset)"
            class="text-left rounded-xl border p-4 transition-colors"
            [class]="selectedPresetId() === preset.id
              ? 'border-teal-700 bg-teal-50/40'
              : 'border-slate-200 bg-white hover:bg-slate-50'"
          >
            <div class="text-xs font-mono text-slate-500">{{ preset.source_system_code }} · {{ preset.format.toUpperCase() }}</div>
            <div class="mt-1 text-sm font-semibold text-slate-900">{{ preset.name }}</div>
            <p class="mt-1 text-xs text-slate-600">{{ preset.description }}</p>
          </button>
        }
      </section>

      <!-- Step 1 & 2: Source Payload + Schema Column Mapping -->
      <section class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div class="flex items-center justify-between gap-4">
            <div>
              <h2 class="text-base font-semibold text-slate-900">1. Raw Partner Feed (CSV or JSON)</h2>
              <p class="text-xs text-slate-500">Edit rows directly to test validate_datapoint() and GiST overlap constraints</p>
            </div>
            <select
              [formControl]="indicatorControl"
              aria-label="Target indicator"
              class="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 max-w-xs"
            >
              @for (ind of indicators(); track ind.id) {
                <option [value]="ind.id">{{ ind.code }} — {{ ind.title }}</option>
              }
            </select>
          </div>

          <textarea
            [formControl]="payloadControl"
            rows="8"
            aria-label="Raw CSV or JSON partner payload"
            class="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs font-mono text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
          ></textarea>

          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="text-xs text-slate-500 font-mono">
              Target source_system: {{ selectedSourceCode() }}
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                (click)="runPreview()"
                [disabled]="previewLoading()"
                class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <mat-icon class="!text-base !w-4 !h-4">fact_check</mat-icon>
                Validate &amp; Normalize
              </button>
              <button
                type="button"
                (click)="commitRows()"
                [disabled]="!canIngest() || committing() || !previewResult() || validCommitCount() === 0"
                class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <mat-icon class="!text-base !w-4 !h-4">publish</mat-icon>
                Commit Valid Rows ({{ validCommitCount() }})
              </button>
            </div>
          </div>
        </div>

        <!-- Column Mapping Form -->
        <div class="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
          <h2 class="text-base font-semibold text-slate-900">2. Canonical Column Mapping</h2>
          <p class="text-xs text-slate-500 mt-0.5 mb-4">
            Maps partner column headers onto schema dimensions &amp; datapoint fields
          </p>
          <form [formGroup]="mappingForm" class="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label for="map-sex" class="block text-slate-600 mb-1">dim_category: sex</label>
              <input id="map-sex" formControlName="sex_col" class="w-full h-8 rounded-md border border-slate-300 px-2.5 font-mono text-slate-900" />
            </div>
            <div>
              <label for="map-age" class="block text-slate-600 mb-1">dim_category: age</label>
              <input id="map-age" formControlName="age_col" class="w-full h-8 rounded-md border border-slate-300 px-2.5 font-mono text-slate-900" />
            </div>
            <div>
              <label for="map-dis" class="block text-slate-600 mb-1">dim_category: disability</label>
              <input id="map-dis" formControlName="disability_col" class="w-full h-8 rounded-md border border-slate-300 px-2.5 font-mono text-slate-900" />
            </div>
            <div>
              <label for="map-loc" class="block text-slate-600 mb-1">location.ref</label>
              <input id="map-loc" formControlName="location_col" class="w-full h-8 rounded-md border border-slate-300 px-2.5 font-mono text-slate-900" />
            </div>
            <div>
              <label for="map-pstart" class="block text-slate-600 mb-1">period.start_date</label>
              <input id="map-pstart" formControlName="period_start_col" class="w-full h-8 rounded-md border border-slate-300 px-2.5 font-mono text-slate-900" />
            </div>
            <div>
              <label for="map-pend" class="block text-slate-600 mb-1">period.end_date</label>
              <input id="map-pend" formControlName="period_end_col" class="w-full h-8 rounded-md border border-slate-300 px-2.5 font-mono text-slate-900" />
            </div>
            <div>
              <label for="map-val" class="block text-slate-600 mb-1">datapoint.value_num</label>
              <input id="map-val" formControlName="value_col" class="w-full h-8 rounded-md border border-slate-300 px-2.5 font-mono text-slate-900" />
            </div>
            <div>
              <label for="map-kind" class="block text-slate-600 mb-1">datapoint.kind</label>
              <input id="map-kind" formControlName="kind_col" class="w-full h-8 rounded-md border border-slate-300 px-2.5 font-mono text-slate-900" />
            </div>
          </form>
        </div>
      </section>

      <!-- Step 3: Normalized Dry-Run Results & Trigger Diagnostics -->
      @if (previewResult()) {
        <section class="rounded-xl border border-slate-200 bg-white">
          <div class="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 class="text-base font-semibold text-slate-900">
                3. Normalization &amp; PostgreSQL Trigger Dry-Run
              </h2>
              <p class="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                Total: {{ previewResult()!.summary.total }} · Valid: {{ previewResult()!.summary.valid }} · Warnings: {{ previewResult()!.summary.warning }} · Errors: {{ previewResult()!.summary.error }}
              </p>
            </div>
            <button
              type="button"
              (click)="loadXmlPreview()"
              class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              <mat-icon class="!text-base !w-4 !h-4">code</mat-icon>
              Preview IATI v2.03 XML
            </button>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                  <th class="py-2 px-4">Row</th>
                  <th class="py-2 px-3">Canonical disagg_set</th>
                  <th class="py-2 px-3">Period &amp; Location</th>
                  <th class="py-2 px-3 text-right">Value</th>
                  <th class="py-2 px-3">Validation Status</th>
                  <th class="py-2 px-4">Trigger &amp; Rule Diagnostics</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200">
                @for (row of previewResult()!.previewRows; track row.rowIndex) {
                  <tr>
                    <td class="py-2.5 px-4 font-mono tabular-nums text-slate-600">#{{ row.rowIndex }}</td>
                    <td class="py-2.5 px-3">
                      <div class="font-medium text-slate-900">{{ row.resolved.disagg_labels.join(' · ') }}</div>
                      <div class="text-[11px] font-mono text-slate-500">
                        key: '{{ row.resolved.disagg_canonical_key || 'total' }}'
                      </div>
                    </td>
                    <td class="py-2.5 px-3 text-slate-700 font-mono">
                      {{ row.resolved.period_start }}..{{ row.resolved.period_end }} · {{ row.resolved.location_name }}
                    </td>
                    <td class="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {{ row.resolved.value_num !== null ? (row.resolved.value_num | number) : '—' }}
                    </td>
                    <td class="py-2.5 px-3 font-medium whitespace-nowrap">
                      @switch (row.status) {
                        @case ('valid') {
                          <span class="text-emerald-700">Valid</span>
                        }
                        @case ('warning') {
                          <span class="text-amber-700">Warning</span>
                        }
                        @default {
                          <span class="text-red-700">Error (Blocked)</span>
                        }
                      }
                    </td>
                    <td class="py-2.5 px-4 text-slate-600">
                      @for (diag of row.diagnostics; track $index) {
                        <div>{{ diag }}</div>
                      }
                      @if (row.resolved.fx_note) {
                        <div class="text-[11px] font-mono text-slate-500">{{ row.resolved.fx_note }}</div>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }

      <!-- Live IATI v2.03 XML Serialization Drawer -->
      @if (xmlPreview()) {
        <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-slate-900">
              Live IATI Standard v2.03 Activity XML Output ({{ state.activeRole() }})
            </h2>
            <button
              type="button"
              (click)="state.exportIatiXml()"
              class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
            >
              <mat-icon class="!text-base !w-4 !h-4">download</mat-icon>
              Download XML
            </button>
          </div>
          <pre class="max-h-80 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 text-[11px] font-mono text-slate-800">{{ xmlPreview() }}</pre>
        </section>
      }
    </div>
  `,
})
export class DataTablesComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);
  readonly embedded = input<boolean>(false);

  readonly presets = signal<PartnerPreset[]>([]);
  readonly indicators = signal<{id: number; code: string; title: string; unit: string | null}[]>([]);
  readonly selectedPresetId = signal<string>('');
  readonly selectedSourceCode = signal<string>('KOBO_FIELD');
  readonly canIngest = signal<boolean>(true);
  readonly previewLoading = signal<boolean>(false);
  readonly committing = signal<boolean>(false);
  readonly previewResult = signal<PreviewResult | null>(null);
  readonly xmlPreview = signal<string | null>(null);

  readonly indicatorControl = new FormControl<number>(101, {nonNullable: true});
  readonly payloadControl = new FormControl<string>('', {nonNullable: true});
  readonly mappingForm = new FormGroup({
    sex_col: new FormControl<string>('', {nonNullable: true}),
    age_col: new FormControl<string>('', {nonNullable: true}),
    disability_col: new FormControl<string>('', {nonNullable: true}),
    location_col: new FormControl<string>('', {nonNullable: true}),
    period_start_col: new FormControl<string>('', {nonNullable: true}),
    period_end_col: new FormControl<string>('', {nonNullable: true}),
    value_col: new FormControl<string>('', {nonNullable: true}),
    kind_col: new FormControl<string>('', {nonNullable: true}),
    currency_col: new FormControl<string>('', {nonNullable: true}),
  });

  constructor() {
    effect(() => {
      this.state.activeRole();
      void this.loadPresets();
    });
  }

  validCommitCount(): number {
    const res = this.previewResult();
    if (!res) return 0;
    return res.summary.valid + res.summary.warning;
  }

  async loadPresets(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<{
          canIngest: boolean;
          presets: PartnerPreset[];
          indicators: {id: number; code: string; title: string; unit: string | null}[];
        }>('/api/data-tables/presets', {headers: this.state.headers()}),
      );
      this.canIngest.set(res.canIngest);
      this.presets.set(res.presets);
      this.indicators.set(res.indicators);
      if (!this.selectedPresetId() && res.presets.length > 0) {
        this.selectPreset(res.presets[0]);
      }
    } catch {
      this.state.notify('Failed to load Data Tables presets.', 'error');
    }
  }

  selectPreset(preset: PartnerPreset): void {
    this.selectedPresetId.set(preset.id);
    this.selectedSourceCode.set(preset.source_system_code);
    this.indicatorControl.setValue(preset.indicator_id);
    this.payloadControl.setValue(preset.sample_payload);
    this.mappingForm.setValue(preset.default_mapping);
    void this.runPreview();
  }

  async runPreview(): Promise<void> {
    this.previewLoading.set(true);
    try {
      const res = await firstValueFrom(
        this.http.post<PreviewResult>(
          '/api/data-tables/preview',
          {
            indicatorId: Number(this.indicatorControl.value),
            rawPayload: this.payloadControl.value,
            mapping: this.mappingForm.getRawValue(),
          },
          {headers: this.state.headers()},
        ),
      );
      this.previewResult.set(res);
    } catch {
      this.state.notify('Failed to run normalization preview.', 'error');
    } finally {
      this.previewLoading.set(false);
    }
  }

  async commitRows(): Promise<void> {
    this.committing.set(true);
    try {
      const res = await firstValueFrom(
        this.http.post<{committedCount: number; etlRunId: string; skippedErrors: number}>(
          '/api/data-tables/commit',
          {
            indicatorId: Number(this.indicatorControl.value),
            sourceSystemCode: this.selectedSourceCode(),
            rawPayload: this.payloadControl.value,
            mapping: this.mappingForm.getRawValue(),
          },
          {headers: this.state.headers()},
        ),
      );
      this.state.notify(
        `Committed ${res.committedCount} normalized datapoints (${res.etlRunId}; ${res.skippedErrors} invalid rows skipped).`,
      );
      this.state.bumpVersion();
      await this.loadXmlPreview();
    } catch {
      this.state.notify('Permission denied or commit failed.', 'error');
    } finally {
      this.committing.set(false);
    }
  }

  async loadXmlPreview(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<{xml: string}>('/api/iati/export', {
          headers: this.state.headers(),
          params: {...this.state.queryParams(), format: 'json'},
        }),
      );
      this.xmlPreview.set(res.xml);
    } catch {
      this.state.notify('Unable to generate IATI XML preview.', 'error');
    }
  }
}
