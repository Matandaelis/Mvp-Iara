import {provideHttpClient, withFetch} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {FinanceComponent, FinancePayload} from './finance';

const FIXTURE_PAYLOAD: FinancePayload = {
  restricted: false,
  canEdit: true,
  funding: [
    {
      project_id: 1,
      code: 'WASH-KE-01',
      title: 'Turkana Climate-Resilient WASH',
      region: 'EAST_AFRICA',
      ccy: 'USD',
      budget_total: 1000000,
      incoming_funds: 900000,
      committed: 800000,
      disbursed: 700000,
      spent: 650000,
      burn_rate_pct: 65,
      disbursement_rate_pct: 87.5,
    },
    {
      project_id: 2,
      code: 'WASH-UG-02',
      title: 'Karamoja Rural Water Grid',
      region: 'EAST_AFRICA',
      ccy: 'USD',
      budget_total: 500000,
      incoming_funds: 500000,
      committed: 400000,
      disbursed: 350000,
      spent: 350000,
      burn_rate_pct: 70,
      disbursement_rate_pct: 87.5,
    },
    {
      project_id: 3,
      code: 'EDUC-BD-02',
      title: 'Sylhet Girls STEM Fellowship',
      region: 'SOUTH_ASIA',
      ccy: 'USD',
      budget_total: 400000,
      incoming_funds: 400000,
      committed: 320000,
      disbursed: 200000,
      spent: 160000,
      burn_rate_pct: 40,
      disbursement_rate_pct: 62.5,
    },
  ],
  donorFinancials: [
    {
      project_code: 'WASH-KE-01',
      line_ref: 'BL-1.1',
      line_name: 'Solar Borehole Infrastructure',
      ccy: 'USD',
      planned: 600000,
      actual: 420000,
      variance: 180000,
      utilization_pct: 70,
    },
  ],
  budgets: [],
  budgetLines: [{id: 1, project_id: 1, ref: 'BL-1.1', name: 'Solar Borehole Infrastructure'}],
  transactions: [
    {
      id: 1,
      project_id: 1,
      project_code: 'WASH-KE-01',
      ref: 'TX-WA-01',
      type: 4,
      txn_date: '2026-04-01',
      currency: 'USD',
      value: 650000,
      provider_name: 'Meridian Global',
      receiver_name: 'Turkana Water Co',
      budget_line_ref: 'BL-1.1',
      description: 'Borehole drilling milestone',
    },
    {
      id: 2,
      project_id: 3,
      project_code: 'EDUC-BD-02',
      ref: 'TX-ED-02',
      type: 3,
      txn_date: '2026-04-10',
      currency: 'USD',
      value: 200000,
      provider_name: 'Meridian Global',
      receiver_name: 'Sylhet Partner NGO',
      budget_line_ref: null,
      description: 'Sub-grant disbursement',
    },
  ],
  vfmIndicators: [
    {
      id: 1,
      project_id: 1,
      project_code: 'WASH-KE-01',
      project_title: 'Turkana Climate-Resilient WASH',
      region: 'EAST_AFRICA',
      dimension: 'efficiency',
      name: 'Cost per person provided safe water',
      unit_cost: 28.5,
      unit: 'person reached',
      currency: 'USD',
      display_currency: 'USD',
      live_unit_cost: 26,
      spent_fx: 650000,
      denominator_code: 'WASH-IND-01',
      denominator_title: 'People provided safe drinking water',
      denominator_total: 25000,
      linked_result_code: 'OUT-1',
      note: 'Derived from Type 4 spend divided by approved actuals.',
    },
  ],
  projects: [
    {id: 1, code: 'WASH-KE-01', title: 'Turkana Climate-Resilient WASH', default_currency: 'USD'},
    {id: 3, code: 'EDUC-BD-02', title: 'Sylhet Girls STEM Fellowship', default_currency: 'USD'},
  ],
};

describe('FinanceComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FinanceComponent],
      providers: [provideHttpClient(withFetch()), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('aggregates budget adherence by project and by region and computes 5Es scenario metrics', async () => {
    const fixture = TestBed.createComponent(FinanceComponent);
    fixture.detectChanges();

    const req = httpMock.expectOne((r) => r.url === '/api/finance');
    req.flush(FIXTURE_PAYLOAD);
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.portfolioTotals().budget).toBe(1900000);
    expect(comp.portfolioTotals().spent).toBe(1160000);
    expect(comp.regionalAdherence().length).toBe(2);

    const eastAfrica = comp.regionalAdherence().find((r) => r.region === 'EAST_AFRICA');
    expect(eastAfrica?.budget_total).toBe(1500000);
    expect(eastAfrica?.spent).toBe(1000000);
    expect(eastAfrica?.remaining).toBe(500000);
    expect(eastAfrica?.burn_rate_pct).toBe(66.7);

    // Filter transactions by type
    comp.txnTypeFilter.set('4');
    expect(comp.filteredTransactions().length).toBe(1);
    expect(comp.filteredTransactions()[0].ref).toBe('TX-WA-01');

    // Scenario modeler check
    comp.scenarioForm.setValue({
      projectedSpend: 250000,
      budgetCap: 500000,
      targetUnits: 10000,
      equityUnits: 6000,
    });
    expect(comp.scenarioMetrics().unitCost).toBe(25);
    expect(comp.scenarioMetrics().adherencePct).toBe(50);
    expect(comp.scenarioMetrics().equityPct).toBe(60);
  });
});
