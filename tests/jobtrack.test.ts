import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractFromTabSnapshot } from '../src/chrome/extensionApi';
import {
  ApplicationStore,
  StaleWriteError,
  ValidationError,
} from '../src/storage/applicationStore';
import {
  MemoryStorageBackend,
  StorageAccessError,
} from '../src/storage/storageBackend';
import {
  applicationsToCsv,
  sanitizeAndEscapeCsvCell,
} from '../src/utils/csv';
import {
  getEffectiveSortTimestamp,
  isFollowUpOverdue,
} from '../src/utils/dates';
import { extractJobPostingFromJsonLd } from '../src/utils/jobPostingParser';
import { normalizeJobUrl, validateHttpUrl } from '../src/utils/url';

describe('JobPosting JSON-LD extraction', () => {
  it('extracts fields from a top-level JobPosting object', () => {
    const raw = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      title: 'Staff TypeScript Engineer',
      hiringOrganization: { '@type': 'Organization', name: 'Acme Cloud' },
      jobLocation: {
        '@type': 'Place',
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Amsterdam',
          addressCountry: 'NL',
        },
      },
    });

    const result = extractJobPostingFromJsonLd([raw], 'Fallback Page Title');
    assert.equal(result.foundJobPosting, true);
    assert.equal(result.position, 'Staff TypeScript Engineer');
    assert.equal(result.company, 'Acme Cloud');
    assert.equal(result.location, 'Amsterdam, NL');
  });

  it('extracts fields from array and @graph JSON-LD structures and skips malformed blocks', () => {
    const malformed = '{ this is not valid json';
    const graphBlock = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', name: 'Careers Portal' },
        {
          '@type': ['JobPosting'],
          title: 'Backend Platform Engineer',
          hiringOrganization: { name: 'Helios Data' },
          jobLocationType: 'TELECOMMUTE',
          applicantLocationRequirements: { '@type': 'Country', name: 'EU' },
        },
      ],
    });

    const result = extractJobPostingFromJsonLd(
      [malformed, graphBlock],
      'Ignored Title'
    );
    assert.equal(result.foundJobPosting, true);
    assert.equal(result.position, 'Backend Platform Engineer');
    assert.equal(result.company, 'Helios Data');
    assert.equal(result.location, 'Remote (EU)');
  });

  it('resolves @id hiringOrganization references in @graph and strips UTF-8 BOM', () => {
    const bomGraph = `\uFEFF${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        { '@id': 'https://example.com/#org', '@type': 'Organization', name: 'Nordic Forge' },
        {
          '@type': 'JobPosting',
          title: 'Design Systems Engineer',
          hiringOrganization: { '@id': 'https://example.com/#org' },
        },
      ],
    })}`;

    const result = extractJobPostingFromJsonLd([bomGraph], 'Fallback');
    assert.equal(result.foundJobPosting, true);
    assert.equal(result.position, 'Design Systems Engineer');
    assert.equal(result.company, 'Nordic Forge');
    assert.equal(result.location, '');
  });

  it('does not fabricate unknown company or location and falls back to page title when JSON-LD is missing', () => {
    const result = extractJobPostingFromJsonLd([], 'Product Manager - Careers');
    assert.equal(result.foundJobPosting, false);
    assert.equal(result.position, 'Product Manager - Careers');
    assert.equal(result.company, '');
    assert.equal(result.location, '');
  });

  it('returns manual mode on restricted chrome:// pages', () => {
    const extracted = extractFromTabSnapshot({
      title: 'Extensions',
      url: 'chrome://extensions',
      accessible: false,
      jsonLdBlocks: [],
    });
    assert.equal(extracted.source, 'manual');
    assert.equal(extracted.tabAccessible, false);
    assert.equal(extracted.jobUrl, '');
    assert.equal(extracted.company, '');
  });
});

