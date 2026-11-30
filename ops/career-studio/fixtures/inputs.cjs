// Synthetic test data for the Career Studio engine. The person, employers and jobs are made up:
// real job-hunt content never goes in this repository.

const NOW = Date.parse('2026-11-29T15:00:00Z');

const resumeText = [
  'Jordan Rivera',
  'jordan.rivera@example.com | (555) 010-2000 | https://www.linkedin.com/in/jordan-rivera-example',
  'SUMMARY',
  'IT support specialist who builds workflow automation with n8n and Claude.',
  'EXPERIENCE',
  'IT Support Specialist | Northwind Health | New York, NY | Mar 2021 - Present',
  '- Resolved service desk tickets in ServiceNow for 900 staff',
  '- Built n8n workflow automation that routes incident tickets',
  'Help Desk Technician | Contoso Retail | Jun 2018 - Feb 2021',
  '- Supported Windows and macOS users and Active Directory accounts',
  'Lab Assistant Jan 2017 - May 2018',
  'SKILLS',
  'ServiceNow, n8n, Claude, Python, Splunk, Active Directory, Jira, ITIL',
  'CERTIFICATIONS',
  'CompTIA Security+ 2023',
  'PROJECTS',
  'AI Ops Atlas - Tauri dashboard for AI agents and n8n workflows',
  'Splunk brute-force detection lab: SIEM detection rules for failed logins',
  'EDUCATION',
  'Example State University | B.S. Information Technology | 2018',
].join('\n');

const linkedinFiles = [
  { name: 'Profile.csv', text: 'First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary,Industry,Zip Code,Geo Location\nJordan,Rivera,,1 Main St,Jan 1 1990,IT Support | Automation,,IT,10001,"New York, New York"\n' },
  { name: 'Positions.csv', text: 'Company Name,Title,Description,Location,Started On,Finished On\nNorthwind Health,IT Support Analyst,,"New York, NY",Apr 2021,\nContoso Retail,Help Desk Technician,"Reset passwords\nImaged laptops",,Jun 2018,Feb 2021\n' },
  { name: 'Skills.csv', text: 'Name\nServiceNow\nZapier\n' },
  { name: 'Certifications.csv', text: 'Name,Url,Authority,Started On,Finished On,License Number\nCompTIA Security+,,CompTIA,Jan 2023,,\n' },
];

const verifiedFacts = [
  { fact_id: 'F01', claim: 'Cut ticket triage time with an n8n routing workflow', project: 'Northwind', evidence: 'x', confirmed: true },
  { fact_id: 'F02', claim: 'Unconfirmed claim that must not be used', project: '', evidence: '', confirmed: false },
];

const posting = (o) => '<html><head><title>' + (o.pageTitle || o.title) + '</title><script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@type': 'JobPosting', datePosted: '2026-11-20', ...o.ld }) + '</script></head><body><h1>' + o.title + '</h1>' + (o.body || '') + '</body></html>';

