'use strict';

const params = new URLSearchParams(location.search);
const requestedView = params.get('view') || 'standings';
const view = requestedView === 'brad-awards' ? 'winter-heatwave' : requestedView;
const demo = params.get('demo') === '1';
const specialAwardFeed = new Map([
  ['winter-heatwave', { path: 'brad.json', valid: data => data.bradAwards === null || Array.isArray(data.bradAwards) }],
  ['sportsman-award', { path: 'sportsman.json', valid: data => validSportsmanAward(data.sportsmanAward) }],
  ['north-poll', { path: 'north-poll.json', valid: data => validNorthPollAward(data.northPollAward) }],
]).get(view);
const specialAwardPollMs = 3000;
const specialAwardMaxAgeMs = 20000;
const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
const autoAwards = view === 'awards' && !params.has('page');
const awardPageSize = 9;
const awardPageMs = 25000;
let awardPage = page;
let awardTimer = null;
const overlay = document.querySelector('#overlay');
const title = document.querySelector('#title');
const statusLine = document.querySelector('#status');
const content = document.querySelector('#content');
const titles = new Map([
  ['standings', 'Standings'], ['lineup', 'Match lineup'], ['awards', 'Tournament awards'], ['winter-heatwave', 'Winter Heatwave Awards'],
  ['sportsman-award', 'HART Good Sportsman Award'], ['north-poll', 'The North Poll'],
]);
const sponsors = new Map([
  ['awards', 'Judy Dempcy Homes'], ['standings', 'Judy Dempcy Homes'], ['winter-heatwave', 'Judy Dempcy Homes'], ['sportsman-award', 'Hart'],
]);
const bradNonWinners = new Map([
  ['no_qualifiers', 'No qualifying winner'], ['missing_evidence', 'Result pending: missing evidence'],
]);
const integer = Number.isSafeInteger;
const count = value => integer(value) && value >= 0;
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 100;
const signed = value => value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : '0';
const player = value => label(value?.name) && (integer(value.differential) || value.differential === null);
const diff = value => integer(value) ? signed(value) : '—';

function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function renderSponsor() {
  if (!sponsors.has(view)) return;
  const sponsor = document.querySelector('#sponsor');
  const credit = `Presented by ${sponsors.get(view)}`;
  const caption = el('p', (view === 'sportsman-award' || view === 'awards') ? 'Presented by' : credit);
  if (view !== 'sportsman-award') sponsor.append(caption);
  if (view === 'awards' || view === 'winter-heatwave' || view === 'sportsman-award') {
    const logo = el('img');
    logo.alt = view === 'sportsman-award' ? 'Hart' : 'Judy Dempcy Homes / Brad Copelin';
    logo.width = logo.height = 112;
    logo.addEventListener('error', () => { logo.remove(); caption.textContent = credit; }, { once: true });
    logo.src = view === 'sportsman-award' ? '../images/sponsors/hart-on-white.png' : params.get('logo') === '1' ? '../images/sponsors/judy-1.png' : '../images/sponsors/judy-2.png';
    sponsor.append(logo);
  }
  sponsor.hidden = false;
  if (view === 'winter-heatwave') title.after(el('p', 'Thanks to Brad Copelin', 'brad-thanks'));
}

function validate(data) {
  if (data?.version !== 1 || !count(data.revision) || !count(data.countedMatches) ||
      typeof data.pending !== 'boolean' || !Array.isArray(data.standings) || !data.standings.every(row =>
        player(row) && count(row.games) && (row.rank === null || (count(row.rank) && row.rank > 0)))) return false;
  if (data.lineup !== null && !(label(data.lineup?.map) && Array.isArray(data.lineup.teams) &&
      data.lineup.teams.length === 2 && data.lineup.teams.every(team => label(team?.name) &&
        Array.isArray(team.players) && team.players.length <= 8 && team.players.every(player)))) return false;
  return data.awards === null || (count(data.awards?.revision) && data.awards.revision === data.revision &&
    !data.pending && Array.isArray(data.awards.entries) && data.awards.entries.every(award =>
      label(award?.title) && (award.metric === undefined || label(award.metric)) &&
      Array.isArray(award.leaders) && award.leaders.length > 0 && award.leaders.length <= 5 &&
      award.leaders.every((row, index, rows) => count(row?.rank) && row.rank >= 1 && row.rank <= 5 &&
        (index === 0 ? row.rank === 1 : row.rank > rows[index - 1].rank) &&
        Array.isArray(row.names) && row.names.length > 0 && row.names.every(label) && label(row.score))));
}

