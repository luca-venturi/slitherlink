// Difficulty tiers: what the solver may use at each level, with small examples.
// The examples are not drawn by hand: analyse() runs the real engine
// (js/engine/solver.js) on each one, at the tier's level and at the level below,
// and reports whether the marks the caption talks about really appear only from
// that level on. docs/difficulty.html shows the result; tools/check-tiers.mjs
// runs the same check from Node.

import { square, OUTSIDE } from '../js/engine/grids.js?v=15';
import { Solver, LINE, CROSS, IN, OUT, UNKNOWN, EASY } from '../js/engine/solver.js?v=15';
import { generate } from '../js/engine/generator.js?v=15';

export const LEVELS = [
  { level: 1, name: 'Very easy', ja: { name: '入門' }, it: { name: 'Facilissimo' }, nl: { name: 'Zeer makkelijk' } },
  { level: 2, name: 'Easy', ja: { name: '初級' }, it: { name: 'Facile' }, nl: { name: 'Makkelijk' } },
  { level: 3, name: 'Medium', ja: { name: '中級' }, it: { name: 'Medio' }, nl: { name: 'Gemiddeld' } },
  { level: 4, name: 'Hard', ja: { name: '上級' }, it: { name: 'Difficile' }, nl: { name: 'Moeilijk' } },
  { level: 5, name: 'Very hard', ja: { name: '超上級' }, it: { name: 'Molto difficile' }, nl: { name: 'Zeer moeilijk' } },
];