describe('URL validation and duplicate-safe normalization', () => {
  it('accepts only http and https URLs', () => {
    assert.equal(
      validateHttpUrl('https://jobs.example.com/123').valid,
      true
    );
    assert.equal(
      validateHttpUrl('http://jobs.example.com/123').valid,
      true
    );
    assert.equal(
      validateHttpUrl('javascript:alert(1)').valid,
      false
    );
    assert.equal(
      validateHttpUrl('chrome://extensions').valid,
      false
    );
    assert.equal(
      validateHttpUrl('file:///etc/passwd').valid,
      false
    );
  });

  it('strips tracking parameters while keeping job ID parameters intact', () => {
    const urlA =
      'https://Jobs.Example.com/view/?currentJobId=98765&utm_source=linkedin&fbclid=xyz#apply';
    const urlB =
      'https://jobs.example.com/view?trk=public_jobs&currentJobId=98765&ref=share';
    const differentJob =
      'https://jobs.example.com/view?currentJobId=11111&utm_source=linkedin';

    assert.equal(normalizeJobUrl(urlA), normalizeJobUrl(urlB));
    assert.equal(
      normalizeJobUrl(urlA),
      'https://jobs.example.com/view?currentJobId=98765'
    );
    assert.notEqual(normalizeJobUrl(urlA), normalizeJobUrl(differentJob));

    const indeedA = 'https://indeed.example/viewjob?jk=abc999&utm_medium=email';
    const indeedB = 'https://indeed.example/viewjob?jk=abc999&gclid=12345';
    assert.equal(normalizeJobUrl(indeedA), normalizeJobUrl(indeedB));
    assert.equal(
      normalizeJobUrl(indeedA),
      'https://indeed.example/viewjob?jk=abc999'
    );
  });
});

describe('End-to-end save -> dashboard -> update -> persistence -> duplicate flow', () => {
  it('saves from job page, syncs status updates live, detects duplicates, and persists across store reloads', async () => {
    const backend = new MemoryStorageBackend();
    const popupStore = new ApplicationStore(backend);
    const dashboardStore = new ApplicationStore(backend);

    const dashboardSnapshots: number[] = [];
    const popupSnapshots: string[] = [];

    const unsubDash = dashboardStore.subscribe((apps) => {
      dashboardSnapshots.push(apps.length);
    });
    const unsubPopup = popupStore.subscribe((apps) => {
      if (apps[0]) popupSnapshots.push(apps[0].status);
    });

    // 1. Extract from active job listing tab and save from Popup
    const extracted = extractFromTabSnapshot({
      title: 'Frontend Engineer – Tavriqelo',
      url: 'https://careers.example.com/role?gh_jid=7741&utm_source=x',
      accessible: true,
      jsonLdBlocks: [
        JSON.stringify({
          '@type': 'JobPosting',
          title: 'Frontend Engineer',
          hiringOrganization: { name: 'Orbit Labs' },
          jobLocation: {
            '@type': 'Place',
            address: { addressLocality: 'London', addressCountry: 'UK' },
          },
        }),
      ],
    });

    const created = await popupStore.createApplication({
      position: extracted.position,
      company: extracted.company,
      location: extracted.location,
      jobUrl: extracted.jobUrl,
      status: 'Saved',
    });

    assert.equal(created.status, 'Saved');
    assert.equal(created.outcome, null);
    assert.deepEqual(dashboardSnapshots, [1]);

    // 2. Dashboard updates status Saved -> Applied -> Interview + notes + follow-up date
    const applied = await dashboardStore.updateApplication(
      created.id,
      {
        status: 'Applied',
        appliedAt: '2026-11-20',
        followUpAt: '2026-11-22',
        notes: 'Sent portfolio link.\nRecruiter: Alex',
      },
      { expectedUpdatedAt: created.updatedAt }
    );
    assert.equal(applied.status, 'Applied');

    const interview = await dashboardStore.updateApplication(
      created.id,
      { status: 'Interview' },
      { expectedUpdatedAt: applied.updatedAt }
    );
    assert.equal(interview.status, 'Interview');
    // Popup subscriber received Applied and Interview immediately
    assert.ok(popupSnapshots.includes('Applied'));
    assert.ok(popupSnapshots.includes('Interview'));

    // 3. Duplicate URL detection with different tracking params
    const duplicates = await popupStore.findByUrl(
      'https://careers.example.com/role?gh_jid=7741&fbclid=99999'
    );
    assert.equal(duplicates.length, 1);
    assert.equal(duplicates[0].id, created.id);
    assert.equal(duplicates[0].status, 'Interview');

    // 4. Simulate Chrome restart with brand new store instance over same backend
    const restartedStore = new ApplicationStore(backend);
    const reloaded = await restartedStore.listApplications();
    assert.equal(reloaded.length, 1);
    assert.equal(reloaded[0].position, 'Frontend Engineer');
    assert.equal(reloaded[0].company, 'Orbit Labs');
    assert.equal(reloaded[0].status, 'Interview');
    assert.equal(reloaded[0].appliedAt, '2026-11-20');
    assert.equal(reloaded[0].followUpAt, '2026-11-22');
    assert.equal(reloaded[0].notes, 'Sent portfolio link.\nRecruiter: Alex');

    // 5. Overdue follow-up logic
    assert.equal(isFollowUpOverdue(reloaded[0], '2026-11-27'), true);

    // Closing application clears overdue state and allows outcome
    const closed = await restartedStore.updateApplication(
      created.id,
      { status: 'Closed', outcome: 'Accepted' },
      { expectedUpdatedAt: reloaded[0].updatedAt }
    );
    assert.equal(closed.outcome, 'Accepted');
    assert.equal(isFollowUpOverdue(closed, '2026-11-27'), false);

    unsubDash();
    unsubPopup();
  });

  it('prevents stale writes from overwriting newer concurrent edits and serializes parallel creates', async () => {
    const backend = new MemoryStorageBackend();
    const store = new ApplicationStore(backend);

    // Parallel creates should not lose either record
    const [first, second] = await Promise.all([
      store.createApplication({ position: 'Role A', company: 'Comp A' }),
      store.createApplication({ position: 'Role B', company: 'Comp B' }),
    ]);

    const all = await store.listApplications();
    assert.equal(all.length, 2);
    assert.notEqual(first.id, second.id);

    // Simulate concurrent edit with stale timestamp
    const updated = await store.updateApplication(
      first.id,
      { status: 'Applied' },
      { expectedUpdatedAt: first.updatedAt }
    );

    await assert.rejects(
      () =>
        store.updateApplication(
          first.id,
          { notes: 'Stale overwrite attempt' },
          { expectedUpdatedAt: first.updatedAt }
        ),
      (err: unknown) =>
        err instanceof StaleWriteError &&
        err.latestRecord?.status === updated.status
    );
  });

  it('surfaces ValidationError on bad input and StorageAccessError on backend failure', async () => {
    const backend = new MemoryStorageBackend();
    const store = new ApplicationStore(backend);

    await assert.rejects(
      () =>
        store.createApplication({
          position: '   ',
          jobUrl: 'javascript:void(0)',
        }),
      (err: unknown) =>
        err instanceof ValidationError &&
        Boolean(err.fieldErrors.position) &&
        Boolean(err.fieldErrors.jobUrl)
    );

    backend.failNextGet = new Error('Quota exceeded');
    await assert.rejects(
      () => store.listApplications(),
      (err: unknown) => err instanceof StorageAccessError
    );
  });
});