function paged(rows, size, requestedPage = page) {
  const total = Math.max(1, Math.ceil(rows.length / size));
  const selected = Math.min(total, requestedPage);
  return { rows: rows.slice((selected - 1) * size, selected * size), suffix: total > 1 ? ` · Page ${selected} of ${total}` : '' };
}

function standings(data, stale) {
  const slice = paged(data.standings, 10);
  statusLine.textContent = `${data.countedMatches} counted ${data.countedMatches === 1 ? 'game' : 'games'} · ${
    stale ? 'Updates disconnected' : data.pending ? 'Result or correction pending' : data.awards ? 'Final standings' : 'Provisional standings'}${slice.suffix}`;
  if (!slice.rows.length) return el('p', 'No counted games yet.');
  const table = el('table');
  const header = table.createTHead().insertRow();
  for (const [i, heading] of ['Rank', 'Player', 'Games', 'Flag diff.'].entries()) {
    const cell = el('th', heading, i > 1 ? 'metric' : undefined);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (const row of slice.rows) {
    const tr = body.insertRow();
    for (const [i, text] of [row.rank === null ? '—' : row.rank, row.name, row.games, diff(row.differential)].entries()) {
      tr.append(el('td', text, i > 1 ? 'metric' : undefined));
    }
  }
  return table;
}

function lineup(data) {
  statusLine.textContent = `${data.lineup.map} · Tournament flag diff. entering match`;
  const columns = el('div', undefined, 'teams');
  data.lineup.teams.forEach((team, i) => {
    const column = el('section');
    column.style.setProperty('--team', ['#ff887a', '#85c5ff'][i]);
    column.append(el('h2', team.name));
    const list = el('ul');
    for (const p of team.players) {
      const row = el('li');
      row.append(el('span', p.name), el('span', diff(p.differential), 'metric'));
      list.append(row);
    }
    column.append(list);
    columns.append(column);
  });
  return columns;
}

function awards(data, stale) {
  if (stale || !data.awards?.entries.length) {
    statusLine.textContent = stale ? 'Updates disconnected' : 'Waiting for confirmed final results';
    return el('p', 'Awards have not been released.');
  }
  const slice = paged(data.awards.entries, awardPageSize, awardPage);
  statusLine.textContent = `Final results · ${data.countedMatches} counted games${slice.suffix}`;
  const grid = el('div', undefined, 'award-grid');
  for (const award of slice.rows) {
    const card = el('article');
    card.append(el('h2', awardTitle(award.title)));
    if (award.metric) card.append(el('p', award.metric, 'award-metric'));
    const list = el('ol', undefined, 'award-leaders');
    for (const row of award.leaders) {
      const leader = el('li');
      const names = el('span', row.names.join(' · '), 'award-names');
      names.title = names.textContent;
      leader.append(el('span', `#${row.rank}`, 'award-rank'), names, el('span', row.score, 'metric'));
      list.append(leader);
    }
    card.append(list);
    grid.append(card);
  }
  return grid;
}

// Accept the original record label in previously frozen feeds.
function awardTitle(title) { return title === 'Winter Heatwave' ? 'Highest Killstreak' : title; }

const bradMedalTiers = ['Double Kill', 'Triple Kill', 'Overkill', 'Killtacular', 'Killtrocity',
  'Killamanjaro', 'Killtastrophe', 'Killpocalypse', 'Killionaire'];
function bradScore(title, score) {
  if (title === 'Highest Multikill') return bradMedalTiers.indexOf(score) + 1;
  const match = typeof score === 'string' && /^([1-9]\d*) kills?$/u.exec(score);
  const n = match ? Number(match[1]) : 0;
  return integer(n) && n > 0 && score === `${n} ${n === 1 ? 'kill' : 'kills'}` ? n : 0;
}

// Keep in sync with api/lib/event-matches/brad-stream-contract.js.
function validBradRows(award) {
  if (!['Highest Multikill', 'Highest Killstreak', 'Winter Heatwave'].includes(award.title) ||
      Object.keys(award).sort().join(',') !== 'game,names,rows,score,status,title' || !Array.isArray(award.rows)) return false;
  if (award.status !== 'awarded') return award.score === '' && award.game === null && !award.names.length && !award.rows.length;
  const seen = new Set(), groups = new Set();
  let previousValue = Infinity, previousGame = null, rank = 0, winner = 0;
  for (const [i, row] of award.rows.entries()) {
    if (!row || Object.keys(row).sort().join(',') !== 'game,name,rank,score' ||
        !safePublicName(row.name) || seen.has(row.name) || !integer(row.game) || row.game <= 0) return false;
    const value = bradScore(award.title, row.score);
    if (!value || value > previousValue) return false;
    if (value !== previousValue || row.game !== previousGame) {
      const group = `${value}:${row.game}`;
      if (groups.has(group)) return false;
      groups.add(group);
      rank = i + 1;
    }
    if (row.rank !== rank || rank > 5 || (rank === 1 &&
        (row.score !== award.score || row.game !== award.game || row.name !== award.names[winner++]))) return false;
    seen.add(row.name);
    previousValue = value;
    previousGame = row.game;
  }
  return winner > 0 && winner === award.names.length;
}

function bradPlacements(rows) {
  const table = el('table', undefined, 'brad-award-placements');
  table.createCaption().textContent = 'Top five placements';
  const header = table.createTHead().insertRow();
  for (const [index, heading] of ['Rank', 'Player', 'Record', 'Game'].entries()) {
    const cell = el('th', heading, index >= 2 ? 'metric' : undefined);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (const { rank, name, score, game } of rows) {
    const tr = body.insertRow();
    if (rank === 1) tr.classList.add('brad-award-winner');
    for (const [index, text] of [`#${rank}`, name, score, String(game)].entries()) {
      const cell = el('td', text, index >= 2 ? 'metric' : undefined);
      cell.title = text;
      tr.append(cell);
    }
  }
  return table;
}

function bradAwards(data) {
  const entries = data.bradAwards;
  if (data.pending || entries == null) {
    statusLine.textContent = 'Waiting for confirmed final results';
    return el('p', 'The Winter Heatwave Awards have not been released.');
  }
  if (!Array.isArray(entries) || entries.length > 2 || !entries.every(award =>
    label(award?.title) && (award.status === 'awarded' || bradNonWinners.has(award.status)) &&
    Array.isArray(award.names) && award.names.every(label) &&
    typeof award.score === 'string' && (award.game === null || (integer(award.game) && award.game > 0)) &&
    (award.status !== 'awarded' || (award.names.length > 0 && label(award.score))) &&
    (!Object.hasOwn(award, 'rows') || validBradRows(award)))) {
    statusLine.textContent = 'Awards are unavailable';
    return el('p', 'Waiting for a valid awards update.');
  }

  statusLine.textContent = 'Final results';
  if (!entries.length) return el('p', 'No awards to announce.');
  const grid = el('div', undefined, 'brad-award-grid');
  for (const award of entries) {
    const card = el('article');
    card.append(el('h2', awardTitle(award.title)));
    if (award.status === 'awarded' && award.rows) {
      card.classList.add('has-brad-placements');
      card.append(bradPlacements(award.rows));
    } else if (award.status === 'awarded') {
      card.append(el('p', award.names.length > 1 ? 'Shared winners' : 'Winner', 'brad-award-caption'),
        el('p', award.names.join(' · '), 'brad-award-names'));
      const details = el('div', undefined, 'brad-award-details');
      details.append(el('p', award.score, 'metric'));
      if (award.game !== null) details.append(el('p', `Game ${award.game}`));
      card.append(details);
    } else {
      card.append(el('p', bradNonWinners.get(award.status), 'brad-award-caption'));
    }
    grid.append(card);
  }
  return grid;
}

// Match the public name rules used by the stream publisher.
const unsafePublicText = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]|\p{Nd}{15,}|xuid\s*\(|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}|https?:|\bwww\.|\bdiscord\.gg\//iu;
const safePublicText = (value, limit) => typeof value === 'string' && value.length > 0 && value.length <= limit &&
  value.trim() === value && !unsafePublicText.test(value.normalize('NFKC'));
const safePublicName = name => safePublicText(name, 96);
const sportsmanRowKeys = ['rank', 'name', 'votes'];

// Keep in sync with api/lib/event-matches/sportsman-stream-contract.js.
function validSportsmanRows(rows, names, winningVotes) {
  if (!Array.isArray(rows) || !rows.length) return false;
  const winners = new Set(names), seen = new Set();
  if (winners.size !== names.length) return false;
  let previous = Infinity, rank;
  for (const [index, row] of rows.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== sportsmanRowKeys.length ||
        !sportsmanRowKeys.every(key => Object.hasOwn(row, key)) || !safePublicName(row.name) || seen.has(row.name) ||
        !integer(row.votes) || row.votes <= 0 || row.votes > previous) return false;
    if (row.votes < previous) rank = index + 1;
    if (row.rank !== rank || rank > 5 || (rank === 1 && (row.votes !== winningVotes || !winners.delete(row.name)))) return false;
    seen.add(row.name);
    previous = row.votes;
  }
  return winners.size === 0;
}

