# ha-bewaesserung – Hinweise für Claude

Custom Integration `bewaesserung` („Bewässerung“) für Home Assistant,
Nachfolger der AppDaemon-Bewässerung, installiert über den Marketplace (HACS).
Hardwareneutral: Ventile plus optional Feuchtesensoren, je Zone ein Gerät,
dazu das Ausblasen im Winter mit Kompressor-Steckdose. Sprache im Code, in der
Oberfläche und im Chat: Deutsch.

## Feste Regeln

- **Repo ist öffentlich:** keine persönlichen Daten ins Repo – keine IPs,
  echten Entity-IDs, Namen oder Tokens, nur Platzhalter. Das gilt auch für
  README, Beispiele und Commit-Nachrichten.
- So viel wie möglich in die Integration, keine Helfer in HA.
- **GitHub Actions:** nur `.github/workflows/release.yml`. Kein CI, keine
  Tests, kein hassfest im Repo – Martin will das so.

## Die Seite in der Seitenleiste

- `seite.py` meldet das Panel an und schickt den Stand (`bewaesserung/abonnieren`).
  Geschaltet wird nur über die Entities, die Seite hat keine eigenen Befehle.
- `seite/panel.js` = Verbindung zu HA, `seite/bewaesserung-seite.js` = Oberfläche
  (Lit ohne Build), `seite/bilder.js` = Zonenbilder nach Namen, `lit.js` und
  Schriften liegen bei (`LIZENZEN.txt`).
- Die Version steht in der Adresse der Dateien. Nach jeder Änderung an `seite/`
  muss sie steigen, sonst zeigen Browser den alten Stand.
- `brain.py`: Ändern sich Status- oder Grundtexte, `satz()` in
  `bewaesserung-seite.js` anpassen.

## Ablauf einer Änderung (geht komplett aus einem Claude-Chat)

1. Code ändern, mit `python3 -m py_compile custom_components/bewaesserung/*.py`
   prüfen; für einen Probelauf mit HA-Imports reicht
   `pip install --break-system-packages homeassistant` (im Arbeitsbereich, nicht
   im Repo).
2. Version hochzählen in `custom_components/bewaesserung/manifest.json`.
3. README: „**Stand:** Version X.Y.Z“ anpassen und in der Tabelle unter
   „Versionen“ oben eine Zeile `| X.Y.Z | Was sich geändert hat. |` ergänzen.
   Diese Zeile wird zum Release-Text.
4. Commit auf `main`, Nachricht `X.Y.Z: Kurzbeschreibung`, Stichpunkte im
   Text, mit `Co-Authored-By`-Zeile. Erst pushen, wenn Martin zugestimmt hat.
5. Nach dem Push auf `main` legt `release.yml` Tag und Release `vX.Y.Z` selbst
   an (nur wenn es die Version noch nicht gibt). Keinen Tag pushen und kein
   Release per API anlegen: beides ist aus Chat-Sitzungen gesperrt (Tag-Push
   bricht ab, Release-API HTTP 403). Commits ohne neue Version erzeugen kein
   Release.
6. Prüfen: `gh api repos/Efka00/ha-bewaesserung/releases --jq '.[0].tag_name'`
   (nur REST, GraphQL ist gesperrt) und den Lauf unter
   `gh api repos/Efka00/ha-bewaesserung/actions/runs?per_page=3`.
7. Martin installiert das Update im Marketplace und startet HA neu. Vorher macht
   er selbst einen Proxmox-Snapshot – Claude legt keine Backups an und startet
   HA nicht ohne sein OK neu. Laufen gerade Zonen oder das Ausblasen, nicht
   neu starten lassen.
