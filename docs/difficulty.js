// Draws docs/difficulty.html from docs/tiers.js: the staircase of tiers per
// level, then one card per tier with its examples (checked by the solver).
// The head script sets the language for the selected theme.
import { LEVELS, TIERS, EXAMPLES, analyse } from './tiers.js?v=15';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PAD = 0.62; // room around the dots of a mini board
const SCALE = 54; // pixels per cell
const LANG = document.documentElement.lang;

// Page text that is not in docs/tiers.js. Functions build text with numbers.
const STRINGS = {
  en: {
    docTitle: 'Slitherlink · Difficulty tiers',
    brand: 'Slitherlink',
    back: 'Back to the game',
    title: 'Difficulty tiers',
    lead: 'Each difficulty may use a set of techniques, grouped in <strong>tiers</strong>: the tiers it adds, plus all the tiers of the easier difficulties. A puzzle’s difficulty is the easiest level whose tiers solve it from start to finish, and the generator keeps a puzzle only if the level below gets stuck.',
    schemaTitle: 'What each difficulty may use',
    stairsAria: 'Tiers used by each difficulty',
    stairsNote: 'Read a column top to bottom. A bar starts at the difficulty that introduces the tier and continues through every harder one; its shade is the introducing level. Select a row to see the tier with examples.',
    legendTitle: 'How to read the examples',
    legendNote: 'Each example is checked against the real solver when this page loads: the coloured marks are found at the tier’s level, but not by the easier levels, nor with that tier switched off.',
    tierHead: 'Tier',
    usesHead: 'Uses',
    tiersPrefix: 'tiers ',
    usesIt: 'uses it',
    notUsed: 'no',
    level: (n) => `Level ${n}`,
    tier: (n) => `Tier ${n}`,
    range: (a, b) => (a === b ? `tier ${a}` : `tiers ${a}–${b}`),
    adds: (added, earlier) => `Adds ${added}.${earlier ? ` Also uses ${earlier}.` : ''}`,
    in: 'in',
    out: 'out',
    play: 'Play this puzzle',
    outOfDate: 'Out of date with the solver: ',
    legend: ['Dots and a number', 'Known line', 'Known ×', 'New line', 'New ×', 'Inside cell', 'Outside cell',
      'New colour', 'Area (a note, not a mark)', 'Beyond the border'],
    chain: ['Suppose this edge is a line', 'at this dot, that edge is crossed', 'so this cell is outside, like its neighbour',
      'so its side next to an inside cell is a line', 'so this 2 cannot take its other side', '…', 'so the first edge is not a line'],
    chainNote: 'Schematic. The assumption contradicts itself, so the edge is crossed. Each step is one statement about one edge or one cell, and each link comes from one number, one dot, one edge with its two cells, or the loop; the chain can be as long as needed and mixes lines and colours. The solver follows all such chains over the whole board at once (2-SAT).',
    trial: ['Tiers 1–9 are stuck', 'guess: this edge is a line', 'apply tiers 1–9', 'contradiction', 'so the edge is crossed: carry on'],
    trialNote: 'Schematic. A guess that leads nowhere is followed by more guesses inside it, backing up when needed (backtracking). Puzzles of this level need at least one guess; the generator also checks that the solution stays unique.',
  },
  ja: {
    docTitle: 'スリザーリンク · 難易度とテクニック',
    brand: 'スリザーリンク',
    back: 'ゲームに戻る',
    title: '難易度とテクニック',
    lead: '各難易度で使える解き方は<strong>テクニック</strong>ごとにまとまっています。その難易度で加わるテクニックと、それより易しい難易度のテクニックすべてです。パズルの難易度は、最初から最後まで解き切れるいちばん易しいレベルで決まり、生成プログラムはひとつ下のレベルでは行き詰まるパズルだけを残します。',
    schemaTitle: '各難易度で使えるテクニック',
    stairsAria: '各難易度で使うテクニック',
    stairsNote: '列を上から下へ読みます。バーはそのテクニックが加わる難易度から始まり、それより難しい難易度すべてに続きます。色の濃さは加わるレベルを表します。行を選ぶと、例つきの説明に移ります。',
    legendTitle: '例の見方',
    legendNote: '例はすべて、このページを開くたびに実際のソルバーで確かめています。色のついた印はそのテクニックのレベルで見つかり、易しいレベルでも、そのテクニックを外した場合でも見つかりません。',
    tierHead: 'テクニック',
    usesHead: '使用',
    tiersPrefix: 'テクニック',
    usesIt: '使う',
    notUsed: '使わない',
    level: (n) => `レベル${n}`,
    tier: (n) => `テクニック${n}`,
    range: (a, b) => (a === b ? `テクニック${a}` : `テクニック${a}〜${b}`),
    adds: (added, earlier) => `${added}が加わります。${earlier ? `${earlier}も使います。` : ''}`,
    in: '内',
    out: '外',
    play: 'このパズルで遊ぶ',
    outOfDate: 'ソルバーと一致しません：',
    legend: ['点と数字', 'わかっている線', 'わかっている×', '新しい線', '新しい×', '内側のマス', '外側のマス',
      '新しい色', '範囲（説明用で、印ではありません）', '盤の外'],
    chain: ['この辺が線だと仮定する', 'この点で、あの辺は×', 'だからこのマスは隣と同じく外側', 'だから内側のマスとの間の辺は線',
      'だからこの2はもう一辺をとれない', '…', 'だから最初の辺は線ではない'],
    chainNote: '模式図です。仮定が自分自身と矛盾するので、その辺は×です。各段はひとつの辺かひとつのマスについての主張で、各つながりはひとつの数字、ひとつの点、ひとつの辺とその両側のマス、または輪から得られます。鎖はいくらでも長くでき、線と色が混ざります。ソルバーは盤全体のこうした鎖をまとめてたどります（2-SAT）。',
    trial: ['テクニック1〜9で行き詰まる', '仮定：この辺は線', 'テクニック1〜9を使う', '矛盾', 'だからその辺は×：続ける'],
    trialNote: '模式図です。行き詰まった仮定の中でさらに仮定を重ね、必要に応じて戻ります（バックトラック）。このレベルのパズルには少なくとも一度の仮定が必要です。生成プログラムは解がひとつに決まることも確かめます。',
  },
  it: {
    docTitle: 'Slitherlink · Tecniche per difficoltà',
    brand: 'Slitherlink',
    back: 'Torna al gioco',
    title: 'Tecniche per difficoltà',
    lead: 'Ogni livello aggiunge alcune <strong>tecniche</strong> a quelle dei livelli più facili. La difficoltà di un rompicapo è il livello più facile che permette di risolverlo fino in fondo. Il generatore conserva solo i rompicapi su cui il livello precedente si blocca.',
    schemaTitle: 'Tecniche disponibili per difficoltà',
    stairsAria: 'Tecniche usate a ogni livello di difficoltà',
    stairsNote: 'Leggi ogni colonna dall’alto verso il basso. Ogni barra parte dal livello che introduce la tecnica, indicato dal colore, e prosegue fino al livello più difficile. Seleziona una riga per vedere la tecnica con i suoi esempi.',
    legendTitle: 'Come leggere gli esempi',
    legendNote: 'All’apertura della pagina il risolutore verifica ogni esempio. I segni colorati si trovano al livello della tecnica. Ai livelli più facili o disattivando quella tecnica, la deduzione si blocca.',
    tierHead: 'Tecnica',
    usesHead: 'Usa',
    tiersPrefix: 'tecniche ',
    usesIt: 'la usa',
    notUsed: 'no',
    level: (n) => `Livello ${n}`,
    tier: (n) => `Tecnica ${n}`,
    range: (a, b) => (a === b ? `la tecnica ${a}` : `le tecniche ${a}–${b}`),
    adds: (added, earlier) => `Aggiunge ${added}.${earlier ? ` Usa anche ${earlier}.` : ''}`,
    in: 'int.',
    out: 'est.',
    play: 'Gioca a questo rompicapo',
    outOfDate: 'Esempio non allineato al risolutore: ',
    legend: ['Punti e un numero', 'Linea già nota', '× già nota', 'Nuova linea', 'Nuova ×', 'Casella interna', 'Casella esterna',
      'Nuovo colore', 'Zona indicata nell’esempio', 'Fuori dal bordo'],
    chain: ['Supponiamo che questo lato sia una linea', 'qui l’altro lato va segnato con una ×', 'questa casella è quindi esterna come la vicina',
      'il lato accanto a una casella interna è una linea', 'questo 2 non può usare un altro lato', '…', 'il primo lato va quindi segnato con una ×'],
    chainNote: 'Schema. L’ipotesi porta a una contraddizione, quindi il lato va segnato con una ×. Ogni passaggio riguarda un lato o una casella e deriva da un numero, da un punto, da un lato con le due caselle adiacenti o dall’anello. La catena può proseguire per quanti passaggi servono, alternando linee e colori. Il risolutore esamina insieme tutte le catene sulla griglia con 2-SAT.',
    trial: ['Le tecniche 1–9 si fermano', 'ipotesi: questo lato è una linea', 'applica le tecniche 1–9', 'contraddizione', 'segna il lato con una × e continua'],
    trialNote: 'Schema. Se un’ipotesi non basta per proseguire, se ne aggiungono altre e si torna indietro quando serve (backtracking). I rompicapi di questo livello richiedono almeno un’ipotesi. Il generatore verifica anche che la soluzione sia unica.',
  },
  nl: {
    docTitle: 'Slitherlink · Technieken per moeilijkheidsgraad',
    brand: 'Slitherlink',
    back: 'Terug naar het spel',
    title: 'Technieken per moeilijkheidsgraad',
    lead: 'Elk niveau voegt <strong>technieken</strong> toe aan die van de makkelijkere niveaus. De moeilijkheidsgraad van een puzzel is het makkelijkste niveau waarmee je hem helemaal kunt oplossen. De generator bewaart alleen puzzels waarop het vorige niveau vastloopt.',
    schemaTitle: 'Beschikbare technieken per niveau',
    stairsAria: 'Technieken die elk moeilijkheidsniveau gebruikt',
    stairsNote: 'Lees elke kolom van boven naar beneden. Elke balk begint bij het niveau dat de techniek introduceert, herkenbaar aan de kleur, en loopt door tot het moeilijkste niveau. Kies een rij om de techniek en de voorbeelden te zien.',
    legendTitle: 'De voorbeelden lezen',
    legendNote: 'Bij het openen van deze pagina controleert de oplosser elk voorbeeld. De gekleurde markeringen volgen uit de techniek op het bijbehorende niveau. Op een makkelijker niveau of zonder die techniek loopt de oplosser vast.',
    tierHead: 'Techniek',
    usesHead: 'Gebruikt',
    tiersPrefix: 'technieken ',
    usesIt: 'gebruikt',
    notUsed: 'nee',
    level: (n) => `Niveau ${n}`,
    tier: (n) => `Techniek ${n}`,
    range: (a, b) => (a === b ? `techniek ${a}` : `technieken ${a}–${b}`),
    adds: (added, earlier) => `Voegt ${added} toe.${earlier ? ` Gebruikt ook ${earlier}.` : ''}`,
    in: 'bin.',
    out: 'bui.',
    play: 'Speel deze puzzel',
    outOfDate: 'Het voorbeeld komt niet overeen met de oplosser: ',
    legend: ['Stippen en een getal', 'Bekende lijn', 'Bekend kruisje', 'Nieuwe lijn', 'Nieuw kruisje', 'Vak binnen de lus', 'Vak buiten de lus',
      'Nieuwe kleur', 'Gebied uit het voorbeeld', 'Buiten het bord'],
    chain: ['Stel dat deze zijde een lijn is', 'bij deze stip krijgt die zijde een kruisje', 'dit vak ligt dus net als het buurvak buiten de lus',
      'de zijde naast een vak binnen de lus is een lijn', 'deze 2 kan zijn overgebleven zijde dus niet gebruiken', '…', 'de eerste zijde krijgt dus een kruisje'],
    chainNote: 'Schema. De aanname leidt tot een tegenspraak, dus de zijde krijgt een kruisje. Elke stap gaat over één zijde of vak en volgt uit een getal, een stip, een zijde met de twee aangrenzende vakken of de lus. De keten kan zo lang zijn als nodig en lijnen en kleuren combineren. De oplosser controleert alle ketens op het bord tegelijk met 2-SAT.',
    trial: ['Technieken 1–9 lopen vast', 'stel dat deze zijde een lijn is', 'pas technieken 1–9 toe', 'tegenspraak', 'zet een kruisje bij de zijde en ga verder'],
    trialNote: 'Schema. Als een aanname niet genoeg is om verder te komen, probeer je binnen die aanname andere mogelijkheden. Ga zo nodig terug naar een vorige aanname (backtracking). Puzzels van dit niveau vereisen minstens één aanname. De generator controleert ook of er precies één oplossing is.',
  },
};
const T = STRINGS[LANG] || STRINGS.en;

