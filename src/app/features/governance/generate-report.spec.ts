import {provideHttpClient, withFetch} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {WorkspaceState} from '../../core/workspace-state';
import {
  DashboardExportSnapshot,
  GenerateReportComponent,
  IatiXmlExportSnapshot,
} from './generate-report';

const DASHBOARD_FIXTURE: DashboardExportSnapshot = {
  kpis: {
    projectsCount: 2,
    totalBudget: 2100000,
    totalSpent: 1530000,
    burnRatePct: 72.9,
    avgAttainmentPct: 91.4,
    achievedIndicators: 2,
    totalIndicators: 3,
    pendingDqa: 1,
  },
  projects: [
    {
      id: 1,
      code: 'KE-WASH-2025',
      iati_identifier: 'NL-KVK-41209876-KE-WASH-2025',
      title: 'Turkana Climate-Resilient WASH',
      region: 'EAST_AFRICA',
      status: 2,
      planned_start: '2025-01-01',
      planned_end: '2027-12-31',
    },
  ],
  funding: [
    {
      project_id: 1,
      code: 'KE-WASH-2025',
      title: 'Turkana Climate-Resilient WASH',
      ccy: 'USD',
      budget_total: 2100000,
      spent: 1530000,
      burn_rate_pct: 72.9,
    },
  ],
  indicatorVariance: [
    {
      indicator_code: 'PEOPLE_WITH_ACCESS',
      indicator_name: 'People with safe water access',
      project_code: 'KE-WASH-2025',
      unit: 'people',
      target_value: 46000,
      actual_value: 46550,
      pct_achieved: 101.2,
      status: 'achieved',
    },
  ],
  beneficiaryReach: {
    totalPeopleReached: 46550,
    femaleReached: 25400,
    maleReached: 21150,
    youthReached: 12000,
    disabilityReached: 1840,
  },
  vfmIndicators: [
    {
      dimension: 'efficiency',
      name: 'Cost per person reached',
      unit_cost: 32.87,
      unit: 'per person',
      currency: 'USD',
    },
  ],
  redactionManifest: {
    active_role: 'project_manager',
    active_org_name: 'Meridian Global Foundation',
    max_access_level: 'restricted',
    dqa_gate: 'All DQA lifecycle states',
    pii_visibility: 'Masked unless consent=granted & DPO-reviewed',
    safeguarding_visibility: 'Suppressed (Admin/Safeguarding Focal Point only)',
    events: [],
  },
};

const XML_FIXTURE: IatiXmlExportSnapshot = {
  version: '2.03',
  activityCount: 2,
  datapointCount: 8,
  suppressedDatapoints: 0,
  includeBudgets: true,
  includeTransactions: true,
  role: 'project_manager',
  region: 'ALL',
  currency: 'USD',
  redactionManifest: DASHBOARD_FIXTURE.redactionManifest,
  xml: '<?xml version="1.0" encoding="UTF-8"?><iati-activities version="2.03"></iati-activities>',
};

describe('GenerateReportComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GenerateReportComponent],
      providers: [provideHttpClient(withFetch()), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('enforces role permissions, exports IATI v2.03 XML, and builds a valid PDF summary', async () => {
    const fixture = TestBed.createComponent(GenerateReportComponent);
    fixture.detectChanges();

    const dashReq = httpMock.expectOne((r) => r.url === '/api/dashboard');
    dashReq.flush(DASHBOARD_FIXTURE);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.roleAllowsFinancials()).toBe(true);
    expect(comp.roleAllowsVfm()).toBe(true);

    // Export IATI XML
    let emitted = 0;
    comp.exported.subscribe(() => emitted++);
    const xmlPromise = comp.exportIatiXml();
    const xmlReq = httpMock.expectOne((r) => r.url === '/api/iati/export');
    xmlReq.flush(XML_FIXTURE);
    await xmlPromise;

    expect(comp.xmlSnapshot()?.version).toBe('2.03');
    expect(emitted).toBe(1);

    // Build PDF summary via jsPDF
    const pdfDoc = await comp.buildDashboardPdf(DASHBOARD_FIXTURE);
    const pdfBuffer = pdfDoc.output('arraybuffer');
    expect(pdfBuffer.byteLength).toBeGreaterThan(500);

    // Switch role to data_entry and verify financial/VfM export permissions lock
    const state = TestBed.inject(WorkspaceState);
    state.setRole('data_entry');
    fixture.detectChanges();

    const fieldDashReq = httpMock.expectOne((r) => r.url === '/api/dashboard');
    fieldDashReq.flush({
      ...DASHBOARD_FIXTURE,
      funding: [],
      vfmIndicators: [],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(comp.roleAllowsFinancials()).toBe(false);
    expect(comp.roleAllowsVfm()).toBe(false);
    expect(comp.financialClearanceLabel()).toBe('Redacted (Field Staff)');
  });
});