// One entry per tier, in order. `code` names the solver method(s) behind it.
export const TIERS = [
  {
    n: 1, level: 1, name: 'Counting at a number', code: '_count_face',
    rule: 'A number that already has all its lines crosses its other sides. A number with exactly as many open sides as it still needs gets lines on all of them.',
    ja: { name: '数字で数える', rule: '必要な数の線がすでにある数字は、残りの辺が×になります。まだ必要な本数とちょうど同じだけ辺が空いている数字は、その辺がすべて線になります。' },
    it: { name: 'Contare le linee intorno a un numero', rule: 'Se un numero ha già tutte le linee richieste, segna con una × gli altri lati. Se i lati ancora liberi sono esattamente quanti ne servono, tracciali tutti.' },
    nl: { name: 'Lijnen tellen rond een getal', rule: 'Heeft een getal al genoeg lijnen, zet dan kruisjes bij de overige zijden. Zijn er precies zoveel vrije zijden als je nog lijnen nodig hebt, teken die lijnen dan allemaal.' },
  },
  {
    n: 2, level: 1, name: 'Counting at a dot', code: '_count_dot',
    rule: 'The loop passes through a dot at most once, so a dot has 0 or 2 lines. Two lines: its other edges are crossed. One line and one open edge: the line goes on. No line and one open edge: that edge would be a dead end, so it is crossed.',
    ja: { name: '点で数える', rule: '輪はひとつの点を多くとも一度しか通らないので、点の線は0本か2本です。線が2本なら残りの辺は×。線が1本で空いた辺が1本なら、線はそこへ続きます。線がなく空いた辺が1本なら、そこは行き止まりになるので×です。' },
    it: { name: 'Contare le linee in un punto', rule: 'L’anello passa per un punto al massimo una volta, quindi in ogni punto arrivano 0 o 2 linee. Con due linee, gli altri lati vanno segnati con una ×. Con una linea e un lato libero, la linea prosegue su quel lato. Con zero linee e un solo lato libero, quel lato è un vicolo cieco e va segnato con una ×.' },
    nl: { name: 'Lijnen tellen bij een stip', rule: 'De lus gaat hoogstens één keer door een stip. Bij elke stip komen dus 0 of 2 lijnen samen. Bij twee lijnen krijgen de overige zijden kruisjes. Bij één lijn en één vrije zijde loopt de lijn daar verder. Bij nul lijnen en één vrije zijde krijgt die zijde een kruisje, want daar zou de lijn doodlopen.' },
  },
  {
    n: 3, level: 2, name: 'Corner patterns', code: '_complete',
    rule: 'Still one number or one dot at a time, but they now share what each corner can be: both sides lines, neither, exactly one, or at least one. This finds the classic patterns: 3 or 1 or 2 in a corner, diagonal 3s, a line entering a 3, chains of 2s.',
    ja: { name: '角のパターン', rule: '数字ひとつ、点ひとつずつ見るのは同じですが、角ごとに分かったこと（両辺とも線、どちらも線でない、ちょうど1本、少なくとも1本）を数字と点の間で受け渡します。これで定番のパターンが見つかります：角の3・1・2、斜めの3、3に入る線、2の連なり。' },
    it: { name: 'Schemi agli angoli', rule: 'Si esamina sempre un numero o un punto alla volta, ma ora si scambiano informazioni sui due lati di ogni angolo. Le linee possono essere due, nessuna, esattamente una o almeno una. Così si riconoscono gli schemi classici, come un 3, un 1 o un 2 in un angolo, due 3 in diagonale, una linea che entra in un 3 e le catene di 2.' },
    nl: { name: 'Hoekpatronen', rule: 'Je bekijkt nog steeds één getal of stip tegelijk. Nu gebruik je wat beide zeggen over de twee zijden van elke hoek. Er kunnen twee lijnen liggen, geen, precies één of minstens één. Zo vind je bekende patronen, zoals een 3, 1 of 2 in een hoek, twee diagonale drieën, een lijn die een 3 binnenloopt en ketens van tweeën.' },
  },
  {
    n: 4, level: 2, name: 'No small early loops', code: '_no_premature_loops',
    rule: 'An edge that would close a loop of at most 12 edges is crossed, unless that loop would solve the whole puzzle. Longer loops mean tracking the loop across the board: that is tier 8.',
    ja: { name: '小さな輪を早く閉じない', rule: '12辺以下の輪を閉じてしまう辺は×です。ただし、その輪でパズル全体が解ける場合は別です。もっと長い輪は盤全体で輪を追う必要があり、テクニック8で扱います。' },
    it: { name: 'Evitare di chiudere presto un anello piccolo', rule: 'Segna con una × un lato che chiuderebbe un anello di al massimo 12 lati, a meno che quell’anello risolva il rompicapo. Per gli anelli più lunghi, la tecnica 8 segue l’anello su tutta la griglia.' },
    nl: { name: 'Een kleine lus te vroeg sluiten', rule: 'Zet een kruisje bij een zijde die een lus van hoogstens 12 zijden zou sluiten, behalve als die lus de hele puzzel oplost. Voor grotere lussen volgt techniek 8 de lus over het hele bord.' },
  },
  {
    n: 5, level: 3, name: 'Inside and outside', code: '_shade_edge',
    rule: 'Cells are coloured inside or outside the loop. Beyond the border is outside. A line separates different colours, a cross joins equal colours, and two coloured neighbours decide the edge between them.',
    ja: { name: '内側と外側', rule: 'マスを輪の内側か外側かで色分けします。盤の外は外側です。線をはさむと色が変わり、×をはさむと同じ色です。色の分かった隣どうしのマスで、間の辺が決まります。' },
    it: { name: 'Dentro e fuori', rule: 'Colora le caselle a seconda che siano dentro o fuori dall’anello. Oltre il bordo si è all’esterno. Una linea separa colori diversi, mentre una × unisce colori uguali. Il colore di due caselle adiacenti determina il lato tra loro.' },
    nl: { name: 'Binnen en buiten', rule: 'Kleur vakken volgens hun positie binnen of buiten de lus. Voorbij de rand is alles buiten. Een lijn scheidt verschillende kleuren en een kruisje verbindt gelijke kleuren. Als je de kleuren van twee buurvakken kent, weet je wat er op de zijde ertussen hoort.' },
  },
  {
    n: 6, level: 3, name: 'Numbers count colours', code: '_shade_face',
    rule: 'A number k has exactly k neighbours of the other colour (beyond the border counts as outside). If that is impossible with one colour, the number has the other one.',
    ja: { name: '数字が色を数える', rule: '数字kのマスには、色の違う隣のマスがちょうどk個あります（盤の外は外側として数えます）。一方の色ではそれが不可能なら、その数字のマスはもう一方の色です。' },
    it: { name: 'Contare i colori con i numeri', rule: 'Una casella con il numero k ha esattamente k vicini di colore diverso. Oltre il bordo si conta come esterno. Se un colore rende impossibile rispettare il numero, la casella ha l’altro colore.' },
    nl: { name: 'Kleuren tellen met getallen', rule: 'Een vak met het getal k heeft precies k buren met de andere kleur. Voorbij de rand telt als buiten. Als één kleur dat onmogelijk maakt, heeft het vak de andere kleur.' },
  },
  {
    n: 7, level: 4, name: 'Chains of implications', code: '_chains, _loop_clauses',
    rule: 'If-then steps taken from single numbers, dots and edges, and from the loop: two edges that together would close it too early cannot both be lines. They are followed for any number of steps, mixing lines and colours. An assumption that leads to its own opposite is false.',
    ja: { name: '推論の鎖', rule: 'ひとつの数字、ひとつの点、ひとつの辺から得られる「もしAならB」と、輪から得られるもの（いっしょに引くと輪を早く閉じてしまう2辺は、両方とも線にはなれない）を、何段でもつなげてたどります。線と色が混ざってもかまいません。仮定が自分自身の否定に行き着くなら、その仮定は誤りです。' },
    it: { name: 'Catene di implicazioni', rule: 'Collega deduzioni del tipo «se A, allora B» ricavate da numeri, punti, lati e dall’anello. Per esempio, due lati che insieme chiuderebbero troppo presto l’anello non possono essere entrambi linee. La catena può avere quanti passaggi servono e combinare linee e colori. Un’ipotesi che implica il proprio contrario è falsa.' },
    nl: { name: 'Ketens van implicaties', rule: 'Verbind als-dan-stappen op basis van getallen, stippen, zijden en de lus. Twee zijden die samen de lus te vroeg zouden sluiten, kunnen bijvoorbeeld niet allebei lijnen zijn. De keten mag zoveel stappen hebben als nodig, met zowel lijnen als kleuren. Een aanname die tot haar eigen tegendeel leidt, is onjuist.' },
  },
  {
    n: 8, level: 4, name: 'One single loop', code: '_loop_connectivity, _no_premature_loops',
    rule: 'The loop is one piece. No loop closes early, whatever its length. The loop never uses an edge it could only come back through (a dead end): such an edge is crossed. Areas cut off from the lines are crossed out.',
    ja: { name: 'ひとつながりの輪', rule: '輪はひとつながりです。長さにかかわらず、輪を早く閉じることはありません。入ると同じ辺からしか戻れない辺（行き止まり）は使えないので×です。線から切り離された範囲はすべて×になります。' },
    it: { name: 'Un solo anello', rule: 'L’anello è un unico percorso. Qualunque sia la sua lunghezza, deve chiudersi solo a rompicapo risolto. Un lato che porta a un vicolo cieco va segnato con una × perché l’anello potrebbe uscire solo ripercorrendolo. Segna con una × anche i lati delle zone isolate dalle linee.' },
    nl: { name: 'Eén enkele lus', rule: 'De lus bestaat uit één geheel en mag pas sluiten als de puzzel af is, ongeacht haar lengte. Zet een kruisje bij een zijde die doodloopt, want de lus zou alleen via diezelfde zijde terug kunnen. Zet ook kruisjes bij zijden in gebieden die van de lijnen zijn afgesneden.' },
  },
  {
    n: 9, level: 4, name: 'Connected inside and outside', code: '_region_connectivity',
    rule: 'The inside is one region, and so is the outside, which touches the border. A cell that cannot reach its region gets the other colour. A cell that every connection must pass through belongs to the region.',
    ja: { name: 'つながった内側と外側', rule: '内側はひとつながりの領域で、外側も盤の外までつながるひとつの領域です。自分の領域に届かないマスは、もう一方の色になります。領域のつながりが必ず通るマスは、その領域に属します。' },
    it: { name: 'Interno ed esterno connessi', rule: 'L’interno è una zona connessa. Anche l’esterno è una zona connessa e raggiunge il bordo. Se una casella non può raggiungere la propria zona, ha l’altro colore. Una casella per cui passano tutti i collegamenti appartiene a quella zona.' },
    nl: { name: 'Samenhang binnen en buiten', rule: 'De binnenkant vormt één gebied. De buitenkant vormt ook één gebied en raakt de rand. Een vak dat zijn gebied niet kan bereiken, krijgt de andere kleur. Als elke verbinding door een bepaald vak moet lopen, hoort dat vak bij het gebied.' },
  },
  {
    n: 10, level: 5, name: 'Trial and error', code: 'search',
    rule: 'When tiers 1 to 9 are stuck: guess an edge and apply tiers 1 to 9. If that leads to a contradiction, the opposite is true. Repeat, backtracking as needed.',
    ja: { name: '試行錯誤', rule: 'テクニック1〜9で行き詰まったら、ある辺を仮定してテクニック1〜9を使います。矛盾が出れば、反対が正しいと分かります。必要に応じて戻りながら繰り返します（バックトラック）。' },
    it: { name: 'Tentativi ed errori', rule: 'Quando le tecniche da 1 a 9 si bloccano, fai un’ipotesi su un lato e applicale di nuovo. Se ottieni una contraddizione, è vero il contrario. Ripeti, tornando indietro quando serve.' },
    nl: { name: 'Proberen en teruggaan', rule: 'Als technieken 1 tot en met 9 vastlopen, doe je een aanname over een zijde en pas je die technieken opnieuw toe. Leidt de aanname tot een tegenspraak, dan klopt het tegendeel. Herhaal dit en ga zo nodig terug.' },
  },
];

