/* Tests der Turnierlogik. Ausführen: node tests/logic.test.js
 * (Nur für die Entwicklung – die App selbst braucht kein Node.js.) */
'use strict';
const BP = require('../logic.js');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; console.log('  ✗ ' + msg); }
}
function section(name) { console.log('\n▶ ' + name); }

function teams(n) { return Array.from({ length: n }, (_, i) => 'T' + (i + 1)); }

// deterministischer Zufall
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/** Spielt alle bereiten Spiele, bis das Turnier fertig ist. */
function playAll(t, rnd, opts) {
  opts = opts || {};
  for (let guard = 0; guard < 500; guard++) {
    if (opts.tables) {
      BP.assignTables(t, opts.tables);
      checkTables(t, opts.tables);
    }
    const R = BP.resolve(t);
    let ready = t.matches.filter((m) => R.get(m.id).status === 'ready');
    if (opts.tables) ready = ready.filter((m) => m.table != null);
    if (!ready.length) break;
    const m = ready[0];
    const i = R.get(m.id);
    const aWins = opts.favor ? (opts.favor(i.a, i.b)) : rnd() < 0.5;
    const winCups = 1 + Math.floor(rnd() * 6);
    BP.setResult(t, m.id, aWins ? { cupsA: winCups, cupsB: 0 } : { cupsA: 0, cupsB: winCups });
  }
  return BP.resolve(t);
}

function checkTables(t, n) {
  const R = BP.resolve(t);
  const seenTables = new Set(), seenTeams = new Set();
  let good = true;
  t.matches.forEach((m) => {
    if (m.table == null) return;
    const i = R.get(m.id);
    if (i.status !== 'ready' || m.table < 1 || m.table > n || seenTables.has(m.table)) good = false;
    if (seenTeams.has(i.a) || seenTeams.has(i.b)) good = false;
    seenTables.add(m.table); seenTeams.add(i.a); seenTeams.add(i.b);
  });
  ok(good, 'Tischzuweisung gültig (kein Tisch/Team doppelt)');
}

function lossesPerTeam(t, R) {
  const losses = new Map(t.teamIds.map((id) => [id, 0]));
  t.matches.forEach((m) => {
    const i = R.get(m.id);
    if (i.status === 'done') losses.set(i.loser, losses.get(i.loser) + 1);
  });
  return losses;
}