const JOBS = {
  hybrid: { url: 'https://boards.greenhouse.io/acme/jobs/111?utm_source=linkedin&gh_src=abc', statusCode: 200, body: posting({ title: 'AI Automation Engineer', ld: { title: 'AI Automation Engineer', hiringOrganization: { name: 'Acme AI' }, identifier: { value: 'REQ-111' }, jobLocation: { address: { addressLocality: 'New York', addressRegion: 'NY', addressCountry: 'US' } }, baseSalary: { currency: 'USD', value: { minValue: 120000, maxValue: 150000, unitText: 'YEAR' } }, description: '<p>Hybrid role. Build workflow automation with n8n and Claude, LLM agents and orchestration. Python, ServiceNow integration, Jira.</p>' } }) },
  remote: { url: 'https://jobs.lever.co/beta/222', statusCode: 200, body: posting({ title: 'Forward Deployed Engineer', ld: { title: 'Forward Deployed Engineer', hiringOrganization: 'Beta Labs', jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: { '@type': 'Country', name: 'USA' }, description: 'Remote. Deploy AI solutions with customers; automation, Python, APIs, Kubernetes, Terraform.' } }) },
  closed: { url: 'https://jobs.ashbyhq.com/gamma/333', statusCode: 200, body: posting({ title: 'IT Support Specialist', body: '<p>This job is no longer accepting applications.</p>', ld: { title: 'IT Support Specialist', hiringOrganization: { name: 'Gamma' }, description: 'Service desk support.' } }) },
  gone: { url: 'https://example-co.com/careers/444', statusCode: 404, body: 'Not found' },
  blocked: { url: 'https://www.linkedin.com/jobs/view/555/', statusCode: 999, body: '' },
  noData: { url: 'https://delta.example/careers/666', statusCode: 200, body: '<html><title>Careers - Service Desk Lead</title><body>Apply now</body></html>' },
  dupeTracking: { url: 'https://boards.greenhouse.io/acme/jobs/111?utm_campaign=x', statusCode: 200, body: '' },
  dupeReq: { url: 'https://acme.example/jobs/ai-automation', statusCode: 200, body: posting({ title: 'AI Automation Engineer', ld: { title: 'AI Automation Engineer', hiringOrganization: { name: 'Acme AI' }, identifier: { value: 'REQ-111' }, description: 'Same job on the company site.' } }) },
  excluded: { url: 'https://jobs.lever.co/epsilon/777', statusCode: 200, body: posting({ title: 'Sales Engineer, AI', ld: { title: 'Sales Engineer, AI', hiringOrganization: { name: 'Epsilon' }, jobLocationType: 'TELECOMMUTE', description: 'AI automation sales quota.' } }) },
  lowPay: { url: 'https://jobs.lever.co/zeta/888', statusCode: 200, body: posting({ title: 'Service Desk Analyst', ld: { title: 'Service Desk Analyst', hiringOrganization: { name: 'Zeta' }, jobLocation: { address: { addressLocality: 'White Plains', addressRegion: 'NY' } }, baseSalary: { currency: 'USD', value: { minValue: 25, maxValue: 30, unitText: 'HOUR' } }, description: 'Hybrid. Service desk, ServiceNow, ITIL, Active Directory, incident management. Automation a plus.' } }) },
  expired: { url: 'https://jobs.lever.co/eta/999', statusCode: 200, body: posting({ title: 'AI Operations Analyst', ld: { title: 'AI Operations Analyst', hiringOrganization: { name: 'Eta' }, validThrough: '2026-11-01', description: 'AI operations.' } }) },
};

const alertEmail = [
  'Your job alert for automation engineer',
  'AI Automation Engineer - Acme AI: https://www.linkedin.com/comm/jobs/view/555/?trackingId=abc&refId=xyz',
  'Unsubscribe: https://www.linkedin.com/comm/psettings/email-unsubscribe?x=1',
].join('\n');

function rawInputs(over = {}) {
  return {
    resumeText, resumeFile: 'resume.pdf', linkedinFiles, verifiedFacts,
    location: 'New York City / Westchester, NY', radiusMiles: '30', workModes: ['Hybrid', 'Remote'],
    salaryFloor: '90000', salaryTargetMin: '110000', salaryTargetMax: '160000', roleFamilies: '', exclusions: 'sales',
    jobLinks: Object.values(JOBS).map((j) => j.url).join('\n'), alertEmails: alertEmail, includeUnverified: false,
    ...over,
  };
}
const pagesFor = (checks) => checks.map((c) => { const hit = Object.values(JOBS).find((j) => j.url === c.url || require('../engine.cjs').canonicalUrl(j.url) === c.url); return hit ? { url: c.url, source: c.source, statusCode: hit.statusCode, body: hit.body } : { url: c.url, source: c.source, error: 'timeout' }; });

module.exports = { NOW, resumeText, linkedinFiles, verifiedFacts, JOBS, alertEmail, rawInputs, pagesFor, posting };
