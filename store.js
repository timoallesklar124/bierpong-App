/* Bierpong-Turnier – Speichern/Laden (localStorage), Export/Import */
(function (root) {
  'use strict';
  const KEY = 'bierpong.v1';
  const UNDO_LIMIT = 30;

  const DEFAULT_RULES = [
    ['Aufbau', '10 Becher pro Seite als Pyramide (4-3-2-1). Becher mit Wasser oder Bier füllen.'],
    ['Werfen', 'Ellbogen bleibt beim Wurf hinter der Tischkante. Jede Person im Team wirft einmal pro Runde.'],
    ['Treffer', 'Getroffener Becher wird ausgetrunken und vom Tisch genommen.'],
    ['Bounce', 'Ein aufgesetzter Ball zählt 2 Becher, darf aber vom Gegner abgewehrt werden.'],
    ['Re-Racks', '2 Re-Racks pro Spiel und Team, z. B. bei 6, 3 oder 2 übrigen Bechern.'],
    ['Balls back', 'Treffen beide im Team in derselben Runde, gibt es beide Bälle zurück.'],
    ['Bombe', 'Beide Bälle im selben Becher: 3 Becher müssen weg (der getroffene + 2 nach Wahl).'],
    ['Nachwurf', 'Fällt der letzte Becher, darf das andere Team so lange werfen, bis es danebenwirft.'],
    ['Overtime', 'Gleichstand nach dem Nachwurf → Verlängerung mit 3 Bechern (2-1). Wer zuerst alle trifft, gewinnt.'],
    ['Fair Play', 'Streitfälle entscheidet die Turnierleitung. Keine Ablenkung durch Berühren des Tisches.']
  ];

  function defaultRules() {
    return DEFAULT_RULES.map((r, i) => ({ id: 'r' + i + '_' + Date.now().toString(36), title: r[0], text: r[1] }));
  }

  function defaults() {
    return {
      version: 1,
      players: [],
      teams: [],
      settings: { teamSize: 2, oddMode: 'bigger', tables: 2, mode: 'ko', thirdPlace: true, cups: 10,
        groupCount: 2, advancePerGroup: 2, shuffleSeeds: true, balanceTeams: false, newStars: 2 },
      rules: defaultRules(),
      tournament: null,
      undo: [],
      history: [],
      ui: { tab: 'players', zoom: 1 }
    };
  }

  function migrate(s) {
    const d = defaults();
    const out = Object.assign({}, d, s);
    out.settings = Object.assign({}, d.settings, s.settings || {});
    out.ui = Object.assign({}, d.ui, s.ui || {});
    if (!Array.isArray(out.players)) out.players = [];
    out.players.forEach((p) => { if (![1, 2, 3].includes(p.stars)) p.stars = 2; });
    if (!Array.isArray(out.teams)) out.teams = [];
    if (!Array.isArray(out.rules)) out.rules = defaultRules();
    if (!Array.isArray(out.undo)) out.undo = [];
    if (!Array.isArray(out.history)) out.history = [];
    out.version = 1;
    return out;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaults();
      return migrate(JSON.parse(raw));
    } catch (e) {
      console.warn('Laden fehlgeschlagen', e);
      return defaults();
    }
  }

  function save(state) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      // Speicher voll? Rückgängig-Verlauf kürzen und nochmal versuchen
      if (state.undo && state.undo.length) {
        state.undo = state.undo.slice(-5);
        try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch (e2) { /* egal */ }
      }
      console.warn('Speichern fehlgeschlagen', e);
      return false;
    }
  }

  /** Schnappschuss vor einer Änderung (nur Turnier + Teams, das reicht für Ergebnisse) */
  function pushUndo(state, label) {
    state.undo.push({ label, at: Date.now(), tournament: JSON.stringify(state.tournament), teams: JSON.stringify(state.teams) });
    if (state.undo.length > UNDO_LIMIT) state.undo.splice(0, state.undo.length - UNDO_LIMIT);
  }

  function popUndo(state) {
    const snap = state.undo.pop();
    if (!snap) return null;
    state.tournament = JSON.parse(snap.tournament);
    state.teams = JSON.parse(snap.teams);
    return snap;
  }

  function exportData(state) {
    const copy = Object.assign({}, state, { undo: [] });
    return JSON.stringify({ app: 'bierpong-turnier', exportedAt: new Date().toISOString(), data: copy }, null, 2);
  }

  function importData(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch (e) { throw new Error('Die Datei ist kein gültiges JSON.'); }
    const data = parsed && parsed.app === 'bierpong-turnier' ? parsed.data : parsed;
    if (!data || !Array.isArray(data.players) || !Array.isArray(data.teams)) {
      throw new Error('Das ist keine Bierpong-Turnier-Sicherung.');
    }
    return migrate(data);
  }

  root.Store = { load, save, defaults, defaultRules, pushUndo, popUndo, exportData, importData, KEY };
})(typeof self !== 'undefined' ? self : this);