// A text field of a level, tier or example, in the page's language.
const tx = (item, field) => item[LANG]?.[field] ?? item[field];

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

function s(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (parent) parent.appendChild(node);
  return node;
}

const lastTier = (level) => Math.max(...TIERS.filter((t) => t.level <= level).map((t) => t.n));
const firstTier = (level) => Math.min(...TIERS.filter((t) => t.level === level).map((t) => t.n));

// ---- static text ---------------------------------------------------------------

function translatePage() {
  document.title = T.docTitle;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = T[el.dataset.i18n]; });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = T[el.dataset.i18nHtml]; });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', T[el.dataset.i18nAria]); });
}

// ---- staircase -----------------------------------------------------------------

function renderStairs(root) {
  root.append(h('div', { class: 'stairs-row stairs-head', role: 'row' },
    h('span', { class: 'stairs-label', role: 'columnheader' }, T.tierHead),
    ...LEVELS.map((l) => h('span', { role: 'columnheader' }, tx(l, 'name')))));
  for (const tier of TIERS) {
    const row = h('a', { class: 'stairs-row', role: 'row', href: `#tier-${tier.n}`, title: tx(tier, 'rule') });
    if (tier.level > 1 && tier.n === firstTier(tier.level)) row.classList.add('group-start');
    row.append(h('span', { class: 'stairs-label', role: 'rowheader' }, h('b', {}, String(tier.n)), h('span', {}, tx(tier, 'name'))));
    for (const l of LEVELS) {
      const used = l.level >= tier.level;
      row.append(h('span', {
        class: 'stairs-cell',
        role: 'cell',
        style: `grid-column: ${l.level + 1}`,
        'aria-label': `${tx(l, 'name')}: ${used ? T.usesIt : T.notUsed}`,
      }));
    }
    row.append(h('span', {
      class: 'stairs-bar',
      'aria-hidden': 'true',
      style: `grid-column: ${tier.level + 1} / ${LEVELS.length + 2}; background: var(--l${tier.level})`,
    }));
    root.append(row);
  }
  root.append(h('div', { class: 'stairs-row stairs-foot', role: 'row' },
    h('span', { class: 'stairs-label', role: 'rowheader' }, T.usesHead),
    ...LEVELS.map((l) => h('span', { role: 'cell' }, h('span', { class: 'wide-only' }, T.tiersPrefix), `1–${lastTier(l.level)}`))));
}

