import {HttpClient} from '@angular/common/http';
import {ChangeDetectionStrategy, Component, computed, effect, inject, signal} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {UserRole, WorkspaceState} from '../../core/workspace-state';

export type AuditActionFilter = 'all' | 'reads' | 'writes' | 'exports' | 'denied';

export interface AccessAuditItem {
  id: number;
  timestamp: string;
  role: UserRole;
  actor_email: string;
  actor_name: string;
  action: 'READ' | 'CREATE' | 'UPDATE' | 'EXPORT' | 'DENIED';
  resource_domain: string;
  resource_id: string | null;
  endpoint: string;
  http_status: number;
  outcome: 'allowed' | 'redacted' | 'denied';
  summary: string;
}

export interface AccessAuditPayload {
  activeRole: UserRole;
  actor: {
    full_name: string;
    email: string;
    title: string;
    org_name: string;
    scope_summary: string;
  };
  summary: {
    total: number;
    reads: number;
    modifications: number;
    exports: number;
    denied: number;
    lastActivityAt: string | null;
  };
  entries: AccessAuditItem[];
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-access-audit-log',
  imports: [MatIconModule],
  template: `
    <section class="rounded-xl border border-slate-200 bg-white" aria-label="Access Audit Log">
      <div class="p-6 border-b border-slate-200 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <mat-icon class="!text-lg !w-5 !h-5 text-teal-700">policy</mat-icon>
            <h2 class="text-base font-semibold text-slate-900">Access Audit Log</h2>
            <span class="rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-mono font-semibold text-teal-800">
              role={{ state.activeRole() }}
            </span>
          </div>
          @if (audit(); as a) {
            <p class="text-xs text-slate-500 mt-1">
              Recent data access and modification history for
              <span class="font-medium text-slate-800">{{ a.actor.full_name }}</span>
              (<span class="font-mono">{{ a.actor.email }}</span> · {{ a.actor.title }})
            </p>
          } @else {
            <p class="text-xs text-slate-500 mt-1">
              Tracking recent reads, modifications, exports, and RBAC blocks for the active user role
            </p>
          }
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            (click)="loadAudit()"
            [disabled]="loading()"
            class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <mat-icon class="!text-base !w-4 !h-4">refresh</mat-icon>
            Refresh Log
          </button>
        </div>
      </div>

      @if (errorMsg()) {
        <div role="alert" class="m-6 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900">
          {{ errorMsg() }}
        </div>
      }

      @if (audit(); as a) {
        <!-- Role-Scoped Audit Summary Strip -->
        <div class="p-6 pb-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div class="text-[11px] font-medium text-slate-500">Total Role Events</div>
            <div class="mt-1 text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {{ a.summary.total }}
            </div>
            <div class="mt-0.5 text-[11px] font-mono text-slate-500 truncate">
              Latest: {{ a.summary.lastActivityAt ? formatTimestamp(a.summary.lastActivityAt) : '—' }}
            </div>
          </div>

          <div class="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div class="text-[11px] font-medium text-slate-500">Data Access (Reads)</div>
            <div class="mt-1 text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {{ a.summary.reads }}
            </div>
            <div class="mt-0.5 text-[11px] text-slate-500">Scoped GET &amp; view queries</div>
          </div>

          <div class="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div class="text-[11px] font-medium text-slate-500">Modifications (Writes)</div>
            <div class="mt-1 text-xl font-semibold text-teal-800 font-mono tabular-nums">
              {{ a.summary.modifications }}
            </div>
            <div class="mt-0.5 text-[11px] text-slate-500">Create, update &amp; DQA transitions</div>
          </div>

          <div class="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div class="text-[11px] font-medium text-slate-500">Exports &amp; Blocked</div>
            <div class="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
              <span class="text-xl font-semibold text-slate-900">{{ a.summary.exports }}</span>
              <span class="text-xs text-slate-400">/</span>
              <span
                class="text-base font-semibold"
                [class]="a.summary.denied > 0 ? 'text-red-700' : 'text-slate-600'"
              >
                {{ a.summary.denied }} denied
              </span>
            </div>
            <div class="mt-0.5 text-[11px] text-slate-500">IATI feeds &amp; RBAC denials</div>
          </div>
        </div>

        <!-- Filter & Search Bar -->
        <div class="px-6 pb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div class="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 self-start">
            @for (f of filters; track f.key) {
              <button
                type="button"
                (click)="actionFilter.set(f.key)"
                class="px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap"
                [class]="actionFilter() === f.key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'"
              >
                {{ f.label }}
              </button>
            }
          </div>

          <div class="w-full md:w-72">
            <label for="access-audit-search" class="sr-only">Search access audit log</label>
            <input
              id="access-audit-search"
              type="search"
              [value]="searchQuery()"
              (input)="onSearch($event)"
              placeholder="Filter domain, endpoint, or summary..."
              class="w-full h-8 rounded-lg border border-slate-300 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
            />
          </div>
        </div>

        <!-- Audit Log Table -->
        @if (filteredEntries().length === 0) {
          <div class="px-6 pb-6">
            <div class="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
              No access or modification entries match the current filter for <span class="font-mono font-semibold">{{ state.activeRole() }}</span>.
            </div>
          </div>
        } @else {
          <div class="overflow-x-auto border-t border-slate-200">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                  <th class="py-2.5 px-4">Timestamp (UTC)</th>
                  <th class="py-2.5 px-3">Action</th>
                  <th class="py-2.5 px-3">Domain &amp; Resource</th>
                  <th class="py-2.5 px-3">Endpoint &amp; Status</th>
                  <th class="py-2.5 px-3">Outcome</th>
                  <th class="py-2.5 px-4">Activity Summary</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200">
                @for (entry of filteredEntries(); track entry.id) {
                  <tr class="hover:bg-slate-50/70">
                    <td class="py-2.5 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {{ formatTimestamp(entry.timestamp) }}
                    </td>
                    <td class="py-2.5 px-3 whitespace-nowrap">
                      <span
                        class="inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-mono font-semibold"
                        [class]="actionBadgeClass(entry.action)"
                      >
                        {{ entry.action }}
                      </span>
                    </td>
                    <td class="py-2.5 px-3">
                      <div class="font-medium text-slate-900">{{ entry.resource_domain }}</div>
                      @if (entry.resource_id) {
                        <div class="text-[11px] font-mono text-slate-500">Ref: {{ entry.resource_id }}</div>
                      }
                    </td>
                    <td class="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {{ entry.endpoint }}
                      <span class="ml-1 text-slate-500">({{ entry.http_status }})</span>
                    </td>
                    <td class="py-2.5 px-3 whitespace-nowrap">
                      <span
                        class="inline-flex items-center gap-1 font-mono text-[11px] font-medium"
                        [class]="outcomeTextClass(entry.outcome)"
                      >
                        <mat-icon class="!text-sm !w-4 !h-4">{{ outcomeIcon(entry.outcome) }}</mat-icon>
                        {{ entry.outcome }}
                      </span>
                    </td>
                    <td class="py-2.5 px-4 text-slate-700">
                      {{ entry.summary }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      } @else if (loading()) {
        <div class="p-6">
          <div class="h-44 rounded-lg border border-slate-200 bg-slate-50 animate-pulse"></div>
        </div>
      }
    </section>
  `,
})
export class AccessAuditLogComponent {
  private readonly http = inject(HttpClient);
  readonly state = inject(WorkspaceState);

