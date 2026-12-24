/* Bierpong-Turnier – Oberfläche */
(function () {
  'use strict';

  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));

  // Home-Bildschirm-App (ältere iOS-Versionen kennen display-mode nicht)
  if (navigator.standalone) document.documentElement.classList.add('standalone');

  let S = Store.load();
  const ui = {
    tab: S.ui.tab || 'players',
    page: null,              // 'rules' | 'podium'
    manual: false,           // Teams manuell bilden
    selected: null,          // ausgewählter Spieler (manuell)
    shuffling: false,
    popTeams: false,
    newPlayer: null,
    showStars: false,        // Sterne im Spieler-Tab sichtbar (Diskret-Modus)
    sheet: null              // Zustand des Spiel-Sheets
  };

  const COLORS = ['#ff3d7f', '#ffb020', '#22d3ee', '#3ee08a', '#a78bfa', '#f472b6', '#fb923c', '#38bdf8',
    '#facc15', '#4ade80', '#e879f9', '#f87171', '#2dd4bf', '#818cf8', '#fbbf24', '#60a5fa'];

  const FUNNY = ['Die Becherbezwinger', 'Hopfenhelden', 'Die Durstlöscher', 'Malz-Mafia', 'Prost-Profis',
    'Die Schaumschläger', 'Kronkorken-Kommando', 'Becher-Bande', 'Pils Pistols', 'Die Bierathleten',
    'Fass ohne Boden', 'Die Abräumer', 'Hopfen & Schmalz', 'Zielwasser-Trinker', 'Die Glückstreffer',
    'Bounce Brothers', 'Re-Rack Rebellen', 'Die Pfandflaschen', 'Zapfenstreich', 'Prost Malone',
    'Kühlschrank-Kommando', 'Die Becherstapler', 'Team Trefferquote', 'Die Netzroller', 'Schaumkrone',
    'Hopfenflüsterer', 'Wurf & Weg', 'Ballermänner', 'Die Wasserträger', 'Das Wurfkollektiv',
    'Die Ellbogen-Schummler', 'Plopp & Hopp', 'Party-Pyramide', 'Die letzten Becher', 'Feierabendwerfer',
    'Ping Pong Pilger', 'Die Tischkanten', 'Bierdeckel-Brigade', 'Volle Becher', 'Die Nachwerfer'];

  const TAB_TITLES = { players: 'Spieler', teams: 'Teams', bracket: 'Turnier', next: 'Nächste Spiele', stats: 'Statistik' };
  const MODE_NAMES = { ko: 'K.O.-System', double: 'Double Elimination', groups: 'Gruppenphase + K.O.' };

  /* ---------------- Hilfen ---------------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function save() { Store.save(S); }
  function teamById(id) { return S.teams.find((t) => t.id === id); }
  function playerById(id) { return S.players.find((p) => p.id === id); }
  function teamName(id) {
    if (id === BP.BYE) return 'Freilos';
    const t = teamById(id);
    return t ? t.name : '?';
  }
  function teamColor(id) { const t = teamById(id); return t ? t.color : 'var(--muted)'; }
  function teamPlayers(id) {
    const t = teamById(id);
    if (!t) return '';
    return t.playerIds.map((p) => (playerById(p) || {}).name).filter(Boolean).join(' & ');
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function vibrate(ms) { try { navigator.vibrate && navigator.vibrate(ms || 15); } catch (e) { /* iOS kann das nicht */ } }

  function randomName(exceptId) {
    const used = new Set(S.teams.filter((t) => t.id !== exceptId).map((t) => t.name));
    const free = FUNNY.filter((n) => !used.has(n));
    if (free.length) return free[Math.floor(Math.random() * free.length)];
    return FUNNY[Math.floor(Math.random() * FUNNY.length)] + ' ' + (S.teams.length + 1);
  }

  function tournamentRunning() { return !!S.tournament; }

  /* ---------------- Toast & Dialog ---------------- */

  let toastTimer = null;
  function toast(msg, action) {
    const el = $('#toast');
    el.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button class="btn" id="toastAct">' + esc(action.label) + '</button>' : '');
    el.classList.toggle('no-action', !action);
    el.hidden = false;
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    if (action) $('#toastAct').onclick = () => { el.hidden = true; action.run(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, action ? 5000 : 2600);
  }

  function ask(text, okLabel, danger) {
    return new Promise((resolve) => {
      const bd = $('#dialogBackdrop');
      $('#dialogText').textContent = text;
      const ok = $('#dialogOk'), cancel = $('#dialogCancel');
      ok.textContent = okLabel || 'OK';
      ok.className = 'btn ' + (danger ? 'danger' : 'primary');
      bd.hidden = false;
      const done = (v) => { bd.hidden = true; ok.onclick = cancel.onclick = null; resolve(v); };
      ok.onclick = () => done(true);
      cancel.onclick = () => done(false);
    });
  }

  /* ---------------- Sheet ---------------- */

  let sheetTimer = null;
  function openSheet(html) {
    const sh = $('#sheet');
    clearTimeout(sheetTimer); // sonst leert das Schließen des vorigen Sheets das neue
    clearTimeout(podiumTimer);
    sh.innerHTML = '<div class="grabber"></div>' + html;
    sh.classList.remove('closing');
    sh.hidden = false;
    $('#sheetBackdrop').hidden = false;
    sh.scrollTop = 0;
  }
  function closeSheet() {
    const sh = $('#sheet');
    if (sh.hidden) return;
    ui.sheet = null;
    sh.classList.add('closing');
    $('#sheetBackdrop').hidden = true;
    clearTimeout(sheetTimer);
    sheetTimer = setTimeout(() => { sh.hidden = true; sh.classList.remove('closing'); sh.innerHTML = ''; }, 190);
  }

  /* ---------------- Rendering ---------------- */

  function render(opts) {
    opts = opts || {};
    const view = $('#view');
    const prevScroll = view.scrollTop;
    const bs = $('.bracket-scroll', view);
    const bsLeft = bs ? bs.scrollLeft : 0;

    let html = '';
    if (ui.page === 'rules') html = renderRules();
    else if (ui.page === 'podium') html = renderPodium();
    else if (ui.tab === 'players') html = renderPlayers();
    else if (ui.tab === 'teams') html = renderTeams();
    else if (ui.tab === 'bracket') html = renderBracket();
    else if (ui.tab === 'next') html = renderNext();
    else if (ui.tab === 'stats') html = renderStats();
    view.innerHTML = html;

    $('#title').textContent = ui.page === 'rules' ? 'Hausregeln' : ui.page === 'podium' ? 'Siegerehrung' : TAB_TITLES[ui.tab];
    $('#backBtn').hidden = !ui.page;
    $('#undoBtn').hidden = !S.undo.length || !!ui.page;
    $$('#tabbar button').forEach((b) => b.classList.toggle('active', !ui.page && b.dataset.tab === ui.tab));

    if (opts.enter) {
      view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter');
      view.scrollTop = 0;
    } else {
      view.classList.remove('enter');
      view.scrollTop = prevScroll;
      const nbs = $('.bracket-scroll', view);
      if (nbs) nbs.scrollLeft = bsLeft;
    }
    afterRender();
  }

  function afterRender() {
    const bs = $('.bracket-scroll');
    if (bs) setupPinch(bs);
    if (ui.newPlayer) setTimeout(() => { ui.newPlayer = null; }, 0);
  }

  // Geplanter Wechsel zur Siegerehrung; verfällt, sobald man selbst weitertippt
  let podiumTimer = null;

  function go(tab) {
    clearTimeout(podiumTimer);
    ui.page = null;
    ui.showStars = false;
    ui.archiveId = null;
    ui.tab = tab;
    S.ui.tab = tab;
    save();
    closeSheet();
    render({ enter: true });
  }

  function openPage(page, archiveId) {
    clearTimeout(podiumTimer);
    ui.page = page;
    ui.archiveId = archiveId || null;
    closeSheet();
    render({ enter: true });
    const md = page === 'podium' ? podiumModel() : null;
    if (md && md.finished) setTimeout(() => confetti(), 900);
  }

  /* ================= SPIELER ================= */

  function renderPlayers() {
    const n = S.players.length;
    const bal = S.settings.balanceTeams;
    let h = '<div class="stars-bar">' +
      '<label class="switch-row grow"><span>⚖️ Faire Teams<span class="muted small hide-sm"> (Sterne)</span></span><span class="switch"><input type="checkbox" data-set="balanceTeams"' + (bal ? ' checked' : '') + '><span></span></span></label>' +
      (bal ? '<button class="btn sm ghost eye-btn" data-act="toggle-stars" data-keepfocus>' + (ui.showStars ? '🙈 Verdecken' : '👁 Sterne zeigen') + '</button>' : '') + '</div>';
    h += '<div class="add-sticky"><form class="add-row" id="addPlayerForm" autocomplete="off">' +
      '<input class="field" id="playerInput" name="name" placeholder="Name eingeben + Enter" enterkeyhint="next" autocapitalize="words" autocorrect="off" spellcheck="false">' +
      '<button class="btn primary" type="submit" aria-label="Hinzufügen" data-keepfocus>+</button></form>';
    if (bal && ui.showStars) {
      const ns = S.settings.newStars || 2;
      h += '<div class="star-pick"><span class="muted small">Stärke<span class="hide-sm"> für neue Spieler</span>:</span><div class="seg">' +
        [1, 2, 3].map((k) => '<button data-act="new-stars" data-v="' + k + '" data-keepfocus class="' + (ns === k ? 'on' : '') + '" aria-label="' + k + ' Sterne">' + '★'.repeat(k) + '</button>').join('') +
        '</div></div>';
    }
    h += '</div>';
    h += '<div id="playerListWrap">' + playerListHTML() + '</div>';
    if (!n) {
      h += '<div class="empty"><div class="big">🏓</div><b>Noch keine Spieler</b><br>Tippe einen Namen ein und drücke Enter – das Feld bleibt offen für den nächsten.<br><span class="small">Tipp: Mehrere Namen mit Komma trennen.</span></div>';
    }
    return h;
  }

  function playerListHTML() {
    const n = S.players.length;
    if (!n) return '';
    const size = S.settings.teamSize;
    const showStars = S.settings.balanceTeams && ui.showStars;
    let h = '<div class="section-title"><span>' + plural(n, 'Spieler', 'Spieler') + '</span><small>' +
      (n >= size ? '→ ca. ' + plural(Math.floor(n / size), 'Team', 'Teams') + ' à ' + size : '') + '<span class="hide-sm"> · neueste oben</span></small></div><ul class="list">';
    // Neueste zuerst: so bleibt der gerade eingetippte Name direkt unter dem Eingabefeld sichtbar
    S.players.map((p, i) => [p, i]).reverse().forEach(([p, i]) => {
      h += '<li class="list-item' + (ui.newPlayer === p.id ? ' new' : '') + '"><span class="num">' + (i + 1) + '</span>' +
        '<span class="name" data-act="edit-player" data-id="' + p.id + '">' + esc(p.name) + (p.joker ? '<span class="jk pill ot">Joker</span>' : '') + '</span>' +
        (showStars && !p.joker ? '<button class="stars-btn" data-act="stars" data-id="' + p.id + '" data-keepfocus aria-label="Stärke ändern">' + starsText(p.stars) + '</button>' : '') +
        (showStars ? '' : '<button class="icon-btn" data-act="edit-player" data-id="' + p.id + '" aria-label="Bearbeiten">✏️</button>') +
        '<button class="icon-btn" data-act="del-player" data-id="' + p.id + '" aria-label="Löschen">🗑️</button></li>';
    });
    h += '</ul>';
    if (n >= 2) h += '<button class="btn beer block" data-act="go" data-tab="teams" style="margin-top:8px">Weiter zu den Teams →</button>';
    return h;
  }

  function starsText(k) { k = k || 2; return '★'.repeat(k) + '☆'.repeat(3 - k); }

  function refreshPlayerList() {
    const wrap = $('#playerListWrap');
    if (!wrap) return render();
    wrap.innerHTML = playerListHTML();
    const empty = $('#view .empty');
    if (empty && S.players.length) empty.remove();
  }

  function addPlayers(text) {
    const names = text.split(/[,;\n]/).map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
    if (!names.length) return;
    const existing = new Set(S.players.map((p) => p.name.toLowerCase()));
    const dupes = [];
    names.forEach((name) => {
      if (existing.has(name.toLowerCase())) { dupes.push(name); return; }
      const p = { id: BP.uid('p'), name: name.slice(0, 40), stars: S.settings.newStars || 2 };
      S.players.push(p);
      existing.add(name.toLowerCase());
      ui.newPlayer = p.id;
    });
    save();
    refreshPlayerList();
    ui.newPlayer = null;
    // Eingabefeld und neuester Name bleiben oben sichtbar (kein Wegscrollen hinter die Tastatur)
    $('#view').scrollTop = 0;
    if (dupes.length) toast('Gibt es schon: ' + dupes.join(', '));
    vibrate(10);
  }

  function editPlayer(id) {
    const p = playerById(id);
    if (!p) return;
    openSheet('<h3>Spieler bearbeiten</h3><div class="sub">&nbsp;</div>' +
      '<form id="editPlayerForm" data-id="' + id + '"><input class="field" id="editPlayerName" value="' + esc(p.name) + '" maxlength="40" autocomplete="off" enterkeyhint="done">' +
      '<div class="btn-row" style="margin-top:14px"><button type="button" class="btn danger" data-act="del-player" data-id="' + id + '">Löschen</button>' +
      '<button type="submit" class="btn primary">Speichern</button></div></form>');
    setTimeout(() => { const i = $('#editPlayerName'); i && i.focus(); }, 320);
  }

  async function deletePlayer(id) {
    const p = playerById(id);
    if (!p) return;
    const team = S.teams.find((t) => t.playerIds.includes(id));
    if (team && tournamentRunning()) { toast(p.name + ' spielt im laufenden Turnier mit.'); return; }
    if (team && !(await ask(p.name + ' ist in „' + team.name + '“. Trotzdem löschen?', 'Löschen', true))) return;
    S.players = S.players.filter((x) => x.id !== id);
    S.teams.forEach((t) => { t.playerIds = t.playerIds.filter((x) => x !== id); });
    save();
    closeSheet();
    if (ui.tab === 'players' && !ui.page) refreshPlayerList(); else render();
    toast(p.name + ' gelöscht');
  }

  /* ================= TEAMS ================= */

  function assignedIds() { return new Set(S.teams.flatMap((t) => t.playerIds)); }

  function oddInfo() {
    const n = S.players.filter((p) => !p.joker).length;
    const s = S.settings.teamSize;
    const rest = n % s;
    const full = Math.floor(n / s);
    return { n, s, rest, full };
  }

  function renderTeams() {
    const running = tournamentRunning();
    const { n, s, rest, full } = oddInfo();
    let h = '';
    if (n < 2) {
      return '<div class="empty"><div class="big">🤝</div><b>Erst Spieler eintragen</b><br>Für Teams brauchst du mindestens 2 Spieler.<br><br>' +
        '<button class="btn primary" data-act="go" data-tab="players">Zu den Spielern</button></div>';
    }
    if (running) {
      h += '<div class="banner info"><b>Turnier läuft.</b> Teams sind fest – du kannst sie aber noch umbenennen.</div>';
    } else {
      h += '<div class="card"><h2>Teamgröße</h2><div class="seg">' +
        [1, 2, 3, 4].map((k) => '<button data-act="team-size" data-v="' + k + '" class="' + (k === s ? 'on' : '') + '">' + (k === 1 ? 'Einzel' : k + 'er') + '</button>').join('') +
        '</div><p class="muted small" style="margin:10px 2px 0">' + plural(n, 'Spieler', 'Spieler') + ' → ' +
        (rest ? 'geht nicht glatt auf (' + rest + ' übrig)' : plural(full, 'Team', 'Teams') + ' à ' + s) + '</p>' +
        '<label class="switch-row" style="margin-top:6px"><span>⚖️ Faire Teams<br><span class="muted small">Sterne der Spieler beim Würfeln berücksichtigen</span></span><span class="switch"><input type="checkbox" data-set="balanceTeams"' + (S.settings.balanceTeams ? ' checked' : '') + '><span></span></span></label></div>';

      if (rest && full >= 1) {
        const mode = S.settings.oddMode;
        const opts = [
          ['bigger', 'Größere Teams', plural(full, 'Team', 'Teams') + ', davon ' + (rest === 1 ? 'eins' : rest) + ' mit ' + (s + 1) + ' Spielern'],
          ['smaller', 'Ein kleineres Team', (full + 1) + ' Teams, eins nur mit ' + plural(rest, 'Spieler', 'Spielern')],
          ['joker', 'Joker ergänzen', (s - rest) + ' Joker auffüllen → ' + (full + 1) + ' volle Teams']
        ];
        h += '<div class="banner"><b>Ungerade Spielerzahl!</b> ' + n + ' Spieler passen nicht in ' + s + 'er-Teams. Wie lösen?' +
          '<div class="seg vertical" style="margin-top:10px">' +
          opts.map((o) => '<button data-act="odd-mode" data-v="' + o[0] + '" class="' + (mode === o[0] ? 'on' : '') + '">' + o[1] + (o[0] === 'bigger' ? ' (Empfehlung)' : '') + '<small>' + o[2] + '</small></button>').join('') +
          '</div></div>';
      }

      if (!ui.manual) {
        h += '<div class="btn-row" style="margin-bottom:16px">' +
          '<button class="btn primary" data-act="shuffle-teams"' + (ui.shuffling ? ' disabled' : '') + '>' + (ui.shuffling ? '<span class="dice-spin">🎲</span> Mische…' : '🎲 ' + (S.teams.length ? 'Neu würfeln' : 'Mischen')) + '</button>' +
          '<button class="btn ghost" data-act="manual-teams">✋ Manuell</button></div>';
      }
    }

    if (ui.shuffling) {
      const chips = S.players.map((p) => {
        const dx = Math.round((Math.random() - 0.5) * 160), dy = Math.round((Math.random() - 0.5) * 120), rot = Math.round((Math.random() - 0.5) * 60);
        return '<span class="chip" style="--dx:' + dx + 'px;--dy:' + dy + 'px;--rot:' + rot + 'deg;animation-delay:' + (Math.random() * 0.15).toFixed(2) + 's">' + esc(p.name) + '</span>';
      }).join('');
      return h + '<div class="shuffle-stage">' + chips + '</div>';
    }

    if (ui.manual && !running) {
      const assigned = assignedIds();
      const pool = S.players.filter((p) => !assigned.has(p.id));
      const selInTeam = ui.selected && assigned.has(ui.selected);
      h += '<div class="banner info"><b>Manuell:</b> Spieler antippen, dann auf das gewünschte Team tippen.</div>';
      h += '<div class="pool' + (selInTeam ? ' team-card drop-target' : '') + '"' + (selInTeam ? ' data-act="drop-pool"' : '') + '>' +
        '<div class="muted small" style="font-weight:700">Ohne Team (' + pool.length + ')</div><div class="chips">' +
        (pool.length ? pool.map((p) => chipHTML(p)).join('') : '<span class="muted small">Alle Spieler sind verteilt ✓</span>') + '</div></div>';
    }

    if (S.teams.length) {
      h += '<div class="section-title"><span>' + plural(S.teams.length, 'Team', 'Teams') + (S.teamsBalanced && !ui.manual ? ' <span class="pill live">⚖️ Fair gemischt</span>' : '') + '</span>' +
        (!running && !ui.manual ? '<button class="btn sm ghost" data-act="clear-teams">Auflösen</button>' : '') + '</div>';
      h += '<div class="team-grid">';
      S.teams.forEach((t, i) => {
        const drop = ui.manual && ui.selected && !t.playerIds.includes(ui.selected);
        h += '<div class="team-card' + (ui.popTeams ? ' pop' : '') + (drop ? ' drop-target' : '') + '" style="--tc:' + t.color + (ui.popTeams ? ';animation-delay:' + (i * 0.07).toFixed(2) + 's' : '') + '"' + (drop ? ' data-act="drop-team" data-id="' + t.id + '"' : '') + '>' +
          '<div class="team-head"><button class="team-name" data-act="rename-team" data-id="' + t.id + '">' + esc(t.name) + ' <span class="muted small">✏️</span></button>' +
          '<button class="icon-btn" data-act="random-name" data-id="' + t.id + '" aria-label="Zufallsname">🎲</button>' +
          (ui.manual && !running ? '<button class="icon-btn" data-act="del-team" data-id="' + t.id + '" aria-label="Team löschen">✕</button>' : '') + '</div>' +
          '<div class="chips">' + (t.playerIds.length ? t.playerIds.map((pid) => chipHTML(playerById(pid))).join('') : '<span class="muted small">' + (ui.manual ? 'Hierher tippen, um Spieler zuzuweisen' : 'leer') + '</span>') + '</div></div>';
      });
      h += '</div>';
    } else if (!ui.manual) {
      h += '<div class="empty"><div class="big">🎲</div>Tippe auf <b>Zufällig mischen</b> – oder stell die Teams selbst zusammen.</div>';
    }

    if (ui.manual && !running) {
      h += '<div class="btn-row" style="margin-top:14px"><button class="btn ghost" data-act="add-team">+ Team</button>' +
        '<button class="btn primary" data-act="manual-done">Fertig ✓</button></div>';
    } else if (S.teams.length >= 2 && !running) {
      h += '<button class="btn beer block" style="margin-top:16px" data-act="go" data-tab="bracket">Weiter zum Turnier →</button>';
    }
    ui.popTeams = false;
    return h;
  }

  function chipHTML(p) {
    if (!p) return '';
    const sel = ui.manual && ui.selected === p.id;
    return '<button class="chip' + (sel ? ' sel' : '') + (p.joker ? ' joker' : '') + '"' + (ui.manual && !tournamentRunning() ? ' data-act="pick-player" data-id="' + p.id + '"' : ' tabindex="-1"') + '>' + esc(p.name) + '</button>';
  }

  function makeTeams() {
    // alte Joker entfernen
    S.players = S.players.filter((p) => !p.joker);
    const { n, s, rest, full } = oddInfo();
    let ids = S.players.map((p) => p.id);
    let count;
    if (!rest || full === 0) count = Math.max(1, full || 1);
    else if (S.settings.oddMode === 'smaller') count = full + 1;
    else if (S.settings.oddMode === 'joker') {
      for (let i = 1; i <= s - rest; i++) {
        const j = { id: BP.uid('p'), name: 'Joker ' + i, joker: true, stars: 2 };
        S.players.push(j);
        ids.push(j.id);
      }
      count = full + 1;
    } else count = full;
    if (n < s) count = 1;
    ids = BP.shuffle(ids);
    let groups = Array.from({ length: count }, () => []);
    ids.forEach((id, i) => groups[i % count].push(id));
    S.teamsBalanced = false;
    if (S.settings.balanceTeams && count > 1) {
      // gleiche Teamgrößen wie beim Zufall, aber nach Sternen ausgeglichen
      const sizes = groups.map((g) => g.length);
      const ps = ids.map((id) => ({ id, stars: (playerById(id) || {}).stars || 2 }));
      groups = BP.balancedGroups(ps, sizes);
      S.teamsBalanced = true;
    }
    const old = S.teams;
    S.teams = [];
    groups.forEach((g, i) => {
      S.teams.push({ id: BP.uid('t'), name: randomName(), playerIds: g, color: COLORS[i % COLORS.length] });
    });
    return old;
  }

  function shuffleTeams() {
    if (tournamentRunning() || ui.shuffling) return;
    ui.shuffling = true;
    ui.manual = false;
    render();
    vibrate(20);
    setTimeout(() => {
      Store.pushUndo(S, 'Teams gemischt');
      makeTeams();
      ui.shuffling = false;
      ui.popTeams = true;
      save();
      render();
      toast('🎲 ' + plural(S.teams.length, 'Team', 'Teams') + ' gebildet!');
    }, 1150);
  }

  function startManual() {
    ui.manual = true;
    S.teamsBalanced = false;
    ui.selected = null;
    if (!S.teams.length) {
      const { full, rest } = oddInfo();
      const count = Math.max(2, full + (rest ? 1 : 0));
      for (let i = 0; i < count; i++) S.teams.push({ id: BP.uid('t'), name: randomName(), playerIds: [], color: COLORS[i % COLORS.length] });
      save();
    }
    render();
  }

  function renameTeam(id) {
    const t = teamById(id);
    if (!t) return;
    openSheet('<h3>Teamname</h3><div class="sub">' + esc(teamPlayers(id) || 'Noch keine Spieler') + '</div>' +
      '<form id="renameTeamForm" data-id="' + id + '"><div class="row"><input class="field grow" id="teamNameInput" value="' + esc(t.name) + '" maxlength="32" autocomplete="off" enterkeyhint="done">' +
      '<button type="button" class="btn ghost" style="width:56px;padding:0;font-size:24px" data-act="name-dice" aria-label="Zufallsname">🎲</button></div>' +
      '<button type="submit" class="btn primary block" style="margin-top:14px">Speichern</button></form>');
  }

  /* ================= TURNIER ================= */

  function fmtDate(ts) {
    const d = new Date(ts);
    const pad = (x) => String(x).padStart(2, '0');
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear();
  }

  function defaultTourName() {
    const base = 'Turnier vom ' + fmtDate(Date.now());
    const used = new Set((S.history || []).map((h) => h.name));
    if (!used.has(base)) return base;
    let k = 2;
    while (used.has(base + ' (' + k + ')')) k++;
    return base + ' (' + k + ')';
  }

  function tourName(t) { return t.name || ('Turnier vom ' + fmtDate(t.createdAt)); }

  /** Kopfkarte: welches Turnier ist gemeint? */
  function tourHeadHTML(t) {
    const finished = BP.ranking(t).finished;
    return '<div class="tour-head" data-act="rename-tour"><span class="th-icon">🏆</span><div class="grow"><b>' + esc(tourName(t)) + ' <span class="muted small">✏️</span></b>' +
      '<span class="muted small">' + esc(MODE_NAMES[t.mode]) + ' · ' + plural(t.teamIds.length, 'Team', 'Teams') + '</span></div>' +
      (finished ? '<span class="pill">beendet ✓</span>' : '<span class="pill live">läuft</span>') + '</div>';
  }

  function newTourButtonHTML(primary) {
    return '<button class="btn ' + (primary ? 'primary' : 'ghost') + ' block" data-act="new-tournament" style="margin:14px 0 4px">🔄 Neues Turnier starten</button>';
  }

  /** Aktuelles Turnier in den Verlauf legen (nur wenn schon gespielt wurde) */
  function archiveCurrent() {
    const t = S.tournament;
    if (!t) return;
    const R = BP.resolve(t);
    const played = t.matches.filter((m) => R.get(m.id).status === 'done').length;
    if (!played) return;
    const rk = BP.ranking(t);
    S.history = S.history || [];
    S.history.unshift({
      id: t.id, name: tourName(t), createdAt: t.createdAt, endedAt: Date.now(), finished: rk.finished,
      mode: t.mode, teamCount: t.teamIds.length, games: played,
      rows: rk.rows.map((r) => ({ place: r.place, name: teamName(r.team), players: teamPlayers(r.team), wins: r.wins, losses: r.losses, diff: r.diff }))
    });
  }

  function eligibleTeams() { return S.teams.filter((t) => t.playerIds.length > 0); }

  function renderBracket() {
    if (!S.tournament) return renderSetup();
    const t = S.tournament;
    const R = BP.resolve(t);
    const rk = BP.ranking(t);
    const z = S.ui.zoom || 1;
    let h = tourHeadHTML(t);
    if (rk.finished) {
      h += '<div class="champ-banner"><div class="trophy">🏆</div><div class="muted small">Turniersieger</div><div class="cn">' + esc(teamName(rk.champion)) + '</div>' +
        '<div class="muted small">' + esc(teamPlayers(rk.champion)) + '</div><button class="btn beer" style="margin-top:12px" data-act="page" data-page="podium">Zur Siegerehrung</button>' +
        newTourButtonHTML(true) + '</div>';
    }
    h += '<div class="bracket-toolbar"><span class="grow">' + MODE_NAMES[t.mode] + ' · ' + plural(t.teamIds.length, 'Team', 'Teams') + '</span>' +
      '<div class="zoom-btns"><button data-act="zoom" data-v="-1" aria-label="Verkleinern">−</button><span id="zoomLbl">' + Math.round(z * 100) + '%</span><button data-act="zoom" data-v="1" aria-label="Vergrößern">+</button></div></div>';

    if (t.mode === 'groups') {
      t.groups.forEach((g) => { h += groupCardHTML(t, R, g); });
    }

    const byRounds = (bracket) => {
      const ms = t.matches.filter((m) => m.bracket === bracket);
      const rounds = [];
      ms.forEach((m) => { (rounds[m.round - 1] = rounds[m.round - 1] || []).push(m); });
      return rounds.map((r) => r.sort((a, b) => a.pos - b.pos));
    };

    h += '<div class="bracket-scroll">';
    if (t.mode === 'double') {
      h += '<div class="bracket-section-title" style="position:sticky;left:0">Gewinnerbaum</div>' + bracketHTML(t, R, byRounds('W'), z);
      if (t.matches.some((m) => m.bracket === 'L')) h += '<div class="bracket-section-title" style="position:sticky;left:0">Verliererbaum</div>' + bracketHTML(t, R, byRounds('L'), z);
      const rInfo = R.get('R');
      const finals = [[t.matches.find((m) => m.id === 'F')]];
      if (rInfo.status !== 'skipped') finals.push([t.matches.find((m) => m.id === 'R')]);
      h += '<div class="bracket-section-title" style="position:sticky;left:0">Finale' + (rInfo.status === 'skipped' ? '' : ' <span class="muted">(Entscheidungsspiel nur falls nötig)</span>') + '</div>' + bracketHTML(t, R, finals, z);
    } else {
      if (t.mode === 'groups') h += '<div class="bracket-section-title" style="position:sticky;left:0">K.O.-Phase</div>';
      h += bracketHTML(t, R, byRounds('W'), z);
      const p3 = t.matches.find((m) => m.id === 'P3');
      if (p3) h += '<div class="bracket-section-title" style="position:sticky;left:0">Spiel um Platz 3</div>' + bracketHTML(t, R, [[p3]], z);
    }
    h += '</div>';
    h += '<p class="muted small center">Spiel antippen, um das Ergebnis einzutragen. Mit zwei Fingern zoomen.</p>';
    if (!rk.finished) h += '<button class="btn ghost block" data-act="new-tournament" style="margin-top:18px">Turnier beenden / neu starten</button>';
    return h;
  }

  const CW = 184, CH = 72, GX = 40, SLOT = CH + 18, HEAD = 26;

  function bracketHTML(t, R, rounds, z) {
    rounds = rounds.filter((r) => r && r.length);
    if (!rounds.length) return '';
    const count0 = Math.max.apply(null, rounds.map((r) => r.length));
    const H = HEAD + count0 * SLOT;
    const W = rounds.length * (CW + GX) - GX;
    const pos = new Map();
    let cards = '', heads = '', paths = '';
    rounds.forEach((round, c) => {
      const x = c * (CW + GX);
      const label = round[0].bracket === 'P3' || round[0].bracket === 'F' || round[0].bracket === 'R' ? '' : BP.roundLabel(t, round[0]);
      if (label) heads += '<div class="round-head" style="left:' + x + 'px;width:' + CW + 'px">' + esc(label) + '</div>';
      const span = count0 / round.length;
      round.forEach((m, i) => {
        const y = HEAD + span * (i + 0.5) * SLOT - CH / 2;
        pos.set(m.id, { x, y });
        cards += matchCardHTML(t, R, m, x, y);
      });
    });
    rounds.forEach((round) => round.forEach((m) => {
      const p = pos.get(m.id);
      [['a', 0.28], ['b', 0.72]].forEach(([k, f]) => {
        const s = m[k];
        if (!s || !s.from || s.take !== 'winner') return;
        const q = pos.get(s.from);
        if (!q) return;
        const src = R.get(s.from);
        const won = src.status === 'done' || (src.status === 'bye' && BP.isRealTeam(src.winner));
        const x1 = q.x + CW, y1 = q.y + CH / 2, x2 = p.x, y2 = p.y + CH * f, mx = x1 + GX / 2;
        paths += '<path class="' + (won ? 'won' : '') + '" d="M' + x1 + ' ' + y1 + ' H' + mx + ' V' + y2 + ' H' + x2 + '"/>';
      });
    }));
    return '<div class="bracket-outer" data-w="' + W + '" data-h="' + H + '" style="width:' + (W * z) + 'px;height:' + (H * z) + 'px">' +
      '<div class="bracket-inner" style="width:' + W + 'px;height:' + H + 'px;transform:scale(' + z + ')">' +
      '<svg width="' + W + '" height="' + H + '">' + paths + '</svg>' + heads + cards + '</div></div>';
  }

  function sideHTML(t, m, info, k) {
    const team = info[k];
    const res = m.result;
    let cls = 't', name, score = '';
    if (team === null) { cls += ' tbd'; name = BP.slotLabel(t, m[k]); }
    else if (team === BP.BYE) { cls += ' tbd'; name = info.status === 'skipped' ? 'nicht nötig' : 'Freilos'; }
    else {
      name = teamName(team);
      if (info.status === 'done' || info.status === 'bye') cls += info.winner === team ? ' win' : ' lose';
      if (info.status === 'done') {
        const c = res.teamA === team ? res.cupsA : res.cupsB;
        score = c != null ? String(c) : (info.winner === team ? '✓' : '');
      }
    }
    return '<div class="' + cls + '"><i class="dot" style="--tc:' + (BP.isRealTeam(team) ? teamColor(team) : 'transparent') + '"></i><span class="nm">' + esc(name) + '</span><span class="sc">' + esc(score) + '</span></div>';
  }

  function matchCardHTML(t, R, m, x, y) {
    const info = R.get(m.id);
    let cls = 'm ' + info.status;
    if (info.status === 'ready' && m.table != null) cls += ' playing';
    let tag = '';
    if (info.status === 'ready' && m.table != null) tag = '<span class="tag">T' + m.table + '</span>';
    else if (info.status === 'done' && m.result.overtime) tag = '<span class="tag" style="background:var(--orange);color:#2a1800;top:auto;bottom:4px;transform:none">OT</span>';
    return '<div class="' + cls + '" style="left:' + x + 'px;top:' + y + 'px" data-act="open-match" data-id="' + m.id + '">' +
      sideHTML(t, m, info, 'a') + sideHTML(t, m, info, 'b') + tag + '</div>';
  }

  function groupCardHTML(t, R, g) {
    const st = R.standing(g.id);
    const ms = t.matches.filter((m) => m.bracket === 'G' && m.group === g.id).sort(BP.compareOrder);
    const doneCount = ms.filter((m) => R.get(m.id).status === 'done').length;
    let h = '<div class="card"><div class="row" style="margin-bottom:6px"><h2 class="grow" style="margin:0">Gruppe ' + esc(g.name) + '</h2>' +
      (st.complete ? '<span class="pill live">fertig ✓</span>' : '<span class="pill">' + doneCount + '/' + ms.length + ' Spiele</span>') + '</div>';
    h += '<table class="gtable"><thead><tr><th>#</th><th>Team</th><th class="n">Sp</th><th class="n">S</th><th class="n">N</th><th class="n">+/−</th></tr></thead><tbody>';
    st.rows.forEach((r, i) => {
      h += '<tr class="' + (i < t.advancePerGroup ? 'adv' : '') + '"><td>' + (i + 1) + '</td><td class="tn"><span class="dot" style="display:inline-block;margin-right:6px;--tc:' + teamColor(r.team) + '"></span>' + esc(teamName(r.team)) + '</td>' +
        '<td class="n">' + r.played + '</td><td class="n">' + r.wins + '</td><td class="n">' + r.losses + '</td><td class="n ' + (r.diff > 0 ? 'pos' : r.diff < 0 ? 'neg' : '') + '">' + (r.diff > 0 ? '+' : '') + r.diff + '</td></tr>';
    });
    h += '</tbody></table><div class="match-list" style="margin-top:12px">';
    ms.forEach((m) => {
      const i = R.get(m.id);
      const playing = i.status === 'ready' && m.table != null;
      let score = 'vs';
      if (i.status === 'done') score = (m.result.cupsA != null && m.result.cupsB != null) ? m.result.cupsA + ' : ' + m.result.cupsB : (i.winner === i.a ? '✓ : –' : '– : ✓');
      else if (playing) score = '<span class="pill live">T' + m.table + '</span>';
      const sa = i.status === 'done' ? (i.winner === i.a ? ' win' : ' lose') : '';
      const sb = i.status === 'done' ? (i.winner === i.b ? ' win' : ' lose') : '';
      h += '<div class="mrow ' + (playing ? 'playing' : i.status) + '" data-act="open-match" data-id="' + m.id + '"><span class="side' + sa + '">' + esc(teamName(i.a)) + '</span>' +
        '<span class="score">' + score + (i.status === 'done' && m.result.overtime ? ' <span class="pill ot">OT</span>' : '') + '</span><span class="side r' + sb + '">' + esc(teamName(i.b)) + '</span></div>';
    });
    return h + '</div></div>';
  }

  function renderSetup() {
    const teams = eligibleTeams();
    const st = S.settings;
    if (teams.length < 2) {
      return '<div class="empty"><div class="big">🏆</div><b>Noch keine Teams</b><br>Bilde zuerst mindestens 2 Teams.<br><br>' +
        '<button class="btn primary" data-act="go" data-tab="teams">Zu den Teams</button></div>';
    }
    const n = teams.length;
    const assigned = assignedIds();
    const unassigned = S.players.filter((p) => !assigned.has(p.id)).length;
    const err = BP.validateSettings(n, st);
    let h = '';
    if (unassigned) h += '<div class="banner"><b>Achtung:</b> ' + plural(unassigned, 'Spieler hat', 'Spieler haben') + ' noch kein Team.</div>';
    h += '<div class="card"><h2>Turniermodus</h2><div class="seg vertical">' +
      [['ko', 'K.O.-System', 'Wer verliert, fliegt raus. Schnell & spannend.'],
        ['double', 'Double Elimination', 'Erst nach 2 Niederlagen raus. Mehr Spiele für alle.'],
        ['groups', 'Gruppenphase + K.O.', 'Jeder gegen jeden in Gruppen, die Besten ins K.O.']]
        .map((o) => '<button data-act="set" data-k="mode" data-v="' + o[0] + '" class="' + (st.mode === o[0] ? 'on' : '') + '">' + o[1] + '<small>' + o[2] + '</small></button>').join('') + '</div>';

    if (st.mode === 'groups') {
      h += '<div class="switch-row" style="margin-top:8px"><span>Anzahl Gruppen</span>' + stepperHTML('groupCount', st.groupCount) + '</div>' +
        '<div class="switch-row"><span>Weiter pro Gruppe</span>' + stepperHTML('advancePerGroup', st.advancePerGroup) + '</div>';
    }
    if (st.mode !== 'double') {
      h += '<label class="switch-row" style="margin-top:4px"><span>Spiel um Platz 3</span><span class="switch"><input type="checkbox" data-set="thirdPlace"' + (st.thirdPlace ? ' checked' : '') + '><span></span></span></label>';
    }
    h += '<label class="switch-row"><span>Setzliste auslosen<br><span class="muted small">sonst Reihenfolge wie bei den Teams</span></span><span class="switch"><input type="checkbox" data-set="shuffleSeeds"' + (st.shuffleSeeds ? ' checked' : '') + '><span></span></span></label>';
    h += '</div>';

    h += '<div class="card"><h2>Ablauf</h2>' +
      '<div class="switch-row"><span>Tische</span>' + stepperHTML('tables', st.tables) + '</div>' +
      '<div class="switch-row"><span>Becher pro Seite</span><div class="seg" style="width:160px">' +
      [6, 10].map((c) => '<button data-act="set" data-k="cups" data-v="' + c + '" class="' + (st.cups === c ? 'on' : '') + '">' + c + '</button>').join('') + '</div></div></div>';

    // Vorschau
    let preview = '';
    if (!err) {
      const P = BP.nextPow2(n);
      if (st.mode === 'ko') {
        preview = plural(n - 1 + (st.thirdPlace && n >= 4 ? 1 : 0), 'Spiel', 'Spiele') + ' · ' + (P - n ? plural(P - n, 'Freilos', 'Freilose') + ' in Runde 1' : 'keine Freilose');
      } else if (st.mode === 'double') {
        preview = 'ca. ' + (2 * n - 2) + '–' + (2 * n - 1) + ' Spiele · ' + (P - n ? plural(P - n, 'Freilos', 'Freilose') : 'keine Freilose');
      } else {
        const g = st.groupCount, base = Math.floor(n / g), extra = n % g;
        let gm = 0;
        for (let i = 0; i < g; i++) { const k = base + (i < extra ? 1 : 0); gm += k * (k - 1) / 2; }
        const adv = g * st.advancePerGroup;
        preview = gm + ' Gruppenspiele + ' + (adv - 1 + (st.thirdPlace && adv >= 4 ? 1 : 0)) + ' K.O.-Spiele';
      }
    }
    h += '<div class="banner ' + (err ? '' : 'info') + '">' + (err ? '<b>Geht so nicht:</b> ' + esc(err) : '<b>' + plural(n, 'Team', 'Teams') + ':</b> ' + preview) + '</div>';
    h += '<button class="btn primary block" style="min-height:58px;font-size:18px" data-act="start"' + (err ? ' disabled' : '') + '>🏁 Turnier starten</button>';
    return h;
  }

  function stepperHTML(key, val) {
    return '<div class="stepper"><button data-act="step" data-k="' + key + '" data-v="-1" aria-label="weniger">−</button><span class="val">' + val + '</span>' +
      '<button data-act="step" data-k="' + key + '" data-v="1" aria-label="mehr">+</button></div>';
  }

  const LIMITS = { tables: [1, 16], groupCount: [1, 8], advancePerGroup: [1, 8] };

  function startTournament() {
    const teams = eligibleTeams();
    const err = BP.validateSettings(teams.length, S.settings);
    if (err) { toast(err); return; }
    let ids = teams.map((t) => t.id);
    if (S.settings.shuffleSeeds) ids = BP.shuffle(ids);
    let t;
    try { t = BP.createTournament(ids, S.settings); } catch (e) { toast(e.message); return; }
    t.name = defaultTourName();
    Store.pushUndo(S, 'Turnierstart');
    S.tournament = t;
    BP.assignTables(t, S.settings.tables);
    ui.manual = false;
    save();
    render({ enter: true });
    vibrate(30);
    toast('🏁 Turnier gestartet – viel Spaß!');
  }

  /* ---------- Spiel-Sheet ---------- */

  function openMatch(id) {
    const t = S.tournament;
    if (!t) return;
    const m = t.matches.find((x) => x.id === id);
    const R = BP.resolve(t);
    const i = R.get(id);
    if (i.status === 'waiting') {
      const need = [i.a === null ? BP.slotLabel(t, m.a) : null, i.b === null ? BP.slotLabel(t, m.b) : null].filter(Boolean);
      toast('Wartet noch auf: ' + need.join(' & '));
      return;
    }
    if (i.status === 'bye') { toast('Freilos – ' + teamName(i.winner) + ' ist automatisch weiter.'); return; }
    if (i.status === 'void' || i.status === 'skipped') { toast('Dieses Spiel findet nicht statt.'); return; }
    const res = m.result;
    ui.sheet = {
      id,
      cupsA: res ? res.cupsA : null,
      cupsB: res ? res.cupsB : null,
      ot: res ? res.overtime : false
    };
    openSheet(matchSheetHTML());
  }

  function matchSheetHTML() {
    const t = S.tournament;
    const st = ui.sheet;
    const m = t.matches.find((x) => x.id === st.id);
    const i = BP.resolve(t).get(st.id);
    const done = i.status === 'done';
    const sub = done ? 'Ergebnis ansehen oder korrigieren' : (m.table != null ? '🟢 läuft an Tisch ' + m.table : 'wartet auf einen freien Tisch');
    const box = (k) => {
      const team = i[k];
      const cups = k === 'a' ? st.cupsA : st.cupsB;
      const chosen = done && i.winner === team;
      let viz = '';
      for (let c = 0; c < (cups || 0); c++) viz += '<i style="animation-delay:' + (c * 0.02) + 's"></i>';
      return '<div class="side-box' + (chosen ? ' chosen' : '') + '"><div class="tname">' + esc(teamName(team)) + '</div><div class="players">' + esc(teamPlayers(team)) + '</div>' +
        '<div class="cups-lbl">übrige Becher</div><div class="stepper"><button data-act="cups" data-k="' + k + '" data-v="-1" aria-label="weniger">−</button><span class="val">' + (cups == null ? '–' : cups) + '</span>' +
        '<button data-act="cups" data-k="' + k + '" data-v="1" aria-label="mehr">+</button></div><div class="cup-viz">' + viz + '</div>' +
        '<button class="win-btn" data-act="win" data-k="' + k + '">🏆 ' + (chosen ? 'Sieger' : 'Gewinnt') + '</button></div>';
    };
    return '<h3>' + esc(BP.roundLabel(t, m)) + '</h3><div class="sub">' + sub + '</div>' +
      '<div class="versus">' + box('a') + '<div class="vs">VS</div>' + box('b') + '</div>' +
      '<label class="switch-row" style="margin-top:8px"><span>⏱️ Overtime / Verlängerung</span><span class="switch"><input type="checkbox" id="otToggle"' + (st.ot ? ' checked' : '') + '><span></span></span></label>' +
      '<p class="muted small center" style="margin:4px 0 10px">Einfach den Sieger antippen – Becher sind optional.</p>' +
      (done ? '<button class="btn danger block" data-act="clear-result">Ergebnis löschen</button>' : '');
  }

  function refreshSheet() {
    const sh = $('#sheet');
    const top = sh.scrollTop;
    sh.innerHTML = '<div class="grabber"></div>' + matchSheetHTML();
    sh.scrollTop = top;
  }

  async function saveResult(k) {
    const t = S.tournament;
    const st = ui.sheet;
    if (!t || !st) return;
    const i = BP.resolve(t).get(st.id);
    const winner = i[k];
    let cupsA = st.cupsA, cupsB = st.cupsB;
    // Nur beim Sieger Becher eingetragen → Verlierer hat 0
    if (k === 'a' && cupsA != null && cupsB == null) cupsB = 0;
    if (k === 'b' && cupsB != null && cupsA == null) cupsA = 0;
    if (cupsA != null && cupsB == null) cupsB = 0;
    if (cupsB != null && cupsA == null) cupsA = 0;
    const data = { winner, cupsA, cupsB, overtime: st.ot };
    const m = t.matches.find((x) => x.id === st.id);
    if (cupsA != null && cupsB != null && ((k === 'a' && cupsA < cupsB) || (k === 'b' && cupsB < cupsA))) {
      if (!(await ask(teamName(winner) + ' hat weniger übrige Becher als der Gegner. Trotzdem als Sieger speichern?', 'Speichern'))) return;
    }
    if (m.result) {
      const impact = BP.impactOf(t, st.id, data);
      if (impact > 0 && !(await ask('Achtung: Durch die Korrektur ' + (impact === 1 ? 'wird 1 bereits gespieltes Folgespiel' : 'werden ' + impact + ' bereits gespielte Folgespiele') + ' zurückgesetzt.\n\nFortfahren?', 'Korrigieren', true))) return;
    }
    const wasFinished = BP.ranking(t).finished;
    Store.pushUndo(S, 'Ergebnis ' + BP.shortLabel(t, m));
    BP.setResult(t, st.id, data);
    BP.assignTables(t, S.settings.tables);
    save();
    closeSheet();
    render();
    vibrate(25);
    const rk = BP.ranking(t);
    if (rk.finished && !wasFinished) {
      celebrate(rk.champion);
    } else {
      toast('✅ ' + teamName(winner) + ' gewinnt' + (st.ot ? ' (OT)' : '') + '!', { label: 'Rückgängig', run: undo });
    }
  }

  async function clearResult() {
    const t = S.tournament;
    const st = ui.sheet;
    if (!t || !st) return;
    const copy = JSON.parse(JSON.stringify(t));
    const impact = BP.clearResult(copy, st.id).length;
    if (!(await ask(impact ? 'Ergebnis löschen? ' + (impact === 1 ? '1 Folgespiel wird' : impact + ' Folgespiele werden') + ' ebenfalls zurückgesetzt.' : 'Ergebnis wirklich löschen?', 'Löschen', true))) return;
    Store.pushUndo(S, 'Ergebnis gelöscht');
    BP.clearResult(t, st.id);
    BP.assignTables(t, S.settings.tables);
    save();
    closeSheet();
    render();
    toast('Ergebnis gelöscht', { label: 'Rückgängig', run: undo });
  }

  function undo() {
    const snap = Store.popUndo(S);
    if (!snap) { toast('Nichts zum Rückgängigmachen'); return; }
    if (S.tournament) BP.assignTables(S.tournament, S.settings.tables);
    save();
    closeSheet();
    render();
    toast('↶ Rückgängig: ' + snap.label);
  }

  function celebrate(champ) {
    confetti();
    toast('🏆 ' + teamName(champ) + ' ist Turniersieger!');
    const t = S.tournament;
    clearTimeout(podiumTimer);
    podiumTimer = setTimeout(() => {
      if (S.tournament === t && BP.ranking(t).finished) openPage('podium');
    }, 1400);
  }

  /* ---------- Zoom ---------- */

  function applyZoom(z) {
    z = Math.max(0.35, Math.min(1.6, Math.round(z * 100) / 100));
    S.ui.zoom = z;
    $$('.bracket-outer').forEach((o) => {
      o.style.width = (+o.dataset.w * z) + 'px';
      o.style.height = (+o.dataset.h * z) + 'px';
      o.firstElementChild.style.transform = 'scale(' + z + ')';
    });
    const l = $('#zoomLbl');
    if (l) l.textContent = Math.round(z * 100) + '%';
  }

  function setupPinch(el) {
    let startDist = 0, startZoom = 1;
    const dist = (ts) => Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) { startDist = dist(e.touches); startZoom = S.ui.zoom || 1; }
    }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && startDist) {
        e.preventDefault();
        applyZoom(startZoom * dist(e.touches) / startDist);
      }
    }, { passive: false });
    el.addEventListener('touchend', (e) => {
      if (startDist && e.touches.length < 2) { startDist = 0; save(); }
    });
  }

  /* ================= NÄCHSTE SPIELE ================= */

  function renderNext() {
    const t = S.tournament;
    if (!t) {
      return '<div class="empty"><div class="big">🍺</div><b>Noch kein Turnier</b><br>Sobald das Turnier läuft, siehst du hier, was an welchem Tisch gespielt wird.<br><br>' +
        '<button class="btn primary" data-act="go" data-tab="bracket">Turnier einrichten</button></div>';
    }
    const rk = BP.ranking(t);
    let h = tourHeadHTML(t);
    if (rk.finished) {
      h += '<div class="champ-banner"><div class="trophy">🏆</div><div class="muted small">Turniersieger</div><div class="cn">' + esc(teamName(rk.champion)) + '</div>' +
        '<div class="muted small">' + esc(teamPlayers(rk.champion)) + '</div><button class="btn beer" style="margin-top:12px" data-act="page" data-page="podium">Zur Siegerehrung</button>' +
        newTourButtonHTML(true) + '</div>';
      return h;
    }
    const q = BP.queue(t);
    h += '<div class="card row" style="padding:10px 10px 10px 16px"><span class="grow"><b>Tische</b><br><span class="muted small">Spiele werden automatisch verteilt</span></span>' + stepperHTML('tables', S.settings.tables) + '</div>';
    h += '<div class="section-title"><span>Läuft gerade</span><small>' + q.playing.length + '/' + S.settings.tables + ' Tische belegt</small></div>';
    for (let tab = 1; tab <= S.settings.tables; tab++) {
      const p = q.playing.find((x) => x.match.table === tab);
      if (p) {
        const mins = p.match.startedAt ? Math.floor((Date.now() - p.match.startedAt) / 60000) : 0;
        h += '<div class="table-card" data-act="open-match" data-id="' + p.match.id + '"><div class="tnum"><span class="live-dot"></span>Tisch ' + tab + '</div>' +
          '<div class="matchup"><div class="tm">' + esc(teamName(p.info.a)) + '<span class="ppl">' + esc(teamPlayers(p.info.a)) + '</span></div><div class="vs">VS</div>' +
          '<div class="tm r">' + esc(teamName(p.info.b)) + '<span class="ppl">' + esc(teamPlayers(p.info.b)) + '</span></div></div>' +
          '<div class="meta"><span>' + esc(BP.roundLabel(t, p.match)) + '</span><span>' + (mins ? 'seit ' + mins + ' Min · ' : '') + 'Antippen fürs Ergebnis →</span></div></div>';
      } else {
        h += '<div class="free-table">Tisch ' + tab + ' ist frei' + (q.next.length ? ' – Teams sind noch beschäftigt' : ' – wartet auf Ergebnisse') + '</div>';
      }
    }
    if (q.next.length) {
      h += '<div class="section-title"><span>Als Nächstes</span><small>bereit, wartet auf Tisch</small></div>';
      q.next.forEach((x, idx) => {
        h += '<div class="queue-item" data-act="open-match" data-id="' + x.match.id + '"><span class="qn">' + (idx + 1) + '</span><div class="qt"><b>' + esc(teamName(x.info.a)) + ' vs. ' + esc(teamName(x.info.b)) + '</b><span>' + esc(BP.roundLabel(t, x.match)) + '</span></div></div>';
      });
    }
    const later = q.later.slice(0, 8);
    if (later.length) {
      h += '<div class="section-title"><span>Danach</span><small>wartet auf Vorrunde</small></div>';
      later.forEach((x) => {
        const a = x.info.a === null ? BP.slotLabel(t, x.match.a) : teamName(x.info.a);
        const b = x.info.b === null ? BP.slotLabel(t, x.match.b) : teamName(x.info.b);
        h += '<div class="queue-item later"><span class="qn">⏳</span><div class="qt"><b>' + esc(a) + ' vs. ' + esc(b) + '</b><span>' + esc(BP.roundLabel(t, x.match)) + '</span></div></div>';
      });
      if (q.later.length > later.length) h += '<p class="muted small center">+ ' + (q.later.length - later.length) + ' weitere Spiele</p>';
    }
    return h;
  }

  /* ================= STATISTIK ================= */

  function renderStats() {
    const t = S.tournament;
    if (!t) {
      return '<div class="kpis"><div class="kpi"><div class="v">' + S.players.length + '</div><div class="l">Spieler</div></div>' +
        '<div class="kpi"><div class="v">' + S.teams.length + '</div><div class="l">Teams</div></div></div>' +
        (S.history && S.history.length ? '<div class="banner info"><b>Gerade kein Turnier aktiv.</b> Unten findest du deine früheren Turniere.</div>'
          : '<div class="empty"><div class="big">📊</div>Statistiken erscheinen, sobald das Turnier läuft.</div>') +
        historyHTML();
    }
    const R = BP.resolve(t);
    const rk = BP.ranking(t);
    const real = t.matches.filter((m) => !['bye', 'void', 'skipped'].includes(R.get(m.id).status));
    const done = real.filter((m) => R.get(m.id).status === 'done');
    let hits = 0, ots = 0;
    const cups = S.settings.cups;
    done.forEach((m) => {
      if (m.result.overtime) ots++;
      if (m.result.cupsA != null && m.result.cupsB != null) hits += Math.max(0, cups - m.result.cupsA) + Math.max(0, cups - m.result.cupsB);
    });
    const rows = rk.rows;
    const bestDiff = rows.slice().sort((a, b) => b.diff - a.diff)[0];
    const mostWins = rows.slice().sort((a, b) => b.wins - a.wins)[0];
    let h = tourHeadHTML(t) + '<div class="kpis">' +
      '<div class="kpi"><div class="v">' + done.length + '<span class="muted" style="font-size:16px">/' + real.length + '</span></div><div class="l">Spiele gespielt</div></div>' +
      '<div class="kpi"><div class="v">' + (hits || '–') + '</div><div class="l">Becher getroffen 🍺</div></div>' +
      '<div class="kpi"><div class="l">Meiste Siege</div><div class="s">' + (mostWins && mostWins.wins ? esc(teamName(mostWins.team)) + ' (' + mostWins.wins + ')' : '–') + '</div></div>' +
      '<div class="kpi"><div class="l">Beste Becherdifferenz</div><div class="s">' + (bestDiff && bestDiff.diff > 0 ? esc(teamName(bestDiff.team)) + ' (+' + bestDiff.diff + ')' : '–') + '</div></div>' +
      '</div>';
    if (ots) h += '<p class="muted small" style="margin:-4px 2px 12px">⏱️ ' + plural(ots, 'Spiel', 'Spiele') + ' mit Overtime</p>';
    if (rk.finished) h += '<button class="btn beer block" data-act="page" data-page="podium" style="margin-bottom:4px">🏆 Siegerehrung anzeigen</button>' + newTourButtonHTML(false);
    h += '<div class="section-title"><span>' + (rk.finished ? 'Endstand' : 'Zwischenstand') + '</span><small>S–N · Becherdiff.</small></div>';
    const maxW = Math.max(1, ...rows.map((r) => r.wins));
    rows.forEach((r) => {
      const pc = r.place <= 3 && (rk.finished || r.wins > 0) ? ' p' + r.place : '';
      h += '<div class="rank-row"><span class="pl' + pc + '">' + r.place + '</span><div class="info"><b>' + esc(teamName(r.team)) + '</b>' +
        '<span class="muted small">' + esc(teamPlayers(r.team)) + '</span><div class="bar"><i style="width:' + Math.round(r.wins / maxW * 100) + '%"></i></div></div>' +
        '<div class="nums"><b>' + r.wins + '–' + r.losses + '</b><br><span class="' + (r.diff > 0 ? 'pos' : r.diff < 0 ? 'neg' : '') + '">' + (r.diff > 0 ? '+' : '') + r.diff + '</span></div></div>';
    });
    if (!rk.finished) h += '<p class="muted small center">Ranking während des Turniers: Siege, dann Becherdifferenz. Am Ende zählt die Platzierung im Turnierbaum.</p>';
    return h + historyHTML();
  }

  function historyHTML() {
    const list = S.history || [];
    if (!list.length) return '';
    let h = '<div class="section-title"><span>Frühere Turniere</span><small>antippen für Endstand</small></div>';
    list.forEach((a) => {
      const champ = a.rows.find((r) => r.place === 1);
      h += '<div class="rank-row hist" data-act="open-archive" data-id="' + esc(a.id) + '"><span class="pl ' + (a.finished ? 'p1' : '') + '">' + (a.finished ? '🏆' : '–') + '</span>' +
        '<div class="info"><b>' + esc(a.finished && champ ? champ.name : 'Ohne Sieger beendet') + '</b><span class="muted small">' + esc(a.name) + ' · ' + esc(MODE_NAMES[a.mode] || '') + ' · ' + plural(a.teamCount, 'Team', 'Teams') + '</span></div>' +
        '<span class="muted" style="font-size:22px">›</span></div>';
    });
    return h;
  }

  /* ================= REGELN ================= */

  function renderRules() {
    let h = '<p class="muted small" style="margin:0 2px 12px">Eure Hausregeln – antippen zum Bearbeiten.</p>';
    S.rules.forEach((r, i) => {
      h += '<div class="rule" data-act="edit-rule" data-id="' + r.id + '"><span class="rn">' + (i + 1) + '</span><div class="grow"><h4>' + esc(r.title) + '</h4><p>' + esc(r.text) + '</p></div></div>';
    });
    h += '<div class="btn-row" style="margin-top:12px"><button class="btn ghost" data-act="reset-rules">Standard</button><button class="btn primary" data-act="add-rule">+ Regel</button></div>';
    return h;
  }

  function editRule(id) {
    const r = S.rules.find((x) => x.id === id) || { id: '', title: '', text: '' };
    openSheet('<h3>' + (r.id ? 'Regel bearbeiten' : 'Neue Regel') + '</h3><div class="sub">&nbsp;</div>' +
      '<form id="ruleForm" data-id="' + r.id + '"><input class="field" id="ruleTitle" placeholder="Titel, z. B. Bounce" value="' + esc(r.title) + '" maxlength="40">' +
      '<textarea class="field" id="ruleText" placeholder="Beschreibung" style="margin-top:10px">' + esc(r.text) + '</textarea>' +
      '<div class="btn-row" style="margin-top:14px">' + (r.id ? '<button type="button" class="btn danger" data-act="del-rule" data-id="' + r.id + '">Löschen</button>' : '') +
      '<button type="submit" class="btn primary">Speichern</button></div></form>');
  }

  /* ================= SIEGEREHRUNG ================= */

  /** Daten für die Siegerehrung: aktuelles Turnier oder Eintrag aus dem Verlauf */
  function podiumModel() {
    if (ui.archiveId) {
      const a = (S.history || []).find((x) => x.id === ui.archiveId);
      if (!a) return null;
      return Object.assign({ archived: true }, a);
    }
    const t = S.tournament;
    if (!t) return null;
    const rk = BP.ranking(t);
    return { archived: false, name: tourName(t), createdAt: t.createdAt, finished: rk.finished, mode: t.mode, teamCount: t.teamIds.length,
      rows: rk.rows.map((r) => ({ place: r.place, name: teamName(r.team), players: teamPlayers(r.team), wins: r.wins, losses: r.losses, diff: r.diff })) };
  }

  function renderPodium() {
    const md = podiumModel();
    if (!md || (!md.finished && !md.archived)) {
      return '<div class="empty"><div class="big">🏆</div><b>Noch kein Sieger</b><br>Die Siegerehrung gibt es, sobald das Finale gespielt ist.</div>';
    }
    const head = '<div class="tour-head"><span class="th-icon">' + (md.archived ? '📜' : '🏆') + '</span><div class="grow"><b>' + esc(md.name) + '</b>' +
      '<span class="muted small">' + esc(MODE_NAMES[md.mode] || '') + ' · ' + plural(md.teamCount, 'Team', 'Teams') + (md.archived ? ' · gespeichert' : '') + '</span></div></div>';
    const rankRow = (r) => '<div class="rank-row"><span class="pl' + (r.place <= 3 && md.finished ? ' p' + r.place : '') + '">' + r.place + '</span><div class="info"><b>' + esc(r.name) + '</b><span class="muted small">' + esc(r.players) + '</span></div>' +
      '<div class="nums"><b>' + r.wins + '–' + r.losses + '</b><br><span class="' + (r.diff > 0 ? 'pos' : r.diff < 0 ? 'neg' : '') + '">' + (r.diff > 0 ? '+' : '') + r.diff + '</span></div></div>';
    const footer = md.archived
      ? '<div class="btn-row" style="margin-top:16px"><button class="btn danger" data-act="del-archive" data-id="' + esc(md.id) + '">Aus Verlauf löschen</button></div>'
      : newTourButtonHTML(true);
    if (!md.finished) {
      return head + '<div class="banner">Dieses Turnier wurde vor dem Finale beendet. Stand beim Beenden:</div>' + md.rows.map(rankRow).join('') + footer;
    }
    const byPlace = (p) => md.rows.filter((r) => r.place === p);
    const who = (rows, medal) => rows.length ? '<div class="who"><div class="medal">' + medal + '</div>' + rows.map((r) => '<b>' + esc(r.name) + '</b><span>' + esc(r.players) + '</span>').join('') + '</div>' : '<div class="who"></div>';
    let h = head + '<div class="podium-wrap">' +
      '<div class="podium-title">Glückwunsch!</div>' +
      '<div class="podium">' +
      '<div class="step s2">' + who(byPlace(2), '🥈') + '<div class="block">2</div></div>' +
      '<div class="step s1">' + who(byPlace(1), '🥇') + '<div class="block">1</div></div>' +
      '<div class="step s3">' + who(byPlace(3), '🥉') + '<div class="block">3</div></div>' +
      '</div><button class="btn primary" data-act="confetti">🎉 Nochmal feiern</button></div>';
    const rest = md.rows.filter((r) => r.place > 3);
    if (rest.length) {
      h += '<div class="section-title"><span>Weitere Platzierungen</span></div>' + rest.map(rankRow).join('');
    }
    return h + footer;
  }

  /* ---------- Konfetti ---------- */

  let confettiRun = 0;
  function confetti() {
    const c = $('#confetti');
    const ctx = c.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const W = window.innerWidth, H = window.innerHeight;
    c.width = W * dpr; c.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const colors = ['#ff3d7f', '#ffb020', '#22d3ee', '#3ee08a', '#a78bfa', '#ffffff', '#facc15'];
    const parts = [];
    const burst = (x, y, n, spread, up) => {
      for (let i = 0; i < n; i++) {
        const ang = (-Math.PI / 2) + (Math.random() - 0.5) * spread;
        const sp = up * (0.6 + Math.random() * 0.7);
        parts.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
          r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3, c: colors[i % colors.length], shape: Math.random() < 0.25 ? 'c' : 'r' });
      }
    };
    burst(W * 0.15, H, 90, 1.0, 17);
    burst(W * 0.85, H, 90, 1.0, 17);
    burst(W * 0.5, H * 0.35, 80, Math.PI * 2, 9);
    const run = ++confettiRun;
    const start = performance.now();
    let extra = false;
    function frame(now) {
      if (run !== confettiRun) return;
      const el = now - start;
      if (!extra && el > 700) { extra = true; burst(W * 0.5, H, 80, 0.8, 18); }
      ctx.clearRect(0, 0, W, H);
      let alive = 0;
      parts.forEach((p) => {
        p.vy += 0.32; p.vx *= 0.99; p.vy *= 0.99;
        p.x += p.vx; p.y += p.vy; p.r += p.vr;
        if (p.y < H + 30) alive++;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        if (p.shape === 'c') { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-p.w / 2, -p.h / 2 * Math.abs(Math.cos(p.r * 2)), p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 1);
        ctx.restore();
      });
      if (alive && el < 7000) requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, W, H);
    }
    requestAnimationFrame(frame);
    vibrate([30, 40, 30]);
  }

  /* ================= MENÜ ================= */

  function openMenu() {
    const finished = S.tournament && BP.ranking(S.tournament).finished;
    const item = (act, icon, label, extra) => '<button class="menu-item' + (extra || '') + '" data-act="' + act + '"><span class="mi">' + icon + '</span>' + label + '</button>';
    openSheet('<h3>Menü</h3><div class="sub">Alles wird automatisch auf diesem Gerät gespeichert.</div><div class="menu-list">' +
      item('share-app', '📲', 'App teilen (QR-Code)') +
      item('menu-rules', '📜', 'Hausregeln') +
      (finished ? item('menu-podium', '🏆', 'Siegerehrung') : '') +
      item('export', '💾', 'Backup exportieren (JSON)') +
      item('import', '📂', 'Backup importieren') +
      (S.tournament ? item('new-tournament', '🔄', 'Neues Turnier starten') : '') +
      item('reset-all', '🗑️', 'Alles löschen', ' danger') +
      '</div><p class="muted small center" style="margin-top:14px">Bierpong Turnier · v1.0 · ' + (navigator.serviceWorker && navigator.serviceWorker.controller ? 'offline bereit ✓' : 'online') + '</p>');
  }

  function appUrl() { return location.origin + location.pathname.replace(/index\.html$/, ''); }

  function shareAppSheet() {
    openSheet('<h3>App teilen</h3><div class="sub">Andere können die App selbst installieren – kostenlos.</div>' +
      '<div class="qr-box"><img src="qr.png" alt="QR-Code zur Bierpong-App" width="260" height="304"></div>' +
      '<p class="center small" style="margin:12px 0 14px">Mit der Kamera scannen → in Safari öffnen → Teilen ⬆️ → „Zum Home-Bildschirm“</p>' +
      '<div class="btn-row"><button class="btn ghost" data-act="close-sheet">Schließen</button><button class="btn primary" data-act="share-link">Link teilen …</button></div>' +
      '<p class="center small muted" style="margin-top:12px">Geteilt wird die App, nicht dein Turnier – jede Person hat ihre eigenen Daten.</p>');
  }

  async function shareLink() {
    const url = appUrl();
    if (navigator.share) {
      try { await navigator.share({ title: 'Bierpong Turnier', text: 'Hol dir die Bierpong-Turnier-App 🍺', url }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast('🔗 Link kopiert'); }
    catch (e) { toast(url); }
  }

  function newTournamentSheet() {
    const finished = S.tournament && BP.ranking(S.tournament).finished;
    openSheet('<h3>Neues Turnier starten</h3><div class="sub">' + (finished ? '„' + esc(tourName(S.tournament)) + '“ ist fertig. ' : '„' + esc(S.tournament ? tourName(S.tournament) : '') + '“ läuft noch und wird beendet. ') +
      'Spieler bleiben erhalten. Wie geht’s weiter?</div><div class="menu-list">' +
      '<button class="menu-item" data-act="new-same"><span class="mi">🔁</span><span>Mit denselben Teams<br><span class="muted small">direkt zur Turnier-Einrichtung</span></span></button>' +
      '<button class="menu-item" data-act="new-teams"><span class="mi">🎲</span><span>Teams neu bilden<br><span class="muted small">neue Teams aus denselben Spielern</span></span></button>' +
      '</div><p class="muted small center" style="margin-top:12px">📜 Das bisherige Turnier wird gespeichert: Statistik → Frühere Turniere.</p>');
  }

  async function exportBackup() {
    const text = Store.exportData(S);
    const d = new Date();
    const pad = (x) => String(x).padStart(2, '0');
    const name = 'bierpong-turnier-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.json';
    let file;
    try { file = new File([text], name, { type: 'application/json' }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Bierpong-Backup' }); closeSheet(); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const blob = file || new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    closeSheet();
    toast('💾 Backup gespeichert');
  }

  async function importBackup(file) {
    try {
      const text = await file.text();
      const data = Store.importData(text);
      const info = data.players.length + ' Spieler, ' + data.teams.length + ' Teams' + (data.tournament ? ', laufendes Turnier' : '');
      if (!(await ask('Backup laden (' + info + ')?\nDie aktuellen Daten werden ersetzt.', 'Laden', true))) return;
      S = data;
      S.ui.tab = S.ui.tab || 'players';
      save();
      ui.tab = S.ui.tab; ui.page = null; ui.manual = false;
      closeSheet();
      render({ enter: true });
      toast('📂 Backup geladen');
    } catch (e) {
      toast(e.message || 'Import fehlgeschlagen');
    }
  }

  /* ================= EREIGNISSE ================= */

  const actions = {
    go: (el) => go(el.dataset.tab),
    page: (el) => openPage(el.dataset.page),
    'edit-player': (el) => editPlayer(el.dataset.id),
    'del-player': (el) => deletePlayer(el.dataset.id),
    'team-size': (el) => { S.settings.teamSize = +el.dataset.v; save(); render(); },
    'odd-mode': (el) => { S.settings.oddMode = el.dataset.v; save(); render(); },
    'shuffle-teams': () => shuffleTeams(),
    'manual-teams': () => startManual(),
    'manual-done': () => {
      S.teams = S.teams.filter((t) => t.playerIds.length);
      ui.manual = false; ui.selected = null; save(); render();
    },
    'pick-player': (el) => { ui.selected = ui.selected === el.dataset.id ? null : el.dataset.id; render(); },
    'drop-team': (el) => {
      if (!ui.selected) return;
      S.teams.forEach((t) => { t.playerIds = t.playerIds.filter((x) => x !== ui.selected); });
      teamById(el.dataset.id).playerIds.push(ui.selected);
      ui.selected = null; save(); render(); vibrate(10);
    },
    'drop-pool': () => {
      if (!ui.selected) return;
      S.teams.forEach((t) => { t.playerIds = t.playerIds.filter((x) => x !== ui.selected); });
      ui.selected = null; save(); render();
    },
    'add-team': () => { S.teams.push({ id: BP.uid('t'), name: randomName(), playerIds: [], color: COLORS[S.teams.length % COLORS.length] }); save(); render(); },
    'del-team': (el) => { S.teams = S.teams.filter((t) => t.id !== el.dataset.id); save(); render(); },
    'clear-teams': async () => {
      if (!(await ask('Alle Teams auflösen?', 'Auflösen', true))) return;
      Store.pushUndo(S, 'Teams aufgelöst');
      S.teams = []; S.players = S.players.filter((p) => !p.joker); save(); render();
    },
    'rename-team': (el) => renameTeam(el.dataset.id),
    'random-name': (el) => {
      const t = teamById(el.dataset.id);
      t.name = randomName(t.id); save(); render(); vibrate(10);
    },
    'name-dice': () => { const i = $('#teamNameInput'); const f = $('#renameTeamForm'); if (i && f) i.value = randomName(f.dataset.id); },
    set: (el) => {
      const k = el.dataset.k;
      S.settings[k] = k === 'cups' ? +el.dataset.v : el.dataset.v;
      save(); render();
    },
    step: (el) => {
      const k = el.dataset.k;
      const [lo, hi] = LIMITS[k];
      S.settings[k] = Math.max(lo, Math.min(hi, (S.settings[k] | 0) + (+el.dataset.v)));
      if (k === 'tables' && S.tournament) BP.assignTables(S.tournament, S.settings.tables);
      save(); render();
    },
    start: () => startTournament(),
    'open-match': (el) => openMatch(el.dataset.id),
    zoom: (el) => { applyZoom((S.ui.zoom || 1) + (+el.dataset.v) * 0.15); save(); },
    cups: (el) => {
      const st = ui.sheet;
      if (!st) return;
      const key = el.dataset.k === 'a' ? 'cupsA' : 'cupsB';
      const max = S.settings.cups;
      const cur = st[key];
      const d = +el.dataset.v;
      if (cur == null) st[key] = d > 0 ? 1 : 0;
      else st[key] = Math.max(0, Math.min(max, cur + d));
      refreshSheet();
    },
    win: (el) => saveResult(el.dataset.k),
    'clear-result': () => clearResult(),
    'toggle-stars': () => {
      const typing = document.activeElement && document.activeElement.id === 'playerInput';
      ui.showStars = !ui.showStars; render();
      if (typing) $('#playerInput').focus();
    },
    'new-stars': (el) => {
      S.settings.newStars = +el.dataset.v; save();
      $$('.star-pick .seg button').forEach((b) => b.classList.toggle('on', b === el));
    },
    stars: (el) => {
      const p = playerById(el.dataset.id);
      if (!p) return;
      p.stars = ((p.stars || 2) % 3) + 1;
      save();
      el.textContent = starsText(p.stars);
      vibrate(8);
    },
    confetti: () => confetti(),
    'share-app': () => shareAppSheet(),
    'share-link': () => shareLink(),
    'close-sheet': () => closeSheet(),
    'menu-rules': () => openPage('rules'),
    'menu-podium': () => openPage('podium'),
    'open-archive': (el) => openPage('podium', el.dataset.id),
    'del-archive': async (el) => {
      if (!(await ask('Dieses Turnier aus dem Verlauf löschen?', 'Löschen', true))) return;
      S.history = (S.history || []).filter((a) => a.id !== el.dataset.id);
      save(); go('stats');
    },
    'rename-tour': () => {
      const t = S.tournament;
      if (!t) return;
      openSheet('<h3>Turniername</h3><div class="sub">So erkennst du das Turnier später im Verlauf wieder.</div>' +
        '<form id="tourNameForm"><input class="field" id="tourNameInput" value="' + esc(tourName(t)) + '" maxlength="40" autocomplete="off" enterkeyhint="done">' +
        '<button type="submit" class="btn primary block" style="margin-top:14px">Speichern</button></form>');
    },
    'edit-rule': (el) => editRule(el.dataset.id),
    'add-rule': () => editRule(null),
    'del-rule': async (el) => {
      if (!(await ask('Regel löschen?', 'Löschen', true))) return;
      S.rules = S.rules.filter((r) => r.id !== el.dataset.id); save(); closeSheet(); render();
    },
    'reset-rules': async () => {
      if (!(await ask('Alle Regeln auf den Standard zurücksetzen?', 'Zurücksetzen', true))) return;
      S.rules = Store.defaultRules(); save(); render();
    },
    export: () => exportBackup(),
    import: () => { $('#importFile').value = ''; $('#importFile').click(); },
    'new-tournament': () => newTournamentSheet(),
    'new-same': async () => {
      const running = S.tournament && !BP.ranking(S.tournament).finished;
      if (running && !(await ask('Das laufende Turnier ist noch nicht fertig. Trotzdem beenden und neu starten?', 'Beenden', true))) return;
      archiveCurrent();
      S.tournament = null; S.undo = []; save(); closeSheet(); go('bracket');
      toast('📜 Gespeichert – jetzt neues Turnier einrichten');
    },
    'new-teams': async () => {
      const running = S.tournament && !BP.ranking(S.tournament).finished;
      if (running && !(await ask('Das laufende Turnier ist noch nicht fertig. Trotzdem beenden und Teams neu bilden?', 'Beenden', true))) return;
      archiveCurrent();
      S.tournament = null; S.undo = []; S.teams = []; S.players = S.players.filter((p) => !p.joker);
      save(); closeSheet(); go('teams');
      toast('📜 Gespeichert – jetzt neue Teams bilden');
    },
    'reset-all': async () => {
      if (!(await ask('Wirklich ALLES löschen? Spieler, Teams, Turniere (auch frühere) und Regeln werden entfernt.', 'Alles löschen', true))) return;
      S = Store.defaults(); save(); ui.manual = false; closeSheet(); go('players');
    }
  };

  document.addEventListener('click', (e) => {
    let el = e.target.closest('[data-act]');
    if (!el) return;
    // Manuelles Zuteilen: Tipp irgendwo auf die Teamkarte (auch auf den Namen) = Spieler einsortieren
    if (ui.selected && el.dataset.act !== 'pick-player') {
      const drop = e.target.closest('[data-act=drop-team],[data-act=drop-pool]');
      if (drop) el = drop;
    }
    const fn = actions[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el); }
  });

  // Fokus im Spieler-Feld halten, wenn der +-Knopf gedrückt wird
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest('[data-keepfocus]')) e.preventDefault();
  });

  document.addEventListener('submit', (e) => {
    const f = e.target;
    e.preventDefault();
    if (f.id === 'addPlayerForm') {
      const input = $('#playerInput');
      addPlayers(input.value);
      input.value = '';
      input.focus();
    } else if (f.id === 'editPlayerForm') {
      const p = playerById(f.dataset.id);
      const name = $('#editPlayerName').value.trim();
      if (p && name) {
        if (S.players.some((x) => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase())) { toast('Den Namen gibt es schon'); return; }
        p.name = name.slice(0, 40); save();
      }
      closeSheet(); render();
    } else if (f.id === 'renameTeamForm') {
      const t = teamById(f.dataset.id);
      const name = $('#teamNameInput').value.trim();
      if (t && name) { t.name = name.slice(0, 32); save(); }
      closeSheet(); render();
    } else if (f.id === 'tourNameForm') {
      const name = $('#tourNameInput').value.trim();
      if (S.tournament && name) { S.tournament.name = name.slice(0, 40); save(); }
      closeSheet(); render();
    } else if (f.id === 'ruleForm') {
      const title = $('#ruleTitle').value.trim();
      const text = $('#ruleText').value.trim();
      if (!title && !text) { closeSheet(); return; }
      const r = S.rules.find((x) => x.id === f.dataset.id);
      if (r) { r.title = title; r.text = text; } else S.rules.push({ id: BP.uid('r'), title: title || 'Regel', text });
      save(); closeSheet(); render();
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.set) {
      S.settings[el.dataset.set] = el.checked; save(); render();
    } else if (el.id === 'otToggle' && ui.sheet) {
      ui.sheet.ot = el.checked;
    } else if (el.id === 'importFile' && el.files && el.files[0]) {
      importBackup(el.files[0]);
    }
  });

  $$('#tabbar button').forEach((b) => b.addEventListener('click', () => { if (ui.tab === b.dataset.tab && !ui.page) { $('#view').scrollTo({ top: 0, behavior: 'smooth' }); return; } go(b.dataset.tab); }));
  $('#menuBtn').addEventListener('click', openMenu);
  $('#undoBtn').addEventListener('click', undo);
  $('#backBtn').addEventListener('click', () => { ui.page = null; ui.archiveId = null; render({ enter: true }); });
  $('#sheetBackdrop').addEventListener('click', closeSheet);

  // Sheet nach unten wischen zum Schließen
  (function swipeToClose() {
    const sh = $('#sheet');
    let y0 = null, dy = 0;
    sh.addEventListener('touchstart', (e) => { y0 = sh.scrollTop <= 0 ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
    sh.addEventListener('touchmove', (e) => {
      if (y0 == null) return;
      dy = e.touches[0].clientY - y0;
      if (dy > 0) sh.style.transform = 'translateY(' + dy + 'px)';
    }, { passive: true });
    sh.addEventListener('touchend', () => {
      sh.style.transform = '';
      if (y0 != null && dy > 90) closeSheet();
      y0 = null;
    });
  })();

  // iOS: Seiten-Zoom per Geste verhindern (Turnierbaum hat eigenen Zoom)
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

  // Nächste-Spiele-Ansicht: Laufzeit aktuell halten
  setInterval(() => { if (ui.tab === 'next' && !ui.page && $('#sheet').hidden && $('#dialogBackdrop').hidden) render(); }, 60000);

  /* ---------- Service Worker ---------- */
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          nw && nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              toast('Neue Version verfügbar', { label: 'Neu laden', run: () => location.reload() });
            }
          });
        });
      }).catch(() => { /* offline-Modus nicht verfügbar */ });
    });
  }

  // Für Tests/Debugging
  window.__bp = { get state() { return S; }, render, go };

  render({ enter: true });
})();
