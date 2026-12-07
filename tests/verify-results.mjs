import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withChrome } from './chrome.mjs';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const expected = JSON.parse(await readFile(join(site, 'results/results.json'), 'utf8'));
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',  '.ttf': 'font/ttf',
};

// Mount under a prefix to catch absolute paths that would break on GitHub Pages.
const prefix = '/pages-preview/';
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  if (!pathname.startsWith(prefix)) return response.writeHead(404).end();
  const urlPath = pathname.slice(prefix.length);
  const path = pathname.endsWith('/') ? `${urlPath}index.html` : urlPath;
  const contentType = contentTypes[extname(path)];
  if (!contentType) return response.writeHead(404).end();
  try {
    const data = await readFile(join(site, path));
    response.writeHead(200, { 'Content-Type': contentType }).end(data);
  } catch {
    response.writeHead(404).end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const resultsURL = `http://127.0.0.1:${server.address().port}${prefix}results/`;

try {
  await withChrome(async ({ page, evaluate, load, errors }) => {
    const sectionOrder = ['standings', 'flag-awards', 'hart', 'local-legends', 'combat-awards', 'winter-heatwave', 'event-awards', 'north-poll'];
    const ready = () => evaluate(`new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        if (!document.querySelector('#results-content').hidden) resolve();
        else if (Date.now() > deadline) reject(Error(document.querySelector('#results-status').textContent));
        else requestAnimationFrame(check);
      }; check();
    })`);
    const viewport = width => page('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    const verifyWidth = async width => {
      assert.deepEqual(await evaluate(`(() => {
        const overflowing = [...document.querySelectorAll('h1, h2, h3, table, table :is(th, td), .sponsor-marks')]
          .filter(el => el.getClientRects().length && el.scrollWidth - el.clientWidth > 1)
          .map(el => el.textContent.trim());
        if (document.documentElement.scrollWidth > window.innerWidth) overflowing.push('whole page');
        return overflowing;
      })()`), [], `Content overflows at ${width}px`);
    };
    await page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    for (const width of [320, 390, 768, 1440]) {
      await viewport(width);
      await load(resultsURL);
      await ready();
      assert.equal(await evaluate('document.querySelector("link[rel=canonical]").href'), 'https://huskyholiday.win/results/');
      assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.results-content > section'), s => s.id)`), sectionOrder);
      assert.equal(await evaluate(`document.querySelector('.results-jumps')`), null);
      assert(await evaluate(`['hart', 'winter-heatwave'].every(id => {
        const section = document.getElementById(id), box = section.getBoundingClientRect(), style = getComputedStyle(section);
        return box.left === 0 && box.right === document.documentElement.clientWidth &&
          style.backgroundImage === 'none' && style.borderTopWidth === '0px' &&
          section.querySelector('h2').getBoundingClientRect().left > 0;
      })`), `Sponsor bands span the page at ${width}px`);
      assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.sponsor-marks img'), i => [i.alt, i.complete && i.naturalWidth > 0])`),
        [['HART', true], ['Judy Dempcy Homes', true]]);
      assert(await evaluate(`document.fonts.check('800 28px Fraunces') && document.fonts.check('800 16px Nunito')`));
      assert.equal(await evaluate(`document.querySelectorAll('.legend-card').length`), 4);
      assert(await evaluate(`Promise.all([...document.querySelectorAll('.legend-card > img')].map(async img => {
        await img.decode();
        const a = img.getBoundingClientRect(), b = img.nextElementSibling.getBoundingClientRect();
        return a.height > 0 && (window.innerWidth < 700 ? b.top >= a.bottom - 1 :
          Math.abs(img.parentNode.hasAttribute('data-reversed') ? a.left - b.right : b.left - a.right) < 1 && Math.abs(a.width - b.width) < 2);
      })).then(results => results.every(Boolean))`), `Map layouts at ${width}px`);
      await verifyWidth(width);
      assert(await evaluate(`(() => {
        const grid = document.querySelector('#bonus-grid-1');
        const [offense, defense, a, b, c, d] = [...grid.children].map(el => el.getBoundingClientRect());
        return [offense, defense].every(box => Math.abs(box.width - grid.clientWidth) < 1) &&
          defense.top >= offense.bottom && a.top >= defense.bottom && (window.innerWidth < 700 ?
            b.top >= a.bottom && c.top >= b.bottom && d.top >= c.bottom : a.top === b.top && c.top === d.top && c.top >= b.bottom);
      })()`), `Featured flag awards lead the grid at ${width}px`);
      assert(await evaluate(`(() => {
        const grid = document.querySelector('#bonus-grid-3'), style = getComputedStyle(grid);
        const tracks = style.gridTemplateColumns.split(' ').map(parseFloat);
        const card = grid.querySelector('.award-card--wide');
        const expectedWidth = tracks[0] + (tracks.length > 1 ? tracks[1] + parseFloat(style.columnGap) : 0);
        const last = grid.lastElementChild;
        return last.querySelector('h3').textContent === 'Snow Angels' &&
          Math.abs(last.offsetWidth - (tracks.length === 2 ? grid.clientWidth : tracks[0])) < 1 &&
          card.querySelector('h3').textContent === 'Snowmies' && Math.abs(card.offsetWidth - expectedWidth) < 1;
      })()`), `Snowmies spans two columns when available at ${width}px`);
      assert(await evaluate(`[...document.querySelectorAll('.award-grid')].every(grid => {
        const rows = new Map();
        return [...grid.children].every(card => {
          const top = card.getBoundingClientRect().top;
          const positions = [...card.querySelectorAll('h3, .award-card__heading p, .results-table-wrap')]
            .map(el => el.getBoundingClientRect().top);
          if (!rows.has(top)) rows.set(top, positions);
          return positions.every((value, i) => Math.abs(value - rows.get(top)[i]) < 1);
        });
      })`), `Award headings, descriptions, units and tables align within each row at ${width}px`);
      assert(await evaluate(`[...document.querySelectorAll('.results-table')].every(table => {
        const card = table.closest('.award-card, .results-section');
        const box = card.getBoundingClientRect(), edges = table.getBoundingClientRect();
        const left = edges.left - box.left, right = box.right - edges.right;
        if (card.matches('#bonus-grid-1 > :nth-child(-n + 2)') && window.innerWidth >= 700) {
          const heading = card.querySelector('.award-card__heading').getBoundingClientRect();
          return Math.abs(heading.right - edges.left) < 1 && Math.abs(right - 1) < 0.1;
        }
        return table.closest('#hart, #winter-heatwave') ? left > 2 && right > 2 : left <= 1 && right <= 1;
      })`), `Edge-to-edge tables except HART and Heatwave at ${width}px`);
      assert(await evaluate(`[...document.querySelectorAll('.has-prize')].every(cell => {
        const range = document.createRange(); range.selectNodeContents(cell);
        const rects = range.getClientRects();
        return rects.length === 1 && rects[0].left >= cell.getBoundingClientRect().left - 1;
      })`), `Prize amounts stay on one line within their cell at ${width}px`);
      if (width >= 768) assert(await evaluate(`(() => {
        const cards = [...document.querySelectorAll('#bonus-grid-2 > .award-card')];
        const tops = cards.map(card => card.getBoundingClientRect().top);
        return cards.length === 16 && tops.every(top => tops.filter(value => value === top).length >= 2);
      })()`), `No orphan combat award at ${width}px`);
      console.log(`PASS results layout at ${width}px with all player records visible`);
    }

    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('#standings-board tbody tr'), tr =>
      [tr.querySelector('th[scope=row] bdi').textContent, tr.querySelector('.cell-diff').textContent,
      tr.querySelector('.cell-record .cell-secondary').textContent, Boolean(tr.querySelector('.has-prize'))])`),
    expected.standings.map(row => [row.name, `${row.differential > 0 ? '+' : ''}${row.differential}`,
      `${row.gamesPlayed} ${row.gamesPlayed === 1 ? 'game' : 'games'}`, row.payoutCents > 0]));
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.award-grid'), grid =>
      Array.from(grid.querySelectorAll('article'), card => [card.querySelector('h3').textContent,
        card.querySelector('.award-card__heading p').textContent, card.querySelector('.award-card__unit').textContent,
        card.querySelectorAll('tbody tr').length]))`), expected.bonusGroups.map(group => group.boards.filter(b => !b.title.startsWith('Local Legend:'))
      .sort((a, b) => Number(b.title === 'Snowmies') - Number(a.title === 'Snowmies') || Number(a.title === 'Snow Angels') - Number(b.title === 'Snow Angels')).map(board =>
      [board.title, board.scoring, board.scoreUnit, board.title === 'Carol Caller' ? 2 : board.rows.length])));
    assert.deepEqual(await evaluate(`Array.from([...document.querySelectorAll('#bonus-grid-3 article')]
      .find(card => card.querySelector('h3').textContent === 'Carol Caller').querySelectorAll('tbody .cell-name'), cell => cell.textContent)`),
      ['TheExFactor23', 'Literally everyone else']);
    const legends = expected.bonusGroups[0].boards.filter(board => board.title.startsWith('Local Legend: '));
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.legend-card'), card => [
      card.querySelector('h3').textContent, card.hasAttribute('data-reversed'),
      Array.from(card.querySelectorAll('tbody .cell-mapRecord'), cell => cell.textContent)])`),
      legends.map((board, index) => [board.title.slice(14), Boolean(index % 2), board.rows.map(row => row.mapRecord)]));
    assert.equal(await evaluate(`document.querySelector('#legend-rules').textContent`), legends[0].scoring);
    assert.equal(await evaluate(`document.querySelectorAll('.legend-card .award-card__heading p').length`), 0);
    assert(await evaluate(`(() => {
      const colors = new Map();
      for (const row of document.querySelectorAll('.results-table tbody tr')) {
        const color = getComputedStyle(row.querySelector('.cell-rank')).backgroundColor;
        const level = !row.querySelector('.has-prize') ? 'none' : row.hasAttribute('data-winner') ? 'first' : 'place';
        if (colors.has(color) && colors.get(color) !== level) return false;
        colors.set(color, level);
      }
      return new Set(colors.values()).size === 3;
    })()`), 'Gold row highlights distinguish first prizes, other prizes and unpaid rows');
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.results-sponsors a'), a => [a.textContent, a.href])`),
      [['Judy Dempcy Homes', 'https://www.jdhrealestate.com/'], ['HART', 'https://hartinc.com/']]);
    const tiedHART = await evaluate(`Array.from(document.querySelectorAll('#hart tbody tr'), tr =>
      [tr.querySelector('.cell-rank').firstChild.firstChild.textContent,
      tr.querySelector('.cell-rank .results-sr-only')?.textContent.trim(),
      tr.querySelector('.cell-prize').firstChild.textContent])`);
    assert.deepEqual(tiedHART, [['1', '(tied)', '$33'], ['1', '(tied)', '$33'], ['1', '(tied)', '$33'], ['4', '(tied)', '—'], ['4', '(tied)', '—']]);
    assert.equal(await evaluate(`document.querySelector('.results-hero #results-total').textContent`), 'Total tournament prizes: $453');
    assert.equal(await evaluate(`document.querySelector('#winter-heatwave details') !== null`), false);
    assert(await evaluate(`document.querySelector('#hart').textContent.includes('Thanks HART and Steve DeAngelis!')`));
    assert(await evaluate(`document.querySelector('#winter-heatwave').textContent.includes('Presented by Brad Copelin at Judy Dempcy Homes')`));
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('#north-poll tbody tr'), tr =>
      [tr.querySelector('.cell-name').textContent, tr.querySelector('.cell-score').textContent, Number(tr.querySelector('.cell-polls').textContent)])`),
    expected.northPoll.boards[0].rows.map((row, i) => [row.name, ['2.75', '1.25', '1', '0.5', '0'][i], row.pollsParticipated]));
    assert.equal(await evaluate(`document.querySelector('#poll-note')`), null);
    const boardPrizes = title => evaluate(`Array.from([...document.querySelectorAll('.award-grid article')]
      .find(card => card.querySelector('h3').textContent === ${JSON.stringify(title)}).querySelectorAll('.has-prize'), el => el.textContent)`);
    for (const title of ['Elf-Inflicted', 'Cold Snap']) assert.deepEqual(await boardPrizes(title), ['$1.50', '$1.50']);
    assert.deepEqual(await boardPrizes('Snow Angels'), ['$1', '$1', '$1']);
    assert.deepEqual(await boardPrizes('Snowmies'), ['$2', '$1']);
    assert(await evaluate(`[...document.querySelectorAll('.has-prize')].every(el => /^\\$[0-9.]+$/.test(el.textContent))`));
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.heatwave-grid table'), t => Array.from(t.tBodies[0].rows,
      tr => [tr.querySelector('.cell-name').textContent, tr.querySelector('.cell-score').firstChild.textContent,
        tr.querySelector('.cell-game').textContent, tr.querySelector('.cell-score .cell-secondary')?.textContent ?? null]))`),
    expected.heatwave.boards.map(board => board.playerBests.map(row =>
      [row.name, row.score, row.game.replace(/^Game (\d+)$/, '$1'), null])));

    await load(`${resultsURL}?entry=direct#winter-heatwave`);
    await ready();
    const anchorPosition = await evaluate(`(() => ({ top: document.querySelector('#winter-heatwave').getBoundingClientRect().top,
      header: document.querySelector('.site-header').getBoundingClientRect().bottom }))()`);
    assert(anchorPosition.top >= anchorPosition.header && anchorPosition.top < 180, 'Deep link should land below the sticky header');
    await load(`${resultsURL}?entry=direct#north-poll`);
    await ready();
    assert.equal(await evaluate('location.hash'), '#north-poll');
    assert.deepEqual(errors, [], 'Browser exceptions or failed requests');
    console.log('PASS prize splits, ranks, public records, credits, and deep links');
  });
} finally {
  server.close();
}