function validSportsmanAward(award) {
  if (award === null) return true;
  if (!award || typeof award !== 'object' || Array.isArray(award)) return false;
  const hasRows = Object.hasOwn(award, 'rows');
  if (Object.keys(award).length !== 3 + Number(hasRows) ||
      !['status', 'names', 'votes'].every(key => Object.hasOwn(award, key)) || !Array.isArray(award.names)) return false;
  if (award.status === 'no_winner') return !hasRows && award.names.length === 0 && award.votes === 0;
  return award.status === 'awarded' && award.names.length > 0 && [...award.names].every(safePublicName) &&
    integer(award.votes) && award.votes > 0 && (!hasRows || validSportsmanRows(award.rows, award.names, award.votes));
}

const northPollRowKeys = ['rank', 'name', 'score'];
const pickPointsPattern = /^([+-]?(?:0|[1-9]\d{0,79}))(?:\/([2-9]|[1-9]\d{1,79}))? pick points$/u;

function pickPoints(value) {
  const match = typeof value === 'string' && value.trim() === value && pickPointsPattern.exec(value);
  return match ? { n: BigInt(match[1]), d: BigInt(match[2] ?? 1) } : null;
}

// Keep in sync with api/lib/event-matches/north-poll-stream-contract.js.
function validNorthPollRows(rows, names, winningScore) {
  if (!Array.isArray(rows) || !rows.length) return false;
  const winners = new Set(names);
  if (winners.size !== names.length) return false;
  const seen = new Set();
  let previous = null, rank, showPolls;
  for (const [index, row] of rows.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    const hasPolls = Object.hasOwn(row, 'polls');
    if (index === 0) showPolls = hasPolls;
    if (hasPolls !== showPolls || (hasPolls && !count(row.polls)) ||
        Object.keys(row).length !== northPollRowKeys.length + Number(hasPolls) ||
        !northPollRowKeys.every(key => Object.hasOwn(row, key)) || !safePublicName(row.name) || seen.has(row.name)) return false;
    const score = pickPoints(row.score);
    if (!score) return false;
    const drop = previous ? previous.n * score.d - score.n * previous.d : 1n;
    if (drop > 0n) rank = index + 1;
    if (drop < 0n || row.rank !== rank || rank > 5 || (rank === 1 &&
        (!winners.delete(row.name) || score.n * winningScore.d !== winningScore.n * score.d))) return false;
    seen.add(row.name);
    previous = score;
  }
  return winners.size === 0;
}

