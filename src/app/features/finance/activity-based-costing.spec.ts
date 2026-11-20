import {provideHttpClient, withFetch} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {
  AbcCostingComponent,
  AbcPlanPayload,
  classifyGapState,
  computeDriverLineTotal,
  computeResourceGap,
} from './activity-based-costing';

const FIXTURE_ABC_PAYLOAD: AbcPlanPayload = {
  restricted: false,
  viewerSummaryOnly: false,
  canEdit: true,
  canEditRates: true,
  currency: 'USD',
  projects: [
    {
      id: 1,
      code: 'KE-WASH-2025',
      title: 'Turkana & Karamoja Climate-Resilient WASH Infrastructure',
      default_currency: 'USD',
      region: 'EAST_AFRICA',
      results: [{id: 11, code: 'OUTC-1', title: 'Sustained year-round household access'}],
      budgetLines: [{id: 11, ref: 'BL-1.2', name: 'Community Water Committee Capacity & O&M'}],
    },
    {
      id: 2,
      code: 'BD-HLTH-2025',
      title: 'Bengal Delta Maternal Health & Salinity Adaptation',
      default_currency: 'EUR',
      region: 'SOUTH_ASIA',
      results: [{id: 21, code: 'OUTC-2', title: 'Increased skilled birth attendance'}],
      budgetLines: [{id: 21, ref: 'BL-2.2', name: 'Mobile Midwifery Outreach Teams'}],
    },
  ],
  unitCostRates: [
    {
      id: 1,
      code: 'UCR-ENUM-DAY',
      category: 'human_resources',
      category_label: 'Human Resources & Enumerators',
      name: 'Field Enumerator Stipend & Per Diem',
      unit_label: 'person-day',
      default_unit_cost: 55,
      currency: 'USD',
      unit_cost_fx: 55,
      display_currency: 'USD',
    },
    {
      id: 6,
      code: 'UCR-LAB-ASSAY',
      category: 'field_surveys',
      category_label: 'Surveys & Lab Assays',
      name: 'Borehole Water Quality Assay',
      unit_label: 'sample',
      default_unit_cost: 42,
      currency: 'USD',
      unit_cost_fx: 42,
      display_currency: 'USD',
    },
  ],
  activities: [
    {
      id: 1,
      project_id: 1,
      project_code: 'KE-WASH-2025',
      project_title: 'Turkana & Karamoja Climate-Resilient WASH Infrastructure',
      region: 'EAST_AFRICA',
      code: 'ABC-KE-01',
      title: 'Turkana Catchment Census & Telemetry Calibration',
      me_component: 'Component 6: Routine Monitoring & DQA',
      linked_result_id: 11,
      linked_result_code: 'OUTC-1',
      linked_result_title: 'Sustained year-round household access',
      linked_budget_line_id: 11,
      linked_budget_line_ref: 'BL-1.2',
      linked_budget_line_name: 'Community Water Committee Capacity & O&M',
      responsible_owner: 'R. Ochieng',
      fiscal_quarter: '2026-Q3',
      currency: 'USD',
      display_currency: 'USD',
      secured_funding: 12000,
      actual_spent: 10500,
      status: 'in_progress',
      notes: 'Quarterly census round.',
      items: [
        {
          id: 101,
          abc_activity_id: 1,
          rate_id: 1,
          category: 'human_resources',
          category_label: 'Human Resources & Enumerators',
          resource_name: 'Field Enumerator Stipend & Per Diem',
          unit_label: 'person-day',
          quantity: 10,
          frequency: 20,
          unit_cost: 55,
          currency: 'USD',
          line_total_native: 11000,
          unit_cost_fx: 55,
          line_total_fx: 11000,
        },
        {
          id: 102,
          abc_activity_id: 1,
          rate_id: 6,
          category: 'field_surveys',
          category_label: 'Surveys & Lab Assays',
          resource_name: 'Borehole Water Quality Assay',
          unit_label: 'sample',
          quantity: 100,
          frequency: 1,
          unit_cost: 42,
          currency: 'USD',
          line_total_native: 4200,
          unit_cost_fx: 42,
          line_total_fx: 4200,
        },
      ],
      total_needed_fx: 15200,
      secured_funding_fx: 12000,
      actual_spent_fx: 10500,
      resource_gap_fx: 3200,
      variance_fx: 4700,
      adherence_pct: 69.1,
    },
    {
      id: 2,
      project_id: 2,
      project_code: 'BD-HLTH-2025',
      project_title: 'Bengal Delta Maternal Health & Salinity Adaptation',
      region: 'SOUTH_ASIA',
      code: 'ABC-BD-01',
      title: 'Coastal Clinic Exit Survey Round',
      me_component: 'Component 8: Surveys & Surveillance',
      linked_result_id: 21,
      linked_result_code: 'OUTC-2',
      linked_result_title: 'Increased skilled birth attendance',
      linked_budget_line_id: 21,
      linked_budget_line_ref: 'BL-2.2',
      linked_budget_line_name: 'Mobile Midwifery Outreach Teams',
      responsible_owner: 'Dr. S. Rahman',
      fiscal_quarter: '2026-Q4',
      currency: 'EUR',
      display_currency: 'USD',
      secured_funding: 20000,
      actual_spent: 18000,
      status: 'completed',
      notes: 'Completed exit survey.',
      items: [],
      total_needed_fx: 19500,
      secured_funding_fx: 21800,
      actual_spent_fx: 19620,
      resource_gap_fx: -2300,
      variance_fx: -120,
      adherence_pct: 100.6,
    },
  ],
  summary: {
    totalNeededFx: 34700,
    totalSecuredFx: 33800,
    totalActualFx: 30120,
    totalGapFx: 900,
    portfolioBudgetFx: 350000,
    meSharePct: 9.91,
    fundedPct: 97.4,
    categoryBreakdown: [
      {category: 'human_resources', label: 'Human Resources & Enumerators', amountFx: 11000, sharePct: 31.7},
      {category: 'field_surveys', label: 'Surveys & Lab Assays', amountFx: 4200, sharePct: 12.1},
    ],
    projectRollup: [
      {
        project_id: 1,
        code: 'KE-WASH-2025',
        title: 'Turkana & Karamoja Climate-Resilient WASH Infrastructure',
        region: 'EAST_AFRICA',
        activityCount: 1,
        effectiveBudgetFx: 210000,
        neededFx: 15200,
        securedFx: 12000,
        actualFx: 10500,
        gapFx: 3200,
        meSharePct: 7.24,
      },
    ],
  },
};