/* ---------------- K.O. ---------------- */
for (const n of [5, 8, 11]) {
  section('K.O. mit ' + n + ' Teams (mit Spiel um Platz 3)');
  const t = BP.createTournament(teams(n), { mode: 'ko', thirdPlace: true });
  const P = BP.nextPow2(n);
  const R0 = BP.resolve(t);
  const r1 = t.matches.filter((m) => m.bracket === 'W' && m.round === 1);
  const byes = r1.filter((m) => R0.get(m.id).status === 'bye').length;
  ok(byes === P - n, 'Freilose: ' + byes + ' (erwartet ' + (P - n) + ')');
  ok(r1.every((m) => R0.get(m.id).status !== 'void'), 'kein Freilos gegen Freilos');
  ok(r1.filter((m) => R0.get(m.id).status === 'bye').every((m) => m.a.team && ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8'].includes(m.a.team)),
    'Freilose gehen an die Topgesetzten');
  // Freilos-Sieger steht schon in Runde 2
  if (byes) {
    const byeMatch = r1.find((m) => R0.get(m.id).status === 'bye');
    const r2 = t.matches.find((m) => m.round === 2 && (m.a.from === byeMatch.id || m.b.from === byeMatch.id));
    const i2 = R0.get(r2.id);
    ok([i2.a, i2.b].includes(R0.get(byeMatch.id).winner), 'Freilos-Team ist automatisch in Runde 2');
  }
  const R = playAll(t, rng(n));
  const rk = BP.ranking(t);
  ok(rk.finished && rk.champion, 'Turnier hat einen Sieger: ' + rk.champion);
  const losses = lossesPerTeam(t, R);
  ok(losses.get(rk.champion) === 0, 'Sieger hat keine Niederlage');
  const p3 = R.get('P3');
  ok(p3 && p3.status === 'done', 'Spiel um Platz 3 gespielt');
  ok(rk.rows[0].place === 1 && rk.rows[1].place === 2 && rk.rows[2].place === 3 && rk.rows[3].place === 4, 'Plätze 1–4 eindeutig');
  ok(rk.rows[2].team === p3.winner, 'Platz 3 = Sieger Spiel um Platz 3');
  ok(t.matches.filter((m) => m.result).length === n - 1 + 1, 'Anzahl gespielter Spiele = Teams − 1 + Platz-3-Spiel');

  section('K.O. ' + n + ' Teams: Korrektur eines frühen Ergebnisses');
  // ersten echten Runde-1-Sieger umdrehen → Folgespiele dieses Teams müssen verworfen werden
  const first = t.matches.find((m) => m.bracket === 'W' && m.round === 1 && m.result);
  const old = first.result.winner;
  const newWinner = first.result.teamA === old ? first.result.teamB : first.result.teamA;
  const expectedImpact = BP.impactOf(t, first.id, { winner: newWinner });
  const before = JSON.stringify(t);
  const dropped = BP.setResult(t, first.id, { winner: newWinner });
  ok(dropped.length === expectedImpact, 'Vorschau (' + expectedImpact + ') = tatsächlich verworfen (' + dropped.length + ')');
  ok(dropped.length >= 1, 'mindestens das direkte Folgespiel wird zurückgesetzt');
  const R2 = BP.resolve(t);
  const nextM = t.matches.find((m) => m.a.from === first.id || m.b.from === first.id);
  const ni = R2.get(nextM.id);
  ok([ni.a, ni.b].includes(newWinner) && ![ni.a, ni.b].includes(old), 'neuer Sieger steht im Folgespiel, alter nicht mehr');
  ok(!BP.ranking(t).finished, 'Turnier ist nach Korrektur wieder offen');
  // Unbeteiligte Ergebnisse bleiben erhalten
  const untouched = JSON.parse(before).matches.filter((m) => m.result && !dropped.includes(m.id) && m.id !== first.id);
  ok(untouched.every((m) => t.matches.find((x) => x.id === m.id).result), 'unbeteiligte Ergebnisse bleiben erhalten');
  // Rückgängig per Schnappschuss
  const restored = JSON.parse(before);
  ok(BP.ranking(restored).champion === rk.champion, 'Rückgängig (Schnappschuss) stellt den Sieger wieder her');
  playAll(t, rng(n + 100));
  ok(BP.ranking(t).finished, 'nach Korrektur wieder zu Ende spielbar');
}

/* ---------------- Double Elimination ---------------- */
for (const n of [5, 8, 11]) {
  section('Double Elimination mit ' + n + ' Teams');
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const t = BP.createTournament(teams(n), { mode: 'double' });
    const R = playAll(t, rng(seed * 31 + n), { tables: 2 });
    const rk = BP.ranking(t);
    ok(rk.finished, '[' + seed + '] Turnier beendet, Sieger ' + rk.champion);
    const losses = lossesPerTeam(t, R);
    const champLosses = losses.get(rk.champion);
    ok(champLosses <= 1, '[' + seed + '] Sieger hat höchstens 1 Niederlage');
    const others = t.teamIds.filter((x) => x !== rk.champion);
    ok(others.every((x) => losses.get(x) === 2), '[' + seed + '] alle anderen Teams sind erst nach genau 2 Niederlagen raus');
    const r = R.get('R');
    if (r.status === 'done') ok(R.get('F').winner === R.get('F').b, '[' + seed + '] Entscheidungsspiel nur nach Finalsieg aus Verliererbaum');
    else ok(r.status === 'skipped', '[' + seed + '] Entscheidungsspiel übersprungen');
  }
  // Bracket Reset erzwingen: Verliererbaum-Team gewinnt das Finale
  const t = BP.createTournament(teams(n), { mode: 'double' });
  let R = BP.resolve(t);
  for (let guard = 0; guard < 200; guard++) {
    R = BP.resolve(t);
    const m = t.matches.find((x) => R.get(x.id).status === 'ready');
    if (!m) break;
    const i = R.get(m.id);
    const winner = m.id === 'F' ? i.b : i.a;
    BP.setResult(t, m.id, { winner });
  }
  R = BP.resolve(t);
  ok(R.get('R').status === 'done', 'Bracket Reset wird gespielt, wenn Verliererbaum-Sieger das Finale gewinnt');
  ok(BP.ranking(t).finished, 'Turnier nach Bracket Reset beendet');
  // Korrektur des Finals → Reset entfällt
  const f = t.matches.find((x) => x.id === 'F');
  const dropped = BP.setResult(t, 'F', { winner: f.result.teamA });
  R = BP.resolve(t);
  ok(dropped.includes('R') && R.get('R').status === 'skipped', 'Korrektur des Finals verwirft Entscheidungsspiel');
}

