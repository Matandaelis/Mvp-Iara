import {HttpClient} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, computed, inject, input, signal} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {WorkspaceState} from '../../core/workspace-state';

interface SchemaTableSpec {
  name: string;
  domain: string;
  description: string;
  iatiPath: string;
  columns: {name: string; type: string; constraints: string; notes: string}[];
  triggers: string[];
  rlsPolicy: string;
  ddl: string;
}

interface DotNetSpecFile {
  id: string;
  title: string;
  layer: string;
  filename: string;
  summary: string;
  code: string;
}

interface ModularMonolithBoundary {
  moduleName: string;
  pgSchema: string;
  ownedTables: string[];
  publicContract: string;
  subscribedEvents: string[];
  responsibility: string;
}

interface SpecCatalogPayload {
  enumsAndDomains: {name: string; kind: string; values: string; domain: string}[];
  triggersAndViews: {name: string; kind: string; target: string; purpose: string}[];
  tables: SchemaTableSpec[];
  dotnet11Files: DotNetSpecFile[];
  modularMonolithModules: ModularMonolithBoundary[];
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-spec-explorer',
  imports: [MatIconModule],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        @if (!embedded()) {
          <div>
            <h1 class="text-2xl font-semibold tracking-tight text-slate-900">
              PostgreSQL, IATI v2.03 &amp; .NET 11 Modular Monolith Spec
            </h1>
            <p class="mt-1 text-sm text-slate-600">
              Technical specification workbench mapping the 10-domain PostgreSQL schema, IATI XPaths, RLS policies, and ASP.NET Core 11 modular monolith contracts
            </p>
          </div>
        } @else {
          <div class="text-xs text-slate-600">
            10-domain PostgreSQL schema, IATI v2.03 XPaths, RLS policies &amp; ASP.NET Core 11 modular monolith contracts
          </div>
        }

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