// Examples on square boards. Notation:
//   board  [rows, cols] of the board given to the solver
//   view   [top, left, bottom, right] dots shown (the board border is drawn
//          where the view reaches it)
//   clues  'row col number'      cells are 'row col'
//   edges  'h i j' joins dots (i, j)-(i, j+1); 'v i j' joins dots (i, j)-(i+1, j)
//   lines / crosses / inside / outside: what is known before the tier acts
//   expect: what the tier deduces (checked against the solver)
//   puzzle 'kind rows cols level seed': a real generated puzzle instead of
//          clues; it starts from everything the level `from` (default 2,
//          Easy) finds on its own, where that level gets stuck
//   colours 'edges' (tier 5) or 'numbers' (tiers 5 and 6): show the colours
//          that step works out, and check that it gives the expected marks
//   area   optional cells outlined in the picture (a note for the reader only)
export const EXAMPLES = [
  {
    tier: 1, title: '0 next to 3', board: [5, 5], view: [1, 1, 4, 4],
    clues: ['2 1 0', '2 2 3'],
    expect: { crosses: ['h 2 1', 'h 3 1', 'v 2 1', 'v 2 2'], lines: ['h 2 2', 'h 3 2', 'v 2 3'] },
    caption: 'The 0 crosses its four sides. The 3 then has exactly three open sides left: all lines.',
    ja: { title: '3の隣の0', caption: '0は四辺すべてが×です。すると3には空いた辺がちょうど三つ残るので、すべて線です。' },
    it: { title: 'Uno 0 accanto a un 3', caption: 'Lo 0 ha una × su tutti e quattro i lati. Al 3 restano esattamente tre lati liberi, quindi sono tutti linee.' },
    nl: { title: 'Een 0 naast een 3', caption: 'Bij de 0 krijgen alle vier de zijden een kruisje. Rond de 3 blijven precies drie zijden vrij, dus die worden allemaal lijnen.' },
  },
  {
    tier: 2, title: 'The line goes on', board: [5, 5], view: [1, 1, 4, 4],
    lines: ['h 2 1'], crosses: ['v 1 2', 'h 2 2'],
    expect: { lines: ['v 2 2'] },
    caption: 'A line reaches a dot whose only open edge leads down: the line continues there.',
    ja: { title: '線は続く', caption: '線が点に届き、空いている辺は下だけです。線はそこへ続きます。' },
    it: { title: 'La linea prosegue', caption: 'Una linea raggiunge un punto il cui unico lato libero va verso il basso. La linea prosegue su quel lato.' },
    nl: { title: 'De lijn loopt verder', caption: 'Een lijn komt aan bij een stip waar alleen de zijde omlaag vrij is. Daar loopt de lijn verder.' },
  },
  {
    tier: 2, title: 'Two lines at a dot', board: [5, 5], view: [1, 1, 4, 4],
    lines: ['h 2 1', 'v 2 2'],
    expect: { crosses: ['v 1 2', 'h 2 2'] },
    caption: 'The dot already has two lines, so its other two edges are crossed.',
    ja: { title: '点に線が2本', caption: 'この点にはすでに線が2本あるので、残りの2辺は×です。' },
    it: { title: 'Due linee in un punto', caption: 'In questo punto arrivano già due linee. Gli altri due lati vanno segnati con una ×.' },
    nl: { title: 'Twee lijnen bij een stip', caption: 'Bij de stip komen al twee lijnen samen. De andere twee zijden krijgen een kruisje.' },
  },
  {
    tier: 2, title: 'Dead end', board: [5, 5], view: [0, 0, 3, 3],
    crosses: ['h 0 0'],
    expect: { crosses: ['v 0 0'] },
    caption: 'The corner dot has two edges. One is crossed, so a line on the other would be a dead end.',
    ja: { title: '行き止まり', caption: '角の点には辺が2本しかありません。片方が×なので、もう片方に線を引くと行き止まりになります。' },
    it: { title: 'Vicolo cieco', caption: 'Dal punto all’angolo partono due lati. Uno ha una ×, quindi tracciare una linea sull’altro creerebbe un vicolo cieco.' },
    nl: { title: 'Doodlopend pad', caption: 'Bij de stip in de hoek komen twee zijden samen. Eén heeft een kruisje, dus een lijn op de andere zijde zou doodlopen.' },
  },
  {
    tier: 3, title: '3 in a corner', board: [5, 5], view: [0, 0, 3, 3],
    clues: ['0 0 3'],
    expect: { lines: ['h 0 0', 'v 0 0'] },
    caption: 'The 3 misses exactly one side. It cannot be a corner side: the corner dot would have one line.',
    ja: { title: '角の3', caption: '3はちょうど一辺だけ欠けます。それは角の辺ではありえません。角の点に線が1本だけになってしまうからです。' },
    it: { title: 'Un 3 in un angolo', caption: 'Il 3 lascia senza linea un solo lato. Non può essere uno dei lati dell’angolo, altrimenti in quel punto arriverebbe una sola linea.' },
    nl: { title: 'Een 3 in een hoek', caption: 'Rond de 3 blijft precies één zijde zonder lijn. Dat kan geen zijde van de hoek zijn, want dan zou er bij de hoekstip maar één lijn aankomen.' },
  },
  {
    tier: 3, title: '1 in a corner', board: [5, 5], view: [0, 0, 3, 3],
    clues: ['0 0 1'],
    expect: { crosses: ['h 0 0', 'v 0 0'] },
    caption: 'The single line of the 1 cannot be a corner side, for the same reason.',
    ja: { title: '角の1', caption: '同じ理由で、1の1本の線は角の辺にはなれません。' },
    it: { title: 'Un 1 in un angolo', caption: 'Per lo stesso motivo, l’unica linea dell’1 non può essere su uno dei lati dell’angolo.' },
    nl: { title: 'Een 1 in een hoek', caption: 'Om dezelfde reden kan de enige lijn van de 1 niet op een zijde van de hoek liggen.' },
  },
  {
    tier: 3, title: '2 in a corner', board: [5, 5], view: [0, 0, 3, 3],
    clues: ['0 0 2'],
    expect: { lines: ['h 0 1', 'v 1 0'] },
    caption: 'Either the 2 takes both corner sides or neither. In both cases the loop runs along the border next to it.',
    ja: { title: '角の2', caption: '2は角の二辺を両方とるか、どちらもとらないかです。どちらの場合も、輪はその隣で盤の縁を通ります。' },
    it: { title: 'Un 2 in un angolo', caption: 'Il 2 usa entrambi i lati dell’angolo oppure nessuno dei due. In entrambi i casi, l’anello corre lungo il bordo della griglia accanto al 2.' },
    nl: { title: 'Een 2 in een hoek', caption: 'De 2 gebruikt beide zijden van de hoek of geen van beide. In beide gevallen loopt de lus langs de bordrand naast de 2.' },
  },
  {
    tier: 3, title: 'Diagonal 3s', board: [6, 6], view: [1, 1, 5, 5],
    clues: ['2 2 3', '3 3 3'],
    expect: { lines: ['h 2 2', 'v 2 2', 'h 4 3', 'v 3 4'] },
    caption: 'The shared dot can hold only two lines, one for each 3. So each 3 has its two far sides.',
    ja: { title: '斜めの3', caption: '共有の点に入れる線は2本だけで、3ひとつにつき1本です。だからそれぞれの3は遠い側の二辺をとります。' },
    it: { title: 'Due 3 in diagonale', caption: 'Nel punto in comune arrivano solo due linee, una per ogni 3. Ciascun 3 ha quindi una linea sui due lati più lontani dal punto.' },
    nl: { title: 'Twee drieën op een diagonaal', caption: 'Bij de gedeelde stip kunnen maar twee lijnen samenkomen, één per 3. Daarom gebruikt elke 3 ook beide zijden die het verst van die stip liggen.' },
  },
  {
    tier: 3, title: 'A line entering a 3', board: [6, 6], view: [1, 2, 4, 5],
    clues: ['2 3 3'], lines: ['v 1 3'],
    expect: { lines: ['h 3 3', 'v 2 4'], crosses: ['h 2 2'] },
    caption: 'The line must turn into the 3, so it does not go left, and the two far sides of the 3 are lines.',
    ja: { title: '3に入る線', caption: '線は3の中へ曲がるしかないので、左へは行きません。そして3の遠い側の二辺は線です。' },
    it: { title: 'Una linea che entra in un 3', caption: 'La linea deve svoltare verso il 3, quindi non va a sinistra. Sui due lati più lontani del 3 ci sono linee.' },
    nl: { title: 'Een lijn die een 3 binnenloopt', caption: 'De lijn moet naar de 3 afbuigen en gaat dus niet naar links. Op de twee verste zijden van de 3 komen lijnen.' },
  },
  {
    tier: 4, title: 'No early loop', board: [6, 6], view: [1, 1, 5, 5],
    clues: ['4 1 2'], lines: ['h 2 2', 'h 2 3', 'v 2 4', 'h 3 3', 'h 3 2'],
    expect: { crosses: ['v 2 2'] },
    caption: 'This edge would close a loop of 6 edges around the two cells (at most 12: small), while the 2 still needs lines.',
    ja: { title: '早く閉じない', caption: 'この辺は2マスを囲む6辺の輪を閉じてしまいます（12辺以下：小さな輪）。2にはまだ線が必要です。' },
    it: { title: 'Chiusura anticipata', caption: 'Questo lato chiuderebbe un piccolo anello di 6 lati intorno alle due caselle, mentre il 2 richiede ancora delle linee. Gli anelli di al massimo 12 lati sono considerati piccoli.' },
    nl: { title: 'Te vroeg sluiten', caption: 'Deze zijde zou een lus van 6 zijden rond beide vakken sluiten, terwijl de 2 nog lijnen nodig heeft. Een lus van hoogstens 12 zijden geldt als klein.' },
  },
  {
    tier: 5, title: 'Following the colours', board: [5, 5], view: [0, 0, 3, 5],
    lines: ['h 1 1'], crosses: ['h 0 1', 'v 1 3', 'v 1 4', 'v 1 5'],
    expect: { outside: ['0 1', '1 2', '1 3', '1 4'], inside: ['1 1'], lines: ['v 1 2'] },
    caption: 'From the border, crosses keep the colour and lines switch it. The two middle cells end up with different colours: a line between them.',
    ja: { title: '色をたどる', caption: '盤の縁から、×では色が変わらず、線では色が変わります。真ん中の2マスは色が違うので、間に線が入ります。' },
    it: { title: 'Seguire i colori', caption: 'Partendo dal bordo, mantieni il colore quando attraversi una × e cambialo quando attraversi una linea. Le due caselle centrali risultano di colori diversi, quindi tra loro passa una linea.' },
    nl: { title: 'De kleuren volgen', caption: 'Volg de kleuren vanaf de rand. Over een kruisje blijft de kleur gelijk, over een lijn verandert ze. De twee middelste vakken krijgen verschillende kleuren, dus daartussen ligt een lijn.' },
  },
  {
    tier: 5, title: 'In a real puzzle', puzzle: 'square 7 7 3 69', view: [0, 0, 7, 7], colours: 'edges',
    expect: { lines: ['h 6 5'] },
    caption: 'A 7×7 Medium puzzle where Easy gets stuck; the tints are the colours tier 5 works out. Bottom right: the × on the border and the × next to it keep the 2 outside, and the 2 below it has a line on the border, so it is inside. The edge between the two 2s is a line.',
    ja: { title: '実際のパズル', caption: '初級のテクニックだけでは行き詰まる7×7の中級パズル。色はテクニック5で分かるものです。右下：盤の縁の×とその隣の×で2は外側、その下の2は盤の縁に線があるので内側。二つの2の間の辺は線です。' },
    it: { title: 'In un rompicapo reale', caption: 'In questo rompicapo 7×7 di livello medio, il livello facile si blocca. La tecnica 5 determina i colori mostrati. In basso a destra, la × sul bordo e quella accanto lasciano il 2 all’esterno. Il 2 sottostante è all’interno perché ha una linea sul bordo. Il lato tra i due 2 è una linea.' },
    nl: { title: 'In een echte puzzel', caption: 'Bij deze gemiddelde puzzel van 7×7 loopt het makkelijke niveau vast. Techniek 5 bepaalt de getoonde kleuren. Rechtsonder houden het kruisje op de rand en dat ernaast de 2 buiten de lus. De 2 eronder ligt binnen de lus door een lijn op de rand. Tussen beide tweeën ligt een lijn.' },
  },
  {
    tier: 6, title: 'A 1 between two inside cells', board: [5, 5], view: [0, 0, 4, 4],
    clues: ['2 2 1'], lines: ['h 1 2', 'v 2 1'], crosses: ['h 0 2', 'v 2 0'], colours: 'numbers',
    expect: { inside: ['2 2'], crosses: ['h 2 2', 'v 2 2'] },
    caption: 'Tier 5 colours the cells above and left of the 1: both inside. If the 1 were outside it would have two lines, so it is inside, and those two sides are crossed.',
    ja: { title: '内側にはさまれた1', caption: 'テクニック5で、1の上と左のマスはどちらも内側です。1が外側なら線が2本になるので、1は内側で、その二辺は×です。' },
    it: { title: 'Un 1 tra due caselle interne', caption: 'La tecnica 5 colora come interne le caselle sopra e a sinistra dell’1. Se l’1 fosse all’esterno, avrebbe due linee. Quindi è all’interno e quei due lati vanno segnati con una ×.' },
    nl: { title: 'Een 1 tussen twee vakken binnen de lus', caption: 'Met techniek 5 blijkt dat de vakken boven en links van de 1 binnen de lus liggen. Als de 1 buiten de lus lag, zou hij twee lijnen hebben. Hij ligt dus binnen de lus en die twee zijden krijgen een kruisje.' },
  },
  {
    tier: 6, title: 'In a real puzzle', puzzle: 'square 7 7 3 96', view: [0, 0, 7, 7], colours: 'numbers',
    expect: { outside: ['6 2'], crosses: ['h 6 2', 'h 7 2'] },
    caption: 'A 7×7 Medium puzzle where Easy gets stuck. Colours spread from the left border down to the 1 in the sixth row, which is outside. The 1 below it, in the bottom row, has two outside neighbours: that cell and the border. If it were inside, both sides would be lines, so it is outside, and those two sides are crossed.',
    ja: { title: '実際のパズル', caption: '初級のテクニックだけでは行き詰まる7×7の中級パズル。色は左の縁から6行目の1まで広がり、その1は外側です。その下、最下段の1には外側の隣が二つあります：そのマスと盤の外。内側なら両方の辺が線になるので外側で、その二辺は×です。' },
    it: { title: 'In un rompicapo reale', caption: 'In questo rompicapo 7×7 di livello medio, il livello facile si blocca. Il colore si propaga dal bordo sinistro fino all’1 della sesta riga, che risulta esterno. L’1 sotto, nell’ultima riga, ha due vicini esterni: la casella appena vista e l’area oltre il bordo. Se fosse interno, avrebbe due linee. Quindi è esterno e quei due lati vanno segnati con una ×.' },
    nl: { title: 'In een echte puzzel', caption: 'Bij deze gemiddelde puzzel van 7×7 loopt het makkelijke niveau vast. Vanaf de linkerrand volg je de kleur naar de 1 in de zesde rij, die buiten de lus ligt. De 1 eronder, in de onderste rij, grenst op twee plekken aan de buitenkant: bij dat vak en voorbij de rand. Lag hij binnen de lus, dan had hij twee lijnen. Hij ligt dus buiten en die twee zijden krijgen een kruisje.' },
  },
  {
    tier: 7, title: 'Closing the loop with two edges', board: [5, 5], view: [0, 0, 5, 5],
    lines: ['v 0 1', 'h 1 1', 'h 1 2', 'v 0 3', 'v 3 3'],
    expect: { crosses: ['h 0 1', 'h 0 2'] },
    caption: 'The top dot between the two ends of the path has only two open edges, so they are both lines or both crossed. Both lines would close a small loop and leave out the line below. So both are crossed: a two-step chain that uses the loop.',
    ja: { title: '2辺で閉じる輪', caption: '道の両端の間にある上の点には空いた辺が2本しかないので、両方とも線か、両方とも×です。両方とも線なら小さな輪が閉じ、下の線が取り残されます。だから両方とも×です。輪を使った2段の鎖です。' },
    it: { title: 'Chiudere l’anello con due lati', caption: 'Il punto superiore tra le due estremità ha solo due lati liberi. O sono entrambi linee o entrambi ×. Con due linee si chiuderebbe un piccolo anello, lasciando fuori la linea in basso. Quindi sono entrambi ×. È una catena di due passaggi che usa l’anello.' },
    nl: { title: 'De lus sluiten met twee zijden', caption: 'De bovenste stip tussen de twee uiteinden heeft maar twee vrije zijden. Beide worden lijnen of beide krijgen een kruisje. Met twee lijnen zou een kleine lus sluiten en de lijn onderaan achterblijven. Beide zijden krijgen dus een kruisje. Dit is een keten van twee stappen die de lus gebruikt.' },
  },
  {
    tier: 8, title: 'A long loop', board: [7, 8], view: [0, 0, 7, 8],
    lines: ['h 2 3', 'h 2 4', 'h 2 5', 'v 2 6', 'v 3 6', 'v 4 6', 'h 5 5', 'h 5 4', 'h 5 3', 'h 5 2',
      'v 4 2', 'v 3 2', 'v 2 2', 'v 5 7'],
    expect: { crosses: ['h 2 2'] },
    caption: 'This edge would close a loop of 14 edges, longer than the 12 that Easy and Medium look at. It would leave out the line at the bottom right, so it is crossed.',
    ja: { title: '長い輪', caption: 'この辺は14辺の輪を閉じます。初級と中級が見る12辺より長い輪です。右下の線が取り残されるので×です。' },
    it: { title: 'Un anello lungo', caption: 'Questo lato chiuderebbe un anello di 14 lati. I livelli facile e medio si fermano a 12. La linea in basso a destra resterebbe esclusa, quindi il lato va segnato con una ×.' },
    nl: { title: 'Een lange lus', caption: 'Deze zijde zou een lus van 14 zijden sluiten. De makkelijke en gemiddelde niveaus kijken maar tot 12 zijden. De lijn rechtsonder zou achterblijven, dus deze zijde krijgt een kruisje.' },
  },
  {
    tier: 8, title: 'A dead-end area', board: [6, 6], view: [1, 1, 5, 5],
    area: ['2 2', '2 3'], lines: ['h 4 4'],
    crosses: ['v 1 2', 'h 2 1', 'v 1 4', 'h 2 4', 'v 3 2', 'h 3 1', 'v 3 3', 'v 3 4', 'h 3 4'],
    expect: { crosses: ['v 1 3', 'h 2 2', 'h 2 3', 'h 3 2', 'h 3 3', 'v 2 2', 'v 2 3', 'v 2 4'] },
    caption: 'The loop could enter the dashed area only through the open edge at the top, and could not come back out. That edge is crossed, and then everything in the area, cut off from the line below.',
    ja: { title: '行き止まりの範囲', caption: '輪は点線の範囲に上の空いた辺からしか入れず、出てこられません。その辺は×で、下の線から切り離された範囲の中もすべて×になります。' },
    it: { title: 'Una zona senza uscita', caption: 'L’anello potrebbe entrare nella zona tratteggiata solo dal lato libero in alto, senza poter uscire. Quel lato va segnato con una ×. Anche tutti i lati della zona, ormai isolata dalla linea in basso, vanno segnati con una ×.' },
    nl: { title: 'Een doodlopend gebied', caption: 'De lus zou het gestippelde gebied alleen via de open zijde bovenaan binnenkomen en zou er niet meer uit kunnen. Die zijde krijgt een kruisje, net als alle zijden in het gebied dat nu is afgesneden van de lijn onderaan.' },
  },
  {
    tier: 9, title: 'The way out', board: [6, 6], view: [1, 1, 5, 5],
    outside: ['2 2'], inside: ['1 2', '2 1', '1 3', '2 4', '3 1', '4 2'],
    lines: ['h 2 2', 'v 2 2'], crosses: ['v 1 3', 'h 3 1'], area: ['2 2', '3 3'],
    expect: { outside: ['3 3'] },
    caption: 'The outside cell (top left of the dashed square) must connect to the rest of the outside, which reaches the border. Inside cells close the square on every side except around its bottom-right cell, so every way out passes through that cell: it is outside too.',
    ja: { title: '出口', caption: '外側のマス（点線の正方形の左上）は、盤の縁まで続く外側の残りとつながらなければなりません。内側のマスが正方形を囲み、開いているのは右下のマスのまわりだけです。どの道もそのマスを通るので、そこも外側です。' },
    it: { title: 'La via d’uscita', caption: 'La casella esterna in alto a sinistra nel quadrato tratteggiato deve collegarsi al resto dell’esterno, che raggiunge il bordo. Le caselle interne circondano il quadrato tranne intorno alla casella in basso a destra. Ogni via d’uscita passa da quella casella, che quindi è esterna.' },
    nl: { title: 'De weg naar buiten', caption: 'Het buitenvak linksboven in het gestippelde vierkant moet verbinding houden met de rest van de buitenkant, die tot de rand reikt. Binnenvakken omsluiten het vierkant overal behalve rond het vak rechtsonder. Elke uitweg loopt dus door dat vak, dat ook buiten de lus ligt.' },
  },
  {
    tier: 9, title: 'Real puzzle: cut off', puzzle: 'square 7 7 4 193', from: 3, view: [0, 0, 7, 7],
    expect: { outside: ['0 6'] },
    caption: 'A 7×7 Hard puzzle where Medium gets stuck; the tints are the colours known so far. The outlined corner cell has an outside cell on its left, a line below it and the border around it. If it were inside, it would be a piece of the inside cut off from the rest, so it is outside.',
    ja: { title: '実際のパズル：孤立', caption: '中級のテクニックだけでは行き詰まる7×7の上級パズル。色はここまでに分かったものです。枠のついた角のマスは、左が外側のマス、下が線、残りは盤の縁です。内側なら残りの内側から切り離されてしまうので、外側です。' },
    it: { title: 'Rompicapo reale con una casella isolata', caption: 'In questo rompicapo difficile 7×7, il livello medio si blocca. Sono mostrati i colori già noti. La casella evidenziata nell’angolo ha a sinistra una casella esterna, sotto una linea e sugli altri lati il bordo. Se fosse interna, sarebbe separata dal resto dell’interno. Quindi è esterna.' },
    nl: { title: 'Een afgesneden vak in een echte puzzel', caption: 'Bij deze moeilijke puzzel van 7×7 loopt het gemiddelde niveau vast. De bekende kleuren zijn ingetekend. Het omlijnde hoekvak grenst links aan een buitenvak, onderaan aan een lijn en verder aan de rand. Lag het binnen de lus, dan was het afgesneden van de rest van de binnenkant. Het ligt dus buiten.' },
  },
  {
    tier: 9, title: 'Real puzzle: the only way through', puzzle: 'square 7 7 4 66', from: 3, view: [0, 0, 7, 7],
    area: ['6 2', '6 3'], expect: { inside: ['5 2'], crosses: ['h 6 2'] },
    caption: 'A 7×7 Hard puzzle where Medium gets stuck. The 3 at the bottom is inside. On its left is a line; on its right, a cell closed off by a line and an outside cell (dashed: a dead end). So the only way to the rest of the inside is up, through the 1: the 1 is inside, and the edge between them is crossed.',
    ja: { title: '実際のパズル：唯一の通り道', caption: '中級のテクニックだけでは行き詰まる7×7の上級パズル。最下段の3は内側です。左は線、右のマスは線と外側のマスで閉じた行き止まりです（点線）。内側の残りへ行くには上の1を通るしかないので、1は内側で、間の辺は×です。' },
    it: { title: 'L’unico passaggio in un rompicapo reale', caption: 'In questo rompicapo difficile 7×7, il livello medio si blocca. Il 3 in basso è interno. A sinistra ha una linea. A destra, la casella tratteggiata è un vicolo cieco, chiuso da una linea e da una casella esterna. L’unico passaggio verso il resto dell’interno sale attraverso l’1. L’1 è quindi interno e il lato tra i due va segnato con una ×.' },
    nl: { title: 'De enige doorgang in een echte puzzel', caption: 'Bij deze moeilijke puzzel van 7×7 loopt het gemiddelde niveau vast. De onderste 3 ligt binnen de lus. Links ligt een lijn. Rechts wordt het gestippelde vak afgesloten door een lijn en een buitenvak. De enige route naar de rest van de binnenkant loopt omhoog door de 1. De 1 ligt dus binnen de lus en de zijde ertussen krijgt een kruisje.' },
  },
];

