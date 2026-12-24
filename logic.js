/* Bierpong-Turnier – Turnier-Engine (ohne DOM).
 * Läuft im Browser (window.BP) und in Node (module.exports) für Tests.
 *
 * Kernidee: Gespeichert werden nur Ergebnisse. Welche Teams in einem Spiel
 * stehen, wird immer aus den Slot-Verweisen berechnet (resolve). Dadurch
 * rücken Sieger automatisch vor und Korrekturen wirken sich korrekt aus.
 */
(function (root, factory) {
  const BP = factory();
  if (typeof module === 'object' && module.exports) module.exports = BP;
  else root.BP = BP;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BYE = '__BYE__';
  let counter = 0;

  function uid(prefix) {
    counter = (counter + 1) % 1e6;
    return (prefix || 'id') + '_' + Date.now().toString(36) + counter.toString(36) +
      Math.random().toString(36).slice(2, 6);
  }

  function nextPow2(n) { let p = 1; while (p < n) p *= 2; return p; }

  /** Standard-Setzliste: Größe 8 → [1,8,4,5,2,7,3,6] */
  function seedOrder(size) {
    let order = [1];
    while (order.length < size) {
      const n = order.length * 2;
      const next = [];
      for (const s of order) next.push(s, n + 1 - s);
      order = next;
    }
    return order;
  }

  function shuffle(arr, rnd) {
    const a = arr.slice();
    const r = rnd || Math.random;
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function mkMatch(props) {
    return Object.assign({
      id: null, bracket: 'W', round: 1, pos: 0, sub: 0, prio: 1,
      a: null, b: null, result: null, table: null, startedAt: null
    }, props);
  }

  /* ---------- Aufbau der Bäume ---------- */

  /** K.O.-Baum aus Setz-Slots. Gibt Runden (Array von Arrays) zurück. */
  function buildSingle(matches, seedSlots, bracket) {
    const P = nextPow2(Math.max(2, seedSlots.length));
    const k = Math.log2(P);
    const order = seedOrder(P);
    const slotFor = (s) => (s <= seedSlots.length ? seedSlots[s - 1] : { bye: true });
    const rounds = [];
    let prev = [];
    for (let r = 1; r <= k; r++) {
      const count = P / Math.pow(2, r);
      const cur = [];
      for (let i = 0; i < count; i++) {
        let a, b;
        if (r === 1) { a = slotFor(order[2 * i]); b = slotFor(order[2 * i + 1]); }
        else {
          a = { from: prev[2 * i].id, take: 'winner' };
          b = { from: prev[2 * i + 1].id, take: 'winner' };
        }
        const m = mkMatch({ id: bracket + r + '-' + i, bracket, round: r, pos: i, a, b, prio: r });
        cur.push(m);
        matches.push(m);
      }
      rounds.push(cur);
      prev = cur;
    }
    return rounds;
  }

  function addThirdPlace(matches, rounds, prio) {
    const k = rounds.length;
    if (k < 2) return;
    const semis = rounds[k - 2];
    matches.push(mkMatch({
      id: 'P3', bracket: 'P3', round: 1, pos: 0, prio: prio,
      a: { from: semis[0].id, take: 'loser' },
      b: { from: semis[1].id, take: 'loser' }
    }));
  }

  function buildDouble(matches, seedSlots) {
    const W = buildSingle(matches, seedSlots, 'W');
    const k = W.length;
    // Prioritäten so, dass die Reihenfolge an den Tischen zeitlich passt
    W.forEach((round, r) => round.forEach((m) => { m.prio = 2 * (r + 1) - 1; }));
    const L = [];
    const addL = (round, i, a, b) => {
      const m = mkMatch({ id: 'L' + round + '-' + i, bracket: 'L', round, pos: i, a, b, prio: round + 1.5 });
      matches.push(m);
      return m;
    };
    if (k >= 2) {
      const r1 = [];
      for (let i = 0; i < W[0].length / 2; i++) {
        r1.push(addL(1, i, { from: W[0][2 * i].id, take: 'loser' }, { from: W[0][2 * i + 1].id, take: 'loser' }));
      }
      L.push(r1);
      for (let j = 1; j <= k - 1; j++) {
        const prevL = L[L.length - 1];
        const wl = W[j];
        const n = wl.length;
        const rev = j % 2 === 1; // abwechselnd kreuzen, um frühe Wiederholungsspiele zu vermeiden
        const cur = [];
        const roundNo = L.length + 1;
        for (let i = 0; i < n; i++) {
          cur.push(addL(roundNo, i, { from: prevL[i].id, take: 'winner' },
            { from: wl[rev ? n - 1 - i : i].id, take: 'loser' }));
        }
        L.push(cur);
        if (j < k - 1) {
          const cur2 = [];
          const roundNo2 = L.length + 1;
          for (let i = 0; i < n / 2; i++) {
            cur2.push(addL(roundNo2, i, { from: cur[2 * i].id, take: 'winner' }, { from: cur[2 * i + 1].id, take: 'winner' }));
          }
          L.push(cur2);
        }
      }
    }
    const wFinal = W[k - 1][0];
    const lbChamp = L.length ? { from: L[L.length - 1][0].id, take: 'winner' } : { from: wFinal.id, take: 'loser' };
    matches.push(mkMatch({ id: 'F', bracket: 'F', round: 1, prio: 1000, a: { from: wFinal.id, take: 'winner' }, b: lbChamp }));
    // Entscheidungsspiel nur nötig, wenn der Sieger aus dem Verliererbaum das Finale gewinnt
    matches.push(mkMatch({ id: 'R', bracket: 'R', round: 1, prio: 1001, conditional: true,
      a: { from: 'F', take: 'winner' }, b: { from: 'F', take: 'loser' } }));
  }

  function roundRobin(ids) {
    const arr = ids.slice();
    if (arr.length % 2) arr.push(null);
    const n = arr.length;
    const rounds = [];
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        const a = arr[i], b = arr[n - 1 - i];
        if (a && b) pairs.push(r % 2 ? [b, a] : [a, b]);
      }
      rounds.push(pairs);
      arr.splice(1, 0, arr.pop());
    }
    return rounds;
  }

  const GROUP_NAMES = 'ABCDEFGHIJKLMNOP'.split('');

  function validateSettings(teamCount, s) {
    if (teamCount < 2) return 'Mindestens 2 Teams nötig.';
    if (s.mode === 'double' && teamCount < 3) return 'Double Elimination braucht mindestens 3 Teams.';
    if (s.mode === 'groups') {
      const g = s.groupCount | 0, a = s.advancePerGroup | 0;
      if (g < 1) return 'Mindestens 1 Gruppe.';
      if (teamCount < g * 2) return 'Zu wenige Teams für ' + g + ' Gruppen (mind. 2 pro Gruppe).';
      const minSize = Math.floor(teamCount / g);
      if (a < 1) return 'Mindestens 1 Team pro Gruppe muss weiterkommen.';
      if (a > minSize) return 'Es können höchstens ' + minSize + ' Teams pro Gruppe weiterkommen.';
      if (g * a < 2) return 'Es müssen insgesamt mindestens 2 Teams weiterkommen.';
    }
    return null;
  }

  /**
   * Neues Turnier. teamIds in Setzreihenfolge (vorher mischen, wenn gewünscht).
   * settings: { mode: 'ko'|'double'|'groups', thirdPlace, groupCount, advancePerGroup }
   */
  function createTournament(teamIds, settings) {
    const s = Object.assign({ mode: 'ko', thirdPlace: true, groupCount: 2, advancePerGroup: 2 }, settings || {});
    const err = validateSettings(teamIds.length, s);
    if (err) throw new Error(err);
    const t = { id: uid('t'), mode: s.mode, thirdPlace: !!s.thirdPlace, createdAt: Date.now(),
      teamIds: teamIds.slice(), groups: [], matches: [] };
    const seeds = teamIds.map((id) => ({ team: id }));
    if (s.mode === 'ko') {
      const rounds = buildSingle(t.matches, seeds, 'W');
      if (t.thirdPlace && teamIds.length >= 4) addThirdPlace(t.matches, rounds, rounds.length - 0.5);
    } else if (s.mode === 'double') {
      buildDouble(t.matches, seeds);
    } else if (s.mode === 'groups') {
      const g = s.groupCount, adv = s.advancePerGroup;
      t.advancePerGroup = adv;
      for (let i = 0; i < g; i++) t.groups.push({ id: GROUP_NAMES[i], name: GROUP_NAMES[i], teamIds: [] });
      // Schlangen-Verteilung
      teamIds.forEach((id, i) => {
        const row = Math.floor(i / g), col = i % g;
        t.groups[row % 2 ? g - 1 - col : col].teamIds.push(id);
      });
      t.groups.forEach((grp, gi) => {
        roundRobin(grp.teamIds).forEach((pairs, r) => {
          pairs.forEach((p, i) => {
            t.matches.push(mkMatch({ id: 'G' + grp.id + (r + 1) + '-' + i, bracket: 'G', group: grp.id,
              round: r + 1, pos: i, sub: gi, prio: r + 1, a: { team: p[0] }, b: { team: p[1] } }));
          });
        });
      });
      const koSeeds = [];
      for (let rank = 1; rank <= adv; rank++) {
        t.groups.forEach((grp) => koSeeds.push({ group: grp.id, rank }));
      }
      const rounds = buildSingle(t.matches, koSeeds, 'W');
      rounds.forEach((round) => round.forEach((m) => { m.prio += 100; }));
      if (t.thirdPlace && koSeeds.length >= 4) addThirdPlace(t.matches, rounds, 100 + rounds.length - 0.5);
    }
    return t;
  }

  /* ---------- Auflösen (wer spielt, wer hat gewonnen) ---------- */

  function resultCupsFor(res, team) {
    if (!res) return null;
    if (res.teamA === team) return res.cupsA;
    if (res.teamB === team) return res.cupsB;
    return null;
  }

  /**
   * Berechnet für jedes Spiel: a, b (Team-ID | BYE | null = noch offen),
   * winner, loser, status: waiting | ready | done | bye | void | skipped
   */
  function resolve(t) {
    const byId = new Map(t.matches.map((m) => [m.id, m]));
    const memo = new Map();
    const groupMemo = new Map();

    function slotTeam(slot) {
      if (!slot) return null;
      if (slot.bye) return BYE;
      if (slot.team) return slot.team;
      if (slot.from) {
        const r = info(byId.get(slot.from));
        return slot.take === 'winner' ? r.winner : r.loser;
      }
      if (slot.group != null) {
        const st = standing(slot.group);
        if (!st.complete) return null;
        const row = st.rows[slot.rank - 1];
        return row ? row.team : BYE;
      }
      return null;
    }

    function info(m) {
      if (memo.has(m.id)) return memo.get(m.id);
      const res = { id: m.id, a: null, b: null, winner: null, loser: null, status: 'waiting' };
      if (m.conditional) {
        const f = info(byId.get(m.a.from));
        if (f.status === 'done' || f.status === 'bye') {
          if (f.winner === f.a) {
            res.a = res.b = res.winner = res.loser = BYE;
            res.status = 'skipped';
            memo.set(m.id, res);
            return res;
          }
        }
      }
      const A = slotTeam(m.a), B = slotTeam(m.b);
      res.a = A; res.b = B;
      if (A === null || B === null) res.status = 'waiting';
      else if (A === BYE && B === BYE) { res.winner = res.loser = BYE; res.status = 'void'; }
      else if (A === BYE) { res.winner = B; res.loser = BYE; res.status = 'bye'; }
      else if (B === BYE) { res.winner = A; res.loser = BYE; res.status = 'bye'; }
      else if (m.result && m.result.teamA === A && m.result.teamB === B &&
               (m.result.winner === A || m.result.winner === B)) {
        res.winner = m.result.winner;
        res.loser = res.winner === A ? B : A;
        res.status = 'done';
      } else res.status = 'ready';
      memo.set(m.id, res);
      return res;
    }

    function standing(gid) {
      if (groupMemo.has(gid)) return groupMemo.get(gid);
      const grp = (t.groups || []).find((g) => g.id === gid);
      const out = { complete: false, rows: [] };
      if (!grp) { groupMemo.set(gid, out); return out; }
      const rows = new Map(grp.teamIds.map((id, i) => [id, { team: id, idx: i, played: 0, wins: 0, losses: 0, diff: 0, cupsLeft: 0 }]));
      const gm = t.matches.filter((m) => m.bracket === 'G' && m.group === gid);
      let complete = true;
      const h2h = new Map();
      gm.forEach((m) => {
        const r = info(m);
        if (r.status !== 'done') { complete = false; return; }
        const w = rows.get(r.winner), l = rows.get(r.loser);
        w.played++; l.played++; w.wins++; l.losses++;
        h2h.set(r.winner + '>' + r.loser, true);
        const cw = resultCupsFor(m.result, r.winner), cl = resultCupsFor(m.result, r.loser);
        if (cw != null && cl != null) { w.diff += cw - cl; l.diff += cl - cw; w.cupsLeft += cw; l.cupsLeft += cl; }
      });
      out.complete = complete;
      out.rows = Array.from(rows.values()).sort((x, y) =>
        (y.wins - x.wins) || (y.diff - x.diff) ||
        (h2h.has(x.team + '>' + y.team) ? -1 : h2h.has(y.team + '>' + x.team) ? 1 : 0) ||
        (y.cupsLeft - x.cupsLeft) || (x.idx - y.idx));
      groupMemo.set(gid, out);
      return out;
    }

    const map = new Map();
    t.matches.forEach((m) => map.set(m.id, info(m)));
    map.standing = standing;
    return map;
  }

  /** Entfernt Ergebnisse, die nicht mehr zu den (berechneten) Teams passen. */
  function normalize(t) {
    const dropped = [];
    for (let guard = 0; guard < 1000; guard++) {
      const R = resolve(t);
      let changed = false;
      t.matches.forEach((m) => {
        if (!m.result) return;
        const i = R.get(m.id);
        if (i.a !== m.result.teamA || i.b !== m.result.teamB) {
          m.result = null;
          dropped.push(m.id);
          changed = true;
        }
      });
      if (!changed) break;
    }
    return dropped;
  }

  /**
   * Ergebnis setzen oder korrigieren.
   * data: { winner?, cupsA?, cupsB?, overtime? } – winner wird aus Bechern abgeleitet, falls nicht angegeben.
   * Gibt die IDs der Folgespiele zurück, deren Ergebnis dadurch verworfen wurde.
   */
  function setResult(t, matchId, data) {
    const m = t.matches.find((x) => x.id === matchId);
    if (!m) throw new Error('Spiel nicht gefunden');
    const R = resolve(t);
    const i = R.get(matchId);
    if (i.status !== 'ready' && i.status !== 'done') throw new Error('Spiel ist nicht spielbar');
    const cupsA = data.cupsA == null || data.cupsA === '' ? null : Number(data.cupsA);
    const cupsB = data.cupsB == null || data.cupsB === '' ? null : Number(data.cupsB);
    let winner = data.winner;
    if (!winner && cupsA != null && cupsB != null && cupsA !== cupsB) winner = cupsA > cupsB ? i.a : i.b;
    if (winner !== i.a && winner !== i.b) throw new Error('Bitte einen Sieger wählen');
    m.result = { teamA: i.a, teamB: i.b, winner, cupsA, cupsB, overtime: !!data.overtime, at: Date.now() };
    m.table = null;
    return normalize(t);
  }

  function clearResult(t, matchId) {
    const m = t.matches.find((x) => x.id === matchId);
    if (!m || !m.result) return [];
    m.result = null;
    return normalize(t);
  }

  /** Wie viele bereits gespielte Folgespiele würden durch diese Änderung verworfen? */
  function impactOf(t, matchId, data) {
    const copy = JSON.parse(JSON.stringify(t));
    try { return setResult(copy, matchId, data).length; } catch (e) { return 0; }
  }

  /* ---------- Tische ---------- */

  function isRealTeam(x) { return x && x !== BYE; }

  /** Weist bereite Spiele automatisch freien Tischen zu (mutiert t). */
  function assignTables(t, tableCount) {
    const n = Math.max(1, tableCount | 0);
    const R = resolve(t);
    const busyTables = new Set();
    const busyTeams = new Set();
    t.matches.forEach((m) => {
      if (m.table == null) return;
      const i = R.get(m.id);
      if (i.status !== 'ready' || m.table > n || busyTables.has(m.table)) { m.table = null; m.startedAt = null; return; }
      busyTables.add(m.table);
      busyTeams.add(i.a); busyTeams.add(i.b);
    });
    const ready = t.matches
      .filter((m) => m.table == null && R.get(m.id).status === 'ready')
      .sort(compareOrder);
    for (const m of ready) {
      if (busyTables.size >= n) break;
      const i = R.get(m.id);
      if (busyTeams.has(i.a) || busyTeams.has(i.b)) continue;
      let tab = 1;
      while (busyTables.has(tab)) tab++;
      m.table = tab;
      m.startedAt = Date.now();
      busyTables.add(tab);
      busyTeams.add(i.a); busyTeams.add(i.b);
    }
    return t;
  }

  function compareOrder(x, y) {
    return (x.prio - y.prio) || (x.round - y.round) || (x.pos - y.pos) || (x.sub - y.sub);
  }

  /** Läuft gerade / als Nächstes / wartet auf Vorgänger */
  function queue(t) {
    const R = resolve(t);
    const playing = [], next = [], later = [];
    t.matches.slice().sort(compareOrder).forEach((m) => {
      const i = R.get(m.id);
      if (i.status === 'ready') (m.table != null ? playing : next).push({ match: m, info: i });
      else if (i.status === 'waiting') later.push({ match: m, info: i });
    });
    playing.sort((a, b) => a.match.table - b.match.table);
    return { playing, next, later };
  }

  /* ---------- Auswertung ---------- */

  function finalMatchOf(t) {
    if (t.mode === 'double') return null;
    const w = t.matches.filter((m) => m.bracket === 'W');
    const k = Math.max.apply(null, w.map((m) => m.round));
    return w.find((m) => m.round === k);
  }

  function champion(t, R) {
    R = R || resolve(t);
    if (t.mode === 'double') {
      const r = R.get('R');
      if (r.status === 'skipped') return R.get('F').winner;
      if (r.status === 'done') return r.winner;
      return null;
    }
    const f = R.get(finalMatchOf(t).id);
    return isRealTeam(f.winner) ? f.winner : null;
  }

  function stats(t, R) {
    R = R || resolve(t);
    const rows = new Map(t.teamIds.map((id) => [id, { team: id, played: 0, wins: 0, losses: 0, cupsLeft: 0, cupsAgainst: 0, diff: 0, ot: 0 }]));
    t.matches.forEach((m) => {
      const i = R.get(m.id);
      if (i.status !== 'done') return;
      const w = rows.get(i.winner), l = rows.get(i.loser);
      if (!w || !l) return;
      w.played++; l.played++; w.wins++; l.losses++;
      if (m.result.overtime) { w.ot++; l.ot++; }
      const cw = resultCupsFor(m.result, i.winner), cl = resultCupsFor(m.result, i.loser);
      if (cw != null && cl != null) {
        w.cupsLeft += cw; w.cupsAgainst += cl; w.diff += cw - cl;
        l.cupsLeft += cl; l.cupsAgainst += cw; l.diff += cl - cw;
      }
    });
    return rows;
  }

  /**
   * Platzierungen. Fertiges Turnier: aus dem Baum (Ausscheide-Runde), sonst nach Bilanz.
   * Gibt [{ team, place, ...stats }] sortiert zurück.
   */
  function ranking(t) {
    const R = resolve(t);
    const st = stats(t, R);
    const champ = champion(t, R);
    const elim = new Map(t.teamIds.map((id) => [id, 0]));
    if (champ) {
      t.matches.forEach((m) => {
        const i = R.get(m.id);
        if (!isRealTeam(i.loser) || (i.status !== 'done' && i.status !== 'bye')) return;
        let v = null;
        if (m.bracket === 'W' && t.mode !== 'double') v = m.round;
        else if (m.bracket === 'L') v = m.round;
        else if (m.bracket === 'F' || m.bracket === 'R') v = 1000;
        if (v != null) elim.set(i.loser, Math.max(elim.get(i.loser), v));
      });
      const p3 = R.get('P3');
      if (p3 && (p3.status === 'done' || p3.status === 'bye')) {
        const k = finalMatchOf(t).round;
        if (isRealTeam(p3.winner)) elim.set(p3.winner, k - 1 + 0.6);
        if (isRealTeam(p3.loser)) elim.set(p3.loser, k - 1 + 0.3);
      }
      if (t.mode === 'groups') {
        const advanced = new Set();
        t.matches.forEach((m) => {
          if (m.bracket !== 'W' || m.round !== 1) return;
          const i = R.get(m.id);
          [i.a, i.b].forEach((x) => isRealTeam(x) && advanced.add(x));
        });
        t.groups.forEach((g) => {
          R.standing(g.id).rows.forEach((row, idx) => {
            if (!advanced.has(row.team)) elim.set(row.team, -(idx + 1));
          });
        });
      }
      elim.set(champ, Infinity);
    }
    const rows = t.teamIds.map((id) => Object.assign({ elim: elim.get(id) }, st.get(id)));
    rows.sort((x, y) => (y.elim - x.elim) || (y.wins - x.wins) || (y.diff - x.diff) || (x.losses - y.losses));
    rows.forEach((r, idx) => {
      const prev = rows[idx - 1];
      const same = prev && (champ ? prev.elim === r.elim : (prev.wins === r.wins && prev.diff === r.diff && prev.losses === r.losses));
      r.place = same ? prev.place : idx + 1;
    });
    return { finished: !!champ, champion: champ, rows };
  }

  function roundLabel(t, m) {
    if (m.bracket === 'G') return 'Gruppe ' + m.group + ' · Runde ' + m.round;
    if (m.bracket === 'P3') return 'Spiel um Platz 3';
    if (m.bracket === 'F') return 'Finale';
    if (m.bracket === 'R') return 'Entscheidungsspiel';
    const same = t.matches.filter((x) => x.bracket === m.bracket);
    const k = Math.max.apply(null, same.map((x) => x.round));
    if (m.bracket === 'L') return m.round === k ? 'Verlierer-Finale' : 'Verlierer-Runde ' + m.round;
    if (t.mode === 'double') return m.round === k ? 'Gewinner-Finale' : 'Gewinner-Runde ' + m.round;
    const fromEnd = k - m.round;
    return ['Finale', 'Halbfinale', 'Viertelfinale', 'Achtelfinale'][fromEnd] || ('Runde ' + m.round);
  }

  function slotLabel(t, slot) {
    if (!slot) return '?';
    if (slot.bye) return 'Freilos';
    if (slot.group != null) return slot.rank + '. Gruppe ' + slot.group;
    if (slot.from) {
      const m = t.matches.find((x) => x.id === slot.from);
      const short = m ? shortLabel(t, m) : slot.from;
      return (slot.take === 'winner' ? 'Sieger ' : 'Verlierer ') + short;
    }
    return '?';
  }

  function shortLabel(t, m) {
    if (m.bracket === 'F') return 'Finale';
    if (m.bracket === 'G') return 'Gr. ' + m.group + ' R' + m.round;
    const prefix = m.bracket === 'L' ? 'VR' : (t.mode === 'double' ? 'GR' : 'R');
    return prefix + m.round + '·' + (m.pos + 1);
  }

  /**
   * Faire Teams: players = [{ id, stars }], sizes = Teamgrößen (z. B. [2,2,2,2]).
   * Stärkste zuerst (gleiche Sterne zufällig), jeweils ins Team mit der niedrigsten
   * Durchschnittsstärke, das noch Platz hat (Gleichstand zufällig).
   * Gibt Arrays von Spieler-IDs zurück, in der Reihenfolge von sizes.
   */
  function balancedGroups(players, sizes, rnd) {
    const r = rnd || Math.random;
    const sorted = shuffle(players, r).sort((a, b) => (b.stars || 2) - (a.stars || 2));
    const teams = sizes.map((size) => ({ size, ids: [], sum: 0 }));
    sorted.forEach((p) => {
      let best = [], bestVal = Infinity;
      teams.forEach((t) => {
        if (t.ids.length >= t.size) return;
        const val = t.sum / t.size;
        if (val < bestVal - 1e-9) { bestVal = val; best = [t]; }
        else if (Math.abs(val - bestVal) < 1e-9) best.push(t);
      });
      const t = best[Math.floor(r() * best.length)];
      t.ids.push(p.id);
      t.sum += p.stars || 2;
    });
    return teams.map((t) => t.ids);
  }

  return {
    BYE, uid, shuffle, balancedGroups, nextPow2, seedOrder, roundRobin, validateSettings,
    createTournament, resolve, normalize, setResult, clearResult, impactOf,
    assignTables, queue, champion, stats, ranking, roundLabel, slotLabel, shortLabel,
    isRealTeam, compareOrder
  };
});
