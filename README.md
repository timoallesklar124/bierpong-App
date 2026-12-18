# 🍺 Bierpong Turnier

Progressive Web App zur kompletten Verwaltung eines Bierpong-Turniers – optimiert fürs iPhone, läuft komplett offline.

**App öffnen:** https://timoallesklar124.github.io/bierpong-App/

<img src="qr.png" alt="QR-Code zur App" width="220">

## Funktionen
- **Spieler**: Name + Enter, sofort der nächste (mehrere mit Komma trennen)
- **Teams**: Teamgröße 1–4, Zufallsgenerator mit Misch-Animation, manuell zusammenstellen, lustige Zufallsnamen, Lösungen für ungerade Spielerzahlen (größeres Team, kleineres Team, Joker)
- **Turnier**: K.O.-System, Double Elimination oder Gruppenphase + K.O.; automatische Freilose, optional Spiel um Platz 3; zoombarer Turnierbaum
- **Ergebnisse**: Sieger antippen oder übrige Becher eintragen, Overtime, Rückgängig, nachträgliche Korrektur (Folgespiele werden automatisch angepasst)
- **Nächste Spiele**: mehrere Tische, automatische Tischzuweisung
- **Statistik**: Siege, Niederlagen, Becherdifferenz, Ranking, Siegerehrung mit Podium & Konfetti
- **Hausregeln** editierbar, **Backup** als JSON exportieren/importieren

## Dateien
| Datei | Zweck |
|---|---|
| `index.html` | App-Gerüst |
| `style.css` | Design |
| `app.js` | Oberfläche |
| `logic.js` | Turnierlogik (Baum, Freilose, Vorrücken, Korrekturen, Tische, Ranking) |
| `store.js` | Speichern in localStorage, Rückgängig, Export/Import |
| `sw.js` | Service Worker für Offline-Betrieb |
| `manifest.json`, `*.png` | App-Name und Icons für den Home-Bildschirm |
| `tests/logic.test.js` | Tests der Turnierlogik (nur für Entwicklung: `node tests/logic.test.js`) |

## Update veröffentlichen
Nach Änderungen in `sw.js` die Zeile `const VERSION = 'bierpong-v1'` hochzählen (z. B. `bierpong-v2`), damit iPhones die neue Version laden.