// ---- running an example through the solver -----------------------------------

function parts(text) {
  return text.trim().split(/\s+/);
}

export class Board {
  constructor(rows, cols) {
    this.rows = rows;
    this.cols = cols;
    this.grid = square(rows, cols);
    this.edgeIds = new Map();
    this.grid.edgeVertices.forEach(([a, b], e) => this.edgeIds.set(`${a},${b}`, e));
  }

  dot(i, j) {
    return i * (this.cols + 1) + j;
  }

  // 'h i j' or 'v i j' -> edge id
  edge(text) {
    const [kind, si, sj] = parts(text);
    const i = Number(si);
    const j = Number(sj);
    const a = this.dot(i, j);
    const b = kind === 'h' ? this.dot(i, j + 1) : this.dot(i + 1, j);
    const e = this.edgeIds.get(`${Math.min(a, b)},${Math.max(a, b)}`);
    if (e === undefined) throw new Error(`no edge ${text}`);
    return e;
  }

  // 'r c' -> face id
  cell(text) {
    const [r, c] = parts(text).map(Number);
    return r * this.cols + c;
  }

  // edge id -> 'h i j' or 'v i j'
  edgeName(e) {
    const [a, b] = this.grid.edgeVertices[e];
    const w = this.cols + 1;
    const i = Math.floor(a / w);
    return `${Math.floor(b / w) === i ? 'h' : 'v'} ${i} ${a % w}`;
  }

