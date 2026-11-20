import {provideHttpClient, withFetch} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {
  RiskActivityBundle,
  RiskMitigationMatrixComponent,
  classifyRiskBand,
  computeRiskReductionPct,
} from './risk-mitigation-matrix';

const ACTIVITIES_FIXTURE: RiskActivityBundle[] = [
  {
    project: {
      id: 1,
      code: 'KE-WASH-01',
      title: 'Turkana Climate-Resilient WASH',
    },
    results: [{id: 11, code: 'OUTC-1', title: 'Sustained safe water access'}],
    risks: [
      {
        id: 1,
        project_id: 1,
        seq: 1,
        category: 'Environmental',
        description: 'Prolonged dry spell lowers borehole static water levels',
        likelihood: 4,
        impact: 4,
        residual_likelihood: 2,
        residual_impact: 3,
        mitigation: 'Pre-drill deeper standby casings & solar telemetry alerts',
        owner: 'R. Ochieng',
        status: 'mitigating',
        linked_result_id: 11,
        linked_result_code: 'OUTC-1',
      },
    ],
  },
  {
    project: {
      id: 4,
      code: 'JO-CASH-04',
      title: 'Mafraq Humanitarian Cash',
    },
    results: [{id: 40, code: 'OUTP-4', title: 'Timely winterization cash transfers'}],
    risks: [
      {
        id: 4,
        project_id: 4,
        seq: 1,
        category: 'Fiduciary',
        description: 'Mobile-money liquidity bottleneck spikes transfer latency',
        likelihood: 5,
        impact: 4,
        residual_likelihood: 3,
        residual_impact: 4,
        mitigation: 'Dual PSP redundancy and pre-funded Amman escrow tranche',
        owner: 'L. Haddad',
        status: 'open',
        linked_result_id: 40,
        linked_result_code: 'OUTP-4',
      },
    ],
  },
];

describe('RiskMitigationMatrixComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RiskMitigationMatrixComponent],
      providers: [provideHttpClient(withFetch()), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('computes inherent vs residual risk scores, severity bands, and reduction percentages', () => {
    expect(classifyRiskBand(20)).toBe('Critical');
    expect(classifyRiskBand(12)).toBe('High');
    expect(classifyRiskBand(6)).toBe('Medium');
    expect(classifyRiskBand(4)).toBe('Low');
    expect(computeRiskReductionPct(16, 6)).toBe(62.5);

    const fixture = TestBed.createComponent(RiskMitigationMatrixComponent);
    fixture.componentRef.setInput('activities', ACTIVITIES_FIXTURE);
    fixture.componentRef.setInput('selectedProjectId', 1);
    fixture.componentRef.setInput('canEdit', true);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    // Portfolio mode: Risk 1 (16 -> 6), Risk 4 (20 -> 12)
    expect(comp.scopedRisks().length).toBe(2);
    expect(comp.summaryStats()).toEqual({
      avgInherent: 18,
      avgResidual: 9,
      avgReductionPct: 50,
      highOrCriticalResidual: 1,
    });

    // Click residual cell L3 x I4 (score 12) filters down to Risk 4
    comp.toggleCellFilter(3, 4);
    expect(comp.filteredRisks().length).toBe(1);
    expect(comp.filteredRisks()[0].id).toBe(4);

    // Switch to Active Project scope (Project 1) and clear cell filter
    comp.toggleCellFilter(3, 4);
    comp.scopeMode.set('selected');
    expect(comp.scopedRisks().length).toBe(1);
    expect(comp.scopedRisks()[0].residual_score).toBe(6);
  });

  it('recalculates live residual risk score on input changes and persists updates via PATCH /api/risks/:id', async () => {
    const fixture = TestBed.createComponent(RiskMitigationMatrixComponent);
    fixture.componentRef.setInput('activities', ACTIVITIES_FIXTURE);
    fixture.componentRef.setInput('selectedProjectId', 1);
    fixture.componentRef.setInput('canEdit', true);
    fixture.detectChanges();

    const comp = fixture.componentInstance;

    // Load Risk 1 for tuning
    const risk1 = comp.scopedRisks().find((r) => r.id === 1)!;
    comp.loadRiskForTuning(risk1);
    expect(comp.liveInherentScore()).toBe(16);
    expect(comp.liveResidualScore()).toBe(6);
    expect(comp.liveReductionPct()).toBe(62.5);

    // Lower residual likelihood from 2 to 1 and residual impact from 3 to 2 -> Residual = 2 (Low, -87.5%)
    comp.assessmentForm.patchValue({
      residual_likelihood: 1,
      residual_impact: 2,
      mitigation: 'Dual standby boreholes + automated telemetry shutdown',
    });
    expect(comp.liveResidualScore()).toBe(2);
    expect(comp.liveResidualBand()).toBe('Low');
    expect(comp.liveReductionPct()).toBe(87.5);

    const savePromise = comp.saveAssessment();
    const patchReq = httpMock.expectOne((r) => r.url === '/api/risks/1' && r.method === 'PATCH');
    expect(patchReq.request.body).toEqual({
      category: 'Environmental',
      linked_result_id: 11,
      owner: 'R. Ochieng',
      description: 'Prolonged dry spell lowers borehole static water levels',
      likelihood: 4,
      impact: 4,
      mitigation: 'Dual standby boreholes + automated telemetry shutdown',
      residual_likelihood: 1,
      residual_impact: 2,
    });
    patchReq.flush({id: 1, residual_likelihood: 1, residual_impact: 2});
    await savePromise;

    // Reset to new risk and verify POST /api/activities/1/risks
    comp.resetCalculatorToNew();
    comp.assessmentForm.patchValue({
      project_id: 1,
      category: 'Supply Chain',
      description: 'Solar inverter import customs delay',
      likelihood: 4,
      impact: 5,
      mitigation: 'Bonded regional warehouse reserve',
      residual_likelihood: 2,
      residual_impact: 4,
    });
    expect(comp.liveInherentScore()).toBe(20);
    expect(comp.liveResidualScore()).toBe(8);
    expect(comp.liveResidualBand()).toBe('Medium');

    const createPromise = comp.saveAssessment();
    const postReq = httpMock.expectOne(
      (r) => r.url === '/api/activities/1/risks' && r.method === 'POST',
    );
    expect(postReq.request.body.residual_likelihood).toBe(2);
    expect(postReq.request.body.residual_impact).toBe(4);
    postReq.flush({id: 99});
    await createPromise;
  });
});