// ---- mini boards ---------------------------------------------------------------

function edgeEnds(text) {
  const [kind, si, sj] = text.trim().split(/\s+/);
  const i = Number(si);
  const j = Number(sj);
  return kind === 'h' ? [j, i, j + 1, i] : [j, i, j, i + 1]; // x1 y1 x2 y2
}

function drawLine(svg, text, isNew) {
  const [x1, y1, x2, y2] = edgeEnds(text);
  s('line', { x1, y1, x2, y2, class: `line${isNew ? ' new' : ''}` }, svg);
}

function crossAt(svg, x, y, isNew) {
  const d = 0.1;
  s('path', { d: `M${x - d} ${y - d}L${x + d} ${y + d}M${x + d} ${y - d}L${x - d} ${y + d}`, class: `cross${isNew ? ' new' : ''}` }, svg);
}

function drawCross(svg, text, isNew) {
  const [x1, y1, x2, y2] = edgeEnds(text);
  crossAt(svg, (x1 + x2) / 2, (y1 + y2) / 2, isNew);
}

function drawCell(svg, text, shade, isNew, label = true) {
  const [r, c] = text.trim().split(/\s+/).map(Number);
  s('rect', {
    x: c + 0.17, y: r + 0.17, width: 0.66, height: 0.66, rx: 0.1,
    class: `cell ${shade}${isNew ? ' new' : ''}`,
  }, svg);
  if (label) s('text', { x: c + 0.5, y: r + 0.52, class: 'cell-label' }, svg).textContent = T[shade];
}

