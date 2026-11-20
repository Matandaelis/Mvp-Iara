import {provideHttpClient, withFetch} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {TheoryOfChangeComponent, TocProjectBundle} from './theory-of-change';

const TOC_FIXTURE: {canEdit: boolean; projects: TocProjectBundle[]} = {
  canEdit: true,
  projects: [
    {
      project: {
        id: 1,
        code: 'KE-WASH-01',
        iati_identifier: 'GB-GOV-1-TURKANA-01',
        title: 'Turkana Climate-Resilient WASH',
        region: 'EAST_AFRICA',
        planned_start: '2025-01-01',
        planned_end: '2027-12-31',
      },
      nodes: [
        {
          id: 1,
          project_id: 1,
          stage: 'input',
          sphere: 'control',
          code: 'INP-1.1',
          title: 'Solar Pump Hardware & Grant',
          narrative: 'Bulk-procured solar pumping arrays',
          linked_result_id: null,
          linked_result_code: null,
          linked_result_title: null,
          indicator_count: 0,
          attainment_pct: null,
          risk_count: 0,
        },
        {
          id: 3,
          project_id: 1,
          stage: 'activity',
          sphere: 'control',
          code: 'ACT-1.1',
          title: 'Borehole Rehabilitation',
          narrative: 'Drill deep standby casings',
          linked_result_id: null,
          linked_result_code: null,
          linked_result_title: null,
          indicator_count: 0,
          attainment_pct: null,
          risk_count: 0,
        },
        {
          id: 5,
          project_id: 1,
          stage: 'output',
          sphere: 'control',
          code: 'OUTP-1',
          title: 'Solar boreholes commissioned',
          narrative: '16/18 solar water kiosks commissioned',
          linked_result_id: 12,
          linked_result_code: 'OUTP-1',
          linked_result_title: 'Solar boreholes commissioned',
          indicator_count: 1,
          attainment_pct: 88.9,
          risk_count: 1,
        },
        {
          id: 6,
          project_id: 1,
          stage: 'outcome',
          sphere: 'influence',
          code: 'OUTC-1',
          title: 'Sustained year-round safe water access',
          narrative: '98% uptime on smart-meter kiosks',
          linked_result_id: 11,
          linked_result_code: 'OUTC-1',
          linked_result_title: 'Sustained safe water access',
          indicator_count: 2,
          attainment_pct: 94.2,
          risk_count: 0,
        },
        {
          id: 7,
          project_id: 1,
          stage: 'impact',
          sphere: 'interest',
          code: 'IMP-1',
          title: 'Reduced waterborne disease incidence',
          narrative: '34% drop in clinic waterborne visits',
          linked_result_id: 10,
          linked_result_code: 'IMP-1',
          linked_result_title: 'Reduced waterborne disease',
          indicator_count: 1,
          attainment_pct: 100,
          risk_count: 0,
        },
      ],
      edges: [
        {
          id: 1,
          project_id: 1,
          from_node_id: 1,
          to_node_id: 3,
          mechanism: 'CapEx enables deep-well drilling',
          evidence_strength: 'strong',
          assumption_id: null,
          assumption_statement: null,
          assumption_holds: null,
        },
        {
          id: 3,
          project_id: 1,
          from_node_id: 3,
          to_node_id: 5,
          mechanism: 'Commissioning telemetry delivers water kiosks',
          evidence_strength: 'strong',
          assumption_id: null,
          assumption_statement: null,
          assumption_holds: null,
        },
        {
          id: 5,
          project_id: 1,
          from_node_id: 5,
          to_node_id: 6,
          mechanism: 'Reliable kiosks ensure year-round safe water',
          evidence_strength: 'strong',
          assumption_id: 1,
          assumption_statement: 'County spare-parts supply chain remains liquid',
          assumption_holds: true,
        },
        {
          id: 6,
          project_id: 1,
          from_node_id: 6,
          to_node_id: 7,
          mechanism: 'Consistent safe water cuts diarrheal disease',
          evidence_strength: 'moderate',
          assumption_id: 2,
          assumption_statement: 'Severe El Nino flooding does not contaminate boreholes',
          assumption_holds: false,
        },
      ],
      results: [
        {id: 10, code: 'IMP-1', type: 3, title: 'Reduced waterborne disease'},
        {id: 11, code: 'OUTC-1', type: 2, title: 'Sustained safe water access'},
        {id: 12, code: 'OUTP-1', type: 1, title: 'Solar boreholes commissioned'},
      ],
      assumptions: [
        {
          id: 1,
          result_id: 11,
          statement: 'County spare-parts supply chain remains liquid',
          holds: true,
          verified_at: '2026-04-12',
        },
        {
          id: 2,
          result_id: 10,
          statement: 'Severe El Nino flooding does not contaminate boreholes',
          holds: false,
          verified_at: '2026-05-01',
        },
      ],
      risks: [],
    },
  ],
};

