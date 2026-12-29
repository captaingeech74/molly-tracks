// Development only: writes obviously fake data to .fixture/ so the site and email
// can be previewed without a LegiScan key. Never committed, never deployed.
//   node scripts/dev-fixture.mjs && DATA_DIR=.fixture/data DIST_DIR=.fixture/dist node scripts/build.mjs
import { rm } from 'node:fs/promises';
import { ROOT, join, loadConfig, writeJson, todayIn, addDays, SECTION_RANK } from './lib/util.mjs';
import { compileTopics, classifyTopics, diffBill } from './lib/classify.mjs';

const config = await loadConfig();
const today = todayIn(config.site.timezone);
const out = join(ROOT, '.fixture', 'data');
await rm(join(ROOT, '.fixture'), { recursive: true, force: true });

const compiled = compileTopics(config);
let id = 9000000;
const mk = (state, number, title, description, searchTopics, status, history, extra = {}) => {
  const bill = {
    id: ++id, hash: `h${id}`, state, number, title, description,
    url: `https://legiscan.com/${state}/bill/${number.replace(/\s/g, '')}/2027`, stateUrl: `https://example.org/${state.toLowerCase()}/${number.replace(/\s/g, '')}`,
    session: { id: 1, name: '2027 Regular Session', yearStart: 2027, yearEnd: 2028, sineDie: false },
    status, statusDate: history.at(-1)?.date || today, body: 'S', currentBody: 'S', committee: extra.committee || 'Judiciary',
    history: history.map(([d, action, major]) => ({ date: addDays(today, d), action, chamber: number.startsWith('H') || number.startsWith('A') ? 'House' : 'Senate', major: !!major })),
    texts: [{ docId: id * 10, date: addDays(today, -20), type: 'Introduced', url: `https://legiscan.com/text/${id}`, stateUrl: '' }],
    calendar: (extra.calendar || []).map(([d, description]) => ({ date: addDays(today, d), time: '9:30 AM', type: 'Hearing', location: 'Room 412', description })),
    sponsors: [{ name: 'Sample Sponsor', party: 'D', role: 'Sen', primary: true }, { name: 'Example Cosponsor', party: 'R', role: 'Sen', primary: false }],
    sponsorCount: 2, votes: extra.votes || [], relevance: 90, firstSeen: addDays(today, -6), updated: today,
  };
  Object.assign(bill, classifyTopics(bill, searchTopics, compiled));
  return bill;
};