const usesColours = (ex) => Boolean(ex.colours) || ['inside', 'outside'].some((k) => (ex[k] || []).length || ((ex.expect || {})[k] || []).length);

function drawExample(ex, { board, clues, given }) {
  const [top, left, bottom, right] = ex.view;
  const width = right - left + 2 * PAD;
  const height = bottom - top + 2 * PAD;
  const svg = s('svg', {
    class: 'mini',
    viewBox: `${left - PAD} ${top - PAD} ${width} ${height}`,
    role: 'img',
    'aria-label': `${tx(ex, 'title')}. ${tx(ex, 'caption')}`,
  });

  // Beyond the board's border (outside, in the examples with colours).
  const gap = 0.24;
  const bandClass = `band${usesColours(ex) ? ' out' : ''}`;
  const x0 = left - PAD;
  const y0 = top - PAD;
  const atTop = top === 0;
  const atBottom = bottom === board.rows;
  const yFrom = atTop ? top - gap : y0;
  const yTo = atBottom ? bottom + gap : y0 + height;
  const sides = [
    [atTop, x0, y0, width, PAD - gap, [left - PAD, top - gap, right + PAD, top - gap]],
    [atBottom, x0, bottom + gap, width, PAD - gap, [left - PAD, bottom + gap, right + PAD, bottom + gap]],
    [left === 0, x0, yFrom, PAD - gap, yTo - yFrom, [left - gap, top - PAD, left - gap, bottom + PAD]],
    [right === board.cols, right + gap, yFrom, PAD - gap, yTo - yFrom, [right + gap, top - PAD, right + gap, bottom + PAD]],
  ];
  for (const [onBorder, x, y, w, hgt, [lx1, ly1, lx2, ly2]] of sides) {
    if (!onBorder) continue;
    s('rect', { x, y, width: w, height: hgt, class: bandClass }, svg);
    s('line', { x1: lx1, y1: ly1, x2: lx2, y2: ly2, class: 'edge-of-board' }, svg);
  }

  if (ex.area) {
    const cells = ex.area.map((t) => t.trim().split(/\s+/).map(Number));
    const r0 = Math.min(...cells.map(([r]) => r));
    const r1 = Math.max(...cells.map(([r]) => r)) + 1;
    const c0 = Math.min(...cells.map(([, c]) => c));
    const c1 = Math.max(...cells.map(([, c]) => c)) + 1;
    const o = 0.3;
    s('rect', { x: c0 - o, y: r0 - o, width: c1 - c0 + 2 * o, height: r1 - r0 + 2 * o, rx: 0.25, class: 'area' }, svg);
  }
  const expect = ex.expect || {};
  const numbered = (f) => {
    const [r, c] = f.trim().split(/\s+/).map(Number);
    return clues[r * board.cols + c] !== null;
  };
  for (const [key, shade] of [['inside', 'in'], ['outside', 'out']]) {
    for (const f of given[key]) drawCell(svg, f, shade, false, !numbered(f));
    for (const f of expect[key] || []) drawCell(svg, f, shade, true, !numbered(f));
  }
  for (let r = top; r < bottom; r++) {
    for (let c = left; c < right; c++) {
      const k = clues[r * board.cols + c];
      if (k !== null) s('text', { x: c + 0.5, y: r + 0.5, dy: '0.35em', class: 'clue' }, svg).textContent = String(k);
    }
  }
  for (const e of given.crosses) drawCross(svg, e, false);
  for (const e of expect.crosses || []) drawCross(svg, e, true);
  for (const e of given.lines) drawLine(svg, e, false);
  for (const e of expect.lines || []) drawLine(svg, e, true);
  for (let i = top; i <= bottom; i++) {
    for (let j = left; j <= right; j++) s('circle', { cx: j, cy: i, r: 0.055, class: 'dot' }, svg);
  }
  return svg;
}