/* ---------------- Gruppenphase + K.O. ---------------- */
for (const [n, g, a] of [[5, 2, 2], [8, 2, 2], [11, 3, 2], [8, 4, 1]]) {
  section('Gruppen + K.O. mit ' + n + ' Teams, ' + g + ' Gruppen, ' + a + ' weiter');
  const t = BP.createTournament(teams(n), { mode: 'groups', groupCount: g, advancePerGroup: a, thirdPlace: true });
  const sizes = t.groups.map((x) => x.teamIds.length);
  ok(Math.max(...sizes) - Math.min(...sizes) <= 1, 'Gruppen gleichmäßig: ' + sizes.join('/'));
  const gm = t.matches.filter((m) => m.bracket === 'G');
  const expected = sizes.reduce((s, k) => s + k * (k - 1) / 2, 0);
  ok(gm.length === expected, 'Jeder gegen Jeden: ' + gm.length + ' Gruppenspiele');
  // Jedes Paar genau einmal
  const pairs = new Set(gm.map((m) => [m.a.team, m.b.team].sort().join('-')));
  ok(pairs.size === gm.length, 'keine doppelte Paarung');
  let R = BP.resolve(t);
  ok(t.matches.filter((m) => m.bracket === 'W').every((m) => R.get(m.id).status === 'waiting' || R.get(m.id).status === 'void'), 'K.O.-Baum wartet auf Gruppen');
  // Gruppen spielen: kleinerer Index gewinnt immer
  const favor = (x, y) => Number(x.slice(1)) < Number(y.slice(1));
  R = playAll(t, rng(n), { favor, tables: 3 });
  const rk = BP.ranking(t);
  ok(rk.finished, 'Turnier beendet, Sieger ' + rk.champion);
  ok(rk.champion === 'T1', 'stärkstes Team (T1) gewinnt bei deterministischen Ergebnissen');
  const firstRound = t.matches.filter((m) => m.bracket === 'W' && m.round === 1);
  const adv = new Set();
  firstRound.forEach((m) => { const i = R.get(m.id); [i.a, i.b].forEach((x) => BP.isRealTeam(x) && adv.add(x)); });
  ok(adv.size === g * a, (g * a) + ' Teams im K.O.-Baum');
  t.groups.forEach((grp) => {
    const st = R.standing(grp.id);
    const top = st.rows.slice(0, a).map((r) => r.team);
    ok(top.every((x) => adv.has(x)), 'Gruppe ' + grp.id + ': Top ' + a + ' weiter (' + top.join(', ') + ')');
  });
  // Korrektur eines Gruppenspiels, das die Tabelle ändert → K.O.-Ergebnisse verworfen
  const grpA = t.groups[0];
  const topA = R.standing(grpA.id).rows[0].team;
  const lastA = R.standing(grpA.id).rows[grpA.teamIds.length - 1].team;
  const gMatch = t.matches.find((m) => m.bracket === 'G' && m.result && [m.result.teamA, m.result.teamB].includes(topA));
  const opp = gMatch.result.teamA === topA ? gMatch.result.teamB : gMatch.result.teamA;
  const dropped = BP.setResult(t, gMatch.id, { winner: opp, cupsA: 0, cupsB: 0 });
  ok(Array.isArray(dropped), 'Gruppenkorrektur möglich (' + dropped.length + ' K.O.-Spiele verworfen, Gruppe ' + grpA.id + ' letzter: ' + lastA + ')');
}