// [bill, number of trailing history entries that count as "new" on which day offset]
const cases = [
  [mk('CA', 'SB 361', 'Data broker registration: accessible deletion mechanism', 'Requires data brokers to register annually and honor deletion requests submitted through a single state-run mechanism. Adds audit requirements and raises daily penalties for failure to register.', ['data-brokers'], 4, [[-40, 'Introduced. Read first time.'], [-12, 'Read third time. Passed. Ordered to the Assembly.', 1], [-3, 'Enrolled and presented to the Governor.', 1], [-1, 'Approved by the Governor. Chaptered by Secretary of State.', 1]]), 1, 0],
  [mk('NJ', 'A 1649', "Expands Daniel's Law protections to child protective investigators", "Extends the prohibition on disclosing the home address of judicial officers, prosecutors and law enforcement officers under Daniel's Law to cover child protective investigators and their immediate family members.", ['daniels-law'], 2, [[-30, 'Introduced, Referred to Assembly Judiciary Committee'], [-9, 'Reported out of Assembly Committee, 2nd Reading', 1], [-1, 'Passed by the Assembly (74-2-0)', 1]], { votes: [{ date: addDays(today, -1), desc: 'Assembly Floor: Third Reading', yea: 74, nay: 2, passed: true, chamber: 'House', url: 'https://legiscan.com/NJ/rollcall/1' }] }), 1, 0],
  [mk('VA', 'HB 2710', 'License plate readers; use by law enforcement, data retention limits', 'Limits law-enforcement use of automatic license plate recognition systems to listed purposes, caps retention of plate data at 21 days, and requires annual public reporting.', ['alpr'], 1, [[-18, 'Prefiled and ordered printed'], [-6, 'Referred to Committee for Courts of Justice'], [-1, 'Reported from Courts of Justice with substitute (14-Y 7-N)', 1]], { calendar: [[4, 'House Appropriations: Public Safety Subcommittee']] }), 1, 0],
  [mk('MA', 'S 45', 'An Act establishing the Massachusetts Consumer Data Privacy Act', 'Establishes consumer rights to access, correct, delete and port personal data, and imposes duties on controllers and processors including data minimization and a private right of action.', ['comprehensive'], 1, [[-3, 'Referred to the committee on Advanced Information Technology, the Internet and Cybersecurity'], [-1, 'Hearing scheduled for 01/12/2027']], { calendar: [[9, 'Joint Committee on Advanced Information Technology']] }), 1, 0],
  [mk('TX', 'HB 186', 'Relating to the registration of data brokers; providing a civil penalty', 'Requires data brokers to register with the secretary of state and to implement a comprehensive information security program.', ['data-brokers'], 1, [[-1, 'Filed']]), 1, 0],
  [mk('WA', 'SB 5062', 'Concerning the management, oversight, and use of consumer personal data', 'Creates the Washington Privacy Act governing controllers and processors of personal data.', ['comprehensive'], 1, [[-1, 'Prefiled for introduction.']]), 1, 0],
  [mk('IL', 'HB 3041', 'Automated license plate reader data: sharing restrictions', 'Prohibits sharing ALPR data with out-of-state agencies for immigration or reproductive-health enforcement.', ['alpr'], 1, [[-2, 'Filed with the Clerk'], [-1, 'First Reading. Referred to Rules Committee']]), 2, 0],
  [mk('OK', 'SB 546', 'Consumer data privacy; creating the Oklahoma Computer Data Privacy Act', 'Establishes consumer rights over personal data collected by businesses.', ['comprehensive'], 6, [[-50, 'First Reading'], [-1, 'Failed in Committee - Judiciary', 1]]), 1, 0],
  [mk('NY', 'S 2277', 'Relates to the state operations budget', 'Makes appropriations for the support of government. Part QQ references data brokers in a reporting clause.', ['data-brokers'], 1, [[-10, 'Referred to Finance'], [-1, 'Amend and recommit to Finance']]), 1, 0],
  [mk('MD', 'HB 807', 'Judicial officers: personal information, protection (Judge Andrew F. Wilkinson Judicial Security Act)', 'Allows a protected individual to request that a person not publish the personal information of the individual on the Internet.', ['daniels-law'], 2, [[-25, 'First Reading Judiciary'], [-3, 'Third Reading Passed (137-0)', 1]]), 1, -1],
  [mk('CO', 'SB 41', 'Privacy protections for children online data', 'Adds heightened protections to the Colorado Privacy Act for processing the personal data of a minor by a controller.', ['comprehensive'], 3, [[-33, 'Introduced In Senate - Assigned to Business'], [-2, 'Senate Considered House Amendments - Result was to Concur - Repass', 1]]), 1, -1],
  [mk('FL', 'H 1283', 'Automated License Plate Recognition Systems', 'Requires agencies to adopt policies and audits for license plate recognition systems.', ['alpr'], 1, [[-3, 'Filed'], [-2, 'Referred to Criminal Justice Subcommittee']]), 1, -1],
  [mk('VT', 'H 121', 'An act relating to enhancing consumer privacy and the age-appropriate design code', 'Proposes a comprehensive consumer data privacy law and amends data broker registration requirements.', ['comprehensive', 'data-brokers'], 5, [[-60, 'Read first time and referred to the Committee on Commerce'], [-4, 'Vetoed by the Governor', 1]]), 1, -2],
  [mk('OR', 'HB 2008', 'Relating to data brokers; prohibiting sale of precise geolocation data', 'Prohibits a data broker from selling precise geolocation data and the personal data of persons under 16.', ['data-brokers'], 1, [[-40, 'First reading. Referred to Speaker’s desk.'], [-4, 'Public Hearing held.']]), 1, -2],
];

const days = new Map();
const index = { baselineDone: true, baselineStarted: addDays(today, -6), baselineFinished: addDays(today, -3), bills: {} };
for (const [bill, fresh, offset] of cases) {
  const date = addDays(today, offset);
  const prev = { ...bill, status: bill.status > 1 ? bill.status - 1 : bill.status, history: bill.history.slice(0, -fresh), calendar: [], texts: bill.texts };
  const isBrandNew = prev.history.length === 0;
  const event = diffBill(isBrandNew ? null : prev, bill, { today: date, introducedWindowDays: 30 });
  if (event) days.set(date, [...(days.get(date) || []), event]);
  await writeJson(join(out, 'bills', `${bill.id}.json`), bill);
  index.bills[bill.id] = { hash: bill.hash, state: bill.state, number: bill.number, status: bill.status, topics: bill.topics, match: bill.match, firstSeen: bill.firstSeen, lastSeen: today };
}
for (const offset of [-3, -2, -1, 0]) {
  const date = addDays(today, offset);
  const events = (days.get(date) || []).sort((a, b) => SECTION_RANK[a.kind] - SECTION_RANK[b.kind]);
  await writeJson(join(out, 'events', `${date}.json`), { date, generatedAt: new Date().toISOString(), events });
}
const first = cases[0][0];
await writeJson(join(out, 'summaries', `${first.id}.json`), {
  summary: 'Tightens California’s data broker registry: brokers must honor deletion requests from the state’s one-stop mechanism, undergo independent audits, and face higher daily fines for failing to register.',
  why: 'Sets the strictest broker-deletion regime in the country and is the model other states are copying. Any business that sells personal data about Californians needs a compliance plan before the effective date.',
  relevant: true,
});
await writeJson(join(out, 'index.json'), index);
await writeJson(join(out, 'status.json'), { ok: true, date: today, lastSuccess: new Date().toISOString(), finishedAt: new Date().toISOString(), usage: { month: today.slice(0, 7), queries: 312 } });
console.log(`Fixture written to ${out}`);
