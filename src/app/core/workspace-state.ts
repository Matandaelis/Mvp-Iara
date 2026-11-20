import {HttpClient, HttpHeaders} from '@angular/common/http';
import {Injectable, computed, inject, signal} from '@angular/core';
import {firstValueFrom} from 'rxjs';

export type UserRole =
  | 'admin'
  | 'project_manager'
  | 'evaluator'
  | 'data_entry'
  | 'finance'
  | 'donor'
  | 'viewer';

export type RegionKey = 'ALL' | 'EAST_AFRICA' | 'SOUTH_ASIA' | 'LATIN_AMERICA' | 'MENA';

export interface StakeholderUser {
  id: number;
  email: string;
  full_name: string;
  org_id: number;
  org_name: string;
  role: UserRole;
  title: string;
  scope_summary: string;
}

export interface RedactionManifest {
  active_role: UserRole;
  active_org_name: string;
  max_access_level: string;
  dqa_gate: string;
  pii_visibility: string;
  safeguarding_visibility: string;
  events: {
    domain: string;
    rule: string;
    affected_count: number;
    action: 'filtered' | 'masked' | 'suppressed' | 'read_only';
  }[];
}

@Injectable({providedIn: 'root'})
export class WorkspaceState {
  private readonly http = inject(HttpClient);

  readonly activeRole = signal<UserRole>('project_manager');
  readonly activeRegion = signal<RegionKey>('ALL');
  readonly activeCurrency = signal<string>('USD');
  readonly users = signal<StakeholderUser[]>([]);
  readonly toast = signal<{text: string; tone: 'success' | 'error'} | null>(null);
  readonly dataVersion = signal<number>(0);

  readonly activeUser = computed<StakeholderUser | null>(() => {
    const role = this.activeRole();
    return this.users().find((u) => u.role === role) ?? null;
  });

  readonly regionLabel = computed(() => {
    switch (this.activeRegion()) {
      case 'EAST_AFRICA':
        return 'East Africa';
      case 'SOUTH_ASIA':
        return 'South Asia';
      case 'LATIN_AMERICA':
        return 'Latin America';
      case 'MENA':
        return 'MENA';
      default:
        return 'All Regions';
    }
  });

  async loadContext(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<{users: StakeholderUser[]}>('/api/context', {
          headers: this.headers(),
        }),
      );
      this.users.set(res.users);
    } catch {
      this.notify('Unable to load stakeholder context.', 'error');
    }
  }

  headers(): HttpHeaders {
    return new HttpHeaders({
      'X-User-Role': this.activeRole(),
    });
  }

  queryParams(extra?: Record<string, string>): Record<string, string> {
    return {
      role: this.activeRole(),
      region: this.activeRegion(),
      currency: this.activeCurrency(),
      ...extra,
    };
  }

  setRole(role: UserRole): void {
    this.activeRole.set(role);
    this.bumpVersion();
  }

  setRegion(region: RegionKey): void {
    this.activeRegion.set(region);
    this.bumpVersion();
  }

  setCurrency(currency: string): void {
    this.activeCurrency.set(currency);
    this.bumpVersion();
  }

  bumpVersion(): void {
    this.dataVersion.update((v) => v + 1);
  }

  notify(text: string, tone: 'success' | 'error' = 'success'): void {
    this.toast.set({text, tone});
    setTimeout(() => {
      if (this.toast()?.text === text) {
        this.toast.set(null);
      }
    }, 3600);
  }

  async exportIatiXml(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<{xml: string; activityCount: number}>('/api/iati/export', {
          headers: this.headers(),
          params: {...this.queryParams(), format: 'json'},
        }),
      );
      const blob = new Blob([res.xml], {type: 'application/xml;charset=utf-8'});
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `meridian-iati-v203-${this.activeRole()}.xml`;
      anchor.click();
      URL.revokeObjectURL(url);
      this.notify(`Exported IATI v2.03 XML (${res.activityCount} activities for ${this.activeRole()}).`);
    } catch {
      this.notify('Failed to export IATI v2.03 XML.', 'error');
    }
  }
}