  // face id -> 'r c'
  cellName(f) {
    return `${Math.floor(f / this.cols)} ${f % this.cols}`;
  }
}

const EDGE_MARKS = { lines: LINE, crosses: CROSS };
const SHADE_MARKS = { inside: IN, outside: OUT };

// A solver with one tier switched off; all the other tiers of the level still
// run, repeated until nothing changes. Used to check that an example really
// needs its tier.
export function solverWithout(grid, clues, level, tier) {
  const solver = new Solver(grid, clues, level);
  const off = () => {};
  switch (tier) {
    case 1: solver.countFace = off; break;
    case 2: solver.countDot = off; break;
    case 3: solver.cornerDot = off; solver.cornerFace = off; break;
    case 4: solver.noPrematureLoops = () => false; break; // (tier 4 examples are checked below Hard)
    case 5: solver.shadeEdge = off; break;
    case 6: solver.shadeFace = off; break;
    case 7: solver.useChains = false; break;
    case 8: {
      // the loop as a whole: connectivity, and early loops longer than SMALL_LOOP
      solver.loopConnectivity = off;
      solver.noPrematureLoops = () => Solver.prototype.noPrematureLoops.call(solver, false);
      break;
    }
    case 9: solver.regionConnectivity = off; break;
    default: break;
  }
  return solver;
}

