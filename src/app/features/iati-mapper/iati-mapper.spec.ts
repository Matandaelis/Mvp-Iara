import {CdkDragDrop} from '@angular/cdk/drag-drop';
import {provideHttpClient, withFetch} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {
  IatiSchemaElement,
  IatiSchemaMapperComponent,
  InternalProjectField,
  SchemaMapperPayload,
} from './iati-mapper';

const MAPPER_FIXTURE: SchemaMapperPayload = {
  canEdit: true,
  sampleProject: {
    id: 1,
    code: 'WASH-KE-01',
    iati_identifier: 'GB-CHC-202601-WASH-KE-01',
    title: 'Turkana Climate-Resilient WASH',
  },
  internalFields: [
    {
      key: 'project.iati_identifier',
      table: 'project',
      column: 'iati_identifier',
      type: 'text',
      group: 'Identification',
      sample: 'GB-CHC-202601-WASH-KE-01',
    },
    {
      key: 'project.title',
      table: 'project',
      column: 'title',
      type: 'text',
      group: 'Identification',
      sample: 'Turkana Climate-Resilient WASH',
    },
    {
      key: 'document.url',
      table: 'document',
      column: 'url',
      type: 'text',
      group: 'Documents & Conditions',
      sample: 'https://meridian-iati.org/docs/wash-ke-01-dqa.pdf',
    },
  ],
  iatiElements: [
    {
      xpath: 'iati-activity/iati-identifier',
      elementName: 'iati-identifier',
      group: 'Identification',
      cardinality: '1..1',
      required: true,
      codelist: 'OrganisationIdentifier',
      description: 'Globally unique IATI activity identifier.',
    },
    {
      xpath: 'iati-activity/title/narrative',
      elementName: 'title',
      group: 'Identification',
      cardinality: '1..1',
      required: true,
      codelist: 'Language',
      description: 'Human-readable project title.',
    },
    {
      xpath: 'iati-activity/document-link/@url',
      elementName: 'document-link',
      group: 'Documents & Conditions',
      cardinality: '0..*',
      required: false,
      codelist: 'DocumentCategory',
      description: 'URL of verified evidence or evaluation document.',
    },
  ],
  mappings: [{iatiXpath: 'iati-activity/iati-identifier', internalFieldKey: 'project.iati_identifier'}],
};

describe('IatiSchemaMapperComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IatiSchemaMapperComponent],
      providers: [provideHttpClient(withFetch()), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads IATI v2.03 schema elements, supports drag-drop mapping, unmapping, XML preview, and persistence', async () => {
    const fixture = TestBed.createComponent(IatiSchemaMapperComponent);
    fixture.detectChanges();

    const loadReq = httpMock.expectOne((r) => r.url === '/api/iati/schema-mapper' && r.method === 'GET');
    loadReq.flush(MAPPER_FIXTURE);
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.mappedCount()).toBe(1);
    expect(comp.requiredTotalCount()).toBe(2);
    expect(comp.missingRequiredCount()).toBe(1);

    // Simulate CDK drag-and-drop assignment for project.title -> iati-activity/title/narrative
    const titleField = MAPPER_FIXTURE.internalFields[1];
    const mockDropEvent = {
      item: {data: titleField},
    } as unknown as CdkDragDrop<IatiSchemaElement, InternalProjectField[]>;
    comp.onDropOnElement(mockDropEvent, 'iati-activity/title/narrative');

    expect(comp.mappedCount()).toBe(2);
    expect(comp.missingRequiredCount()).toBe(0);

    // Assign document link and verify live XML preview updates
    comp.assignMapping('iati-activity/document-link/@url', 'document.url');
    const xml = comp.generatedMappedXml();
    expect(xml).toContain('<iati-identifier>GB-CHC-202601-WASH-KE-01</iati-identifier>');
    expect(xml).toContain('<title><narrative>Turkana Climate-Resilient WASH</narrative></title>');
    expect(xml).toContain('<document-link url="https://meridian-iati.org/docs/wash-ke-01-dqa.pdf" />');

    // Unmap and persist via PUT
    comp.unmapXpath('iati-activity/document-link/@url');
    expect(comp.mappedCount()).toBe(2);

    const savePromise = comp.saveMappings();
    const saveReq = httpMock.expectOne((r) => r.url === '/api/iati/schema-mapper' && r.method === 'PUT');
    expect((saveReq.request.body as {mappings: unknown[]}).mappings.length).toBe(2);
    saveReq.flush({ok: true});
    await savePromise;
  });
});