function renderExample(ex) {
  const analysis = analyse(ex);
  const { problems } = analysis;
  const [, left, , right] = ex.view;
  const fig = h('figure', { class: 'example' });
  fig.style.width = `${Math.max(210, Math.round((right - left + 2 * PAD) * SCALE))}px`;
  const caption = h('figcaption', {}, tx(ex, 'caption'));
  if (ex.puzzle) {
    const [kind, rows, cols, level, seed] = ex.puzzle.split(' ');
    caption.append(' ', h('a', { href: `../#${kind}-${rows}x${cols}-${level}-${seed}` }, T.play));
  }
  fig.append(h('span', { class: 'label' }, tx(ex, 'title')), drawExample(ex, analysis), caption);
  if (problems.length) {
    fig.append(h('p', { class: 'problem' }, `${T.outOfDate}${problems.join('; ')}.`));
  }
  return fig;
}

// ---- legend --------------------------------------------------------------------

function swatch(draw) {
  const svg = s('svg', { class: 'mini', viewBox: '-0.15 -0.15 1.3 1.3' });
  draw(svg);
  return svg;
}

function renderLegend(root) {
  const draws = [
    (svg) => {
      s('circle', { cx: 0, cy: 0.5, r: 0.07, class: 'dot' }, svg);
      s('circle', { cx: 1, cy: 0.5, r: 0.07, class: 'dot' }, svg);
      s('text', { x: 0.5, y: 0.5, dy: '0.35em', class: 'clue' }, svg).textContent = '3';
    },
    (svg) => s('line', { x1: 0, y1: 0.5, x2: 1, y2: 0.5, class: 'line' }, svg),
    (svg) => crossAt(svg, 0.5, 0.5, false),
    (svg) => s('line', { x1: 0, y1: 0.5, x2: 1, y2: 0.5, class: 'line new' }, svg),
    (svg) => crossAt(svg, 0.5, 0.5, true),
    (svg) => drawCell(svg, '0 0', 'in', false),
    (svg) => drawCell(svg, '0 0', 'out', false),
    (svg) => drawCell(svg, '0 0', 'in', true),
    (svg) => s('rect', { x: 0.1, y: 0.1, width: 0.8, height: 0.8, rx: 0.2, class: 'area' }, svg),
    (svg) => {
      s('rect', { x: 0, y: 0, width: 0.6, height: 1, class: 'band' }, svg);
      s('line', { x1: 0.6, y1: -0.1, x2: 0.6, y2: 1.1, class: 'edge-of-board' }, svg);
      s('circle', { cx: 0.85, cy: 0.5, r: 0.07, class: 'dot' }, svg);
    },
  ];
  draws.forEach((draw, i) => root.append(h('span', {}, swatch(draw), T.legend[i])));
}

