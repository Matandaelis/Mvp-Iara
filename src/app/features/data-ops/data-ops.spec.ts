import {provideHttpClient, withFetch} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {DataOpsComponent} from './data-ops';

const PRESETS_FIXTURE = {
  canIngest: true,
  collectionRounds: [
    {
      id: 1,
      project_id: 1,
      round: 'R2-Endline',
      instrument_name: 'Household WASH Kobo Survey',
      mode: 'CAPI',
      enumerator: 'Field Team A',
      target_n: 500,
      achieved_n: 460,
      response_rate: 92,
      status: 'in_progress',
    },
  ],
  documents: [
    {id: 10, title: 'Q2 Water Quality Lab Verification.pdf', access: 'public', category: 'A08'},
  ],
};

const GOVERNANCE_FIXTURE = {
  strictPiiAutoMasking: false,
  redactionManifest: {
    role: 'admin',
    pii_visibility: 'consent_gated',
  },
  dqaQueue: [
    {
      id: 101,
      indicator_code: 'WASH-IND-01',
      indicator_title: 'People provided safe drinking water',
      period_label: '2026-Q2',
      disagg_label: 'Female / Rural',
      location_name: 'Turkana North',
      kind: 'actual',
      value_num: 12400,
      unit: 'people',
      dqa_status: 'approved',
      recorded_by: 'Field Officer',
      verified_by: 'M&E Lead',
      source_system: 'KoboToolbox',
      etl_run_id: 'ETL-01',
      evidence_document_ids: [10],
      evidence_verified: true,
      evidence_titles: ['Q2 Water Quality Lab Verification.pdf'],
    },
    {
      id: 102,
      indicator_code: 'WASH-IND-02',
      indicator_title: 'Solar boreholes commissioned',
      period_label: '2026-Q2',
      disagg_label: 'Total',
      location_name: 'Turkana Central',
      kind: 'actual',
      value_num: 4,
      unit: 'boreholes',
      dqa_status: 'submitted',
      recorded_by: 'Field Officer',
      verified_by: null,
      source_system: 'ODK Central',
      etl_run_id: 'ETL-02',
      evidence_document_ids: [],
      evidence_verified: false,
      evidence_titles: [],
    },
  ],
  beneficiaries: [
    {
      id: 1,
      external_ref: 'KE-TURK-00192',
      btype: 'household',
      country: 'KE',
      admin1: 'Turkana',
      consent_status: 'granted' as const,
      legal_basis: 'informed_consent',
      safeguarding_concern: false,
    },
    {
      id: 2,
      external_ref: 'BEN-TOKEN-84A2',
      btype: 'individual',
      country: 'KE',
      admin1: 'Turkana',
      consent_status: 'withdrawn' as const,
      legal_basis: 'withdrawn',
      safeguarding_concern: false,
    },
  ],
  audits: [],
};

describe('DataOpsComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DataOpsComponent],
      providers: [provideHttpClient(withFetch()), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  function flushInitialLoads(): void {
    const presetsReq = httpMock.expectOne((r) => r.url === '/api/data-tables/presets');
    presetsReq.flush(PRESETS_FIXTURE);
    const govReq = httpMock.expectOne((r) => r.url === '/api/governance');
    govReq.flush(GOVERNANCE_FIXTURE);
  }

  it('computes document verification summary, filters missing evidence, and toggles PII auto-masking', async () => {
    const fixture = TestBed.createComponent(DataOpsComponent);
    fixture.detectChanges();
    flushInitialLoads();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.dqaSummary()).toEqual({docVerified: 1, missingDoc: 1});
    expect(comp.filteredDqaQueue().length).toBe(2);

    // Filter to missing evidence only
    comp.dqaFilter.set('missing_doc');
    expect(comp.filteredDqaQueue().length).toBe(1);
    expect(comp.filteredDqaQueue()[0].id).toBe(102);

    // Check masked vs unmasked beneficiary detection
    expect(comp.isBeneficiaryMasked(comp.beneficiaries()[0])).toBe(false);
    expect(comp.isBeneficiaryMasked(comp.beneficiaries()[1])).toBe(true);

    // Toggle global PII auto-masking switch
    const globalTogglePromise = comp.toggleGlobalPiiMasking();
    const maskReq = httpMock.expectOne((r) => r.url === '/api/governance/pii-masking' && r.method === 'PATCH');
    expect(maskReq.request.body).toEqual({enabled: true});
    maskReq.flush({strictPiiAutoMasking: true});
    await globalTogglePromise;

    // Toggle per-beneficiary consent withdrawal
    const benTogglePromise = comp.toggleBeneficiaryMask(comp.beneficiaries()[0]);
    const benReq = httpMock.expectOne((r) => r.url === '/api/beneficiaries/1/consent' && r.method === 'PATCH');
    expect(benReq.request.body).toEqual({consent_status: 'withdrawn'});
    benReq.flush({ok: true});
    await benTogglePromise;

    // Flush reloads triggered by bumpVersion() after detectChanges
    fixture.detectChanges();
    const pendingPresets = httpMock.match((r) => r.url === '/api/data-tables/presets');
    for (const r of pendingPresets) r.flush(PRESETS_FIXTURE);
    const pendingGov = httpMock.match((r) => r.url === '/api/governance');
    for (const r of pendingGov) r.flush(GOVERNANCE_FIXTURE);
  });
});
