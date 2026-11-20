import {CdkDrag, CdkDragDrop, CdkDropList} from '@angular/cdk/drag-drop';
import {HttpClient, HttpErrorResponse} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, computed, effect, inject, input, signal} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';

export interface InternalProjectField {
  key: string;
  table: string;
  column: string;
  type: string;
  group: string;
  sample: string;
}

export interface IatiSchemaElement {
  xpath: string;
  elementName: string;
  group: string;
  cardinality: string;
  required: boolean;
  codelist: string;
  description: string;
}

export interface FieldMappingPair {
  iatiXpath: string;
  internalFieldKey: string;
}

export interface SchemaMapperPayload {
  canEdit: boolean;
  sampleProject: {id: number; code: string; iati_identifier: string; title: string} | null;
  internalFields: InternalProjectField[];
  iatiElements: IatiSchemaElement[];
  mappings: FieldMappingPair[];
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-iati-mapper',
  imports: [CdkDropList, CdkDrag, MatIconModule],
  template: `
    <div class="space-y-6">
      @if (!embedded()) {
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
            IATI v2.03 Schema Explorer &amp; Drag-and-Drop Data Mapper
          </h1>
          <p class="mt-1 text-sm text-slate-600">
            Explore official IATI v2.03 activity elements and drag internal project, financial, and indicator fields onto target XPaths
          </p>
        </div>
      }

      <!-- Coverage & Action Bar -->
      <section class="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div class="space-y-1">
          <div class="flex flex-wrap items-center gap-3 text-xs">
            <span class="font-semibold text-slate-900">
              IATI v2.03 Schema Coverage: {{ mappedCount() }} / {{ elements().length }} elements mapped
            </span>
            <span
              class="font-mono font-semibold"
              [class]="missingRequiredCount() === 0 ? 'text-emerald-700' : 'text-amber-700'"
            >
              Mandatory Elements: {{ requiredMappedCount() }} / {{ requiredTotalCount() }}
            </span>
            @if (sampleProject(); as sp) {
              <span class="font-mono text-slate-500">Live Preview Sample: {{ sp.code }} ({{ sp.iati_identifier }})</span>
            }
          </div>
          <div class="w-full max-w-md h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              class="h-full bg-teal-700 transition-all"
              [style.width.%]="coveragePct()"
            ></div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            (click)="resetDefaultMappings()"
            [disabled]="!canEdit()"
            class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <mat-icon class="!text-base !w-4 !h-4">restart_alt</mat-icon>
            Load Default Map
          </button>
          <button
            type="button"
            (click)="clearAllMappings()"
            [disabled]="!canEdit()"
            class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <mat-icon class="!text-base !w-4 !h-4">clear_all</mat-icon>
            Clear Mappings
          </button>
          <button
            type="button"
            (click)="saveMappings()"
            [disabled]="!canEdit() || saving()"
            class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40"
          >
            <mat-icon class="!text-base !w-4 !h-4">save</mat-icon>
            Save Mapping Profile
          </button>
        </div>
      </section>

      @if (errorMsg()) {
        <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900">
          {{ errorMsg() }}
        </div>
      }

      @if (loading()) {
        <div class="h-80 rounded-xl border border-slate-200 bg-white animate-pulse"></div>
      } @else {
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <!-- Left Pane: Draggable Internal Project Data Fields -->
          <section class="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div>
              <h2 class="text-sm font-semibold text-slate-900">1. Internal Project Data Fields</h2>
              <p class="text-[11px] text-slate-500 mt-0.5">
                Drag any PostgreSQL domain field onto an IATI v2.03 XPath target on the right
              </p>
            </div>

            <div>
              <label for="mapper-field-search" class="sr-only">Filter internal fields</label>
              <input
                id="mapper-field-search"
                type="search"
                [value]="fieldSearch()"
                (input)="onFieldSearch($event)"
                placeholder="Search table, column, or group..."
                class="w-full h-8 rounded-lg border border-slate-300 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div
              cdkDropList
              id="internal-source-list"
              [cdkDropListData]="filteredInternalFields()"
              [cdkDropListConnectedTo]="dropListIds()"
              [cdkDropListSortingDisabled]="true"
              class="space-y-2 max-h-[620px] overflow-y-auto pr-1"
            >
              @for (field of filteredInternalFields(); track field.key) {
                <div
                  cdkDrag
                  [cdkDragData]="field"
                  [cdkDragDisabled]="!canEdit()"
                  class="rounded-lg border border-slate-200 bg-slate-50/80 p-3 cursor-grab active:cursor-grabbing hover:border-teal-600 transition-colors"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-mono text-xs font-semibold text-slate-900 truncate">{{ field.key }}</span>
                    <mat-icon class="!text-base !w-4 !h-4 text-slate-400 shrink-0">drag_indicator</mat-icon>
                  </div>
                  <div class="mt-1 flex items-center justify-between text-[11px] font-mono text-slate-500">
                    <span>{{ field.table }}.{{ field.column }}</span>
                    <span>{{ field.type }}</span>
                  </div>
                  <div class="mt-1 text-[11px] text-slate-600 truncate">
                    Sample: <span class="font-mono text-slate-800">{{ field.sample }}</span>
                  </div>
                </div>
              }
            </div>
          </section>

          <!-- Center/Right Pane: IATI v2.03 Schema Explorer & Drop Targets -->
          <section class="lg:col-span-8 space-y-6">
            <div class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 class="text-sm font-semibold text-slate-900">2. IATI v2.03 Activity Standard Explorer (Drop Targets)</h2>
                  <p class="text-[11px] text-slate-500 mt-0.5">
                    Drop internal fields into XPath slots or use the accessible field selector
                  </p>
                </div>

                <div class="flex items-center gap-2">
                  <label for="iati-group-filter" class="text-xs text-slate-600">Section:</label>
                  <select
                    id="iati-group-filter"
                    [value]="selectedGroup()"
                    (change)="onGroupChange($event)"
                    class="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                  >
                    <option value="ALL">All IATI Sections</option>
                    @for (grp of iatiGroups(); track grp) {
                      <option [value]="grp">{{ grp }}</option>
                    }
                  </select>
                </div>
              </div>

              <div class="space-y-3">
                @for (el of filteredElements(); track el.xpath) {
                  @let mappedField = mappedFieldFor(el.xpath);
                  <div
                    cdkDropList
                    [id]="dropIdFor(el.xpath)"
                    [cdkDropListData]="el"
                    (cdkDropListDropped)="onDropOnElement($event, el.xpath)"
                    class="rounded-lg border p-3.5 transition-colors"
                    [class]="mappedField
                      ? 'border-teal-300 bg-teal-50/30'
                      : el.required
                        ? 'border-amber-300 bg-amber-50/20'
                        : 'border-slate-200 bg-white'"
                  >
                    <div class="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                      <div class="min-w-0 space-y-1">
                        <div class="flex flex-wrap items-center gap-2 text-xs">
                          <span class="font-mono font-semibold text-slate-900">{{ el.xpath }}</span>
                          <span class="font-mono text-[11px] text-slate-500">
                            {{ el.cardinality }} · {{ el.required ? 'Mandatory' : 'Optional' }} · Codelist: {{ el.codelist }}
                          </span>
                        </div>
                        <p class="text-xs text-slate-600">{{ el.description }}</p>
                      </div>

                      <div class="flex items-center gap-2 shrink-0">
                        <label [for]="'sel-map-' + dropIdFor(el.xpath)" class="sr-only">
                          Assign internal field to {{ el.elementName }}
                        </label>
                        <select
                          [id]="'sel-map-' + dropIdFor(el.xpath)"
                          [value]="mappedField?.key ?? ''"
                          [disabled]="!canEdit()"
                          (change)="onSelectAssign(el.xpath, $event)"
                          class="h-8 rounded-lg border border-slate-300 bg-white px-2 text-[11px] font-mono text-slate-900 max-w-[200px] disabled:opacity-50"
                        >
                          <option value="">Drop field or select...</option>
                          @for (f of internalFields(); track f.key) {
                            <option [value]="f.key">{{ f.key }}</option>
                          }
                        </select>
                        @if (mappedField && canEdit()) {
                          <button
                            type="button"
                            (click)="unmapXpath(el.xpath)"
                            [attr.aria-label]="'Remove mapping for ' + el.elementName"
                            class="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                          >
                            <mat-icon class="!text-sm !w-4 !h-4">close</mat-icon>
                          </button>
                        }
                      </div>
                    </div>

                    @if (mappedField) {
                      <div class="mt-2.5 rounded-md border border-teal-200 bg-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span class="inline-flex items-center gap-1.5 font-mono font-semibold text-teal-800">
                          <mat-icon class="!text-sm !w-4 !h-4">link</mat-icon>
                          Mapped ← {{ mappedField.key }} ({{ mappedField.table }}.{{ mappedField.column }})
                        </span>
                        <span class="font-mono text-[11px] text-slate-600 truncate max-w-xs">
                          Value: {{ mappedField.sample }}
                        </span>
                      </div>
                    } @else {
                      <div class="mt-2.5 rounded-md border border-dashed border-slate-300 px-3 py-2 text-[11px] text-slate-500">
                        Drag an internal project field here to bind to &lt;{{ el.elementName }}&gt;
                      </div>
                    }
                  </div>
                }
              </div>
            </div>

            <!-- Live Mapped IATI v2.03 XML Preview -->
            <div class="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div class="flex items-center justify-between">
                <div>
                  <h2 class="text-sm font-semibold text-slate-900">
                    3. Live Mapped IATI v2.03 XML Output Preview
                  </h2>
                  <p class="text-[11px] text-slate-500">
                    Dynamically reflects your current field-to-XPath mappings using live scoped project data
                  </p>
                </div>
                <span class="text-xs font-mono text-teal-800">{{ mappedCount() }} active bindings</span>
              </div>
              <pre class="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 text-[11px] font-mono text-slate-800">{{ generatedMappedXml() }}</pre>
            </div>
          </section>
        </div>
      }
    </div>
  `,
})
export class IatiSchemaMapperComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);
  readonly embedded = input<boolean>(false);

  readonly loading = signal<boolean>(true);
  readonly saving = signal<boolean>(false);
  readonly canEdit = signal<boolean>(true);
  readonly errorMsg = signal<string | null>(null);
  readonly sampleProject = signal<SchemaMapperPayload['sampleProject']>(null);
  readonly internalFields = signal<InternalProjectField[]>([]);
  readonly elements = signal<IatiSchemaElement[]>([]);
  readonly mappings = signal<FieldMappingPair[]>([]);
  readonly fieldSearch = signal<string>('');
  readonly selectedGroup = signal<string>('ALL');

  readonly iatiGroups = computed(() => {
    const set = new Set(this.elements().map((e) => e.group));
    return Array.from(set);
  });

  readonly filteredInternalFields = computed(() => {
    const q = this.fieldSearch().trim().toLowerCase();
    const list = this.internalFields();
    if (!q) return list;
    return list.filter(
      (f) =>
        f.key.toLowerCase().includes(q) ||
        f.table.toLowerCase().includes(q) ||
        f.column.toLowerCase().includes(q) ||
        f.group.toLowerCase().includes(q),
    );
  });

  readonly filteredElements = computed(() => {
    const grp = this.selectedGroup();
    const list = this.elements();
    if (grp === 'ALL') return list;
    return list.filter((e) => e.group === grp);
  });

  readonly dropListIds = computed(() => this.filteredElements().map((e) => this.dropIdFor(e.xpath)));

  readonly mappedCount = computed(() => {
    const mapSet = new Set(this.mappings().map((m) => m.iatiXpath));
    return this.elements().filter((e) => mapSet.has(e.xpath)).length;
  });

  readonly requiredTotalCount = computed(() => this.elements().filter((e) => e.required).length);

  readonly requiredMappedCount = computed(() => {
    const mapSet = new Set(this.mappings().map((m) => m.iatiXpath));
    return this.elements().filter((e) => e.required && mapSet.has(e.xpath)).length;
  });

  readonly missingRequiredCount = computed(() => this.requiredTotalCount() - this.requiredMappedCount());

  readonly coveragePct = computed(() => {
    const total = this.elements().length;
    return total > 0 ? Math.round((100 * this.mappedCount()) / total) : 0;
  });

  readonly generatedMappedXml = computed(() => {
    const val = (xpath: string, fallback: string) => this.mappedFieldFor(xpath)?.sample ?? fallback;
    const has = (xpath: string) => Boolean(this.mappedFieldFor(xpath));

    const lines: string[] = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<iati-activities version="2.03">',
      '  <iati-activity default-currency="' + this.state.activeCurrency() + '">',
    ];

    if (has('iati-activity/iati-identifier')) {
      lines.push(`    <iati-identifier>${val('iati-activity/iati-identifier', '')}</iati-identifier>`);
    }
    if (has('iati-activity/title/narrative')) {
      lines.push(`    <title><narrative>${val('iati-activity/title/narrative', '')}</narrative></title>`);
    }
    if (has('iati-activity/activity-status/@code')) {
      lines.push(`    <activity-status code="${val('iati-activity/activity-status/@code', '2')}" />`);
    }
    if (has('iati-activity/activity-date[@type="1"]/@iso-date')) {
      lines.push(`    <activity-date type="1" iso-date="${val('iati-activity/activity-date[@type="1"]/@iso-date', '')}" />`);
    }
    if (has('iati-activity/activity-date[@type="3"]/@iso-date')) {
      lines.push(`    <activity-date type="3" iso-date="${val('iati-activity/activity-date[@type="3"]/@iso-date', '')}" />`);
    }
    if (has('iati-activity/participating-org[@role="1"]')) {
      lines.push(
        `    <participating-org role="1"><narrative>${val('iati-activity/participating-org[@role="1"]', '')}</narrative></participating-org>`,
      );
    }
    if (has('iati-activity/sector/@code') || has('iati-activity/sector/@percentage')) {
      lines.push(
        `    <sector vocabulary="1" code="${val('iati-activity/sector/@code', 'UNMAPPED')}" percentage="${val('iati-activity/sector/@percentage', '100')}" />`,
      );
    }
    if (has('iati-activity/location/point/pos')) {
      lines.push(
        `    <location><point srsName="http://www.opengis.net/def/crs/EPSG/0/4326"><pos>${val('iati-activity/location/point/pos', '')}</pos></point></location>`,
      );
    }
    if (has('iati-activity/budget/value')) {
      lines.push(
        `    <budget type="2"><value currency="${this.state.activeCurrency()}">${val('iati-activity/budget/value', '0')}</value></budget>`,
      );
    }
    if (has('iati-activity/transaction/value')) {
      lines.push(
        `    <transaction><transaction-type code="4" /><value currency="${this.state.activeCurrency()}">${val('iati-activity/transaction/value', '0')}</value></transaction>`,
      );
    }
    if (has('iati-activity/result/title/narrative') || has('iati-activity/result/indicator/period/actual/@value')) {
      lines.push('    <result type="2">');
      if (has('iati-activity/result/title/narrative')) {
        lines.push(`      <title><narrative>${val('iati-activity/result/title/narrative', '')}</narrative></title>`);
      }
      if (has('iati-activity/result/indicator/period/actual/@value')) {
        lines.push(
          `      <indicator measure="1"><period><actual value="${val('iati-activity/result/indicator/period/actual/@value', '0')}" /></period></indicator>`,
        );
      }
      lines.push('    </result>');
    }
    if (has('iati-activity/document-link/@url')) {
      lines.push(`    <document-link url="${val('iati-activity/document-link/@url', '')}" />`);
    }

    lines.push('  </iati-activity>');
    lines.push('</iati-activities>');
    return lines.join('\n');
  });

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      this.state.activeCurrency();
      void this.loadSchema();
    });
  }

  async loadSchema(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await firstValueFrom(
        this.http.get<SchemaMapperPayload>('/api/iati/schema-mapper', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.canEdit.set(res.canEdit);
      this.sampleProject.set(res.sampleProject);
      this.internalFields.set(res.internalFields);
      this.elements.set(res.iatiElements);
      this.mappings.set(res.mappings);
    } catch {
      this.state.notify('Failed to load IATI v2.03 schema mapper.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  dropIdFor(xpath: string): string {
    return 'iati-drop-' + xpath.replace(/[^a-zA-Z0-9]+/g, '-');
  }

  mappedFieldFor(xpath: string): InternalProjectField | null {
    const pair = this.mappings().find((m) => m.iatiXpath === xpath);
    if (!pair) return null;
    return this.internalFields().find((f) => f.key === pair.internalFieldKey) ?? null;
  }

  onFieldSearch(event: Event): void {
    this.fieldSearch.set((event.target as HTMLInputElement).value);
  }

  onGroupChange(event: Event): void {
    this.selectedGroup.set((event.target as HTMLSelectElement).value);
  }

  onDropOnElement(event: CdkDragDrop<IatiSchemaElement, InternalProjectField[]>, targetXpath: string): void {
    const draggedField = event.item.data as InternalProjectField | undefined;
    if (!draggedField || !this.canEdit()) return;
    this.assignMapping(targetXpath, draggedField.key);
    this.state.notify(`Mapped ${draggedField.key} → ${targetXpath}`);
  }

  onSelectAssign(targetXpath: string, event: Event): void {
    const fieldKey = (event.target as HTMLSelectElement).value;
    if (!fieldKey) {
      this.unmapXpath(targetXpath);
      return;
    }
    this.assignMapping(targetXpath, fieldKey);
  }

  assignMapping(iatiXpath: string, internalFieldKey: string): void {
    this.mappings.update((current) => {
      const filtered = current.filter((m) => m.iatiXpath !== iatiXpath);
      return [...filtered, {iatiXpath, internalFieldKey}];
    });
  }

  unmapXpath(iatiXpath: string): void {
    this.mappings.update((current) => current.filter((m) => m.iatiXpath !== iatiXpath));
  }

  clearAllMappings(): void {
    this.mappings.set([]);
  }

  resetDefaultMappings(): void {
    this.mappings.set([
      {iatiXpath: 'iati-activity/iati-identifier', internalFieldKey: 'project.iati_identifier'},
      {iatiXpath: 'iati-activity/title/narrative', internalFieldKey: 'project.title'},
      {iatiXpath: 'iati-activity/activity-status/@code', internalFieldKey: 'project.status'},
      {iatiXpath: 'iati-activity/activity-date[@type="1"]/@iso-date', internalFieldKey: 'project.planned_start'},
      {iatiXpath: 'iati-activity/activity-date[@type="3"]/@iso-date', internalFieldKey: 'project.planned_end'},
      {iatiXpath: 'iati-activity/participating-org[@role="1"]', internalFieldKey: 'project_org.funding_org'},
      {iatiXpath: 'iati-activity/sector/@code', internalFieldKey: 'project_sector.dac_code'},
      {iatiXpath: 'iati-activity/sector/@percentage', internalFieldKey: 'project_sector.pct'},
      {iatiXpath: 'iati-activity/location/point/pos', internalFieldKey: 'location.lat_lon'},
      {iatiXpath: 'iati-activity/budget/value', internalFieldKey: 'budget.effective_value'},
      {iatiXpath: 'iati-activity/transaction/value', internalFieldKey: 'transaction.value_fx'},
      {iatiXpath: 'iati-activity/result/indicator/period/actual/@value', internalFieldKey: 'datapoint.actual_value'},
    ]);
    this.state.notify('Restored canonical Meridian IATI v2.03 mapping profile.');
  }

  async saveMappings(): Promise<void> {
    this.saving.set(true);
    this.errorMsg.set(null);
    try {
      await firstValueFrom(
        this.http.put(
          '/api/iati/schema-mapper',
          {mappings: this.mappings()},
          {headers: this.state.headers()},
        ),
      );
      this.state.notify(`Saved ${this.mappings().length} IATI v2.03 field mappings.`);
    } catch (err) {
      const httpErr = err as HttpErrorResponse;
      const msg = (httpErr?.error as {error?: string} | undefined)?.error ?? 'Failed to save IATI mappings.';
      this.errorMsg.set(msg);
      this.state.notify(msg, 'error');
    } finally {
      this.saving.set(false);
    }
  }
}