// ---- schematic tiers (7 and 10) ---------------------------------------------------

// Steps of a flow; the steps at the `key` positions are highlighted.
function flow(steps, key) {
  const box = h('div', { class: 'flow' });
  steps.forEach((text, i) => {
    if (i) box.append(h('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'));
    box.append(h('span', { class: `chip${key.includes(i) ? ' key' : ''}` }, text));
  });
  return box;
}

const SCHEMATIC = {
  7: () => [flow(T.chain, [0, T.chain.length - 1]), h('p', { class: 'note' }, T.chainNote)],
  10: () => [flow(T.trial, [1, T.trial.length - 1]), h('p', { class: 'note' }, T.trialNote)],
};

// ---- levels and tiers ----------------------------------------------------------

function renderLevels(root) {
  for (const l of LEVELS) {
    const tiers = TIERS.filter((t) => t.level === l.level);
    const first = tiers[0].n;
    const last = tiers[tiers.length - 1].n;
    const section = h('section', { class: 'level', id: `level-${l.level}` });
    section.append(
      h('h2', {},
        h('span', { class: 'swatch', style: `background: var(--l${l.level})` }),
        T.level(l.level),
        h('span', { class: 'name' }, tx(l, 'name').toUpperCase())),
      h('p', { class: 'level-sum' }, T.adds(T.range(first, last), first > 1 ? T.range(1, first - 1) : '')),
    );
    for (const tier of tiers) {
      const card = h('article', { class: 'card tier', id: `tier-${tier.n}`, style: `--tier-colour: var(--l${tier.level})` });
      card.append(
        h('header', {},
          h('span', { class: 'num' }, T.tier(tier.n)),
          h('h3', {}, tx(tier, 'name')),
          h('code', {}, `solver.py · ${tier.code}`)),
        h('p', { class: 'rule' }, tx(tier, 'rule')),
      );
      const examples = EXAMPLES.filter((ex) => ex.tier === tier.n);
      if (examples.length) card.append(h('div', { class: 'examples' }, ...examples.map(renderExample)));
      if (SCHEMATIC[tier.n]) card.append(...SCHEMATIC[tier.n]());
      section.append(card);
    }
    root.append(section);
  }
}

translatePage();
renderStairs(document.getElementById('stairs'));
renderLegend(document.getElementById('legend'));
renderLevels(document.getElementById('levels'));
document.documentElement.classList.remove('i18n-pending');