      @if (catalog()) {
        @switch (activeTab()) {
          @case ('tables') {
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <!-- Table List -->
              <div class="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <input
                  type="search"
                  [value]="searchQuery()"
                  (input)="onSearch($event)"
                  placeholder="Search tables, IATI paths, domains..."
                  class="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
                />
                <div class="space-y-1.5">
                  @for (t of filteredTables(); track t.name) {
                    <button
                      type="button"
                      (click)="selectedTableName.set(t.name)"
                      class="w-full text-left rounded-lg px-3 py-2.5 border transition-colors"
                      [class]="selectedTable()?.name === t.name
                        ? 'border-teal-700 bg-teal-50/50'
                        : 'border-slate-200 hover:bg-slate-50'"
                    >
                      <div class="text-xs font-mono font-semibold text-slate-900">{{ t.name }}</div>
                      <div class="text-[11px] text-slate-500 mt-0.5">{{ t.domain }}</div>
                    </button>
                  }
                </div>
              </div>

              <!-- Selected Table Inspector -->
              @if (selectedTable(); as tbl) {
                <div class="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                  <div class="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                    <div>
                      <div class="text-xs font-mono text-teal-800">{{ tbl.domain }} · IATI XPath: {{ tbl.iatiPath }}</div>
                      <h2 class="mt-1 text-lg font-semibold font-mono text-slate-900">{{ tbl.name }}</h2>
                      <p class="mt-1 text-xs text-slate-600">{{ tbl.description }}</p>
                    </div>
                    <button
                      type="button"
                      (click)="copyText(tbl.ddl, 'PostgreSQL DDL')"
                      class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 shrink-0"
                    >
                      <mat-icon class="!text-base !w-4 !h-4">content_copy</mat-icon>
                      Copy DDL
                    </button>
                  </div>

                  <div class="overflow-x-auto rounded-lg border border-slate-200">
                    <table class="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                          <th class="py-2 px-3">Column</th>
                          <th class="py-2 px-3">PostgreSQL Type</th>
                          <th class="py-2 px-3">Constraints</th>
                          <th class="py-2 px-3">IATI / Domain Spec</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-200">
                        @for (col of tbl.columns; track col.name) {
                          <tr>
                            <td class="py-2 px-3 font-mono font-semibold text-slate-900">{{ col.name }}</td>
                            <td class="py-2 px-3 font-mono text-slate-700">{{ col.type }}</td>
                            <td class="py-2 px-3 font-mono text-slate-600">{{ col.constraints }}</td>
                            <td class="py-2 px-3 text-slate-700">{{ col.notes }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>

                  <div class="space-y-2">
                    <div class="text-xs font-semibold text-slate-900">PostgreSQL Row-Level Security (RLS) Policy</div>
                    <pre class="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] font-mono text-slate-800">{{ tbl.rlsPolicy }}</pre>
                  </div>

                  <div class="space-y-2">
                    <div class="text-xs font-semibold text-slate-900">DDL Reference &amp; Attached Triggers ({{ tbl.triggers.join(', ') }})</div>
                    <pre class="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] font-mono text-slate-800">{{ tbl.ddl }}</pre>
                  </div>
                </div>
              }
            </div>
          }

          @case ('logic') {
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                <h2 class="text-base font-semibold text-slate-900">PostgreSQL Triggers, Functions &amp; Views</h2>
                @for (item of catalog()!.triggersAndViews; track item.name) {
                  <div class="rounded-lg border border-slate-200 p-3.5 text-xs space-y-1">
                    <div class="font-mono font-semibold text-slate-900">{{ item.name }} · {{ item.kind }}</div>
                    <div class="font-mono text-teal-800">Target: {{ item.target }}</div>
                    <p class="text-slate-600">{{ item.purpose }}</p>
                  </div>
                }
              </section>

              <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                <h2 class="text-base font-semibold text-slate-900">Custom PostgreSQL Enums &amp; Domains</h2>
                @for (en of catalog()!.enumsAndDomains; track en.name) {
                  <div class="rounded-lg border border-slate-200 p-3.5 text-xs space-y-1">
                    <div class="flex items-center justify-between">
                      <span class="font-mono font-semibold text-slate-900">{{ en.name }}</span>
                      <span class="font-mono text-slate-500">{{ en.kind }} · {{ en.domain }}</span>
                    </div>
                    <div class="font-mono text-slate-600 break-words">{{ en.values }}</div>
                  </div>
                }
              </section>
            </div>
          }

          @case ('dotnet') {
            <div class="space-y-6">
              <!-- Modular Monolith Bounded Context Matrix -->
              <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div>
                  <h2 class="text-base font-semibold text-slate-900">
                    .NET 11 Modular Monolith — Bounded-Context Module Boundaries
                  </h2>
                  <p class="text-xs text-slate-500 mt-0.5">
                    Single deployable ASP.NET Core 11 host with isolated PostgreSQL schemas per module and strict in-process interface contracts
                  </p>
                </div>

                <div class="overflow-x-auto rounded-lg border border-slate-200">
                  <table class="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                        <th class="py-2 px-3">Module &amp; PG Schema</th>
                        <th class="py-2 px-3">Owned Tables</th>
                        <th class="py-2 px-3">Public C# Contract</th>
                        <th class="py-2 px-3">Responsibility</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-200">
                      @for (m of catalog()!.modularMonolithModules; track m.moduleName) {
                        <tr>
                          <td class="py-2.5 px-3 align-top">
                            <div class="font-mono font-semibold text-slate-900">{{ m.moduleName }}</div>
                            <div class="text-[11px] font-mono text-teal-800">schema: {{ m.pgSchema }}</div>
                          </td>
                          <td class="py-2.5 px-3 font-mono text-[11px] text-slate-600 align-top">
                            {{ m.ownedTables.join(', ') }}
                          </td>
                          <td class="py-2.5 px-3 font-mono text-[11px] text-slate-800 align-top">
                            {{ m.publicContract }}
                          </td>
                          <td class="py-2.5 px-3 text-slate-600 align-top">{{ m.responsibility }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </section>

              <!-- .NET 11 Code Blueprints -->
              <div class="space-y-4">
                @for (file of catalog()!.dotnet11Files; track file.id) {
                  <article class="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                    <div class="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                      <div>
                        <div class="text-xs font-mono text-teal-800">{{ file.layer }} · {{ file.filename }}</div>
                        <h3 class="mt-0.5 text-base font-semibold text-slate-900">{{ file.title }}</h3>
                        <p class="mt-1 text-xs text-slate-600">{{ file.summary }}</p>
                      </div>
                      <button
                        type="button"
                        (click)="copyText(file.code, file.filename)"
                        class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 shrink-0"
                      >
                        <mat-icon class="!text-base !w-4 !h-4">content_copy</mat-icon>
                        Copy C# Spec
                      </button>
                    </div>
                    <pre class="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-4 text-[11px] font-mono text-slate-800">{{ file.code }}</pre>
                  </article>
                }
              </div>
            </div>
          }
        }
      }
    </div>
  `,
})
export class SpecExplorerComponent {
  private readonly http = inject(HttpClient);
  private readonly state = inject(WorkspaceState);
  readonly embedded = input<boolean>(false);

  readonly activeTab = signal<'tables' | 'logic' | 'dotnet'>('tables');
  readonly catalog = signal<SpecCatalogPayload | null>(null);
  readonly searchQuery = signal<string>('');
  readonly selectedTableName = signal<string>('project');

  readonly tabs: {key: 'tables' | 'logic' | 'dotnet'; label: string}[] = [
    {key: 'tables', label: 'Tables, RLS & IATI XPaths'},
    {key: 'logic', label: 'Enums, Triggers & Views'},
    {key: 'dotnet', label: '.NET 11 Modular Monolith'},
  ];

  readonly filteredTables = computed(() => {
    const tables = this.catalog()?.tables ?? [];
    const q = this.searchQuery().trim().toLowerCase();
    if (!q) return tables;
    return tables.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.domain.toLowerCase().includes(q) ||
        t.iatiPath.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q),
    );
  });

  readonly selectedTable = computed(() => {
    const list = this.filteredTables();
    return list.find((t) => t.name === this.selectedTableName()) ?? list[0] ?? null;
  });

  constructor() {
    void this.loadCatalog();
  }

  async loadCatalog(): Promise<void> {
    try {
      const res = await firstValueFrom(this.http.get<SpecCatalogPayload>('/api/spec/catalog'));
      this.catalog.set(res);
    } catch {
      this.state.notify('Failed to load schema specification catalog.', 'error');
    }
  }

  onSearch(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchQuery.set(input.value);
  }

  async copyText(text: string, label: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.state.notify(`Copied ${label} to clipboard.`);
    } catch {
      this.state.notify(`Unable to copy ${label}.`, 'error');
    }
  }
}
