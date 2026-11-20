import {provideHttpClient, withFetch} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {WorkspaceState} from '../../core/workspace-state';
import {AccessAuditLogComponent, AccessAuditPayload} from './access-audit-log';

const PM_AUDIT_FIXTURE: AccessAuditPayload = {
  activeRole: 'project_manager',
  actor: {
    full_name: 'Ronald Ochieng',
    email: 'r.ochieng@meridian-iati.org',
    title: 'Regional Program Manager',
    org_name: 'Meridian Global Foundation',
    scope_summary: 'Reporting org projects · Draft–Approved DQA',
  },
  summary: {
    total: 3,
    reads: 1,
    modifications: 2,
    exports: 0,
    denied: 0,
    lastActivityAt: '2026-11-20T04:45:03.000Z',
  },
  entries: [
    {
      id: 3,
      timestamp: '2026-11-20T04:45:03.000Z',
      role: 'project_manager',
      actor_email: 'r.ochieng@meridian-iati.org',
      actor_name: 'Ronald Ochieng',
      action: 'UPDATE',
      resource_domain: 'DQA & Evidence Gate',
      resource_id: '#1004',
      endpoint: 'POST /api/datapoints/1004/dqa',
      http_status: 200,
      outcome: 'allowed',
      summary: 'Approved datapoint #1004 linked to verified evidence document #1',
    },
    {
      id: 4,
      timestamp: '2026-11-20T04:40:19.000Z',
      role: 'project_manager',
      actor_email: 'r.ochieng@meridian-iati.org',
      actor_name: 'Ronald Ochieng',
      action: 'READ',
      resource_domain: 'Results & Logframes',
      resource_id: 'ALL',
      endpoint: 'GET /api/logframes',
      http_status: 200,
      outcome: 'allowed',
      summary: 'Inspected regional results chain and indicator targets',
    },
    {
      id: 5,
      timestamp: '2026-11-20T04:38:11.000Z',
      role: 'project_manager',
      actor_email: 'r.ochieng@meridian-iati.org',
      actor_name: 'Ronald Ochieng',
      action: 'CREATE',
      resource_domain: 'Projects & DAC Sectors',
      resource_id: '#1',
      endpoint: 'POST /api/activities/1/risks',
      http_status: 201,
      outcome: 'allowed',
      summary: 'Logged environmental risk update',
    },
  ],
};

const DONOR_AUDIT_FIXTURE: AccessAuditPayload = {
  activeRole: 'donor',
  actor: {
    full_name: 'Claire Pemberton',
    email: 'grants@fcdo.gov.uk',
    title: 'Senior Programme Donor Lead',
    org_name: 'FCDO (Institutional Donor)',
    scope_summary: 'Funded projects · Approved DQA only',
  },
  summary: {
    total: 2,
    reads: 1,
    modifications: 0,
    exports: 0,
    denied: 1,
    lastActivityAt: '2026-11-20T04:32:44.000Z',
  },
  entries: [
    {
      id: 6,
      timestamp: '2026-11-20T04:32:44.000Z',
      role: 'donor',
      actor_email: 'grants@fcdo.gov.uk',
      actor_name: 'Claire Pemberton',
      action: 'READ',
      resource_domain: 'Executive Dashboard',
      resource_id: 'FCDO-PORTFOLIO',
      endpoint: 'GET /api/dashboard',
      http_status: 200,
      outcome: 'redacted',
      summary: 'Accessed FCDO-funded project KPIs',
    },
    {
      id: 8,
      timestamp: '2026-11-20T04:25:50.000Z',
      role: 'donor',
      actor_email: 'grants@fcdo.gov.uk',
      actor_name: 'Claire Pemberton',
      action: 'DENIED',
      resource_domain: 'PII & AAP Governance',
      resource_id: '#1',
      endpoint: 'PATCH /api/beneficiaries/1/consent',
      http_status: 403,
      outcome: 'denied',
      summary: 'Blocked attempt by donor role to modify beneficiary consent record',
    },
  ],
};

describe('AccessAuditLogComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AccessAuditLogComponent],
      providers: [provideHttpClient(withFetch()), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads role-scoped access & modification history, filters events, and reloads when active role changes', async () => {
    const fixture = TestBed.createComponent(AccessAuditLogComponent);
    fixture.detectChanges();

    const initialReq = httpMock.expectOne(
      (r) => r.url === '/api/governance/access-audit' && r.headers.get('X-User-Role') === 'project_manager',
    );
    initialReq.flush(PM_AUDIT_FIXTURE);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.audit()?.summary.total).toBe(3);
    expect(comp.filteredEntries().length).toBe(3);

    // Filter to modifications (CREATE + UPDATE)
    comp.actionFilter.set('writes');
    expect(comp.filteredEntries().length).toBe(2);

    // Search within modifications
    comp.searchQuery.set('1004');
    expect(comp.filteredEntries().length).toBe(1);
    expect(comp.filteredEntries()[0].endpoint).toBe('POST /api/datapoints/1004/dqa');

    // Reset filters and switch active role to donor
    comp.actionFilter.set('all');
    comp.searchQuery.set('');
    const state = TestBed.inject(WorkspaceState);
    state.setRole('donor');
    fixture.detectChanges();

    const donorReq = httpMock.expectOne(
      (r) => r.url === '/api/governance/access-audit' && r.headers.get('X-User-Role') === 'donor',
    );
    donorReq.flush(DONOR_AUDIT_FIXTURE);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(comp.audit()?.activeRole).toBe('donor');
    expect(comp.audit()?.summary.denied).toBe(1);
    comp.actionFilter.set('denied');
    expect(comp.filteredEntries().length).toBe(1);
    expect(comp.filteredEntries()[0].http_status).toBe(403);
  });
});