function validNorthPollAward(award) {
  if (award === null) return true;
  if (!award || typeof award !== 'object' || Array.isArray(award)) return false;
  const hasRows = Object.hasOwn(award, 'rows');
  if (Object.keys(award).length !== 3 + Number(hasRows) ||
      !['status', 'names', 'score'].every(key => Object.hasOwn(award, key)) || !Array.isArray(award.names)) return false;
  if (award.status === 'no_winner' || award.status === 'pending') return !hasRows && award.names.length === 0 && award.score === '';
  if (award.status !== 'awarded' || !award.names.length || ![...award.names].every(safePublicName)) return false;
  if (!hasRows && award.score === '1 pick point') return true; // Legacy winners-only spelling.
  const score = pickPoints(award.score);
  return score !== null && score.n > 0n && (!hasRows || validNorthPollRows(award.rows, award.names, score));
}

function unreleasedAward(message) {
  statusLine.textContent = 'Waiting for confirmed final results';
  return el('p', message);
}

function invalidAward() {
  statusLine.textContent = 'Awards are unavailable';
  return el('p', 'Waiting for a valid awards update.');
}

function singleAwardCard(award, type, score, scoreClass) {
  statusLine.textContent = 'Final results';
  const card = el('article', undefined, `${type}-card`);
  if (award.status === 'no_winner') {
    card.append(el('h2', 'No winner'));
  } else {
    card.append(el('p', award.names.length > 1 ? 'Shared winners' : 'Winner', `${type}-caption`),
      el('h2', award.names.join(' · ')), el('p', score, scoreClass));
  }
  return card;
}