/* ---------------- Sonstiges ---------------- */
section('Validierung & Sonderfälle');
ok(BP.validateSettings(1, { mode: 'ko' }) !== null, '1 Team wird abgelehnt');
ok(BP.validateSettings(5, { mode: 'groups', groupCount: 3, advancePerGroup: 1 }) !== null, '5 Teams in 3 Gruppen abgelehnt');
ok(BP.validateSettings(8, { mode: 'groups', groupCount: 2, advancePerGroup: 5 }) !== null, 'zu viele Weiterkommende abgelehnt');
{
  const t = BP.createTournament(teams(2), { mode: 'ko' });
  playAll(t, rng(9));
  ok(BP.ranking(t).finished, '2 Teams K.O. funktioniert');
  const t3 = BP.createTournament(teams(3), { mode: 'double' });
  playAll(t3, rng(9));
  ok(BP.ranking(t3).finished, '3 Teams Double Elimination funktioniert');
}
{
  // Tischwechsel: Tischanzahl reduzieren gibt Tische frei
  const t = BP.createTournament(teams(8), { mode: 'ko' });
  BP.assignTables(t, 4);
  ok(t.matches.filter((m) => m.table != null).length === 4, '4 Tische → 4 Spiele laufen');
  BP.assignTables(t, 2);
  ok(t.matches.filter((m) => m.table != null).length === 2, 'auf 2 Tische reduziert → 2 Spiele laufen');
  const q = BP.queue(t);
  ok(q.playing.length === 2 && q.next.length === 2, 'Warteschlange: 2 laufen, 2 als Nächstes');
  ok(q.playing[0].match.table === 1 && q.playing[1].match.table === 2, 'Tische 1 und 2 belegt');
}
{
  // Becher → Sieger ableiten, Unentschieden ohne Sieger abgelehnt
  const t = BP.createTournament(teams(4), { mode: 'ko' });
  const m = t.matches[0];
  let threw = false;
  try { BP.setResult(t, m.id, { cupsA: 2, cupsB: 2 }); } catch (e) { threw = true; }
  ok(threw, 'Gleichstand ohne Sieger wird abgelehnt');
  BP.setResult(t, m.id, { cupsA: 0, cupsB: 3, overtime: true });
  const i = BP.resolve(t).get(m.id);
  ok(i.winner === i.b, 'Sieger aus Bechern abgeleitet');
  const st = BP.stats(t).get(i.b);
  ok(st.diff === 3 && st.ot === 1, 'Statistik: Becherdifferenz +3, 1× Overtime');
}

/* ---------------- Faire Teams (Sterne) ---------------- */
section('Faire Teams: 4 × ★★★ + 4 × ★ in 2er-Teams');
{
  const ps = [];
  for (let i = 0; i < 4; i++) ps.push({ id: 'S' + i, stars: 3 }, { id: 'W' + i, stars: 1 });
  let allMixed = true;
  const pairings = new Set();
  for (let run = 0; run < 200; run++) {
    const g = BP.balancedGroups(ps, [2, 2, 2, 2], rng(run + 1));
    g.forEach((t) => {
      const st = t.map((id) => ps.find((p) => p.id === id).stars).sort();
      if (st.join() !== '1,3') allMixed = false;
    });
    pairings.add(g.map((t) => t.slice().sort().join('+')).sort().join(' | '));
  }
  ok(allMixed, 'in 200 Läufen hat jedes Team genau einen ★★★ und einen ★');
  ok(pairings.size > 10, 'trotzdem zufällig: ' + pairings.size + ' verschiedene Paarungen');
}
for (const [n, size] of [[10, 2], [16, 2], [22, 2], [15, 3], [24, 3]]) {
  section('Faire Teams: ' + n + ' Spieler, ' + size + 'er-Teams, zufällige Sterne');
  let good = true, worst = 0;
  for (let run = 0; run < 150; run++) {
    const r = rng(run * 7 + n);
    const ps = Array.from({ length: n }, (_, i) => ({ id: 'P' + i, stars: 1 + Math.floor(r() * 3) }));
    const sizes = Array.from({ length: n / size }, () => size);
    const g = BP.balancedGroups(ps, sizes, r);
    const flat = g.flat();
    if (flat.length !== n || new Set(flat).size !== n) good = false;
    if (g.some((t, i) => t.length !== sizes[i])) good = false;
    const sums = g.map((t) => t.reduce((s, id) => s + ps.find((p) => p.id === id).stars, 0));
    worst = Math.max(worst, Math.max(...sums) - Math.min(...sums));
  }
  ok(good, 'alle Spieler genau einmal verteilt, Teamgrößen stimmen');
  ok(worst <= 2, 'größter Stärke-Unterschied zwischen Teams: ' + worst + ' (erlaubt ≤ 2)');
}
{
  section('Faire Teams: ungleiche Teamgrößen (13 Spieler → 5×2 + 1×3)');
  const r = rng(5);
  const ps = Array.from({ length: 13 }, (_, i) => ({ id: 'P' + i, stars: (i % 3) + 1 }));
  const g = BP.balancedGroups(ps, [3, 2, 2, 2, 2, 2], r);
  ok(g.map((t) => t.length).join() === '3,2,2,2,2,2', 'Teamgrößen eingehalten');
  ok(new Set(g.flat()).size === 13, 'alle 13 Spieler verteilt');
}

console.log('\n' + passed + ' bestanden, ' + failed + ' fehlgeschlagen');
process.exit(failed ? 1 : 0);