  readonly loading = signal<boolean>(false);
  readonly errorMsg = signal<string | null>(null);
  readonly audit = signal<AccessAuditPayload | null>(null);
  readonly actionFilter = signal<AuditActionFilter>('all');
  readonly searchQuery = signal<string>('');

  readonly filters: {key: AuditActionFilter; label: string}[] = [
    {key: 'all', label: 'All Events'},
    {key: 'reads', label: 'Data Access (READ)'},
    {key: 'writes', label: 'Modifications'},
    {key: 'exports', label: 'Exports'},
    {key: 'denied', label: 'Denied / Blocked'},
  ];

  readonly filteredEntries = computed(() => {
    const entries = this.audit()?.entries ?? [];
    const filter = this.actionFilter();
    const q = this.searchQuery().trim().toLowerCase();

    return entries.filter((item) => {
      if (filter === 'reads' && item.action !== 'READ') return false;
      if (filter === 'writes' && item.action !== 'CREATE' && item.action !== 'UPDATE') return false;
      if (filter === 'exports' && item.action !== 'EXPORT') return false;
      if (filter === 'denied' && item.action !== 'DENIED') return false;

      if (!q) return true;
      return (
        item.resource_domain.toLowerCase().includes(q) ||
        item.endpoint.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        (item.resource_id ?? '').toLowerCase().includes(q)
      );
    });
  });

  constructor() {
    effect(() => {
      this.state.dataVersion();
      this.state.activeRole();
      this.state.activeRegion();
      this.state.activeCurrency();
      void this.loadAudit();
    });
  }

  async loadAudit(): Promise<void> {
    this.loading.set(true);
    this.errorMsg.set(null);
    try {
      const res = await firstValueFrom(
        this.http.get<AccessAuditPayload>('/api/governance/access-audit', {
          headers: this.state.headers(),
          params: this.state.queryParams(),
        }),
      );
      this.audit.set(res);
    } catch {
      this.errorMsg.set('Unable to load role access audit history.');
      this.state.notify('Unable to load role access audit history.', 'error');
    } finally {
      this.loading.set(false);
    }
  }

  onSearch(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
  }

  formatTimestamp(iso: string): string {
    if (!iso) return '—';
    return iso.slice(0, 19).replace('T', ' ');
  }

  actionBadgeClass(action: AccessAuditItem['action']): string {
    switch (action) {
      case 'CREATE':
        return 'border-emerald-300 bg-emerald-50 text-emerald-800';
      case 'UPDATE':
        return 'border-teal-300 bg-teal-50 text-teal-800';
      case 'EXPORT':
        return 'border-sky-300 bg-sky-50 text-sky-800';
      case 'DENIED':
        return 'border-red-300 bg-red-50 text-red-800';
      case 'READ':
      default:
        return 'border-slate-300 bg-slate-50 text-slate-700';
    }
  }

  outcomeTextClass(outcome: AccessAuditItem['outcome']): string {
    switch (outcome) {
      case 'denied':
        return 'text-red-700';
      case 'redacted':
        return 'text-amber-700';
      case 'allowed':
      default:
        return 'text-emerald-700';
    }
  }

  outcomeIcon(outcome: AccessAuditItem['outcome']): string {
    switch (outcome) {
      case 'denied':
        return 'block';
      case 'redacted':
        return 'visibility_off';
      case 'allowed':
      default:
        return 'check_circle';
    }
  }
}
