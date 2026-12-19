/* FinalSpark run data dashboard.
 *
 * Reads window.RUN_DATA from data.js, which Autobattler > Run Simulator > Dashboard writes from
 * every batch in this repository. Every number on the page is worked out here, from one entry
 * per run, for whatever runs the filters keep.
 *
 * DEPTH: how far a run got, as a place along the run: 1 for the first floor with a fight, one
 * more per floor, and one past the last boss for a run that won. Shop floors take no place.
 *
 * GAIN: an artifact's runs, against every run that was alive when it was first worn. For each run
 * holding it: the run's depth minus the average depth of all runs (in the filter) that were still
 * alive on the floor it was first worn on. Averaged over its runs, in floors. A late artifact is
 * only ever held by runs that got that far, so its raw average depth flatters it; gain does not.
 * Gods and party pantheons are there from the first floor, so theirs is against all runs.
 * An artifact ON A GOD is measured against the runs with that god in the party, so it shows the
 * artifact on that god, not how strong the god is.
 *
 * PLAYERS: real play-throughs, copied from the team's run data sheet (Unity: SimPlayers), one
 * "batch" per playtest label, mode 'player'. They're a source of their own (Played by: Players),
 * never mixed into the bots' numbers. A run quit mid-way (r[6] = 1) ends on the floor the player
 * was on when they stopped. Floor by floor it counts as reaching the floors before that one and
 * never as a loss; Quit runs: Left out drops them from every number (a quit isn't a loss, so it
 * pulls gains down where it's counted).
 *
 * FLOOR BY FLOOR: of the runs that reached a floor, the share that fell there ("Lost on each
 * floor"), which is how hard that floor is however few runs got to it; and the share still in the
 * run after each floor, those rates taken in turn. On an artifact's page, its runs count from the
 * floor they first wore it on. A floor fewer than FEW runs reached is drawn pale: a rough number.
 *
 * WHAT AN ARTIFACT DOES is the game's own wording, written into data.js by the same calls its
 * reward card makes: stats, effect sentence and Effect Bonus at each level, and the game words
 * the sentence uses. data.js from before 2026-12-14 has none, and the page says so.
 */