function run(board, clues, given, level, withoutTier = 0) {
  const solver = solverWithout(board.grid, clues, level, withoutTier);
  for (const [key, value] of Object.entries(EDGE_MARKS)) {
    for (const e of given[key]) solver.assume(board.edge(e), value);
  }
  for (const [key, value] of Object.entries(SHADE_MARKS)) {
    for (const f of given[key]) solver.setShade(board.cell(f), value, 0);
  }
  solver.propagate();
  return solver;
}

// What an example starts from, as names ('h i j', 'r c'). A real puzzle
// starts from everything Easy (level 2) finds on its own.
function startingPoint(example, board, clues) {
  const given = {
    lines: example.lines || [], crosses: example.crosses || [],
    inside: example.inside || [], outside: example.outside || [],
  };
  if (example.puzzle) {
    const stuck = new Solver(board.grid, clues, example.from || EASY).propagate();
    stuck.edges.forEach((mark, e) => {
      if (mark === LINE) given.lines.push(board.edgeName(e));
      else if (mark === CROSS) given.crosses.push(board.edgeName(e));
    });
    stuck.shade.forEach((value, f) => {
      if (value) given[value === IN ? 'inside' : 'outside'].push(board.cellName(f));
    });
  }
  return given;
}

// Tiers 5 and 6 on their own: colour what the marks allow (across lines and
// crosses, from the border; with byNumbers also numbers counting colours), then
// list the undecided edges whose two cells now have colours.
export function colourStep(board, clues, given, byNumbers) {
  const g = board.grid;
  const edges = new Uint8Array(g.numEdges);
  for (const e of given.lines) edges[board.edge(e)] = LINE;
  for (const e of given.crosses) edges[board.edge(e)] = CROSS;
  const shade = new Uint8Array(g.numFaces);
  const colour = (f) => (f === OUTSIDE ? OUT : shade[f]);
  for (let changed = true; changed;) {
    changed = false;
    for (let e = 0; e < g.numEdges; e++) {
      if (edges[e] === UNKNOWN) continue;
      const [f, h] = g.edgeFaces[e];
      const a = colour(f);
      const b = colour(h);
      const across = (x) => (edges[e] === CROSS ? x : 3 - x);
      if (a && !b && h !== OUTSIDE) {
        shade[h] = across(a);
        changed = true;
      } else if (b && !a) {
        shade[f] = across(b);
        changed = true;
      }
    }
    if (!byNumbers) continue;
    clues.forEach((k, f) => {
      if (k === null || shade[f]) return;
      let nIn = 0;
      let nOut = 0;
      for (const h of g.faceNeighbors[f]) {
        if (colour(h) === IN) nIn++;
        else if (colour(h) === OUT) nOut++;
      }
      const m = g.faceNeighbors[f].length;
      const canIn = nOut <= k && k <= m - nIn;
      const canOut = nIn <= k && k <= m - nOut;
      if (canIn !== canOut) {
        shade[f] = canIn ? IN : OUT;
        changed = true;
      }
    });
  }
  const decided = new Map();
  for (let e = 0; e < g.numEdges; e++) {
    if (edges[e] !== UNKNOWN) continue;
    const [f, h] = g.edgeFaces[e];
    if (colour(f) && colour(h)) decided.set(board.edgeName(e), colour(f) === colour(h) ? CROSS : LINE);
  }
  return { shade, decided };
}

