import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { withChrome } from './chrome.mjs';

const site = new URL('../site/', import.meta.url);
const overlay = '/stream-overlay/';
const broadcast = `${overlay}?view=winter-heatwave`;
const legacyBroadcast = `${overlay}?view=brad-awards`;
const sportsmanBroadcast = `${overlay}?view=sportsman-award`;
const northPollBroadcast = `${overlay}?view=north-poll`;
const demoPath = `${overlay}demo.json`;
const bradPath = `${overlay}brad.json`;
const sportsmanPath = `${overlay}sportsman.json`;
const northPollPath = `${overlay}north-poll.json`;
const normalPath = `${overlay}live.json`;
const judyLogo = number => `/images/sponsors/judy-${number}.png`;
const demo = await readFile(new URL(demoPath.slice(1), site));
const { bradAwards: demoRecords, sportsmanAward: _demoSportsman, northPollAward: _demoNorthPoll, ...normalData } = JSON.parse(demo);
const bradTitles = demoRecords.map(award => award.title);
normalData.awards.entries = normalData.awards.entries.filter(award => !bradTitles.includes(award.title));
const staticFiles = new Map([
  [overlay, ['text/html', `${overlay}index.html`]],
  [`${overlay}overlay.js`, ['text/javascript']],
  [`${overlay}overlay.css`, ['text/css']],
  [`${overlay}helmet.svg`, ['image/svg+xml']],
  ['/theme.css', ['text/css']],
  ['/fonts/fraunces-variable.ttf', ['font/ttf']],
  ['/fonts/nunito-variable.ttf', ['font/ttf']],
  ['/favicon.ico', ['image/x-icon']],
  ['/images/sponsors/hart-on-white.png', ['image/png']],
  [judyLogo(1), ['image/png']],
  [judyLogo(2), ['image/png']],
]);
const stamp = (age = 0) => new Date(Date.now() - age).toISOString();
const snapshot = (bradAwards, age) => ({ version: 1, updatedAt: stamp(age), bradAwards });
const sportsmanSnapshot = (sportsmanAward, age) => ({ version: 1, updatedAt: stamp(age), sportsmanAward });
const northPollSnapshot = (northPollAward, age) => ({ version: 1, updatedAt: stamp(age), northPollAward });
const entries = [
  { title: 'Final award A', status: 'awarded', names: ['<b>Snowdrift</b>', 'Sled Runner'], score: '7 points', game: 4 },
  { title: 'Final award B', status: 'missing_evidence', names: ['Private pending name'], score: 'Private score', game: 8 },
];
const sportsmanWinner = { status: 'awarded', names: ['Alpine Pilot', 'Frost Courier'], votes: 4 };
const rankedSportsman = { ...sportsmanWinner, rows: [
  { rank: 1, name: 'Alpine Pilot', votes: 4 }, { rank: 1, name: 'Frost Courier', votes: 4 },
  { rank: 3, name: 'Midnight Pilot', votes: 3 }, { rank: 4, name: 'Cocoa Chief', votes: 2 },
  { rank: 5, name: 'Tinsel Tiger', votes: 1 }, { rank: 5, name: 'Snowdrift', votes: 1 },
] };
const northPollWinner = { status: 'awarded', names: ['Pine Scout', 'Frost Courier'], score: '7 pick points' };
const northPollPlacements = { ...northPollWinner, rows: [
  { rank: 1, name: 'Pine Scout', score: '7 pick points' },
  { rank: 1, name: 'Frost Courier', score: '7 pick points' },
  { rank: 3, name: 'Midnight Pilot', score: '1/2 pick points' },
  { rank: 4, name: 'Sled Runner', score: '0 pick points' },
  { rank: 5, name: 'Tinsel Tiger', score: '-1/2 pick points' },
  { rank: 5, name: 'Cocoa Chief', score: '-1/2 pick points' },
] };
const requests = [];
let readLive = () => ({ ...normalData, updatedAt: stamp() });
let readBrad = () => snapshot(null);
let readSportsman = () => sportsmanSnapshot(null);
let readNorthPoll = () => northPollSnapshot(null);
const specialFeeds = new Map([[bradPath, () => readBrad()], [sportsmanPath, () => readSportsman()], [northPollPath, () => readNorthPoll()]]);
const server = createServer(async (req, res) => {
  const route = new URL(req.url, 'http://localhost').pathname;
  try {
    if (route === demoPath || route === normalPath || specialFeeds.has(route)) {
      requests.push(route);
      res.setHeader('Content-Type', 'application/json');
      if (route === demoPath) return res.end(demo);
      if (route === normalPath) return res.end(JSON.stringify(readLive()));
      const data = specialFeeds.get(route)();
      if (data === undefined) {
        res.statusCode = 503;
        return res.end();
      }
      return res.end(JSON.stringify(data));
    }
    if (!staticFiles.has(route)) {
      res.statusCode = 404;
      return res.end();
    }
    const [type, file = route] = staticFiles.get(route);
    res.setHeader('Content-Type', type);
    res.end(await readFile(new URL(file.slice(1), site)));
  } catch (error) {
    res.statusCode = 500;
    res.end(error.message);
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;

try {
  await withChrome(async ({ page, evaluate, load, errors }) => {
    const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent`);
    const waitFor = condition => evaluate(`new Promise((resolve, reject) => {
      const deadline = Date.now() + 6500;
      const check = () => {
        if (${condition}) resolve(true);
        else if (Date.now() > deadline) reject(Error('Overlay did not reach expected state'));
        else setTimeout(check, 25);
      };
      check();
    })`);
    const waitForText = (selector, value) => waitFor(
      `document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(value)})`
    );
    const resize = (width, height) => page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

    const expectSponsor = async (name, logo, logoOnly = name === 'Hart') => {
      assert.equal(await text('#sponsor'), name === 'Hart' ? '' : logoOnly ? 'Presented by' : `Presented by ${name}`);
      assert.equal(await evaluate('document.querySelector("#sponsor").hidden'), false);
      const image = 'document.querySelector("#sponsor img")';
      if (logo) {
        await waitFor(`${image}?.naturalWidth > 0`);
        assert.equal(await evaluate(`${image}.src`), `${base}${name === 'Hart' ? '/images/sponsors/hart-on-white.png' : judyLogo(logo)}`);
        if (name === 'Hart') assert.equal(await evaluate(`${image}.offsetWidth === ${image}.offsetHeight`), true);
        assert.equal(await evaluate(`${image}.alt`), name === 'Hart' ? 'Hart' : 'Judy Dempcy Homes / Brad Copelin');
      } else {
        assert.equal(await evaluate(image), null);
      }
    };
    const resume = () => evaluate(`window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))`);
    const assertFits = async (selector, width, height) => {
      await resize(width, height);
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      const boxes = await evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(node => {
        const { left, right, top, bottom } = node.getBoundingClientRect();
        return [left, right, top, bottom];
      })`);
      assert(boxes.length > 0, `No elements matched ${selector}`);
      for (const [left, right, top, bottom] of boxes) {
        assert(left >= 0 && left < right && right <= width && top >= 0 && top < bottom && bottom <= height,
          `Overlay content must fit at ${width} × ${height}: ${JSON.stringify(boxes)}`);
      }
    };

    await resize(1280, 720);
    await load(`${base}${broadcast}&demo=1&page=2`);
    await waitForText('#content', 'Highest Killstreak');
    assert.equal(await text('#title'), 'Winter Heatwave Awards');
    const bradRanked = JSON.parse(demo).bradAwards;
    const readBradTables = () => evaluate(`[...document.querySelectorAll('.brad-award-grid article')].map(card => [
      card.querySelector('h2').textContent,
      [...card.querySelectorAll('tbody tr')].map(row => [...row.cells].map(cell => cell.textContent)),
    ])`);
    const expectedBradTables = bradRanked.map(award => [award.title,
      award.rows.map(row => [`#${row.rank}`, row.name, row.score, String(row.game)])]);
    assert.deepEqual(await readBradTables(), expectedBradTables);
    assert.equal(await text('.brad-thanks'), 'Thanks to Brad Copelin');
    assert.equal(await evaluate('document.querySelectorAll(".brad-award-winner").length'), 3);
    assert.equal(await evaluate('document.querySelectorAll(".brad-award-placements").length'), 2);
    await expectSponsor('Judy Dempcy Homes', 2);
    assert.equal(await evaluate('document.querySelector("#demo").hidden'), false);
    assert.deepEqual(requests, [demoPath], 'Demo must not request live data');
    for (const [width, height] of [[1280, 720], [390, 844]]) {
      await assertFits('#title, .brad-award-grid article, #sponsor, #demo', width, height);
    }

    await resize(1280, 720);
    await load(`${base}${overlay}?view=awards&demo=1`);
    await waitForText('.award-grid', 'Highest Killstreak');
    await expectSponsor('Judy Dempcy Homes', 2, true);
    const titles = await evaluate(`[...document.querySelectorAll('.award-grid h2')].map(title => title.textContent)`);
    for (const title of ['Highest Multikill', 'Highest Killstreak']) {
      assert.equal(titles.filter(item => item === title).length, 1, `${title} appears on the first demo page`);
      assert.equal(JSON.parse(demo).awards.entries.filter(award => award.title === title).length, 1,
        `${title} appears once across all demo pages`);
    }

    await load(`${base}${overlay}?view=awards`);
    await waitForText('.award-grid', "Santa's Delivery Service");
    assert.doesNotMatch(await text('#content'), /Highest Multikill|Highest Killstreak|Good Sportsman|North Poll/);
    await expectSponsor('Judy Dempcy Homes', 2, true);
    assert.deepEqual(requests, [demoPath, demoPath, normalPath], 'Regular awards source stays on live.json');

    await load(`${base}${broadcast}&logo=1`);
    await waitForText('#status', 'Waiting for confirmed final results');
    assert.equal(await text('#content'), 'The Winter Heatwave Awards have not been released.');
    await expectSponsor('Judy Dempcy Homes', 1);
    assert.doesNotMatch(await text('#content'), /Final award|Snowdrift/);
    assert.equal(await evaluate('document.querySelector("#demo").hidden'), true);
    assert.deepEqual(requests, [demoPath, demoPath, normalPath, bradPath]);

    readBrad = () => snapshot(entries);
    await waitForText('#content', 'Final award B');
    assert.match(await text('#content'), /<b>Snowdrift<\/b> · Sled Runner.*7 points.*Game 4/);
    assert.match(await text('#content'), /Result pending: missing evidence/);
    assert.doesNotMatch(await text('#content'), /Private|Game 8/);
    assert.equal(await evaluate('document.querySelector("#content b")'), null, 'Display names are text, not HTML');

    readBrad = () => undefined;
    await waitForText('#status', 'Awards feed unavailable');
    assert.equal(await text('#content'), '', 'A failed refresh removes previously released winners');

    const nearExpiry = snapshot(entries, 18500);
    readBrad = () => nearExpiry;
    // Get the near-expiry snapshot immediately, before the regular poll can arrive past its deadline.
    await resume();
    await waitForText('#content', 'Final award A');
    const countAfterRelease = requests.length;
    await waitForText('#status', 'Awards feed unavailable');
    assert.equal(await text('#content'), '');
    assert.equal(requests.length, countAfterRelease, 'The age deadline removes winners between polls');
    await resume();
    await waitForText('#status', 'Awards feed unavailable');
    assert.equal(await text('#content'), '', 'A snapshot over the age limit cannot return on resume');

    readBrad = () => snapshot(entries);
    await resume();
    await waitForText('#content', 'Final award A');
    await evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));`);
    assert.equal(await text('#content'), '', 'Suspending the source clears winner cards synchronously');
    readBrad = () => snapshot(null);
    await evaluate(`delete document.hidden; document.dispatchEvent(new Event('visibilitychange'));`);
    await waitForText('#status', 'Waiting for confirmed final results');
    assert.doesNotMatch(await text('#content'), /Final award|Snowdrift/);

    readBrad = () => snapshot([{ ...entries[1], status: 'no_qualifiers' }]);
    await waitForText('#content', 'No qualifying winner');
    assert.doesNotMatch(await text('#content'), /Private|Game 8/);
    readBrad = () => snapshot([entries[0], { ...entries[1], status: 'provisional' }]);
    await resume();
    await waitForText('#content', 'Waiting for a valid awards update');
    assert.doesNotMatch(await text('#content'), /Final award|Private|Snowdrift/);
    assert.equal(requests.filter(route => route === demoPath).length, 2, 'Live does not fall back to the demo');
    assert.equal(requests.filter(route => route === normalPath).length, 1, 'Winter Heatwave live does not read live.json');

    let before = requests.length;
    readBrad = () => snapshot(entries);
    await load(`${base}${legacyBroadcast}`);
    await waitForText('#content', 'Final award A');
    assert.equal(await text('#title'), 'Winter Heatwave Awards');
    await expectSponsor('Judy Dempcy Homes', 2);
    assert.deepEqual(requests.slice(before), [bradPath], 'The legacy link still uses the same live feed');
    assert.equal(await text('.brad-award-names'), '<b>Snowdrift</b> · Sled Runner');
    readBrad = () => snapshot(bradRanked);
    await resume();
    await waitForText('.brad-award-placements', 'Tinsel Tiger');
    assert.deepEqual(await readBradTables(), expectedBradTables);
    const invalidRankedBrad = structuredClone(bradRanked);
    invalidRankedBrad[0].rows[4].name = 'xuid(42)';
    readBrad = () => snapshot(invalidRankedBrad);
    await resume();
    await waitForText('#content', 'Waiting for a valid awards update');
    assert.doesNotMatch(await text('#content'), /Tinsel Tiger|xuid/);

    before = requests.length;
    await load(`${base}${overlay}?view=standings&logo=1`);
    await waitForText('#content', 'Snowdrift');
    await expectSponsor('Judy Dempcy Homes');
    assert.deepEqual(requests.slice(before), [normalPath], 'Standings still uses live.json');

    before = requests.length;
    await load(`${base}${sportsmanBroadcast}&demo=1`);
    await waitForText('.sportsman-award-card', 'Gingerbread · Sled Runner');
    assert.equal(await text('#title'), 'HART Good Sportsman Award');
    assert.equal(await text('.sportsman-award-caption'), 'Shared winners');
    assert.equal(await text('.sportsman-award-votes'), '5 votes');
    assert.equal(await text('.sportsman-award-credit'), 'Thanks to Steven DeAngelis.');
    assert.equal(await text('.sportsman-award-placements caption'), 'Top five placements');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.sportsman-award-placements th')].map(cell => cell.textContent)`),
      ['Rank', 'Player', 'Votes']);
    assert.equal(await evaluate('document.querySelector("#demo").hidden'), false);
    await expectSponsor('Hart', true);
    assert.deepEqual(requests.slice(before), [demoPath], 'Sportsman demo only reads demo.json');
    for (const [width, height] of [[1280, 720], [390, 844]]) {
      await assertFits('.sportsman-award-card, #sponsor, #demo', width, height);
    }

    before = requests.length;
    await resize(1280, 720);
    await load(`${base}${sportsmanBroadcast}`);
    await waitForText('#status', 'Waiting for confirmed final results');
    await expectSponsor('Hart', true);
    assert.equal(await evaluate('document.querySelector("#demo").hidden'), true);
    assert.match(await text('#content'), /has not been released/);
    assert.deepEqual(requests.slice(before), [sportsmanPath]);

    const pending = { ...sportsmanSnapshot(sportsmanWinner), pending: true, candidates: ['Private nominee'] };
    readSportsman = () => pending;
    await resume();
    await waitForText('#status', 'Waiting for confirmed final results');
    assert.doesNotMatch(await text('#content'), /Alpine Pilot|Private nominee|4 votes/);

    readSportsman = () => ({ ...sportsmanSnapshot(sportsmanWinner), ballots: ['Private voter'] });
    await waitForText('.sportsman-award-card', 'Alpine Pilot');
    assert.equal(await text('#status'), 'Final results');
    assert.equal(await text('.sportsman-award-card h2'), 'Alpine Pilot · Frost Courier');
    assert.equal(await text('.sportsman-award-votes'), '4 votes');
    assert.doesNotMatch(await text('#content'), /Private voter/);
    assert.equal(await evaluate('document.querySelector(".sportsman-award-placements")'), null);
    assert.equal(await text('.sportsman-award-credit'), 'Thanks to Steven DeAngelis.');

    readSportsman = () => sportsmanSnapshot(rankedSportsman);
    await resume();
    await waitForText('.sportsman-award-placements', 'Snowdrift');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.sportsman-award-placements tbody tr')].map(row =>
      [...row.cells].map(cell => cell.textContent))`), rankedSportsman.rows.map(({ rank, name, votes }) => [`#${rank}`, name, String(votes)]));
    for (const [width, height] of [[1280, 720], [390, 844]]) {
      await assertFits('.sportsman-award-placements, .sportsman-award-credit, #sponsor', width, height);
    }
    await resize(1280, 720);

    readSportsman = () => undefined;
    await waitForText('#status', 'Awards feed unavailable');
    assert.equal(await text('#content'), '', 'A failed Sportsman refresh clears winners');

    const sportsmanNearExpiry = sportsmanSnapshot(sportsmanWinner, 18500);
    readSportsman = () => sportsmanNearExpiry;
    await resume();
    await waitForText('.sportsman-award-card', 'Alpine Pilot');
    const sportsmanCountAfterRelease = requests.length;
    await waitForText('#status', 'Awards feed unavailable');
    assert.equal(await text('#content'), '');
    assert.equal(requests.length, sportsmanCountAfterRelease, 'Sportsman expiry clears winners between polls');
    await resume();
    await waitForText('#status', 'Awards feed unavailable');
    assert.equal(await text('#content'), '', 'Expired Sportsman results cannot return on resume');

    readSportsman = () => sportsmanSnapshot({ status: 'awarded', names: ['Frost Courier'], votes: 1 });
    await resume();
    await waitForText('.sportsman-award-votes', '1 vote');
    assert.equal(await text('.sportsman-award-caption'), 'Winner');
    await evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));`);
    assert.equal(await text('#content'), '', 'Hiding the Sportsman source clears winners synchronously');
    readSportsman = () => sportsmanSnapshot({ status: 'no_winner', names: [], votes: 0 });
    await evaluate(`delete document.hidden; document.dispatchEvent(new Event('visibilitychange'));`);
    await waitForText('.sportsman-award-card', 'No winner');
    assert.equal(await text('#status'), 'Final results');
    assert.doesNotMatch(await text('#content'), /Frost Courier|votes/);

    const invalidSportsman = [
      sportsmanSnapshot({ ...sportsmanWinner, status: 'provisional' }),
      sportsmanSnapshot({ ...sportsmanWinner, names: [' '] }),
      sportsmanSnapshot({ ...sportsmanWinner, names: ['<b>Alpine Pilot</b>'] }),
      sportsmanSnapshot({ ...sportsmanWinner, names: ['Player 123456789012345678'] }),
      sportsmanSnapshot({ ...sportsmanWinner, candidates: ['Private nominee'] }),
      sportsmanSnapshot({ ...sportsmanWinner, votes: 0 }),
      sportsmanSnapshot({ ...sportsmanWinner, votes: 1.5 }),
      sportsmanSnapshot({ ...sportsmanWinner, status: 'no_winner' }),
      sportsmanSnapshot({ ...rankedSportsman, votes: 5 }),
      sportsmanSnapshot({ ...rankedSportsman, rows: rankedSportsman.rows.map(row => row.name === 'Snowdrift' ? { ...row, rank: 6 } : row) }),
      sportsmanSnapshot({ ...rankedSportsman, rows: rankedSportsman.rows.map(row => row.name === 'Snowdrift' ? { ...row, voterId: 'private' } : row) }),
      sportsmanSnapshot(sportsmanWinner, -10000),
      { ...sportsmanSnapshot(sportsmanWinner), updatedAt: '2026-02-30T01:00:00Z' },
    ];
    for (const invalid of invalidSportsman) {
      readSportsman = () => invalid;
      await resume();
      await waitForText('#status', 'Awards feed unavailable');
      assert.equal(await text('#content'), '');
    }
    assert(requests.slice(before).every(route => route === sportsmanPath), 'Sportsman live never requests another feed');
    before = requests.length;
    await load(`${base}${northPollBroadcast}&demo=1&logo=1`);
    await waitForText('.north-poll-card', 'Cider Scout · Marshmallow');
    const placementHeaders = () => evaluate(`[...document.querySelectorAll('.north-poll-placements th')].map(cell => cell.textContent)`);
    const placementRows = () => evaluate(`[...document.querySelectorAll('.north-poll-placements tbody tr')].map(row =>
      [...row.cells].map(cell => cell.textContent))`);
    assert.equal(await text('#title'), 'The North Poll');
    assert.equal(await text('.north-poll-caption'), 'Shared winners');
    assert.equal(await text('.north-poll-score'), '3/2 pick points');
    assert.equal(await text('.north-poll-placements caption'), 'Top five placements');
    assert.deepEqual(await placementHeaders(), ['Rank', 'Spectator', 'Score', 'Polls']);
    assert.deepEqual(await placementRows(), [
      ['#1', 'Cider Scout', '3/2 pick points', '5'],
      ['#1', 'Marshmallow', '3/2 pick points', '4'],
      ['#3', 'Pine Scout', '1/2 pick points', '4'],
      ['#4', 'Sled Runner', '0 pick points', '2'],
      ['#5', 'Frost Courier', '-1/2 pick points', '3'],
    ]);
    assert.equal(await evaluate('document.querySelector("#demo").hidden'), false);
    assert.equal(await evaluate('document.querySelector("#sponsor").hidden'), true);
    assert.equal(await text('#sponsor'), '');
    assert.deepEqual(requests.slice(before), [demoPath], 'North Poll demo only reads demo.json');
    for (const [width, height] of [[1280, 720], [390, 844]]) {
      await assertFits('#title, .north-poll-card, .north-poll-placements, #demo', width, height);
      assert.deepEqual(await evaluate(`[...document.querySelectorAll('.north-poll-placements :is(th, td)')]
        .filter(cell => cell.scrollWidth > cell.clientWidth).map(cell => cell.textContent)`), [],
      `Demo placement headers and values fit without truncation at ${width} × ${height}`);
    }

    before = requests.length;
    await resize(1280, 720);
    await load(`${base}${northPollBroadcast}`);
    await waitForText('#status', 'Waiting for confirmed final results');
    assert.equal(await evaluate('document.querySelector("#demo").hidden'), true);
    assert.equal(await evaluate('document.querySelector("#sponsor").hidden'), true);
    assert.equal(await text('#content'), 'The North Poll has not been released.');
    assert.deepEqual(requests.slice(before), [northPollPath]);

    readNorthPoll = () => ({ ...northPollSnapshot(northPollWinner), pending: true, candidates: ['Private nominee'] });
    await resume();
    await waitForText('#status', 'Waiting for confirmed final results');
    assert.doesNotMatch(await text('#content'), /Pine Scout|Private nominee|pick points/);

    readNorthPoll = () => ({ ...northPollSnapshot(northPollWinner), ballots: ['Private voter'] });
    await waitForText('.north-poll-card', 'Pine Scout');
    assert.equal(await text('#status'), 'Final results');
    assert.equal(await text('.north-poll-caption'), 'Shared winners');
    assert.equal(await text('.north-poll-card h2'), 'Pine Scout · Frost Courier');
    assert.equal(await text('.north-poll-score'), '7 pick points');
    assert.doesNotMatch(await text('#content'), /Private voter/);
    assert.deepEqual(await placementRows(), [], 'Legacy winners-only snapshots do not show a placements table');

    readNorthPoll = () => northPollSnapshot(northPollPlacements);
    await resume();
    await waitForText('.north-poll-placements', 'Cocoa Chief');
    assert.deepEqual(await placementHeaders(), ['Rank', 'Spectator', 'Score']);
    assert.deepEqual(await placementRows(), northPollPlacements.rows.map(({ rank, name, score }) => [`#${rank}`, name, score]));

    readNorthPoll = () => northPollSnapshot({ status: 'pending', names: [], score: '' });
    await waitForText('#content', 'Pending poll review');
    assert.equal(await text('#status'), 'Waiting for confirmed final results');
    assert.equal(await text('.north-poll-card'), undefined, 'Pending review withdraws winners and placements');

    readNorthPoll = () => northPollSnapshot(northPollPlacements);
    await resume();
    await waitForText('.north-poll-placements', 'Cocoa Chief');
    readNorthPoll = () => undefined;
    await waitForText('#status', 'Awards feed unavailable');
    assert.equal(await text('#content'), '', 'A failed North Poll refresh clears winners and placements');

    const northPollNearExpiry = northPollSnapshot(northPollPlacements, 18500);
    readNorthPoll = () => northPollNearExpiry;
    await resume();
    await waitForText('.north-poll-placements', 'Cocoa Chief');
    const northPollCountAfterRelease = requests.length;
    await waitForText('#status', 'Awards feed unavailable');
    assert.equal(await text('#content'), '');
    assert.equal(requests.length, northPollCountAfterRelease, 'North Poll expiry clears winners between polls');
    await resume();
    await waitForText('#status', 'Awards feed unavailable');
    assert.equal(await text('#content'), '', 'Expired North Poll results cannot return on resume');

    readNorthPoll = () => northPollSnapshot({ status: 'awarded', names: ['Frost Courier'], score: '1 pick point' });
    await resume();
    await waitForText('.north-poll-score', '1 pick point');
    assert.equal(await text('.north-poll-caption'), 'Winner');
    await evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));`);
    assert.equal(await text('#content'), '', 'Hiding the North Poll source clears winners synchronously');
    readNorthPoll = () => northPollSnapshot({ status: 'no_winner', names: [], score: '' });
    await evaluate(`delete document.hidden; document.dispatchEvent(new Event('visibilitychange'));`);
    await waitForText('.north-poll-card', 'No winner');
    assert.equal(await text('#status'), 'Final results');
    assert.doesNotMatch(await text('#content'), /Frost Courier|pick points?/);

    const invalidNorthPoll = [
      northPollSnapshot({ ...northPollWinner, status: 'provisional' }),
      northPollSnapshot({ ...northPollWinner, status: 'pending' }),
      northPollSnapshot({ ...northPollWinner, status: 'no_winner', names: [] }),
      northPollSnapshot({ ...northPollWinner, names: [] }),
      northPollSnapshot({ ...northPollWinner, names: ['<b>Pine Scout</b>'] }),
      northPollSnapshot({ ...northPollWinner, names: ['Player 123456789012345678'] }),
      northPollSnapshot({ ...northPollWinner, ballots: ['Private voter'] }),
      northPollSnapshot({ ...northPollWinner, score: ' ' }),
      northPollSnapshot({ ...northPollWinner, score: 7 }),
      northPollSnapshot({ ...northPollWinner, score: '123456789012345678' }),
      northPollSnapshot({ ...northPollWinner, score: '0 pick points' }),
      northPollSnapshot({ status: 'pending', names: [], score: '', rows: northPollPlacements.rows }),
      northPollSnapshot({ ...northPollWinner, rows: [] }),
      ...[
        { rank: 6, name: 'Cold Snap', score: '-1 pick points' },
        { rank: 5, name: 'Cold Snap', score: '8 pick points' },
        { rank: 5, name: '<b>Cold Snap</b>', score: '-1/2 pick points' },
        { rank: 5, name: 'Cold Snap', score: 'Private score' },
        { rank: 5, name: 'Cold Snap', score: '-1/2 pick points', polls: 2 },
      ].map(row => northPollSnapshot({ ...northPollPlacements, rows: [...northPollPlacements.rows, row] })),
      northPollSnapshot(northPollWinner, -10000),
      { ...northPollSnapshot(northPollWinner), updatedAt: '2026-02-30T01:00:00Z' },
      { ...northPollSnapshot(northPollWinner), version: 2 },
    ];
    for (const invalid of invalidNorthPoll) {
      readNorthPoll = () => invalid;
      await resume();
      await waitForText('#status', 'Awards feed unavailable');
      assert.equal(await text('#content'), '');
    }
    assert(requests.slice(before).every(route => route === northPollPath), 'North Poll live never requests another feed');

    await load(`${base}${overlay}?view=awards`);
    await waitForText('.award-grid', "Santa's Delivery Service");
    readLive = () => ({ ...normalData, awards: null, pending: true, updatedAt: stamp() });
    await evaluate('refresh()');
    assert.equal(await text('#content'), 'Awards have not been released.', 'A pending update at the same revision withdraws awards');
    readLive = () => ({ ...normalData, updatedAt: stamp() });
    await evaluate('refresh()');
    await waitForText('.award-grid', "Santa's Delivery Service");
    readLive = () => ({ ...normalData, updatedAt: stamp(21000) });
    await evaluate('refresh()');
    assert.equal(await text('#status'), 'Updates disconnected');
    assert.equal(await text('#content'), 'Awards have not been released.', 'A stale disk snapshot cannot keep winners on air');

    const expectedErrors = [bradPath, sportsmanPath, northPollPath].map(path => `503 ${base}${path}`);
    assert.deepEqual(errors.filter(error => !expectedErrors.includes(error)), []);
  });
} finally {
  await new Promise(resolve => server.close(resolve));
}
console.log('PASS stream overlay: Winter Heatwave legacy link, North Poll, sponsors, demo, isolated live feeds, final-only results, expiration, and resume');