describe('AbcCostingComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AbcCostingComponent],
      providers: [provideHttpClient(withFetch()), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('computes driver line totals and resource gap states accurately', () => {
    expect(computeDriverLineTotal(24, 18, 55)).toBe(23760);
    expect(computeDriverLineTotal(3500, 4, 1.25)).toBe(17500);
    expect(computeResourceGap(91020, 72000)).toBe(19020);
    expect(computeResourceGap(31650, 38000)).toBe(-6350);
    expect(classifyGapState(19020)).toBe('deficit');
    expect(classifyGapState(0)).toBe('balanced');
    expect(classifyGapState(-6350)).toBe('surplus');
  });

  it('loads ABC plan, applies unit-cost preset with live preview, and submits new cost driver', async () => {
    const fixture = TestBed.createComponent(AbcCostingComponent);
    fixture.detectChanges();

    const initReq = httpMock.expectOne((r) => r.url === '/api/finance/abc');
    initReq.flush(FIXTURE_ABC_PAYLOAD);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.filteredActivities().length).toBe(2);
    expect(comp.scopedTotals().needed).toBe(34700);
    expect(comp.scopedTotals().gap).toBe(900);

    // Filter by project
    comp.projectFilter.set('KE-WASH-2025');
    expect(comp.filteredActivities().length).toBe(1);
    expect(comp.scopedTotals().needed).toBe(15200);
    expect(comp.scopedTotals().gap).toBe(3200);

    // Apply standard rate preset & verify live preview calculation
    comp.applyRatePreset({target: {value: '6'}} as unknown as Event);
    comp.driverForm.patchValue({quantity: 50, frequency: 2});
    expect(comp.liveDriverPreview()).toBe(4200);

    // Submit cost driver item
    const active = comp.selectedActivity()!;
    const submitPromise = comp.submitDriver(active);
    const postReq = httpMock.expectOne('/api/finance/abc/activities/1/items');
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body.quantity).toBe(50);
    expect(postReq.request.body.unit_cost).toBe(42);
    postReq.flush({id: 999});

    await submitPromise;
    await new Promise((resolve) => setTimeout(resolve, 0));

    // bumpVersion triggers reload
    const reloadReq = httpMock.expectOne((r) => r.url === '/api/finance/abc');
    reloadReq.flush(FIXTURE_ABC_PAYLOAD);
    await fixture.whenStable();
  });
});