function sportsmanPlacements(rows) {
  const table = el('table', undefined, 'sportsman-award-placements');
  table.createCaption().textContent = 'Top five placements';
  const header = table.createTHead().insertRow();
  for (const [index, heading] of ['Rank', 'Player', 'Votes'].entries()) {
    const cell = el('th', heading, index === 2 ? 'metric' : undefined);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (const { rank, name, votes } of rows) {
    body.insertRow().append(el('td', `#${rank}`), el('td', name), el('td', votes, 'metric'));
  }
  return table;
}

function sportsmanAward(data) {
  const award = data.sportsmanAward;
  if (data.pending || award === null) return unreleasedAward('The HART Good Sportsman Award has not been released.');
  if (!validSportsmanAward(award)) return invalidAward();
  const card = singleAwardCard(award, 'sportsman-award', `${award.votes} ${award.votes === 1 ? 'vote' : 'votes'}`, 'sportsman-award-votes');
  card.append(el('p', 'Thanks to Steven DeAngelis.', 'sportsman-award-credit'));
  if (Object.hasOwn(award, 'rows')) {
    card.classList.add('has-placements');
    card.append(sportsmanPlacements(award.rows));
  }
  return card;
}

function northPollPlacements(rows) {
  const table = el('table', undefined, 'north-poll-placements');
  table.createCaption().textContent = 'Top five placements';
  const showPolls = Object.hasOwn(rows[0], 'polls');
  const header = table.createTHead().insertRow();
  const headings = showPolls ? ['Rank', 'Spectator', 'Score', 'Polls'] : ['Rank', 'Spectator', 'Score'];
  for (const [index, heading] of headings.entries()) {
    const cell = el('th', heading, index >= 2 ? 'metric' : undefined);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    const cells = [`#${row.rank}`, row.name, row.score];
    if (showPolls) cells.push(String(row.polls));
    for (const [index, text] of cells.entries()) {
      const cell = el('td', text, index >= 2 ? 'metric' : undefined);
      cell.title = text;
      tr.append(cell);
    }
  }
  return table;
}

function northPollAward(data) {
  const award = data.northPollAward;
  if (!validNorthPollAward(award)) return invalidAward();
  if (data.pending || award === null) return unreleasedAward('The North Poll has not been released.');
  if (award.status === 'pending') return unreleasedAward('Pending poll review. No winner announced.');
  const card = singleAwardCard(award, 'north-poll', award.score, 'north-poll-score');
  if (Object.hasOwn(award, 'rows')) {
    card.classList.add('has-placements');
    card.append(northPollPlacements(award.rows));
  }
  return card;
}

function syncAwardRotation() {
  const total = Math.max(1, Math.ceil((lastGood?.awards?.entries.length ?? 0) / awardPageSize));
  if (!autoAwards || total <= 1 || stale) {
    clearInterval(awardTimer);
    awardTimer = null;
    return;
  }
  if (awardTimer === null) awardTimer = setInterval(() => {
    const pages = Math.ceil(lastGood.awards.entries.length / awardPageSize);
    awardPage = awardPage % pages + 1;
    render(lastGood);
  }, awardPageMs);
}

function render(data, stale = false) {
  if (view === 'lineup' && (!data?.lineup || stale)) {
    overlay.hidden = true;
    return;
  }
  if (!data) {
    statusLine.textContent = stale && specialAwardFeed ? 'Awards feed unavailable' : 'Waiting for tournament data';
    content.replaceChildren();
  } else {
    const renderView = ({ standings, lineup, awards, 'winter-heatwave': bradAwards,
      'sportsman-award': sportsmanAward, 'north-poll': northPollAward })[view];
    content.replaceChildren(renderView(data, stale));
  }
  overlay.hidden = false;
}

let lastGood = null;
let signature = null;
let stale = false;

async function refresh() {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 6000);
  try {
    const response = await fetch(demo ? 'demo.json' : 'live.json', { cache: 'no-store', signal: timeout.signal });
    if (!response.ok) throw new Error('Overlay fetch failed');
    const data = await response.json();
    if (!validate(data)) throw new Error('Invalid overlay data');
    if (lastGood && data.revision < lastGood.revision) throw new Error('Old overlay revision');
    const { updatedAt, ...payload } = data;
    // Demo and older publishers have no heartbeat. For the localhost bridge,
    // a disk snapshot can still load after the writer has stopped.
    if (!demo && updatedAt !== undefined && snapshotRemaining(updatedAt, 20000) <= 0) throw new Error('Stale overlay snapshot');
    const next = JSON.stringify(payload);
    if (autoAwards && data.awards !== null && (lastGood?.awards?.revision !== data.awards.revision ||
      awardPage > Math.ceil(data.awards.entries.length / awardPageSize))) awardPage = 1;
    if (signature !== next || stale) render(data);
    lastGood = data;
    signature = next;
    stale = false;
  } catch {
    stale = true;
    render(lastGood, stale);
  } finally {
    clearTimeout(timer);
    syncAwardRotation();
    if (!demo) setTimeout(refresh, 12000);
  }
}