describe('Date sorting and CSV export safety', () => {
  it('sorts by appliedAt when present and falls back to createdAt when empty', () => {
    const appliedEarlier = {
      appliedAt: '2026-11-10',
      createdAt: '2026-11-25T10:00:00.000Z',
    };
    const savedLater = {
      appliedAt: null,
      createdAt: '2026-11-20T10:00:00.000Z',
    };
    assert.ok(
      getEffectiveSortTimestamp(savedLater) >
        getEffectiveSortTimestamp(appliedEarlier)
    );
  });

  it('escapes commas, quotes, multi-line notes, and neutralizes Excel formula injection', () => {
    assert.equal(sanitizeAndEscapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
    assert.equal(sanitizeAndEscapeCsvCell('+1+2'), `'+1+2`);
    assert.equal(sanitizeAndEscapeCsvCell('-100'), `'-100`);
    assert.equal(sanitizeAndEscapeCsvCell('@SUM(A1:A2)'), `'@SUM(A1:A2)`);
    assert.equal(
      sanitizeAndEscapeCsvCell('Line 1, "quoted"\nLine 2'),
      `"Line 1, ""quoted""\nLine 2"`
    );

    const csv = applicationsToCsv([
      {
        id: 'id-1',
        position: 'Engineer, Frontend',
        company: '=HYPERLINK("http://bad.example")',
        location: 'Berlin, DE',
        jobUrl: 'https://example.com/job/1',
        normalizedUrl: 'https://example.com/job/1',
        status: 'Interview',
        outcome: null,
        appliedAt: '2026-11-21',
        followUpAt: '2026-11-28',
        notes: 'Spoke with "Dana"\nFollow up next week',
        createdAt: '2026-11-20T09:00:00.000Z',
        updatedAt: '2026-11-21T12:00:00.000Z',
      },
    ]);

    assert.ok(csv.includes('"Engineer, Frontend"'));
    assert.ok(csv.includes(`"'=HYPERLINK(""http://bad.example"")"`));
    assert.ok(csv.includes('"Spoke with ""Dana""\nFollow up next week"'));
  });
});
