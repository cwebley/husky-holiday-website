(() => {
  'use strict';

  const dataURL = new URL('results.json', document.currentScript.src);
  const initialHash = window.location.hash;
  const $ = id => document.getElementById(id);
  const money = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2,
  });

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  }

  const shortText = text => node('span', text, 'cell-secondary');
  const nameText = name => node('bdi', name);

  function rankLabel(row, tied) {
    const label = node('span', row.rank ?? '—');
    if (row.rank == null) {
      label.setAttribute('aria-hidden', 'true');
      const content = document.createDocumentFragment();
      content.append(label, node('span', 'Not ranked', 'results-sr-only'));
      return content;
    }
    if (tied) label.append(node('span', ' (tied)', 'results-sr-only'));
    return label;
  }

  function playerLabel(row) {
    if (!row.members) return nameText(row.name);
    const pair = node('span');
    pair.append(nameText(row.members[0]), ' + ', nameText(row.members[1]));
    return pair;
  }

  function prizeLabel(row) {
    // Show the entry's share (the pair total for a team row). Round only for display.
    const cents = row.payoutSplit ? row.payoutSplit.potCents / row.payoutSplit.entries : row.payoutCents;
    if (cents > 0) return cents % 100 === 0 ? money.format(cents / 100) : `$${(cents / 100).toFixed(2)}`;
    const placeholder = node('span', '—');
    placeholder.setAttribute('aria-hidden', 'true');
    const content = document.createDocumentFragment();
    content.append(placeholder, node('span', 'No prize', 'results-sr-only'));
    return content;
  }

  const columns = {
    rank: ['Rank', (row, tied) => rankLabel(row, tied)],
    name: ['Player', playerLabel],
    spectator: ['Spectator', playerLabel],
    record: ['W-L-T', row => {
      const label = node('span', `${row.wins}-${row.losses}-${row.ties}`);
      label.setAttribute('aria-hidden', 'true');
      const a11y = node('span', `${row.wins} wins, ${row.losses} losses, ${row.ties} ties`, 'results-sr-only');
      return [label, a11y, shortText(`${row.gamesPlayed} ${row.gamesPlayed === 1 ? 'game' : 'games'}`)];
    }],
    diff: ['Flag diff.', row => `${row.differential > 0 ? '+' : ''}${row.differential}`],
    score: ['Score', row => row.score],
    pickPoints: ['Pick points', row => {
      const [numerator, denominator = 1] = row.score.split(' ')[0].split('/').map(Number);
      return (numerator / denominator).toLocaleString('en-US', { maximumFractionDigits: 2 });
    }],
    gain: ['Win-rate gain', row => row.score],
    mapRecord: ['W-L-D', row => row.mapRecord],
    best: ['Best', row => row.score],
    game: ['Game', row => row.game.replace(/^Game (\d+)$/, '$1')],
    polls: ['Polls', row => row.pollsParticipated],
    prize: ['Prize', prizeLabel],
  };
  const columnClass = key => key === 'spectator' ? 'name' : ['best', 'gain', 'pickPoints'].includes(key) ? 'score' : key;

  function table(caption, rows, keys, type) {
    const wrap = node('div', null, 'results-table-wrap');
    const grid = node('table', null, `results-table results-table--${type}`);
    wrap.append(grid);
    const title = grid.createCaption();
    title.className = 'results-sr-only';
    title.textContent = caption;
    const colgroup = node('colgroup');
    grid.append(colgroup);
    const header = grid.createTHead().insertRow();
    for (const key of keys) {
      colgroup.append(node('col', null, `col-${columnClass(key)}`));
      const cell = node('th', key === 'rank' ? null : columns[key][0], `cell-${columnClass(key)}`);
      if (key === 'rank') {
        const marker = node('span', '#');
        marker.setAttribute('aria-hidden', 'true');
        cell.append(marker, node('span', columns[key][0], 'results-sr-only'));
      }
      cell.scope = 'col';
      header.append(cell);
    }

    const counts = new Map();
    for (const { rank } of rows) if (rank != null) counts.set(rank, (counts.get(rank) ?? 0) + 1);
    const body = grid.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      if (row.rank === 1) tr.dataset.winner = '';
      for (const key of keys) {
        const rowHeader = key === 'name' || key === 'spectator';
        const cell = node(rowHeader ? 'th' : 'td', null, `cell-${columnClass(key)}`);
        if (rowHeader) cell.scope = 'row';
        if (key === 'name' && row.qualified === false) cell.append(playerLabel(row), shortText('Not eligible'));
        else cell.append(...[columns[key][1](row, counts.get(row.rank) > 1)].flat());
        if (key === 'prize') cell.classList.add(row.payoutSplit || row.payoutCents > 0 ? 'has-prize' : 'cell-muted');
        tr.append(cell);
      }
    }
    return wrap;
  }

  const medalArt = new Map([
    ['Boom Block medals', 'BoomBlock'], ['Reversal medals', 'Reversal'],
    ['From the Grave medals', 'FromtheGrave'], ['Whiplash medals', 'Whiplash'],
    ['Guardian Angel medals', 'GuardianAngel'], ["Odin's Raven medals", 'OdinsRaven'],
    ['Multikill medals', 'DoubleKill'],
  ]);
  function award(board, { type = 'bonus', showHeading = true } = {}) {
    const { title, scoring, scoreUnit } = board;
    const record = type === 'heatwave';
    let rows = record ? board.playerBests : board.rows;
    if (title === 'Carol Caller' && rows[0]?.rank === 1 && rows.length > 2 &&
        rows.slice(1).every(row => row.rank === 2 && row.score === '0%' && row.payoutCents === 0)) {
      rows = [rows[0], { ...rows[1], name: 'Literally everyone else' }];
    }
    const card = node(showHeading ? 'article' : 'div', null, showHeading ? 'award-card' : 'award-feature__board');
    const heading = node('div', null, 'award-card__heading');
    if (title === 'Snowmies') card.classList.add('award-card--wide');
    if (showHeading) heading.append(node('h3', title));
    if (scoring) heading.append(node('p', scoring));
    if (scoreUnit) {
      const unit = node('p', scoreUnit, 'award-card__unit');
      if (medalArt.has(scoreUnit)) {
        const icon = document.createElement('img');
        icon.src = '../images/medals/' + medalArt.get(scoreUnit) + '.png';
        icon.alt = '';
        icon.width = icon.height = 48;
        unit.prepend(icon);
      }
      heading.append(unit);
    }
    if (heading.hasChildNodes()) card.append(heading);
    if (!rows.length) {
      card.append(node('p', 'No ranked results.', 'award-card__empty'));
      return card;
    }
    const keys = type === 'poll' ? ['rank', 'spectator', 'pickPoints', 'polls'] : ['rank', 'name', record ? 'best' : type === 'legend' ? 'mapRecord' : title === 'Snowmies' ? 'gain' : 'score'];
    if (record) keys.push('game');
    card.append(table(`${title} placements`, rows, [...keys, 'prize'], type === 'legend' ? 'bonus' : record || type === 'bonus' ? type : 'feature'));
    return card;
  }

  function feature(group, slot, type) {
    $(slot).replaceChildren(...group.boards.map(board => award(board, { type, showHeading: board.title !== group.title })));
  }

  const mapPhotos = {
    'Local Legend: Ronin': 'ronin',
    "Local Legend: Scarlett's Landing": 'scarletts-landing',
    'Local Legend: Pharaoh': 'pharaoh',
    'Local Legend: Urban Raid': 'urban-raid',
  };

  function legendCard(board, index) {
    const card = node('article', null, 'sidebar legend-card');
    const photo = node('img');
    photo.src = '../images/maps/' + mapPhotos[board.title] + '.jpg';
    photo.alt = ''; // The adjacent heading names the map.
    if (index % 2) card.dataset.reversed = '';
    card.append(photo, award({ ...board, title: board.title.slice('Local Legend: '.length), scoreUnit: null, scoring: null }, { type: 'legend' }));
    return card;
  }

  function render(results) {
    if (!Array.isArray(results.standings) || results.bonusGroups?.length !== 3) throw new Error('Incomplete results');
    $('standings-board').replaceChildren(table('Full individual standings', results.standings,
      ['rank', 'name', 'record', 'diff', 'prize'], 'standings'));
    if (Number.isFinite(results.totals?.totalCents)) {
      const total = $('results-total');
      total.textContent = `Total tournament prizes: ${money.format(results.totals.totalCents / 100)}`;
      total.hidden = false;
    }
    const legends = [];
    for (const [i, group] of results.bonusGroups.entries()) {
      $('bonus-title-' + (i + 1)).textContent = i === 0 ? 'Flag awards' : group.title;
      const ordinary = [];
      let lastCard;
      for (const board of group.boards) {
        if (mapPhotos[board.title]) legends.push(board);
        else if (board.title === 'Snowmies') ordinary.unshift(award(board));
        else if (board.title === 'Snow Angels') lastCard = award(board);
        else ordinary.push(award(board));
      }
      if (lastCard) ordinary.push(lastCard);
      $('bonus-grid-' + (i + 1)).replaceChildren(...ordinary);
    }
    $('legend-rules').textContent = legends[0]?.scoring ?? '';
    $('legend-cards').replaceChildren(...legends.map(legendCard));
    feature(results.hart, 'hart-board', 'hart');
    $('heatwave-boards').replaceChildren(...results.heatwave.boards.map(board => award(board, { type: 'heatwave' })));
    feature(results.northPoll, 'poll-board', 'poll');
    $('results-content').hidden = false;
    $('results-status').hidden = true;

    // The browser may have looked up the fragment before the results had a layout.
    if (initialHash && initialHash === window.location.hash) {
      const target = [...$('results-content').querySelectorAll('[id]')]
        .find(element => `#${element.id}` === initialHash);
      if (target) target.scrollIntoView({ behavior: 'instant' });
    }
  }

  fetch(dataURL).then(response => {
    if (!response.ok) throw new Error('Results not found');
    return response.json();
  }).then(render).catch(() => {
    $('results-status').textContent = 'Could not load the results. Try refreshing this page.';
  });
})();