describe('TheoryOfChangeComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TheoryOfChangeComponent],
      providers: [provideHttpClient(withFetch()), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  function flushTocLoad(): void {
    const reqs = httpMock.match((r) => r.url === '/api/theory-of-change');
    for (const r of reqs) {
      r.flush(TOC_FIXTURE);
    }
  }

  it('traces upstream and downstream causal nodes and detects broken assumptions', async () => {
    const fixture = TestBed.createComponent(TheoryOfChangeComponent);
    fixture.detectChanges();
    flushTocLoad();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.strongEvidenceCount()).toBe(3);
    expect(comp.brokenAssumptionEdges().length).toBe(1);
    expect(comp.visibleEdges().length).toBe(4);

    // Select intermediate Output node (id = 5)
    comp.selectNode(5);
    expect(Array.from(comp.upstreamNodeIds()).sort()).toEqual([1, 3]);
    expect(Array.from(comp.downstreamNodeIds()).sort()).toEqual([6, 7]);
    expect(comp.visibleEdges().length).toBe(4);

    // Toggle node again clears selection
    comp.selectNode(5);
    expect(comp.selectedNodeId()).toBeNull();
  });

  it('creates a ToC node, toggles assumption health, and surfaces 422 toc_no_cycle errors', async () => {
    const fixture = TestBed.createComponent(TheoryOfChangeComponent);
    fixture.detectChanges();
    flushTocLoad();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();

    const comp = fixture.componentInstance;

    // Submit new ToC node
    comp.openNodeModal();
    comp.nodeForm.setValue({
      stage: 'output',
      sphere: 'control',
      code: 'OUTP-2',
      title: 'Youth pump mechanics certified',
      narrative: '48 county mechanics certified in maintenance',
      linked_result_id: '12',
    });
    const nodePromise = comp.submitNode();
    const postNode = httpMock.expectOne(
      (r) => r.url === '/api/theory-of-change/nodes' && r.method === 'POST',
    );
    expect(postNode.request.body).toEqual({
      project_id: 1,
      stage: 'output',
      sphere: 'control',
      code: 'OUTP-2',
      title: 'Youth pump mechanics certified',
      narrative: '48 county mechanics certified in maintenance',
      linked_result_id: 12,
    });
    postNode.flush({id: 99, code: 'OUTP-2'});
    await nodePromise;

    fixture.detectChanges();
    flushTocLoad();

    // Toggle broken assumption back to holds=true
    const assumpPromise = comp.toggleAssumption(2, true);
    const patchAssump = httpMock.expectOne(
      (r) => r.url === '/api/assumptions/2' && r.method === 'PATCH',
    );
    expect(patchAssump.request.body).toEqual({holds: true});
    patchAssump.flush({id: 2, holds: true});
    await assumpPromise;

    fixture.detectChanges();
    flushTocLoad();

    // Attempt cyclic causal link (7 -> 1) and verify 422 message surfaces in ruleError
    comp.openEdgeModal();
    comp.edgeForm.setValue({
      from_node_id: 7,
      to_node_id: 1,
      evidence_strength: 'moderate',
      assumption_id: '',
      mechanism: 'Feedback loop test',
    });
    const edgePromise = comp.submitEdge();
    const postEdge = httpMock.expectOne(
      (r) => r.url === '/api/theory-of-change/edges' && r.method === 'POST',
    );
    postEdge.flush(
      {error: 'toc_no_cycle() constraint triggered: causal link creates a circular loop.'},
      {status: 422, statusText: 'Unprocessable Entity'},
    );
    await edgePromise;

    expect(comp.ruleError()).toContain('toc_no_cycle()');
  });
});