// Returns { board, clues, given, problems }. `given` is what the picture shows
// as known. `problems` is empty when every expected mark is found at the tier's
// level, none of them at the level below, and none of them at the tier's level
// with this one tier switched off (and, for `colours`, when that colour step
// gives them).
export function analyse(example) {
  const tier = TIERS[example.tier - 1];
  let board;
  let clues;
  if (example.puzzle) {
    const [kind, rows, cols, level, seed] = parts(example.puzzle);
    const p = generate(kind, Number(rows), Number(cols), Number(level), Number(seed));
    board = new Board(p.rows, p.cols);
    clues = Array.from(p.clues, (ch) => (ch === '.' ? null : Number(ch)));
  } else {
    board = new Board(example.board[0], example.board[1]);
    clues = new Array(board.grid.numFaces).fill(null);
    for (const text of example.clues || []) {
      const [r, c, k] = parts(text).map(Number);
      clues[r * board.cols + c] = k;
    }
  }
  const given = startingPoint(example, board, clues);
  const expect = example.expect || {};
  const problems = [];
  const attempt = (level, withoutTier, label) => {
    if (level < 1) return null;
    try {
      return run(board, clues, given, level, withoutTier);
    } catch (err) {
      problems.push(`${label}: contradiction`);
      return null;
    }
  };
  const at = attempt(tier.level, 0, `level ${tier.level}`);
  const below = attempt(tier.level - 1, 0, `level ${tier.level - 1}`);
  const without = attempt(tier.level, tier.n, `level ${tier.level} without tier ${tier.n}`);
  const check = (key, value, get) => {
    for (const item of expect[key] || []) {
      if (at && get(at, item) !== value) problems.push(`level ${tier.level} misses ${key} ${item}`);
      if (below && get(below, item) === value) problems.push(`level ${tier.level - 1} already finds ${key} ${item}`);
      if (without && get(without, item) === value) problems.push(`without tier ${tier.n}, level ${tier.level} still finds ${key} ${item}`);
    }
  };
  for (const [key, value] of Object.entries(EDGE_MARKS)) check(key, value, (st, e) => st.edges[board.edge(e)]);
  for (const [key, value] of Object.entries(SHADE_MARKS)) check(key, value, (st, f) => st.shade[board.cell(f)]);

  let shown = given;
  if (example.colours) {
    const tier5 = colourStep(board, clues, given, false);
    const step = example.colours === 'numbers' ? colourStep(board, clues, given, true) : tier5;
    for (const [key, value] of Object.entries(EDGE_MARKS)) {
      for (const e of expect[key] || []) {
        if (step.decided.get(e) !== value) problems.push(`the colours do not give ${key} ${e}`);
        else if (step !== tier5 && tier5.decided.get(e) === value) problems.push(`tier 5 alone gives ${key} ${e}`);
      }
    }
    for (const [key, value] of Object.entries(SHADE_MARKS)) {
      for (const f of expect[key] || []) {
        const id = board.cell(f);
        if (step.shade[id] !== value) problems.push(`the colours do not give ${key} ${f}`);
        else if (step !== tier5 && tier5.shade[id] === value) problems.push(`tier 5 alone gives ${key} ${f}`);
      }
    }
    // Colours the step works out are shown as known, except the expected ones.
    shown = { ...given, inside: [], outside: [] };
    step.shade.forEach((value, f) => {
      if (!value) return;
      const key = value === IN ? 'inside' : 'outside';
      const name = board.cellName(f);
      if (!(expect[key] || []).includes(name)) shown[key].push(name);
    });
  }
  return { board, clues, given: shown, problems };
}

export { UNKNOWN };