function snapshotRemaining(updatedAt, maxAgeMs) {
  if (typeof updatedAt !== 'string') return 0;
  const iso = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|\+00:00)$/.exec(updatedAt);
  if (!iso) return 0;
  const updated = new Date(updatedAt);
  if (!Number.isFinite(updated.getTime()) || updated.toISOString().slice(0, 19) !== iso[1]) return 0;
  const age = Date.now() - updated.getTime();
  return age >= 0 ? maxAgeMs - age : 0;
}

function specialAwardRemaining(data) {
  if (data?.version !== 1 || !specialAwardFeed.valid(data)) return 0;
  return snapshotRemaining(data.updatedAt, specialAwardMaxAgeMs);
}

let specialAwardRequest = null;
let specialAwardPoll = null;
let specialAwardExpiry = null;

function stopSpecialAward() {
  clearTimeout(specialAwardPoll);
  clearTimeout(specialAwardExpiry);
  specialAwardRequest?.abort();
  specialAwardRequest = null;
  render(null);
}

async function refreshSpecialAward() {
  if (document.hidden) return;
  const request = new AbortController();
  specialAwardRequest = request;
  const timeout = setTimeout(() => request.abort(), specialAwardPollMs);
  try {
    const response = await fetch(specialAwardFeed.path, { cache: 'no-store', signal: request.signal });
    if (!response.ok) throw new Error('Awards fetch failed');
    const data = await response.json();
    if (specialAwardRequest !== request) return;
    const remaining = specialAwardRemaining(data);
    if (remaining <= 0) throw new Error('Missing or stale awards snapshot');
    clearTimeout(specialAwardExpiry);
    render(data);
    // The feed can expire between polls, including while the next request is still pending.
    specialAwardExpiry = setTimeout(() => render(null, true), remaining);
  } catch {
    if (specialAwardRequest !== request) return;
    clearTimeout(specialAwardExpiry);
    render(null, true);
  } finally {
    clearTimeout(timeout);
    if (specialAwardRequest === request) {
      specialAwardRequest = null;
      specialAwardPoll = setTimeout(refreshSpecialAward, specialAwardPollMs);
    }
  }
}

if (titles.has(view)) {
  title.textContent = titles.get(view);
  overlay.classList.add(view);
  renderSponsor();
  document.querySelector('#demo').hidden = !demo;
  if (view !== 'lineup') {
    const snow = document.querySelector('.snow');
    for (let i = 0; i < 32; i++) {
      const flake = el('i');
      flake.style.cssText = `left:${(i * 37) % 100}%;--size:${2 + i % 4}px;--time:${18 + i % 15}s;--delay:-${i * 7 % 31}s;--drift:${(i % 2 ? -1 : 1) * (35 + i * 3)}px`;
      snow.append(flake);
    }
  }
  render(null);
  if (specialAwardFeed && !demo) {
    const resumeSpecialAward = () => {
      stopSpecialAward();
      if (!document.hidden) refreshSpecialAward();
    };
    document.addEventListener('visibilitychange', resumeSpecialAward);
    window.addEventListener('pagehide', stopSpecialAward);
    window.addEventListener('pageshow', event => { if (event.persisted) resumeSpecialAward(); });
    if (!document.hidden) refreshSpecialAward();
  } else {
    refresh();
  }
}
