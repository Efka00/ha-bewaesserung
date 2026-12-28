// Einstieg für Home Assistant: verbindet die Seite mit der Integration.
import './bewaesserung-seite.js';

const TYP = 'bewaesserung';
const TAG = 86400;

for (const [familie, gewicht, datei] of [['IBM Plex Sans', '400', 'plex-400'], ['IBM Plex Sans', '600', 'plex-600'], ['IBM Plex Mono', '600', 'plex-mono-600']]) {
  if (![...document.fonts].some((f) => f.family.replaceAll('"', '') === familie && f.weight === gewicht)) {
    document.fonts.add(new FontFace(familie, `url(${new URL(`${datei}.woff2`, import.meta.url).href})`, { weight: gewicht, display: 'swap' }));
  }
}

/** Stand der Anlage. Meldet sich bei jeder Änderung; geschaltet wird über die Entities. */
class Anlage {
  daten = null;
  #hoerer = new Set();
  #ende = null;
  #wecker;
  #zu = false;
  #verlauf = new Map();

  constructor(hass) {
    this.hass = hass;
    // Nach einem Neustart von Home Assistant kennt es den Befehl erst nach einer Weile.
    this.neu = () => { this.#ende = null; this.#verbinden(); };
    hass.connection.addEventListener('ready', this.neu);
    this.#verbinden();
  }
  async #verbinden() {
    clearTimeout(this.#wecker);
    if (this.#zu || this.#ende) return;
    const ende = this.#ende = this.hass.connection.subscribeMessage((d) => {
      this.versatz = d.jetzt - Date.now() / 1000;
      this.daten = d;
      this.fehler = null;
      this.#hoerer.forEach((f) => f());
    }, { type: `${TYP}/abonnieren` }, { resubscribe: false });
    try {
      const ab = await ende;
      if (this.#zu) ab();
    } catch (e) {
      if (this.#ende !== ende || this.#zu) return;
      this.#ende = null;
      this.fehler = e?.message ?? 'Keine Verbindung zur Integration';
      this.#hoerer.forEach((f) => f());
      this.#wecker = setTimeout(() => this.#verbinden(), 5000);
    }
  }
  schliessen() {
    this.#zu = true;
    clearTimeout(this.#wecker);
    this.hass.connection.removeEventListener('ready', this.neu);
    this.#ende?.then((ab) => ab()).catch(() => {});
  }
  abonnieren(f) { this.#hoerer.add(f); return () => this.#hoerer.delete(f); }

  get zeitzone() { return this.hass.config.time_zone; }
  /** Uhr von Home Assistant in Sekunden, die des Geräts kann falsch gehen. */
  get jetzt() { return Date.now() / 1000 + (this.versatz ?? 0); }

  #dienst(entity, dienst, angaben = {}) {
    if (!entity) throw new Error('Die Entity dafür ist in Home Assistant deaktiviert');
    return this.hass.callService(entity.split('.')[0], dienst, { entity_id: entity, ...angaben }, undefined, false);
  }
  async starten(z) { await this.#dienst(z.entities.hand, 'turn_on'); }
  /** Von Hand geöffnete Ventile kennt der Handstart nicht, sie werden direkt geschlossen. */
  async stoppen(z) {
    if (z.laeuft || z.hand) await this.#dienst(z.entities.hand, 'turn_off');
    else await this.#dienst(z.ventil, z.ventil.startsWith('valve.') ? 'close_valve' : 'turn_off');
  }
  async automatik(an) { await this.#dienst(this.daten.entities.automatik, an ? 'turn_on' : 'turn_off'); }
  async ausblasen(an) { await this.#dienst(this.daten.entities.ausblasen, an ? 'turn_on' : 'turn_off'); }
  async setze(z, was, wert) {
    const [dienst, feld] = { modus: ['select_option', 'option'], start: ['set_value', 'time'] }[was] ?? ['set_value', 'value'];
    await this.#dienst(z.entities[was], dienst, { [feld]: was === 'start' ? `${wert}:00` : wert });
  }

  /** Stundenwerte der letzten sieben Tage als [Zeit, Prozent], aus der Statistik oder dem Verlauf. */
  verlauf(sensor) {
    const alt = this.#verlauf.get(sensor);
    if (alt && this.jetzt - alt.am < 900) return alt.werte;
    const eintrag = { am: this.jetzt, werte: alt?.werte ?? null };
    this.#verlauf.set(sensor, eintrag);
    this.#holen(sensor).then((w) => { eintrag.werte = w; }, () => { eintrag.werte ??= []; }).then(() => this.#hoerer.forEach((f) => f()));
    return eintrag.werte;
  }
  async #holen(sensor) {
    const von = new Date((this.jetzt - 7 * TAG) * 1000).toISOString();
    const statistik = await this.hass.callWS({ type: 'recorder/statistics_during_period', start_time: von, statistic_ids: [sensor], period: 'hour', types: ['mean'] });
    if (statistik[sensor]?.length > 1) return statistik[sensor].filter((p) => p.mean >= 1 && p.mean <= 99).map((p) => [(p.start + p.end) / 2000, p.mean]);
    const verlauf = await this.hass.callWS({ type: 'history/history_during_period', start_time: von, entity_ids: [sensor], minimal_response: true, no_attributes: true });
    const werte = [];
    for (const p of verlauf[sensor] ?? []) {
      const v = parseFloat(p.s), t = p.lu ?? p.lc;
      if (v >= 1 && v <= 99 && (!werte.length || t - werte.at(-1)[0] >= 1800)) werte.push([t, v]);
    }
    return werte;
  }
}

class BewaesserungPanel extends HTMLElement {
  #hass;
  #seite;

  set hass(hass) {
    this.#hass = hass;
    if (this.#seite?.anlage) this.#seite.anlage.hass = hass;
    this.style.colorScheme = hass.themes?.darkMode ? 'dark' : 'light';
  }
  set narrow(schmal) { this.schmal = schmal; if (this.#seite) this.#seite.menue = schmal; }

  connectedCallback() {
    // Home Assistant lässt Platz für Kamera-Loch und Gestenleiste, gibt dem Panel aber keine Höhe vor.
    this.style.cssText += ';display:block;height:calc(100dvh - var(--safe-area-inset-top, 0px) - var(--safe-area-inset-bottom, 0px))';
    this.#seite ??= this.appendChild(document.createElement('bewaesserung-seite'));
    this.#seite.menue = this.schmal;
    this.#seite.anlage = new Anlage(this.#hass);
  }
  disconnectedCallback() { this.#seite.anlage.schliessen(); this.#seite.anlage = null; }
}
customElements.get('bewaesserung-panel') ?? customElements.define('bewaesserung-panel', BewaesserungPanel);