(function () {
  'use strict';

  const D = window.RUN_DATA;
  const main = document.getElementById('main');
  const filtersEl = document.getElementById('filters');
  const tipEl = document.getElementById('tip');

  // ================================================================ small DOM helpers

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      e.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return e;
  }
  const SVG = 'http://www.w3.org/2000/svg';
  function s(tag, attrs) {
    const e = document.createElementNS(SVG, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, v);
    return e;
  }

  if (!D || !Array.isArray(D.runs)) {
    main.append(h('div', { class: 'empty' },
      h('b', { text: 'No data yet.' }), h('br'),
      'Open this page from Unity: Autobattler > Run Simulator, then the Dashboard button. ',
      'It gathers every batch in this repository into data.js beside this page.'));
    return;
  }

  if (!D.runs.length) {
    main.append(h('div', { class: 'empty' },
      h('b', { text: 'No runs yet.' }), h('br'),
      'Run a batch in Autobattler > Run Simulator (or press Sync to get the team\'s), then press Dashboard again.'));
    return;
  }

  // ================================================================ the data

  const floors = D.floors;                 // floors[d - 1] is the label of depth d
  const CLEARED = floors.length + 1;       // the depth of a run that won
  const gods = D.gods.map(([id, name, pantheon], i) => ({ i, id, name, pantheon: pantheon || '' }));
  const arts = D.artifacts.map(([id, name, pantheons, rarity, effect], i) =>
    ({ i, id, name, pantheons: pantheons || [], rarity: rarity || '', effect: effect && effect.levels && effect.levels.length ? effect : null, topLevel: 1 }));
  const batches = D.batches.map((b, i) => Object.assign({ i }, b));
  const runs = D.runs.map(r => {
    const a = [];
    for (let k = 0; k < r[4].length; k += 4) a.push({ a: r[4][k], d: r[4][k + 1], g: r[4][k + 2], l: r[4][k + 3] });
    return { b: r[0], gods: r[1], depth: r[2], won: r[3] === 1, arts: a, quit: r[6] === 1 };
  });
  // The highest level each artifact reached in any run: the levels its page offers.
  for (const r of runs) for (const x of r.arts) if (arts[x.a]) arts[x.a].topLevel = Math.max(arts[x.a].topLevel, x.l || 1);
  const artPantheons = [...new Set(arts.flatMap(a => a.pantheons))].sort();

  const isPlayer = b => b.mode === 'player';
  const playerRuns = batches.filter(isPlayer).reduce((t, b) => t + b.kept, 0);

  // Newest data first: a version is as new as its newest batch. Bots' batches only: playtests
  // are listed by their own labels.
  const versions = (() => {
    const newest = new Map();
    for (const b of batches) {
      if (isPlayer(b)) continue;
      const v = b.version || '';
      if (!newest.has(v) || b.made > newest.get(v)) newest.set(v, b.made);
    }
    return [...newest.entries()].sort((x, y) => (x[1] < y[1] ? 1 : -1)).map(e => e[0]);
  })();
  const hasRandom = batches.some(b => b.mode === 'random');

  // ================================================================ state

  const newestBatches = () => batches.filter(b => isPlayer(b) || (b.version || '') === versions[0]).map(b => b.i);
  const state = {
    batches: new Set(newestBatches()),   // the bots' newest data, and every playtest
    choices: hasRandom ? 'random' : 'all',
    quit: 'in',                          // players' quit runs: 'in' counted, 'out' left out
    party: new Set(),
    holding: new Set(),
    minRuns: 20,
    tab: 'artifacts',
    detail: null,
    detailTab: 'gods',
    search: '',
    sort: {},
  };

  // ================================================================ numbers

  /** The runs the filters keep; players' quit runs only while they're counted, or when asked for. */
  function filtered(withQuit = state.quit === 'in') {
    const party = [...state.party], holding = [...state.holding];
    return runs.filter(r => {
      if (!state.batches.has(r.b)) return false;
      if (r.quit && !withQuit) return false;
      const mode = batches[r.b].mode;
      if ((state.choices === 'players') !== (mode === 'player')) return false;
      if (state.choices === 'random' && mode !== 'random') return false;
      if (state.choices === 'bot' && mode === 'random') return false;
      for (const g of party) if (!r.gods.includes(g)) return false;
      for (const a of holding) if (!r.arts.some(x => x.a === a)) return false;
      return true;
    });
  }

  /** The baseline gains are measured against: of these runs, the ones alive on floor d, how far they got. */
  function baseline(R) {
    const top = CLEARED + 1;
    const count = new Float64Array(top + 1), sum = new Float64Array(top + 1);
    for (const r of R) { count[r.depth]++; sum[r.depth] += r.depth; }
    const aliveN = new Float64Array(top + 2), aliveSum = new Float64Array(top + 2);
    for (let d = top; d >= 1; d--) { aliveN[d] = aliveN[d + 1] + count[d]; aliveSum[d] = aliveSum[d + 1] + sum[d]; }
    return { count, mean: R.length ? aliveSum[1] / R.length : 0, expect: d => (aliveN[d] > 0 ? aliveSum[d] / aliveN[d] : d) };
  }

  function analyse(R) {
    const all = baseline(R), withGod = new Map();
    return {
      R, n: R.length, count: all.count, mean: all.mean, expect: all.expect,
      quits: R.reduce((n, r) => n + (r.quit ? 1 : 0), 0),
      wins: R.reduce((n, r) => n + (r.won ? 1 : 0), 0),
      /** The baseline among runs with god g in the party. */
      expectWith(g) {
        if (!withGod.has(g)) withGod.set(g, baseline(R.filter(r => r.gods.includes(g))).expect);
        return withGod.get(g);
      },
    };
  }

  function acc() { return { n: 0, depth: 0, wins: 0, g: 0, g2: 0, first: 0 }; }
  function add(t, run, from, expect) {
    const gain = run.depth - expect(from);
    t.n++; t.depth += run.depth; t.wins += run.won ? 1 : 0; t.g += gain; t.g2 += gain * gain; t.first += from;
  }
  function done(t) {
    const m = t.n ? t.g / t.n : 0;
    const v = t.n > 1 ? Math.max(0, (t.g2 - t.n * m * m) / (t.n - 1)) : 0;
    return {
      n: t.n, avg: t.n ? t.depth / t.n : 0, gain: m,
      ci: t.n > 1 ? 1.96 * Math.sqrt(v / t.n) : NaN,
      won: t.n ? t.wins / t.n : 0, firstAvg: t.n ? t.first / t.n : 0,
    };
  }

  function artifactStats(A) {
    const per = arts.map(() => ({ all: acc(), gods: new Map() }));
    for (const r of A.R) for (const x of r.arts) {
      const p = per[x.a];
      add(p.all, r, x.d, A.expect);
      let g = p.gods.get(x.g);
      if (!g) p.gods.set(x.g, g = acc());
      add(g, r, x.d, A.expectWith(x.g));
    }
    return per.map((p, i) => Object.assign({ art: arts[i] }, done(p.all), {
      gods: [...p.gods].map(([g, t]) => Object.assign({ god: gods[g] }, done(t))),
    })).filter(x => x.n > 0);
  }

  function godStats(A, perArtifact) {
    const per = gods.map(() => acc());
    for (const r of A.R) for (const g of r.gods) add(per[g], r, 1, A.expect);
    return per.map((t, i) => {
      const best = perArtifact
        .map(a => ({ art: a.art, on: a.gods.find(x => x.god.i === i) }))
        .filter(x => x.on && x.on.n >= state.minRuns)
        .sort((x, y) => y.on.gain - x.on.gain)
        .slice(0, 3);
      return Object.assign({ god: gods[i] }, done(t), { best });
    }).filter(x => x.n > 0);
  }

  /** Per pantheon: runs that wore 1+, 2+ and 3+ of its artifacts, each from when the k-th was first worn. */
  function pantheonArtifactStats(A) {
    const per = new Map(artPantheons.map(p => [p, [acc(), acc(), acc()]]));
    for (const r of A.R) {
      const byP = new Map();
      for (const x of r.arts) for (const p of arts[x.a].pantheons) {
        if (!byP.has(p)) byP.set(p, []);
        byP.get(p).push(x.d);
      }
      for (const [p, ds] of byP) {
        ds.sort((a, b) => a - b);
        const t = per.get(p);
        for (let k = 0; k < 3 && k < ds.length; k++) add(t[k], r, ds[k], A.expect);
      }
    }
    return [...per].map(([p, t]) => ({ pantheon: p, k: t.map(done) }));
  }

  /** Per pantheon: runs whose party had 1+, 2+ and 3+ of its gods, against all runs. */
  function pantheonPartyStats(A) {
    const names = [...new Set(gods.map(g => g.pantheon).filter(Boolean))].sort();
    const per = new Map(names.map(p => [p, [acc(), acc(), acc()]]));
    for (const r of A.R) {
      const count = new Map();
      for (const g of r.gods) { const p = gods[g].pantheon; if (p) count.set(p, (count.get(p) || 0) + 1); }
      for (const [p, c] of count) for (let k = 0; k < 3 && k < c; k++) add(per.get(p)[k], r, 1, A.expect);
    }
    return [...per].map(([p, t]) => ({ pantheon: p, k: t.map(done) }));
  }

  // ================================================================ formatting

  const pct = x => (Number.isFinite(x) ? Math.round(x * 100) + '%' : '–');
  const pct1 = x => (Number.isFinite(x) ? (x * 100).toFixed(1) + '%' : '–');
  const signed = x => {
    if (!Number.isFinite(x)) return '–';
    const v = Math.round(x * 10) / 10;   // so a gain that rounds to nothing reads 0.0, never −0.0
    return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
  };
  const count = n => n.toLocaleString('en-US');
  function floorName(depth) {
    const d = Math.round(depth);
    if (d >= CLEARED) return 'Cleared';
    if (d < 1) return '–';
    return floors[d - 1];
  }
  function floorCell(depth) {
    return h('span', null, floorName(depth), ' ', h('span', { class: 'sub', text: depth.toFixed(1) }));
  }
  function gainCell(row, scale) {
    const w = Number.isFinite(row.gain) ? Math.min(1, Math.abs(row.gain) / scale) * 35 : 0;
    const bar = h('span', { class: 'gain-bar' }, w > 0 ? h('span', { class: row.gain >= 0 ? 'pos' : 'neg', style: `width:${w.toFixed(1)}px` }) : null);
    const cell = h('span', { class: 'gain' }, h('span', { class: 'gain-num', text: signed(row.gain) }), bar);
    tipOn(cell, () => [
      { title: `${signed(row.gain)} floors` },
      Number.isFinite(row.ci) ? { note: `95% range ${signed(row.gain - row.ci)} to ${signed(row.gain + row.ci)}, from ${count(row.n)} runs.` } : { note: `From ${count(row.n)} run${row.n === 1 ? '' : 's'}: too few for a range.` },
    ]);
    return cell;
  }
  function tags(list) { return list.length ? h('span', { class: 'tags' }, list.map(p => h('span', { class: 'tag', text: p }))) : null; }
  const gainScale = rows => Math.max(1, ...rows.filter(r => r.n >= state.minRuns).map(r => Math.abs(r.gain)).filter(Number.isFinite));

  // ================================================================ tooltip

  let tipFor = null;
  function showTip(e, lines) {
    tipEl.replaceChildren();
    for (const l of lines) {
      if (l.title) tipEl.append(h('div', { class: 'tip-title', text: l.title }));
      if (l.row) tipEl.append(h('div', { class: 'tip-row' }, l.color ? h('span', { class: 'tip-key', style: `background:${l.color}` }) : null, h('b', { text: l.value }), h('span', { text: l.row })));
      if (l.note) tipEl.append(h('div', { class: 'tip-note', text: l.note }));
      if (l.node) tipEl.append(l.node);
    }
    tipEl.hidden = false;
    moveTip(e);
  }
  function moveTip(e) {
    const pad = 14, r = tipEl.getBoundingClientRect();
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - pad;
    if (y + r.height > window.innerHeight - 8) y = e.clientY - r.height - pad;
    tipEl.style.left = x + 'px';
    tipEl.style.top = y + 'px';
  }
  function hideTip() { tipEl.hidden = true; tipFor = null; }
  function tipOn(el, lines) {
    el.addEventListener('pointerenter', e => { tipFor = el; showTip(e, lines()); });
    el.addEventListener('pointermove', e => { if (tipFor === el) moveTip(e); });
    el.addEventListener('pointerleave', hideTip);
  }

  // ================================================================ what an artifact does

  /** Its stats, sentence and Effect Bonus at `level`, or null when data.js has no effect text. */
  function effectAt(art, level) {
    if (!art.effect) return null;
    const levels = art.effect.levels;
    return levels[Math.min(Math.max(level || 1, 1), levels.length) - 1];
  }

  /** One line for a list: the sentence, then its numbers ("Attacks inflict Burn. Burn Amount 5"). */
  function effectSummary(art) {
    const l = effectAt(art, 1);
    if (!l) return '';
    const bonus = l.bonus.map(([n, v]) => `${n} ${v}`).join(', ');
    const said = [l.text, bonus].filter(Boolean).join(' ');
    return said || l.stats.join(', ');
  }

  /** The whole of it at `level`: stats, sentence, Effect Bonus, and the game words it uses. */
  function effectView(art, level) {
    const l = effectAt(art, level);
    if (!l) return h('div', { class: 'effect missing', text: 'What it does isn\'t in this data yet. In Unity, press Dashboard in the Run Simulator to gather it again.' });
    const words = art.effect.words || [];
    const nothing = !l.stats.length && !l.text && !l.bonus.length;
    return h('div', { class: 'effect' },
      l.stats.length ? h('div', { class: 'effect-stats' }, l.stats.map(t => h('span', { class: 'stat', text: t }))) : null,
      l.text ? h('p', { class: 'effect-text', text: l.text }) : null,
      l.bonus.length ? h('div', { class: 'effect-bonus' }, l.bonus.map(([n, v]) => h('div', { class: 'bonus' }, h('span', { text: n }), h('b', { text: v })))) : null,
      words.length ? h('div', { class: 'effect-words' }, words.map(([n, t]) => h('div', null, h('b', { text: n }), ' ', t))) : null,
      nothing ? h('p', { class: 'sub', text: 'No stats or effect.' }) : null);
  }

  /** The hover card: name, where it is from, then effectView at Lv 1. */
  function artCard(art, clickable) {
    return h('div', { class: 'art-card' },
      h('div', { class: 'art-card-name', text: art.name }),
      h('div', { class: 'art-card-sub', text: [art.id, art.pantheons.join(', '), art.rarity].filter(Boolean).join(' · ') }),
      effectView(art, 1),
      h('div', { class: 'art-card-foot', text: [art.effect && art.topLevel > 1 ? 'At Lv 1.' : '', clickable ? 'Click for its page.' : ''].filter(Boolean).join(' ') }));
  }

  /** An artifact's name that shows what it does on hover. */
  function artName(art, opts) {
    opts = opts || {};
    const el = h('span', { class: (opts.plain ? '' : 'name ') + 'art-name', text: art.name });
    tipOn(el, () => [{ node: artCard(art, opts.clickable) }]);
    return el;
  }

  /** A table's artifact cell: name, id, pantheons, and what it does under them. */
  function artCell(art) {
    const said = effectSummary(art);
    return h('div', { class: 'art-cell' },
      h('div', null, artName(art, { clickable: true }), ' ', h('span', { class: 'sub', text: art.id }), tags(art.pantheons)),
      said ? h('div', { class: 'effect-line', text: said }) : null);
  }

  /** The panel at the top of an artifact's page, with a level switch when runs took it past Lv 1. */
  function effectPanel(art) {
    const top = art.effect ? Math.min(art.topLevel, art.effect.levels.length) : 1;
    let level = 1;
    const body = h('div');
    const seg = top > 1 ? h('span', { class: 'seg', role: 'group', 'aria-label': 'Level' }) : null;
    const draw = () => {
      body.replaceChildren(effectView(art, level));
      if (seg) seg.replaceChildren(...Array.from({ length: top }, (_, k) => k + 1).map(l =>
        h('button', { type: 'button', 'aria-pressed': String(l === level), text: 'Lv ' + l, onclick: () => { level = l; draw(); } })));
    };
    draw();
    return h('section', { class: 'card effect-card' },
      h('div', { class: 'card-head' }, h('h2', { text: 'What it does' }),
        art.effect ? h('span', { class: 'card-sub', text: top > 1 ? 'copies raise its level; runs here reached Lv ' + top : 'at Lv 1' }) : null,
        h('span', { class: 'spacer' }), seg),
      body);
  }

  // ================================================================ tables

  /**
   * columns: { key, label, title, num, value(row) for sorting, cell(row) }.
   * Rows under the minimum runs stay, faint and below the rest, whatever the sort; opts.ordered
   * keeps them in place, for tables whose order is the point (floors, levels).
   */
  function table(id, columns, rows, opts) {
    opts = opts || {};
    const sort = state.sort[id] || opts.sort || { key: columns.find(c => c.value).key, dir: -1 };
    const col = columns.find(c => c.key === sort.key) || columns.find(c => c.value);
    const min = opts.min !== undefined ? opts.min : state.minRuns;
    const sorted = rows.slice().sort((x, y) => {
      const fx = x.n < min, fy = y.n < min;
      if (fx !== fy && !opts.ordered) return fx ? 1 : -1;
      const a = col.value(x), b = col.value(y);
      if (typeof a === 'string') return sort.dir * a.localeCompare(b);
      return sort.dir * ((Number.isFinite(a) ? a : -1e9) - (Number.isFinite(b) ? b : -1e9));
    });
    const head = h('tr', null, columns.map(c => {
      const th = h('th', { class: (c.num ? 'num ' : '') + (c.value ? 'sortable' : ''), title: c.title || null, scope: 'col' }, c.label,
        c.key === col.key ? h('span', { class: 'arrow', text: sort.dir < 0 ? '↓' : '↑' }) : null);
      if (c.value) th.addEventListener('click', () => {
        const dir = sort.key === c.key ? -sort.dir : (c.asc ? 1 : -1);
        state.sort[id] = { key: c.key, dir };
        render();
      });
      return th;
    }));
    const body = h('tbody', null, sorted.map(r => {
      const tr = h('tr', { class: (r.n < min ? 'faint ' : '') + (opts.onClick ? 'click' : '') }, columns.map(c => h('td', { class: c.num ? 'num' : null }, c.cell(r))));
      if (opts.onClick) tr.addEventListener('click', () => opts.onClick(r));
      return tr;
    }));
    if (!sorted.length) body.append(h('tr', null, h('td', { colspan: columns.length, class: 'sub', text: opts.empty || 'Nothing in these runs.' })));
    return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, head), body));
  }

  const runsCol = (label, title) => ({ key: 'n', label, title, num: true, value: r => r.n, cell: r => count(r.n) });
  const avgCol = { key: 'avg', label: 'Avg floor', title: 'The floor these runs got to, on average. Higher is better.', num: true, value: r => r.avg, cell: r => floorCell(r.avg) };
  const gainCol = (rows, title) => {
    const scale = gainScale(rows);
    return { key: 'gain', label: 'Gain', title, num: true, value: r => r.gain, cell: r => gainCell(r, scale) };
  };
  const wonCol = { key: 'won', label: 'Won', title: 'The share of these runs that won the run.', num: true, value: r => r.won, cell: r => pct(r.won) };

  // ================================================================ charts

  /** Fewer runs than this reached a floor: its number is rough, and drawn pale. */
  const FEW = 30;

  /** Floor by floor, for the runs in `list`, on each floor from A1 F1 to the last boss: how many runs
   *  reached it, fell there and quit there; of those that reached it, the share that fell (rate); and
   *  the share still in the run after it (alive), each floor's rate taken in turn. A run counts from
   *  floor from(r) on: 1 for every run, or for an artifact, the floor it was first worn on. A quit run
   *  reached the floors before the one it stopped on and stops counting there: a quit is never a
   *  loss. A floor no run reached has no rate (NaN). reached, fell and quit are indexed by floor. */
  function floorRates(list, from = () => 1) {
    const n = CLEARED - 1;
    const reached = new Float64Array(n + 2), fell = new Float64Array(n + 2), quit = new Float64Array(n + 2);
    for (const r of list) {
      const first = from(r);
      const last = r.quit ? r.depth - 1 : Math.min(r.depth, n);   // the last floor it fought
      for (let d = first; d <= last; d++) reached[d]++;
      if (r.depth < first || r.depth > n) continue;
      if (r.quit) quit[r.depth]++;
      else if (!r.won) fell[r.depth]++;
    }
    const rate = [], alive = [], few = [];
    let still = 1;
    for (let d = 1; d <= n; d++) {
      const v = reached[d] ? fell[d] / reached[d] : NaN;
      if (reached[d]) still *= 1 - v;
      rate.push(v);
      alive.push(reached[d] ? still : NaN);
      few.push(reached[d] < FEW);
    }
    return { n, reached, fell, quit, rate, alive, few, quits: quit.reduce((t, q) => t + q, 0) };
  }

  /** One chart along the floors, A1 F1 to the last boss. Bars for one series; lines and a crosshair
   *  for two, or with `line`. A series is { name, color, values, few }: one value per floor (NaN where
   *  no run got there), and true in `few` where it's rough, drawn pale. `top` fixes the scale (1 for a
   *  share of every run); else it fits the firm values, and a rough bar above it is cut off, unless
   *  most of the values are rough (a small playtest), when it fits them all. `area`
   *  shades under a single line; endLabel(v) names its last point. tip(d) gives floor d's tooltip. */
  function floorChart({ label, series, line = false, area = false, top: fixedTop = 0, endLabel = null, tip }) {
    const wrap = h('div', { class: 'chart' });
    const n = CLEARED - 1;
    const draw = () => {
      const W = Math.max(320, wrap.clientWidth || 900), H = 160;
      const L = 40, R = 12, T = 10, B = 26;
      const iw = W - L - R, ih = H - T - B, band = iw / n;
      const firm = series.flatMap(sr => sr.values.filter((v, i) => Number.isFinite(v) && !sr.few[i]));
      const any = series.flatMap(sr => sr.values.filter(Number.isFinite));
      const max = fixedTop || Math.max(0.05, ...(firm.length * 2 >= any.length ? firm : any));
      const step = fixedTop ? fixedTop / 4 : niceStep(max);
      const top = fixedTop || Math.ceil(max / step) * step;
      const base = T + ih;
      const y = v => base - (Math.min(v, top) / top) * ih;
      const cx = d => L + band * (d - 0.5);
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': label });
      const grid = s('g', { class: 'grid' });
      svg.append(grid);
      for (let v = step; v <= top + 1e-9; v += step) {
        grid.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v) }));
        const t = s('text', { class: 'tick', x: L - 6, y: y(v) + 4, 'text-anchor': 'end' });
        t.textContent = Math.round(v * 100) + '%';
        svg.append(t);
      }
      // x labels: every floor when they fit; else the first floor of each act, with a faint line
      // where each act starts; else every k-th. None hanging off the right edge.
      const LABEL = 46;
      const starts = [];
      for (let d = 1; d <= n; d++) if (d === 1 || actOf(floors[d - 1]) !== actOf(floors[d - 2])) starts.push(d);
      const shortestAct = Math.min(...starts.map((d, i) => (starts[i + 1] || n + 1) - d));
      let labelled;
      if (band >= LABEL) labelled = () => true;
      else if (starts.length > 1 && shortestAct * band >= LABEL) labelled = d => starts.includes(d);
      else { const every = Math.ceil(LABEL / band); labelled = d => (d - 1) % every === 0; }
      for (let d = 1; d <= n; d++) {
        if (!labelled(d) || (n - d + 0.5) * band < LABEL / 2) continue;
        const t = s('text', { class: 'tick', x: cx(d), y: H - B + 16, 'text-anchor': 'middle' });
        t.textContent = floors[d - 1];
        svg.append(t);
      }
      if (band < LABEL && starts.length > 1)
        for (const d of starts.slice(1))
          grid.append(s('line', { class: 'act', x1: L + band * (d - 1), x2: L + band * (d - 1), y1: T, y2: base + 6 }));

      if (!line) {
        const sr = series[0];
        const bw = Math.min(16, Math.max(2, band - 2)), rad = Math.min(4, bw / 2);
        for (let d = 1; d <= n; d++) {
          const v = sr.values[d - 1], x0 = L + band * (d - 1), x = x0 + (band - bw) / 2;
          const hit = s('rect', { class: 'hit', x: x0, y: T, width: band, height: ih });
          const marks = [];
          if (v > 0) {
            const cut = v > top, yy = Math.min(y(v), base - 1.5);
            marks.push(s('path', { class: sr.few[d - 1] ? 'bar few' : 'bar', d: roundTop(x, yy, bw, base - yy, cut ? 0 : rad) }));
            // Above the scale (only ever a rough number): a break near the top says it goes on.
            if (cut) marks.push(s('line', { class: 'cut', x1: x - 1, x2: x + bw + 1, y1: T + 8, y2: T + 5 }));
          }
          svg.append(...marks, hit);   // the hover area over the bar, so the bar itself shows the tooltip
          tipOn(hit, () => tip(d));
          hit.addEventListener('pointerenter', () => marks.forEach(m => m.classList.add('lift')));
          hit.addEventListener('pointerleave', () => marks.forEach(m => m.classList.remove('lift')));
        }
      } else {
        const P = p => p[0].toFixed(1) + ',' + p[1].toFixed(1);
        for (const sr of [...series].reverse()) {   // the first series, the one asked about, on top
          const pts = sr.values.map((v, i) => (Number.isFinite(v) ? [cx(i + 1), y(v)] : null));
          // Firm stretches solid, rough ones pale, nothing across a floor no run reached.
          let firmD = '', roughD = '';
          for (let i = 0; i < n; i++) {
            const p = pts[i];
            if (!p) continue;
            const prev = i > 0 ? pts[i - 1] : null, next = i < n - 1 ? pts[i + 1] : null;
            if (prev) { const seg = `M${P(prev)}L${P(p)}`; if (sr.few[i] || sr.few[i - 1]) roughD += seg; else firmD += seg; }
            else if (!next) { const dot = `M${P(p)}L${P(p)}`; if (sr.few[i]) roughD += dot; else firmD += dot; }
          }
          if (area && series.length === 1) {
            const first = pts.findIndex(Boolean);
            let last = first;
            while (last + 1 < n && pts[last + 1]) last++;
            if (first >= 0 && last > first)
              svg.append(s('path', { class: 'area', fill: sr.color,
                d: `M${pts[first][0].toFixed(1)},${base}` + pts.slice(first, last + 1).map(p => 'L' + P(p)).join('') + `L${pts[last][0].toFixed(1)},${base}Z` }));
          }
          if (firmD) svg.append(s('path', { class: 'line', d: firmD, stroke: sr.color }));
          if (roughD) svg.append(s('path', { class: 'line few', d: roughD, stroke: sr.color }));
          const end = pts[n - 1];
          if (endLabel && end) {
            const t = s('text', { class: 'end-label', x: end[0], y: Math.min(end[1] - 8, base - 8), 'text-anchor': 'end' });
            t.textContent = endLabel(sr.values[n - 1]);
            svg.append(t);
          }
        }
        const cross = s('line', { class: 'cross', y1: T, y2: base, visibility: 'hidden' });
        const dots = series.map(sr => s('circle', { class: 'dot', r: 4, fill: sr.color, visibility: 'hidden' }));
        svg.append(cross, ...[...dots].reverse());
        const hit = s('rect', { class: 'hit', x: L, y: T, width: iw, height: ih });
        svg.append(hit);
        const at = e => {
          const box = svg.getBoundingClientRect();
          const px = (e.clientX - box.left) * (W / box.width);
          return Math.max(1, Math.min(n, Math.floor((px - L) / band) + 1));
        };
        hit.addEventListener('pointermove', e => {
          const d = at(e), x = cx(d);
          cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
          dots.forEach((dot, i) => {
            const v = series[i].values[d - 1];
            if (Number.isFinite(v)) { dot.setAttribute('cx', x); dot.setAttribute('cy', y(v)); dot.setAttribute('visibility', 'visible'); }
            else dot.setAttribute('visibility', 'hidden');
          });
          showTip(e, tip(d));
        });
        hit.addEventListener('pointerleave', () => { hideTip(); cross.setAttribute('visibility', 'hidden'); dots.forEach(x => x.setAttribute('visibility', 'hidden')); });
      }
      svg.append(s('line', { class: 'baseline', x1: L, x2: W - R, y1: base + 0.5, y2: base + 0.5 }));
      wrap.replaceChildren(svg);
    };
    requestAnimationFrame(draw);
    new ResizeObserver(() => draw()).observe(wrap);
    return wrap;
  }

  /** Floor d's tooltip for the "lost on each floor" chart: each series' rate with the runs behind it,
   *  the runs quit there, and a word when a number is rough. rows: [name, floorRates, color]. */
  function lostTip(d, rows) {
    const lines = [{ title: floors[d - 1] }], rough = [];
    for (const [name, F, color] of rows) {
      const r = F.reached[d], who = rows.length > 1 ? name + ': ' : '';
      lines.push(r
        ? { row: `${who}${count(F.fell[d])} of ${count(r)} that reached it fell`, value: pct1(F.rate[d - 1]), color }
        : { row: `${who}no run reached it`, value: '–', color });
      if (F.quit[d]) lines.push({ note: `${count(F.quit[d])} quit here, not counted as lost.` });
      if (r && r < FEW) rough.push(name);
    }
    if (rough.length) lines.push({ note: rows.length > 1
      ? `${rough.join(' and ')}: fewer than ${FEW} runs reached it, so the number is rough.`
      : `Fewer than ${FEW} runs reached it, so the number is rough.` });
    return lines;
  }

  /** "Show as a table" and the table it opens: one row per floor, built when first opened.
   *  cols: [heading, d => text]. */
  function floorTable(cols) {
    const box = h('div', { class: 'chart-table', hidden: true });
    const toggle = h('button', { class: 'table-toggle', type: 'button', text: 'Show as a table' });
    toggle.addEventListener('click', () => {
      box.hidden = !box.hidden;
      toggle.textContent = box.hidden ? 'Show as a table' : 'Hide the table';
      if (!box.hidden && !box.firstChild) box.append(h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, h('th', { text: 'Floor' }), cols.map(([label]) => h('th', { class: 'num', text: label })))),
        h('tbody', null, floors.map((name, i) => h('tr', null,
          h('td', { text: name }), cols.map(([, cell]) => h('td', { class: 'num', text: cell(i + 1) })))))));
    });
    return { toggle, box };
  }

  /** Floor by floor, for every run in the filters. "Lost on each floor": of the runs that reached a
   *  floor, the share that fell there, which is how hard that floor is, however few runs got to it.
   *  "Still in the run": the share still going after each floor, down to the share that cleared. */
  function floorCard(A) {
    const F = floorRates(A.R), n = F.n;
    const lost = floorChart({
      label: 'Of the runs that reached each floor, the share that fell there',
      series: [{ name: 'Lost here', color: 'var(--s1)', values: F.rate, few: F.few }],
      tip: d => lostTip(d, [['Lost here', F, 'var(--s1)']]),
    });
    const alive = floorChart({
      label: 'The share of runs still in the run after each floor',
      line: true, area: true, top: 1,
      series: [{ name: 'Still in the run', color: 'var(--s1)', values: F.alive, few: F.few }],
      endLabel: v => pct1(v) + ' cleared',
      tip: d => {
        const past = F.reached[d] - F.fell[d];
        return [{ title: d === n ? `After ${floors[d - 1]}: cleared the run` : `After ${floors[d - 1]}` },
          { row: 'still in the run', value: pct1(F.alive[d - 1]), color: 'var(--s1)' },
          { note: `${count(past)} run${past === 1 ? '' : 's'} got past it.` }]
          .concat(F.reached[d] && F.few[d - 1] ? [{ note: `Fewer than ${FEW} runs reached it, so the number is rough.` }] : []);
      },
    });
    const t = floorTable([
      ['Reached', d => count(F.reached[d])],
      ['Lost', d => count(F.fell[d])],
      ...(F.quits ? [['Quit', d => count(F.quit[d])]] : []),
      ['Lost here', d => pct1(F.rate[d - 1])],
      ['Still in after', d => pct1(F.alive[d - 1])],
    ]);
    const notes = [];
    if (F.few.some((f, i) => f && F.reached[i + 1])) notes.push(`Pale bars and a dotted line: fewer than ${FEW} runs reached that floor, so its number is rough.`);
    if (F.quits) notes.push('Quit runs count on the floors they finished, and never as lost.');
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { text: 'Lost on each floor' }),
        h('span', { class: 'card-sub', text: 'of the runs that reached a floor, the share that fell there' }), h('span', { class: 'spacer' }), t.toggle),
      lost,
      h('div', { class: 'card-head sub-head' }, h('h2', { text: 'Still in the run' }),
        h('span', { class: 'card-sub', text: 'the share of runs still going after each floor' })),
      alive,
      notes.length ? h('p', { class: 'chart-note', text: notes.join(' ') }) : null,
      t.box);
  }

  /** An artifact's floors: of its runs that reached a floor wearing it, the share that fell there,
   *  against all runs. Each of its runs counts from the floor it was first worn on, so a late
   *  artifact gets no credit for the floors its runs got through before they had it. */
  function artifactFloorCard(A, art, mine) {
    const all = floorRates(A.R);
    const firstOn = new Map(mine.map(p => [p.r, p.x.d]));
    const wore = floorRates(mine.map(p => p.r), r => firstOn.get(r));
    const name = 'Wore ' + art.name;
    const series = [
      { name, color: 'var(--s1)', values: wore.rate, few: wore.few },
      { name: 'All runs', color: 'var(--s2)', values: all.rate, few: all.few },
    ];
    const chart = floorChart({
      label: `Of the runs that reached each floor, the share that fell there: wearing ${art.name}, and all runs`,
      line: true, series,
      tip: d => lostTip(d, [[name, wore, 'var(--s1)'], ['All runs', all, 'var(--s2)']]),
    });
    const t = floorTable([
      ['Reached wearing it', d => count(wore.reached[d])],
      ['Lost here, wearing it', d => pct1(wore.rate[d - 1])],
      ['Lost here, all runs', d => pct1(all.rate[d - 1])],
    ]);
    const legend = h('div', { class: 'legend' }, series.map(sr => h('span', null, h('span', { class: 'key', style: `background:${sr.color}` }), sr.name)));
    const notes = [];
    if (wore.few.some((f, i) => f && wore.reached[i + 1]) || all.few.some((f, i) => f && all.reached[i + 1]))
      notes.push(`Dotted: fewer than ${FEW} runs reached that floor, so its number is rough.`);
    if (wore.quits || all.quits) notes.push('Quit runs count on the floors they finished, and never as lost.');
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { text: 'Lost on each floor' }),
        h('span', { class: 'card-sub', text: 'of the runs that reached a floor, the share that fell there; its runs count from the floor they first wore it' }),
        h('span', { class: 'spacer' }), legend, t.toggle),
      chart,
      notes.length ? h('p', { class: 'chart-note', text: notes.join(' ') }) : null,
      t.box);
  }

  /** "A3 F2" and "A3 Boss" are act 3; a label without an act is its own act. */
  function actOf(label) { const m = /^A(\d+)\b/.exec(label || ''); return m ? m[1] : label; }

  function roundTop(x, y, w, hgt, r) {
    if (hgt <= 0) return '';
    r = Math.min(r, hgt);
    return `M${x},${y + hgt}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hgt}Z`;
  }
  function niceStep(max) {
    const raw = max / 4, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    for (const m of [1, 2, 5, 10]) if (m * mag >= raw) return m * mag;   // whole percents: labels stay exact
    return 10 * mag;
  }

  // ================================================================ filters

  function renderFilters() {
    filtersEl.replaceChildren(...[
      h('span', { class: 'f-label', text: 'Played by' }),
      seg([['random', 'Random bot'], ['bot', 'Smart bot'], ['all', 'Both bots'], ['players', `Players (${count(playerRuns)})`]], state.choices, v => { state.choices = v; render(); }),
      dropdown(state.choices === 'players' ? 'Playtests' : 'Batches', batchLabel(), !shown().every(b => state.batches.has(b.i)), batchPanel),
      state.choices === 'players' ? h('span', { class: 'f-label', text: 'Quit runs', title: 'Runs the player quit or left mid-way. Counted, they end on the floor the player stopped on; a quit isn\'t a loss, so it pulls gains down.' }) : null,
      state.choices === 'players' ? seg([['in', 'Counted'], ['out', 'Left out']], state.quit, v => { state.quit = v; render(); }) : null,
      dropdown('Party has', state.party.size ? [...state.party].map(g => gods[g].name).join(', ') : 'any gods', state.party.size > 0,
        () => pickPanel(gods.map(g => ({ value: g.i, label: g.name, sub: g.pantheon })), state.party, 'Find a god')),
      dropdown('Holding', state.holding.size ? [...state.holding].map(a => arts[a].name).join(', ') : 'any artifacts', state.holding.size > 0,
        () => pickPanel(arts.map(a => ({ value: a.i, label: a.name, sub: a.id })).sort((x, y) => x.label.localeCompare(y.label)), state.holding, 'Find an artifact')),
      h('span', { class: 'f-label', text: 'Min runs' }),
      minRunsInput(),
      h('span', { class: 'f-gap' }),
      (state.party.size || state.holding.size)
        ? h('button', { class: 'f-clear', type: 'button', text: 'Clear filters', onclick: () => { state.party.clear(); state.holding.clear(); render(); } })
        : null].filter(Boolean));
    // Table headers stick just under the filter row, however many lines it wraps to.
    document.documentElement.style.setProperty('--sticky', filtersEl.offsetHeight + 'px');
  }

  /** The batches the Batches menu lists: the playtests for Players, the bots' batches otherwise. */
  const shown = () => batches.filter(b => isPlayer(b) === (state.choices === 'players'));

  function batchLabel() {
    const list = shown(), on = list.filter(b => state.batches.has(b.i));
    if (!list.length) return 'none yet';
    if (on.length === list.length) return `All ${list.length}`;
    if (state.choices !== 'players') {
      const newest = list.filter(b => (b.version || '') === versions[0]);
      if (on.length === newest.length && on.every(b => (b.version || '') === versions[0])) return `Newest data (${on.length})`;
    }
    return `${on.length} of ${list.length}`;
  }

  function seg(options, value, onPick) {
    return h('span', { class: 'seg', role: 'group' }, options.map(([v, label]) =>
      h('button', { type: 'button', 'aria-pressed': String(v === value), text: label, onclick: () => onPick(v) })));
  }

  function minRunsInput() {
    const input = h('input', { class: 'f-num', type: 'number', min: 1, step: 1, value: state.minRuns, title: 'Rows from fewer runs are faint and sink to the bottom: too few to trust.' });
    input.addEventListener('change', () => { state.minRuns = Math.max(1, parseInt(input.value, 10) || 1); render(); });
    return input;
  }

  let openPanel = null;
  function dropdown(label, value, on, makePanel) {
    const wrap = h('span', { class: 'f-wrap' });
    const btn = h('button', { class: 'f-btn' + (on ? ' on' : ''), type: 'button', 'aria-expanded': 'false' },
      h('span', { class: 'sub', text: label + ': ' }), value, h('span', { class: 'caret', text: '▾' }));
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (openPanel && openPanel.wrap === wrap) { closePanel(); return; }
      closePanel();
      const panel = makePanel();
      panel.addEventListener('click', ev => ev.stopPropagation());
      wrap.append(panel);
      btn.setAttribute('aria-expanded', 'true');
      openPanel = { wrap, panel, btn };
      const search = panel.querySelector('input[type="search"]');
      if (search) search.focus();
    });
    wrap.append(btn);
    return wrap;
  }
  function closePanel() {
    if (!openPanel) return;
    openPanel.panel.remove();
    openPanel.btn.setAttribute('aria-expanded', 'false');
    openPanel = null;
  }
  document.addEventListener('click', closePanel);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });

  function pickPanel(options, set, placeholder) {
    const list = h('div', { class: 'panel-list' });
    const search = h('input', { type: 'search', placeholder });
    const fill = () => {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren(...options.filter(o => !q || (o.label + ' ' + (o.sub || '')).toLowerCase().includes(q)).map(o => {
        const box = h('input', { type: 'checkbox' });
        box.checked = set.has(o.value);
        box.addEventListener('change', () => { if (box.checked) set.add(o.value); else set.delete(o.value); refresh(); });
        return h('label', { class: 'opt' }, box, h('span', { text: o.label }), o.sub ? h('span', { class: 'opt-sub', text: o.sub }) : null);
      }));
    };
    search.addEventListener('input', fill);
    fill();
    return h('div', { class: 'panel' }, search, list,
      h('div', { class: 'panel-foot' }, h('button', { type: 'button', text: 'None', onclick: () => { set.clear(); fill(); refresh(); } })));
  }

  function batchPanel() {
    if (state.choices === 'players') return playtestPanel();
    const list = h('div', { class: 'panel-list' });
    const fill = () => {
      list.replaceChildren();
      versions.forEach((v, vi) => {
        const group = batches.filter(b => (b.version || '') === v).sort((x, y) => (x.made < y.made ? 1 : -1));
        list.append(h('div', { class: 'panel-group' },
          h('span', { text: (v ? 'Data ' + v : 'Data not recorded') + (vi === 0 ? ' · newest' : '') }),
          h('button', { type: 'button', text: 'Only these', onclick: () => { state.batches = new Set(group.map(b => b.i)); fill(); refresh(); } })));
        for (const b of group) {
          const box = h('input', { type: 'checkbox' });
          box.checked = state.batches.has(b.i);
          box.addEventListener('change', () => { if (box.checked) state.batches.add(b.i); else state.batches.delete(b.i); refresh(); });
          const what = [b.mode === 'random' ? 'Random choices' : 'Bot ' + b.mode, b.party ? b.party.split('+').join(', ') : 'any party']
            .concat(b.enemy !== 100 ? ['enemies ' + b.enemy + '%'] : [], b.until ? ['to Act ' + b.until] : [], b.startWith ? ['start with ' + b.startWith] : []);
          list.append(h('label', { class: 'opt' }, box,
            h('span', null, h('span', { text: what.join(' · ') }), h('br'), h('span', { class: 'sub', text: b.made.replace('T', ' ').replace('Z', ' UTC') })),
            h('span', { class: 'opt-sub', text: count(b.kept) + ' runs' + (b.repeats ? `, ${b.repeats} repeats left out` : '') })));
        }
      });
    };
    fill();
    return h('div', { class: 'panel' }, list,
      h('div', { class: 'panel-foot' },
        h('button', { type: 'button', text: 'All', onclick: () => { for (const b of shown()) state.batches.add(b.i); fill(); refresh(); } }),
        h('button', { type: 'button', text: 'Newest data', onclick: () => {
          for (const b of shown()) state.batches.delete(b.i);
          for (const b of shown()) if ((b.version || '') === versions[0]) state.batches.add(b.i);
          fill(); refresh();
        } })));
  }

  /** The Batches menu for Players: one line per playtest label, newest first. */
  function playtestPanel() {
    const list = h('div', { class: 'panel-list' });
    const day = t => (t ? new Date(t) : null);
    const when = b => {
      const a = day(b.first), z = day(b.made);
      if (!a || isNaN(a)) return '';
      const f = d => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      return f(a) === f(z) ? f(a) : `${f(a)} to ${f(z)}`;
    };
    const fill = () => {
      list.replaceChildren();
      const group = shown().sort((x, y) => (x.made < y.made ? 1 : -1));
      if (!group.length) list.append(h('div', { class: 'panel-group' }, h('span', { text: 'No playtests yet' })));
      for (const b of group) {
        const box = h('input', { type: 'checkbox' });
        box.checked = state.batches.has(b.i);
        box.addEventListener('change', () => { if (box.checked) state.batches.add(b.i); else state.batches.delete(b.i); refresh(); });
        const who = b.players ? `${count(b.players)} player${b.players === 1 ? '' : 's'}` : '';
        list.append(h('label', { class: 'opt' }, box,
          h('span', null, h('span', { text: b.name }), h('br'), h('span', { class: 'sub', text: [when(b), who].filter(Boolean).join(' · ') })),
          h('span', { class: 'opt-sub', text: count(b.kept) + ' runs' + (b.quit ? `, ${b.quit} quit` : '') })));
      }
    };
    fill();
    return h('div', { class: 'panel' }, list,
      h('div', { class: 'panel-foot' },
        h('button', { type: 'button', text: 'All', onclick: () => { for (const b of shown()) state.batches.add(b.i); fill(); refresh(); } })));
  }

  /** Re-render behind an open panel without closing it. */
  function refresh() {
    const keep = openPanel;
    renderContent();
    if (keep) {
      // The filter row is rebuilt; re-open the same panel on its new button.
      const label = keep.btn.querySelector('.sub').textContent;
      renderFilters();
      const btn = [...filtersEl.querySelectorAll('.f-btn')].find(b => b.querySelector('.sub').textContent === label);
      openPanel = null;
      if (btn) {
        btn.parentElement.append(keep.panel);
        btn.setAttribute('aria-expanded', 'true');
        openPanel = { wrap: btn.parentElement, panel: keep.panel, btn };
      }
    } else renderFilters();
  }

  // ================================================================ pages

  function render() {
    closePanel();
    renderFilters();
    renderContent();
  }

  function renderContent() {
    hideTip();
    const R = filtered();
    const A = analyse(R);
    main.replaceChildren();
    if (!A.n) {
      main.append(state.choices === 'players' && !playerRuns
        ? h('div', { class: 'empty' }, h('b', { text: 'No player runs yet.' }), h('br'),
            'Builds send each run to the team\'s run data sheet. They show here after Sync in Unity\'s Run Simulator window, which publishes the site again when it brings new runs.')
        : h('div', { class: 'empty' }, h('b', { text: 'No runs match.' }), h('br'), state.choices === 'players' ? 'Loosen the filters above.' : 'Loosen the filters above, or simulate more runs.'));
      return;
    }
    const perArtifact = artifactStats(A);
    if (state.detail !== null) { renderArtifact(A, perArtifact); return; }

    main.append(tiles([
      ['Runs', count(A.n), (k => state.choices === 'players'
        ? `from ${k} playtest${k === 1 ? '' : 's'}` + quitNote(A)
        : `from ${k} batch${k === 1 ? '' : 'es'}`)(new Set(R.map(r => r.b)).size)],
      ['Won', pct(A.wins / A.n), `${count(A.wins)} runs cleared the run`],
      ['Avg floor reached', floorName(A.mean), `${A.mean.toFixed(1)} floors in`],
      ['Artifacts worn', (R.reduce((t, r) => t + r.arts.length, 0) / A.n).toFixed(1), 'per run, on average'],
    ]));

    main.append(floorCard(A));

    const tabs = [['artifacts', 'Artifacts'], ['pantheons', 'Pantheons'], ['gods', 'Gods']];
    main.append(h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, label]) =>
      h('button', { role: 'tab', type: 'button', 'aria-selected': String(state.tab === k), text: label, onclick: () => { state.tab = k; renderContent(); } }))));

    const body = h('section', { class: 'card' });
    main.append(body);
    if (state.tab === 'artifacts') artifactsTab(body, A, perArtifact);
    else if (state.tab === 'pantheons') pantheonsTab(body, A);
    else godsTab(body, A, perArtifact);
  }

  /** "; 3 quit mid-run" when they're counted, "; 3 quit runs left out" when they're not. */
  function quitNote(A) {
    if (state.quit === 'in') return A.quits ? `; ${count(A.quits)} quit mid-run` : '';
    const q = filtered(true).reduce((n, r) => n + (r.quit ? 1 : 0), 0);
    return q ? `; ${count(q)} quit run${q === 1 ? '' : 's'} left out` : '';
  }

  function tiles(list) {
    return h('div', { class: 'tiles' }, list.map(([label, value, note]) =>
      h('div', { class: 'tile' }, h('div', { class: 'tile-label', text: label }), h('div', { class: 'tile-value', text: value }), note ? h('div', { class: 'tile-note', text: note }) : null)));
  }

  function artifactsTab(body, A, perArtifact) {
    const search = h('input', { type: 'search', placeholder: 'Find an artifact, pantheon or effect', value: state.search });
    const haystack = art => {
      const l = effectAt(art, 1);
      return [art.name, art.id, art.pantheons.join(' '), l ? l.stats.join(' ') + ' ' + l.text + ' ' + l.bonus.flat().join(' ') : ''].join(' ').toLowerCase();
    };
    const tableBox = h('div');
    const draw = () => {
      const q = state.search.trim().toLowerCase();
      const rows = perArtifact.filter(r => !q || haystack(r.art).includes(q));
      tableBox.replaceChildren(table('artifacts', [
        { key: 'name', label: 'Artifact', asc: true, value: r => r.art.name, cell: r => artCell(r.art) },
        runsCol('Runs', 'Runs in which a god wore it in a fight.'),
        { key: 'share', label: 'Held in', title: 'The share of all runs (in the filter) that wore it.', num: true, value: r => r.n, cell: r => pct1(r.n / A.n) },
        avgCol,
        gainCol(rows, 'Floors further than every run that was alive on the floor it was first worn on. Hover for the 95% range.'),
        wonCol,
        { key: 'best', label: 'Best on', title: `The gods it gains the most on, each against the other runs with that god (${state.minRuns}+ runs each).`, cell: r => bestOn(r) },
      ], rows, { sort: { key: 'gain', dir: -1 }, onClick: r => openArtifact(r.art) }));
    };
    search.addEventListener('input', () => { state.search = search.value; draw(); });
    body.append(h('div', { class: 'tab-tools' }, search,
      h('span', { class: 'note', text: `Hover a name for what it does; click a row for its gods, pairs and when to take it. Faint rows have fewer than ${state.minRuns} runs.` })), tableBox);
    draw();
  }

  function bestOn(r) {
    const best = r.gods.filter(g => g.n >= state.minRuns).sort((x, y) => y.gain - x.gain).slice(0, 3);
    if (!best.length) return h('span', { class: 'sub', text: '–' });
    return h('span', { class: 'chips' }, best.map(g => h('span', { class: 'chip' }, g.god.name, ' ', h('b', { text: signed(g.gain) }))));
  }

  function pantheonsTab(body, A) {
    // A k+ pair of columns shows only when some run got there (a party may never hold two gods of one pantheon).
    const kCols = (rows, label, gainTitle) => [0, 1, 2].filter(k => k === 0 || rows.some(r => r.k[k].n > 0)).flatMap(k => {
      const scale = Math.max(1, ...rows.map(r => r.k[k]).filter(x => x.n >= state.minRuns).map(x => Math.abs(x.gain)));
      return [
        { key: 'n' + k, label: `${k + 1}+ runs`, title: `Runs with ${k + 1} or more ${label}.`, num: true, value: r => r.k[k].n, cell: r => count(r.k[k].n) },
        { key: 'g' + k, label: `${k + 1}+ gain`, title: gainTitle(k), num: true, value: r => (r.k[k].n >= state.minRuns ? r.k[k].gain : NaN), cell: r => (r.k[k].n ? gainCell(r.k[k], scale) : h('span', { class: 'sub', text: '–' })) },
      ];
    });
    const asRow = r => Object.assign({}, r, { n: r.k[0].n });
    const held = pantheonArtifactStats(A).map(asRow);
    const party = pantheonPartyStats(A).map(asRow);
    body.append(
      h('div', { class: 'card-head' }, h('h2', { text: 'Artifacts of a pantheon' }), h('span', { class: 'card-sub', text: 'runs that wore 1, 2 or 3+ of its artifacts' })),
      table('pantheon-art', [{ key: 'p', label: 'Pantheon', asc: true, value: r => r.pantheon, cell: r => h('span', { class: 'name', text: r.pantheon }) }]
        .concat(kCols(held, 'of its artifacts worn', k => `Floors further than every run alive when the ${['first', 'second', 'third'][k]} one was first worn.`)), held, { sort: { key: 'g1', dir: -1 } }),
      h('div', { class: 'card-head', style: 'margin-top:20px' }, h('h2', { text: 'Gods of a pantheon in the party' }), h('span', { class: 'card-sub', text: 'runs whose party had 1, 2 or 3 of its gods' })),
      table('pantheon-party', [{ key: 'p', label: 'Pantheon', asc: true, value: r => r.pantheon, cell: r => h('span', { class: 'name', text: r.pantheon }) }]
        .concat(kCols(party, 'of its gods in the party', () => 'Floors further than all runs: the party is there from the start.')), party, { sort: { key: 'g0', dir: -1 } }));
  }

  function godsTab(body, A, perArtifact) {
    const rows = godStats(A, perArtifact);
    body.append(table('gods', [
      { key: 'name', label: 'God', asc: true, value: r => r.god.name, cell: r => h('span', null, h('span', { class: 'name', text: r.god.name }), tags(r.god.pantheon ? [r.god.pantheon] : [])) },
      runsCol('Runs', 'Runs with this god in the party.'),
      avgCol,
      gainCol(rows, 'Floors further than all runs: the party is there from the start.'),
      wonCol,
      { key: 'best', label: 'Best artifacts on it', title: `The artifacts that gain the most when this god wears them, against the other runs with this god (${state.minRuns}+ runs each).`, cell: r =>
        r.best.length ? h('span', { class: 'chips' }, r.best.map(b => h('span', { class: 'chip click', onclick: () => openArtifact(b.art) }, artName(b.art, { plain: true, clickable: true }), ' ', h('b', { text: signed(b.on.gain) })))) : h('span', { class: 'sub', text: '–' }) },
    ], rows, { sort: { key: 'gain', dir: -1 } }));
  }

  // ---------------------------------------------------------------- one artifact

  /** `keepTab`: stay on the same sub-tab, for a jump from one artifact's pairs to another's. */
  function openArtifact(art, keepTab) {
    state.detail = art.i;
    if (!keepTab) state.detailTab = 'gods';
    window.scrollTo(0, 0);
    renderContent();
  }

  function renderArtifact(A, perArtifact) {
    const art = arts[state.detail];
    const me = perArtifact.find(r => r.art.i === art.i);
    main.append(h('button', { class: 'back', type: 'button', text: '← All artifacts', onclick: () => { state.detail = null; renderContent(); } }));
    main.append(h('div', { class: 'detail-head' }, h('h2', { text: art.name }), h('span', { class: 'sub', text: art.id }), tags(art.pantheons), art.rarity ? h('span', { class: 'sub', text: art.rarity }) : null));
    main.append(effectPanel(art));
    if (!me) { main.append(h('div', { class: 'empty', text: 'No run in these filters wore it.' })); return; }

    const mine = A.R.map(r => ({ r, x: r.arts.find(x => x.a === art.i) })).filter(p => p.x);
    main.append(tiles([
      ['Runs', count(me.n), pct1(me.n / A.n) + ' of runs wore it'],
      ['Avg floor reached', floorName(me.avg), me.avg.toFixed(1) + ' floors in'],
      ['Gain', signed(me.gain) + ' floors', Number.isFinite(me.ci) ? `95% range ${signed(me.gain - me.ci)} to ${signed(me.gain + me.ci)}` : 'too few runs for a range'],
      ['Won', pct(me.won), 'usually first worn on ' + floorName(me.firstAvg)],
    ]));

    main.append(artifactFloorCard(A, art, mine));

    const tabs = [['gods', 'On each god'], ['pairs', 'Paired with'], ['when', 'When first worn'], ['level', 'By level']];
    main.append(h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, label]) =>
      h('button', { role: 'tab', type: 'button', 'aria-selected': String(state.detailTab === k), text: label, onclick: () => { state.detailTab = k; renderContent(); } }))));
    const body = h('section', { class: 'card' });
    main.append(body);

    const vsMe = { key: 'vs', label: 'vs all its runs', title: `This row's gain minus the artifact's gain over all its runs (${signed(me.gain)}).`, num: true, value: r => r.gain - me.gain, cell: r => signed(r.gain - me.gain) };

    if (state.detailTab === 'gods') {
      const rows = me.gods;
      body.append(h('p', { class: 'sub', text: 'Each run counts on the god that wore it in the most fights. Gain here is against the runs with that god in the party, alive on the same floor: the artifact on that god, not the god\'s own strength (see the Gods tab).' }),
        table('art-gods', [
          { key: 'name', label: 'God', asc: true, value: r => r.god.name, cell: r => h('span', null, h('span', { class: 'name', text: r.god.name }), tags(r.god.pantheon ? [r.god.pantheon] : [])) },
          runsCol('Runs', 'Runs in which this god wore it most.'), avgCol,
          gainCol(rows, 'Floors further than the runs with this god in the party that were alive on the floor it was first worn on.'), vsMe, wonCol,
        ], rows, { sort: { key: 'gain', dir: -1 } }));
    } else if (state.detailTab === 'pairs') {
      const per = new Map();
      for (const { r, x } of mine) for (const y of r.arts) {
        if (y.a === art.i) continue;
        let t = per.get(y.a);
        if (!t) per.set(y.a, t = acc());
        add(t, r, Math.max(x.d, y.d), A.expect);   // from when both were worn
      }
      const rows = [...per].map(([a, t]) => Object.assign({ art: arts[a] }, done(t)));
      body.append(h('p', { class: 'sub', text: 'Runs that wore both, from the floor the second of the two was first worn on.' }),
        table('art-pairs', [
          { key: 'name', label: 'With', asc: true, value: r => r.art.name, cell: r => artCell(r.art) },
          runsCol('Runs', 'Runs that wore both.'), avgCol,
          gainCol(rows, 'Floors further than every run alive when the later of the two was first worn.'), vsMe, wonCol,
        ], rows, { sort: { key: 'gain', dir: -1 }, onClick: r => openArtifact(r.art, true) }));
    } else if (state.detailTab === 'when') {
      // By act: each run still measured from its own floor.
      const per = new Map();
      for (const { r, x } of mine) {
        const act = actOf(floors[x.d - 1]);
        let t = per.get(act);
        if (!t) per.set(act, t = Object.assign(acc(), { d: x.d }));
        t.d = Math.min(t.d, x.d);
        add(t, r, x.d, A.expect);
      }
      const rows = [...per].map(([act, t]) => Object.assign({ act, d: t.d }, done(t)));
      body.append(h('p', { class: 'sub', text: 'Grouped by the act it was first worn in: does it pay to take it early, or late? Each run is measured from its own floor.' }),
        table('art-when', [
          { key: 'd', label: 'First worn in', asc: true, value: r => r.d, cell: r => h('span', { class: 'name', text: /^\d+$/.test(r.act) ? 'Act ' + r.act : r.act }) },
          runsCol('Runs', 'Runs that first wore it in this act.'), avgCol,
          gainCol(rows, 'Floors further than every run alive on the floor it was first worn on.'), vsMe, wonCol,
        ], rows, { sort: { key: 'd', dir: 1 }, ordered: true }));
    } else {
      const per = new Map();
      for (const { r, x } of mine) {
        let t = per.get(x.l);
        if (!t) per.set(x.l, t = acc());
        add(t, r, x.d, A.expect);
      }
      const rows = [...per].map(([l, t]) => Object.assign({ l }, done(t)));
      body.append(h('p', { class: 'sub', text: 'By the highest level it reached in the run.' }),
        table('art-level', [
          { key: 'l', label: 'Level', asc: true, value: r => r.l, cell: r => h('span', { class: 'name', text: 'Lv ' + r.l }) },
          runsCol('Runs', 'Runs in which it reached this level, and no higher.'), avgCol,
          gainCol(rows, 'Floors further than every run alive on the floor it was first worn on.'), vsMe, wonCol,
        ], rows, { sort: { key: 'l', dir: 1 }, ordered: true }));
    }
  }

  // ================================================================ start

  const built = new Date(D.built);
  const botBatches = batches.filter(b => !isPlayer(b)).length, playtests = batches.length - botBatches;
  document.getElementById('built').textContent = [
    `${count(runs.length - playerRuns)} bot runs in ${botBatches} batch${botBatches === 1 ? '' : 'es'}`,
    playtests ? `${count(playerRuns)} player runs in ${playtests} playtest${playtests === 1 ? '' : 's'}` : '',
    'gathered ' + (isNaN(built) ? D.built : built.toLocaleString()),
  ].filter(Boolean).join(' · ');
  render();
})();
