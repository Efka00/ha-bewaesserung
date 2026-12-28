// Die Seite „Bewässerung“: Garten, Heute, Ausblasen.
// Bekommt eine „anlage“ (siehe panel.js) mit dem Stand der Integration und den Befehlen dazu.
import { LitElement, html, css, nothing, classMap, live } from './lit.js';
import { bild, wasser } from './bilder.js';

const TAG = 86400;
const dauer = (s) => { const r = Math.max(0, Math.ceil(s)); return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`; };
const zahl = (n) => String(n).replace('.', ',');
const minuten = (m) => { const r = Math.round(m); return r >= 60 ? `${Math.floor(r / 60)} h ${r % 60 ? `${r % 60} min` : ''}`.trim() : `${r} min`; };
const gross = (s) => s && s[0].toUpperCase() + s.slice(1);
const namen = (zonen) => zonen.map((z) => z.name).join(', ');
const ARTEN = { Feuchtigkeit: 'zu trocken', Zeit: 'nach Uhrzeit', Hand: 'von Hand', Nachgeholt: 'nachgeholt', Übernommen: 'nach Neustart übernommen' };
const ANSICHTEN = [['garten', 'Garten'], ['heute', 'Heute'], ['ausblasen', 'Ausblasen']];

const zeichen = (d, voll) => html`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill=${voll ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d=${d}></path></svg>`;
const Z = {
  tropfen: 'M12 3.500C8 9 6 11.500 6 15a6 6 0 0 0 12 0c0-3.500-2-6-6-11.500z', stopp: 'M7 7h10v10H7z', weg: 'M6 6l12 12M18 6L6 18',
  kacheln: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', liste: 'M4 6h16M4 12h16M4 18h16', uhr: 'M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 8v4l3 2',
  warnung: 'M12 4L3 19h18zM12 10v4M12 16.500v.01',
};
const merken = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* ohne Speicher geht es auch */ } return null; };

// Das Ventil ist offen, aber nicht durch die Bewässerung.
const extern = (z) => !z.laeuft && z.offen && z.zustand === 'Läuft extern';
const laeuft = (z) => z.laeuft || extern(z);
const an = (z) => laeuft(z) || z.hand;
const defekt = (z) => !!z.sensor && z.ist == null;
const trocken = (z) => z.modus === 'Feuchtigkeit' && !['Gesperrt', 'Läuft'].includes(z.zustand) && z.ist != null && z.ist < z.soll;
const startUm = (z) => (z.zustand === 'Kein Bedarf' ? z.grund.match(/Start um (\d\d:\d\d)/)?.[1] : undefined);

class BewaesserungSeite extends LitElement {
  static properties = {
    anlage: { attribute: false }, menue: { type: Boolean }, ansicht: { state: true }, gewaehlt: { state: true }, offen: { state: true }, breit: { state: true },
    ordnung: { state: true }, form: { state: true }, frage: { state: true }, hinweis: { state: true }, punkt: { state: true },
  };
  // Eben eingestellte Werte, die noch auf dem Weg zu Home Assistant sind.
  #entwurf = new Map();

  constructor() {
    super();
    Object.assign(this, { menue: false, ansicht: 'garten', gewaehlt: null, offen: false, breit: true, ordnung: 'verteiler', form: merken('bw-form') === 'liste' ? 'liste' : 'kacheln', frage: null, hinweis: null, punkt: null });
  }
  connectedCallback() {
    super.connectedCallback();
    this.waechter = new ResizeObserver(() => { this.breit = this.offsetWidth >= 900; });
    this.waechter.observe(this);
    this.sekunde = setInterval(() => { if (this.d && (this.d.ausblasen.lauf || this.d.zonen.some((z) => z.laeuft))) this.requestUpdate(); }, 1000);
  }
  disconnectedCallback() { super.disconnectedCallback(); this.waechter.disconnect(); clearInterval(this.sekunde); }
  willUpdate(neu) { if (neu.has('anlage')) { this.abmelden?.(); this.abmelden = this.anlage?.abonnieren(() => this.requestUpdate()); } }
  updated(neu) {
    const d = this.renderRoot.querySelector('dialog');
    if (d && !d.open) d.showModal();
    // Als Popover, damit der Hinweis auch über einem offenen Blatt liegt.
    if (neu.has('hinweis') && this.hinweis) { const h = this.renderRoot.querySelector('.hinweis'); h.hidePopover(); h.showPopover(); }
  }

  // ---------------------------------------------------------------- Stand
  get d() { return this.anlage?.daten; }
  get jetzt() { return this.anlage.jetzt; }
  get blaest() { return !!this.d.ausblasen.lauf; }
  zone(id) { return this.d.zonen.find((z) => z.id === id); }
  get wahl() { return this.zone(this.gewaehlt) ?? this.d.zonen[0]; }
  get laufende() { return this.blaest ? [] : this.d.zonen.filter(laeuft).sort((a, b) => (a.ende ?? Infinity) - (b.ende ?? Infinity)); }
  get wartende() { return this.blaest ? [] : this.d.zonen.filter((z) => !laeuft(z) && ['Wartet', 'Nachholen', 'Läuft'].includes(z.zustand)).sort((a, b) => b.prio - a.prio); }
  rest(z) { return Math.max(0, (z.ende ?? 0) - this.jetzt); }

  /** Zonen am selben Verteiler gehören zusammen, exklusive Zonen und der Rasen stehen für sich. */
  get gruppen() {
    const g = new Map();
    for (const z of this.d.zonen) {
      const [k, name, ruhe] = z.rasen ? ['r', 'Rasen', 'hat Vorrang vor allem'] : z.exklusiv ? [z.id, z.name, 'läuft nur allein'] : [`v${z.verteiler}`, /^verteiler/i.test(z.verteiler) ? z.verteiler : `Verteiler ${z.verteiler}`, 'frei'];
      if (!g.has(k)) g.set(k, { k, name, ruhe, zonen: [] });
      g.get(k).zonen.push(z);
    }
    return [...g.values()].sort((a, b) => (a.k === 'r') - (b.k === 'r'));
  }

  // Zeiten gelten in der Zeitzone von Home Assistant, nicht in der des Geräts.
  #teile(s, form) { return new Intl.DateTimeFormat('de-DE', { timeZone: this.anlage.zeitzone, ...form }).format(s * 1000); }
  uhr(s) { return this.#teile(s, { hour: '2-digit', minute: '2-digit' }); }
  datum(s) { return this.#teile(s, { day: 'numeric', month: 'long', year: 'numeric' }); }
  wann(s) {
    const tag = this.datum(s);
    const t = tag === this.datum(this.jetzt) ? 'heute' : tag === this.datum(this.d.tag - 3600) ? 'gestern' : this.jetzt - s < 7 * TAG ? this.#teile(s, { weekday: 'long' }) : tag;
    return `${t}, ${this.uhr(s)} Uhr`;
  }
  /** Stunde des heutigen Tages, 9.5 ist halb zehn. */
  stunde(s) {
    if (s < this.d.tag) return 0;
    if (this.datum(s) !== this.datum(this.d.tag)) return 24;
    const [h, m] = this.uhr(s).split(':');
    return +h + m / 60;
  }

  /** Was die Zone gerade macht oder worauf sie wartet, in einem Satz. */
  satz(z) {
    const g = (z.grund ?? '').replace(/^Sensorfehler, /, '');
    if (z.laeuft) return `Noch ${dauer(this.rest(z))} min${z.offen == null ? ', Ventil nicht erreichbar' : ''}`;
    if (!g) return 'Wird gleich geprüft';
    switch (z.zustand) {
      case 'Läuft extern': return z.offen ? 'Läuft, am Ventil geschaltet' : 'Gerade gestoppt';
      case 'Läuft': return this.blaest ? 'Wird ausgeblasen' : 'Startet gleich';
      case 'Cooldown': return `Pause, ${g}`;
      case 'Nachlauf': return `Pause, ${g}`;
      case 'Aus': return 'Nur von Hand';
      case 'Rasen läuft': return z.nachholen ? `Rasen läuft, holt danach ${Math.round(z.nachholen)} min nach` : 'Gesperrt, Rasen läuft';
      case 'Nachholen': return `Holt nach: ${g}`;
      case 'Wartet': { const t = g.match(/(\d+)% zu trocken/); return `Wartet: ${t ? `${t[1]} % zu trocken` : g}`; }
      case 'Kein Bedarf': return g.includes('>=') ? 'Feucht genug' : gross(g);
      default: return gross(g);
    }
  }

  // ---------------------------------------------------------------- Bedienen
  zeige(ansicht) { this.ansicht = ansicht; this.offen = false; this.renderRoot.querySelector('main')?.scrollTo(0, 0); }
  melde(text) { clearTimeout(this.wecker); this.hinweis = text; this.wecker = setTimeout(() => (this.hinweis = null), 4500); }
  waehle(z) { this.gewaehlt = z.id; this.punkt = null; if (!this.breit) this.offen = true; }
  zu() { this.offen = false; this.frage = null; }
  /** Befehl ausführen und sagen, was daraus wurde. */
  async tue(befehl, danach) {
    try { await befehl; if (danach) this.melde(danach()); }
    catch (e) { this.melde(`Hat nicht geklappt: ${e?.message || 'keine Antwort von Home Assistant'}`); this.requestUpdate(); }
  }

  /** Ein Knopf für Start und Stopp. Der Rasen fragt nach, wenn er andere Zonen verdrängt. */
  schalte(z) {
    if (an(z)) { const lief = laeuft(z); this.tue(this.anlage.stoppen(z), () => (lief ? `${z.name} gestoppt` : `${z.name} wartet nicht mehr`)); return; }
    const weg = this.laufende.filter((x) => x.laeuft && !x.rasen);
    if (z.rasen && weg.length) { this.offen = false; this.frage = { art: 'rasen', z, weg }; return; }
    this.starte(z);
  }
  starte(z) {
    this.tue(this.anlage.starten(z), () => { const n = this.zone(z.id) ?? z; return n.laeuft ? `${n.name} läuft, ${minuten(this.rest(n) / 60)}` : `${n.name}. ${this.satz(n)}`; });
  }

  wert(z, was) { return this.#entwurf.get(`${z.id}.${was}`)?.wert ?? z[was]; }
  /** Sofort anzeigen, aber erst senden, wenn kurz nichts mehr getippt wird. */
  stelle(z, was, wert) {
    const k = `${z.id}.${was}`, anlage = this.anlage;
    clearTimeout(this.#entwurf.get(k)?.wecker);
    const e = { wert };
    e.wecker = setTimeout(async () => {
      await this.tue(anlage.setze(z, was, wert));
      if (this.#entwurf.get(k) === e) { this.#entwurf.delete(k); this.requestUpdate(); }
    }, 500);
    this.#entwurf.set(k, e);
    this.requestUpdate();
  }

  // ---------------------------------------------------------------- Rahmen
  render() {
    if (!this.anlage) return nothing;
    const d = this.d;
    const menue = this.menue ? html`<button class="menue" aria-label="Menü von Home Assistant" @click=${() => this.dispatchEvent(new Event('hass-toggle-menu', { bubbles: true, composed: true }))}>${zeichen(Z.liste)}</button>` : nothing;
    if (!d?.zonen.length) {
      return html`<header>${menue}<b class="titel"><span>Bewässerung</span></b></header><div class="leer"><p>${d ? 'Noch keine Zonen. Du legst sie unter Einstellungen, Geräte & Dienste, Bewässerung, Konfigurieren an.' : this.anlage.fehler ?? 'Garten wird geladen …'}</p></div>`;
    }
    return html`
      <header>${menue}
        <b class="titel">${this.menue ? nothing : html`<span class="marke" aria-hidden="true">${this.gruppen.map((g) => html`<u class=${classMap({ an: !this.blaest && g.zonen.some(laeuft) })}></u>`)}</span>`}<span>Bewässerung</span></b>
        <nav>${ANSICHTEN.map(([k, n]) => html`<button class=${classMap({ an: this.ansicht === k })} aria-current=${this.ansicht === k ? 'page' : 'false'} @click=${() => this.zeige(k)}>${n}</button>`)}</nav>
        <label class="auto"><span>Automatik</span><input id="automatik" class="schalter" type="checkbox" role="switch" .checked=${live(d.automatik)} @change=${(e) => { const ein = e.target.checked; this.tue(this.anlage.automatik(ein), () => (ein ? 'Automatik ist an' : 'Automatik ist aus. Von Hand geht weiter.')); }}></label>
      </header>
      ${this[this.ansicht]()}
      ${this.frage ? this.nachfrage() : this.offen && !this.breit && this.ansicht === 'garten' ? html`<dialog class="blatt" aria-label=${this.wahl.name} @close=${this.zu} @click=${(e) => e.target.localName === 'dialog' && this.zu()}>${this.detail(this.wahl)}</dialog>` : nothing}
      ${this.hinweis ? html`<div class="hinweis" role="status" popover="manual">${this.hinweis}</div>` : nothing}`;
  }

  nachfrage() {
    const { art, z, weg } = this.frage, viele = weg?.length > 1;
    const [titel, text, knopf, los] = art === 'rasen'
      ? [`${z.name} starten?`, `Der Rasen braucht den ganzen Druck. ${namen(weg)} ${viele ? 'werden' : 'wird'} jetzt angehalten und ${viele ? 'holen' : 'holt'} die Restzeit danach nach.`, 'Rasen starten', () => this.starte(z)]
      : ['Ausblasen starten?', 'Ist das Wasser abgestellt und der Kompressor angeschlossen? Laufende Zonen werden beendet, bis zum Ende ist kein Start von Hand möglich.', 'Ausblasen starten', () => this.tue(this.anlage.ausblasen(true), () => 'Ausblasen gestartet')];
    return html`<dialog class="frage" aria-labelledby="frage" @close=${this.zu}><h2 id="frage">${titel}</h2><p>${text}</p><div class="tasten"><button @click=${this.zu}>Abbrechen</button><button class="haupt" @click=${() => { this.zu(); los(); }}>${knopf}</button></div></dialog>`;
  }

  // ---------------------------------------------------------------- Garten
  garten() {
    const zonen = this.d.zonen, feucht = (z) => (z.ist == null ? Infinity : z.ist / (z.soll || 1));
    const gruppen = this.ordnung === 'verteiler' ? this.gruppen : [{ zonen: [...zonen].sort((x, y) => (feucht(x) === feucht(y) ? x.nr - y.nr : feucht(x) - feucht(y))) }];
    // Skala der Feuchte: 70 % reichen meist, nassere Böden brauchen die ganze.
    this.skala = zonen.some((z) => Math.max(z.ist ?? 0, z.soll ?? 0) > 62) ? 100 : 70;
    const rasen = !this.blaest && zonen.some((z) => z.rasen && an(z));
    const wahl = (k, was, name, z) => html`<button class=${classMap({ an: this[was] === k })} aria-pressed=${this[was] === k} aria-label=${name} title=${name} @click=${() => { this[was] = k; if (was === 'form') merken('bw-form', k); }}>${z ?? name}</button>`;
    return html`<main class="garten">
      <div class="haupt-spalte">
        ${this.band()}
        <div class="leiste">
          <div class="umschalter" role="group" aria-label="Reihenfolge">${wahl('verteiler', 'ordnung', 'Verteiler')}${wahl('trocken', 'ordnung', 'Trockenste zuerst')}</div>
          <div class="umschalter" role="group" aria-label="Darstellung">${wahl('kacheln', 'form', 'Kacheln', zeichen(Z.kacheln))}${wahl('liste', 'form', 'Liste', zeichen(Z.liste))}</div>
        </div>
        ${gruppen.map((g) => {
          const offen = this.blaest ? [] : g.zonen.filter(laeuft);
          return html`<section>
            ${g.name ? html`<div class=${classMap({ rohr: true, an: offen.length > 0 })}><h2>${g.name}</h2><i aria-hidden="true"></i><small>${offen.length > 1 ? `${offen.length} laufen` : offen.length ? `${offen[0].name} läuft` : rasen && g.k !== 'r' ? 'gesperrt, Rasen läuft' : g.ruhe}</small></div>` : nothing}
            <div class=${this.form}>${g.zonen.map((z) => (this.form === 'liste' ? this.zeile(z) : this.kachel(z)))}</div></section>`;
        })}
      </div>
      ${this.breit ? html`<aside aria-label="Ausgewählte Zone">${this.detail(this.wahl)}</aside>` : nothing}
    </main>`;
  }

  /** Das Band oben: was läuft, wie lange noch, was als Nächstes kommt. */
  band() {
    const { automatik, zonen, fenster } = this.d, offen = this.laufende, dann = this.wartende;
    const holen = zonen.filter((z) => z.nachholen && ['Rasen läuft', 'Nachlauf'].includes(z.zustand)), rasen = zonen.some((z) => z.rasen && an(z));
    const naechste = zonen.filter(startUm).sort((x, y) => startUm(x).localeCompare(startUm(y)))[0];
    const ruhe = zonen.some((z) => z.zustand === 'Ruhezeit');
    return html`<div class="jetzt">
      <h1>${this.blaest ? 'Ausblasen läuft' : offen.length ? (offen.length === 1 ? 'Eine Zone läuft' : `${offen.length} Zonen laufen`) : automatik ? 'Gerade läuft nichts' : 'Automatik ist aus'}</h1>
      ${offen.map((z) => html`<div class="lauf">
        ${z.laeuft ? html`<span class="stand" style="width:${Math.max(0, 100 - this.rest(z) / (z.lauf * 60) * 100).toFixed(2)}%"><svg viewBox="0 0 10 80" preserveAspectRatio="none" aria-hidden="true"><path d="M0 -40${'q8 10 0 20'.repeat(8)}V120H-2V-40z"></path></svg></span>` : nothing}
        <button class="lname" @click=${() => this.waehle(z)}><b>${z.name}</b><small>${z.laeuft ? `bis ${this.uhr(z.ende)} Uhr${z.per_hand ? ', von Hand' : ''}` : 'am Ventil geschaltet'}</small></button>
        ${z.laeuft ? html`<span class="zeit">${dauer(this.rest(z))}</span>` : nothing}
        <button class="rund" aria-label="${z.name} stoppen" @click=${() => this.schalte(z)}>${zeichen(Z.stopp, true)}</button></div>`)}
      <p>${this.blaest ? 'So lange ruht die Bewässerung.'
        : holen.length ? html`${rasen ? 'Der Rasen hat Vorrang. Danach holen nach' : 'Gleich holen nach'}: <b>${namen(holen)}</b>`
        : dann.length ? html`Danach: <b>${namen(dann)}</b>`
        : !automatik ? 'Zonen starten nur, wenn du sie antippst.'
        : ruhe && fenster[0] ? `Ruhezeit. Von selbst startet erst ab ${fenster[0].slice(0, 5)} Uhr wieder etwas.`
        : naechste ? html`Als Nächstes: <b>${naechste.name}</b> um ${startUm(naechste)} Uhr`
        : 'Es wartet keine Zone.'}</p>
    </div>`;
  }

  knopf(z) {
    return html`<button class=${classMap({ rund: true, an: an(z) })} ?disabled=${this.blaest} aria-label="${z.name} ${an(z) ? 'stoppen' : 'starten'}" @click=${() => this.schalte(z)}>${zeichen(an(z) ? Z.stopp : Z.tropfen, true)}</button>`;
  }

  /** Bild der Zone auf ihrem Boden. Das Wasser im Boden steht so hoch wie die Feuchte, die Linie ist der Sollwert. */
  beet(z, gross) {
    const h = (v) => `${Math.min(100, v / this.skala * 100).toFixed(1)}%`, soll = this.wert(z, 'soll'), nass = laeuft(z) && !this.blaest;
    return html`<div class=${classMap({ beet: true, laeuft: nass, gross: !!gross })}>
      <svg class="bild" viewBox="0 0 160 90" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${bild(z)}${nass ? wasser(z) : nothing}</svg>
      <div class="boden">
        ${z.ist != null ? html`<div class="nass" style="height:${h(z.ist)}"><svg viewBox="0 0 160 6" preserveAspectRatio="none" aria-hidden="true"><path d="M0 6V3${'q5 -3.5 10 0t10 0'.repeat(10)}V6z"></path></svg></div><span class="soll" style="bottom:${h(soll)}">${gross ? html`<em>Soll ${soll} %</em>` : nothing}</span><b>${Math.round(z.ist)}<small> %</small></b>`
        : html`<b class="ohne">${defekt(z) ? 'Sensor defekt' : z.modus === 'Zeit' ? `täglich ${z.start}` : `${this.wert(z, 'lauf')} min`}</b>`}
      </div></div>`;
  }

  flaeche(z) { return html`<button class="flaeche" @click=${() => this.waehle(z)}><b>${z.name}</b><small class=${classMap({ dran: laeuft(z), durstig: !laeuft(z) && (trocken(z) || z.zustand === 'Fehler') })}>${this.satz(z)}</small></button>`; }
  kachel(z) {
    return html`<article class=${classMap({ kachel: true, gewaehlt: this.breit && this.wahl === z })}>${this.beet(z)}${this.flaeche(z)}${this.knopf(z)}</article>`;
  }
  zeile(z) {
    return html`<article class=${classMap({ zeile: true, gewaehlt: this.breit && this.wahl === z })}>${this.flaeche(z)}
      <span class="mini">${z.ist != null ? html`<span class="messer"><u style="width:${Math.min(100, z.ist / this.skala * 100)}%"></u><i style="left:${Math.min(100, z.soll / this.skala * 100)}%"></i></span><small>${Math.round(z.ist)} %</small>` : nothing}</span>
      ${this.knopf(z)}</article>`;
  }

  // ---------------------------------------------------------------- Zone
  detail(z) {
    const durst = !laeuft(z) && (trocken(z) || z.zustand === 'Fehler'), letzter = this.d.protokoll.findLast((p) => p.zone === z.id)?.von ?? z.letzte;
    const stellen = (was, name, einheit, von, bis) => {
      const w = this.wert(z, was), setze = (v) => this.stelle(z, was, Math.min(bis, Math.max(von, Math.round(v))));
      return html`<div class="einst"><span>${name}</span><div class="stellen">
        <button aria-label="${name} verringern" ?disabled=${w <= von} @click=${() => setze(w - 1)}>−</button>
        <label><input type="number" inputmode="numeric" min=${von} max=${bis} aria-label=${name} .value=${live(String(w))} @focus=${(e) => e.target.select()} @change=${(e) => (e.target.value ? setze(+e.target.value) : this.requestUpdate())}>${einheit}</label>
        <button aria-label="${name} erhöhen" ?disabled=${w >= bis} @click=${() => setze(w + 1)}>+</button></div></div>`;
    };
    const modus = this.wert(z, 'modus');
    return html`<div class="detail">
      ${this.breit ? nothing : html`<button class="rund schliessen" aria-label="Schließen" @click=${this.zu}>${zeichen(Z.weg)}</button>`}
      ${this.beet(z, true)}
      <div class="rumpf">
        <div><h2>${z.name}</h2><p class=${classMap({ leise: !laeuft(z) && !durst, durstig: durst })}>${this.satz(z)}</p></div>
        <button class=${classMap({ breit: true, haupt: !an(z), halt: an(z) })} ?disabled=${this.blaest} @click=${() => this.schalte(z)}>${zeichen(an(z) ? Z.stopp : Z.tropfen, true)}${z.laeuft ? `Stoppen, noch ${dauer(this.rest(z))}` : extern(z) ? 'Stoppen' : z.hand ? 'Nicht mehr warten' : `Jetzt ${this.wert(z, 'lauf')} min gießen`}</button>
        ${defekt(z) ? html`<p class="warn">${zeichen(Z.warnung)}<span>Der Feuchtesensor liefert keinen brauchbaren Wert.${z.modus === 'Feuchtigkeit' ? ' Die Zone läuft so lange nach Uhrzeit.' : ''}</span></p>` : nothing}
        ${z.sensor ? this.kurve(z) : nothing}
        <section><h3>Einstellungen</h3>
          <div class="einst"><span>Modus</span><div class="umschalter" role="group" aria-label="Modus">${['Aus', 'Zeit', ...(z.sensor ? ['Feuchtigkeit'] : [])].map((m) => html`<button class=${classMap({ an: modus === m })} aria-pressed=${modus === m} @click=${() => this.stelle(z, 'modus', m)}>${m === 'Feuchtigkeit' ? 'Feuchte' : m}</button>`)}</div></div>
          ${stellen('lauf', 'Laufzeit', 'min', 1, 180)}
          ${modus === 'Feuchtigkeit' ? html`${stellen('soll', 'Sollwert', '%', 0, 100)}${stellen('wdh', 'Höchstens am Tag', '×', 1, 10)}` : nothing}
          ${modus === 'Zeit' || (modus === 'Feuchtigkeit' && (defekt(z) || z.rasen)) ? html`<label class="einst"><span>Startzeit</span><input id="startzeit" type="time" .value=${live(this.wert(z, 'start'))} @change=${(e) => (e.target.value ? this.stelle(z, 'start', e.target.value.slice(0, 5)) : this.requestUpdate())}></label>` : nothing}
        </section>
        <dl><dt>Zuletzt</dt><dd>${letzter ? gross(this.wann(letzter)) : 'noch nie'}</dd><dt>Läufe heute</dt><dd>${z.laeufe}</dd><dt>Verteiler</dt><dd>${z.verteiler}${z.exklusiv ? ', läuft nur allein' : ''}</dd><dt>Ventil meldet</dt><dd>${z.offen == null ? 'nichts, nicht erreichbar' : z.offen ? 'offen' : 'zu'}</dd></dl>
      </div></div>`;
  }

  /** Bodenfeuchte der letzten sieben Tage mit Sollwert und den Läufen darunter. */
  kurve(z) {
    const bis = this.jetzt, von = bis - 7 * TAG, geladen = this.anlage.verlauf(z.sensor);
    if (!geladen) return html`<section class="kurve"><h3>Bodenfeuchte, 7 Tage</h3><p class="leise">Wird geladen …</p></section>`;
    const p = z.ist == null ? geladen : [...geladen, [bis, z.ist]];
    if (p.length < 3) return nothing;
    const soll = this.wert(z, 'soll'), n = p.length - 1, werte = p.map((q) => q[1]);
    const unten = Math.max(0, Math.floor((Math.min(...werte, soll) - 4) / 10) * 10), oben = Math.min(100, Math.ceil((Math.max(...werte, soll) + 2) / 10) * 10);
    const x = (t) => Math.max(0, Math.min(100, (t - von) / (bis - von) * 100)), y = (v) => (1 - (v - unten) / (oben - unten)) * 100;
    // Fehlen mehr als zwölf Stunden, bleibt eine Lücke, statt etwas dazuzuerfinden.
    const stuecke = [];
    p.forEach((q, i) => { if (!i || q[0] - p[i - 1][0] > TAG / 2) stuecke.push([]); stuecke.at(-1).push(`${x(q[0]).toFixed(2)} ${y(q[1]).toFixed(2)}`); });
    const linie = stuecke.map((s) => `M${s.join('L')}`).join('');
    const flaeche = stuecke.map((s) => `M${s[0].split(' ')[0]} 100L${s.join('L')}L${s.at(-1).split(' ')[0]} 100z`).join('');
    const laeufe = this.d.protokoll.filter((l) => l.zone === z.id && l.von >= von);
    const k = this.punkt == null ? null : Math.min(this.punkt, n);
    const zeig = (e) => { const r = e.currentTarget.getBoundingClientRect(), t = von + (e.clientX - r.left) / r.width * (bis - von); this.punkt = p.reduce((b, q, i) => (Math.abs(q[0] - t) < Math.abs(p[b][0] - t) ? i : b), 0); };
    const taste = (e) => { const s = { ArrowLeft: -6, ArrowRight: 6 }[e.key]; if (s) { e.preventDefault(); this.punkt = Math.max(0, Math.min(n, (k ?? n) + s)); } };
    return html`<section class="kurve"><h3>Bodenfeuchte, 7 Tage</h3>
      <div class="plot"><span class="ax" style="top:0">${oben} %</span><span class="ax" style="top:100%">${unten} %</span>
        <div class="feld" tabindex="0" role="img" aria-label="Bodenfeuchte der letzten 7 Tage, zuletzt ${Math.round(werte[n])} Prozent, Soll ${soll} Prozent, ${laeufe.length} Läufe" @pointermove=${zeig} @pointerdown=${zeig} @pointerleave=${() => (this.punkt = null)} @blur=${() => (this.punkt = null)} @keydown=${taste}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="wash" d=${flaeche}></path><path class="sollinie" d="M0 ${y(soll)}H100"></path><path class="linie" d=${linie}></path></svg>
          <em style="top:${y(soll)}%">Soll ${soll} %</em>
          ${k != null ? html`<i class="faden" style="left:${x(p[k][0])}%"></i><i class="dot" style="left:${x(p[k][0])}%;top:${y(werte[k])}%"></i><span class="tipp" style="left:${x(p[k][0])}%;transform:translateX(-${x(p[k][0])}%)"><b>${Math.round(werte[k])} %</b> ${this.wann(p[k][0])}</span>` : nothing}
        </div></div>
      <div class="laeufe" aria-hidden="true">${laeufe.map((l) => html`<i style="left:${x(l.von)}%">${zeichen(Z.tropfen, true)}</i>`)}</div>
      <div class="tage" aria-hidden="true"><span>vor 7 Tagen</span><span>jetzt</span></div></section>`;
  }

  // ---------------------------------------------------------------- Heute
  heute() {
    const { zonen, tag, fenster, automatik } = this.d, jetzt = this.jetzt, h = (s) => this.stunde(s);
    const lauf = this.d.protokoll.filter((p) => (p.bis ?? jetzt) > tag).sort((a, b) => b.von - a.von);
    const summe = lauf.reduce((m, p) => m + ((p.bis ?? jetzt) - Math.max(tag, p.von)) / 60, 0);
    const plan = new Map(automatik ? zonen.filter(startUm).map((z) => { const [st, mi] = startUm(z).split(':'); return [z.id, +st + mi / 60]; }) : []);
    for (const z of this.wartende) plan.set(z.id, h(jetzt));
    // Die Achse zeigt das Startfenster und alles, was außerhalb davon lief.
    const [auf, zu] = fenster.map((f) => (f ? +f.slice(0, 2) + f.slice(3, 5) / 60 : 0));
    const [a, b] = auf < zu ? [Math.floor(Math.min(auf, ...lauf.map((p) => h(p.von)))), Math.ceil(Math.max(zu, ...lauf.map((p) => h(p.bis ?? jetzt))))] : [0, 24];
    const x = (st) => Math.max(0, Math.min(100, (st - a) / (b - a) * 100)), schritt = b - a <= 8 ? 2 : b - a <= 18 ? 4 : 6;
    const achse = []; for (let s = a; s <= b; s += schritt) achse.push(s);
    const j = h(jetzt), name = (id) => this.zone(id)?.name ?? 'Gelöschte Zone';
    return html`<main class="seite">
      <h1>${lauf.length ? `Heute ${minuten(Math.max(1, summe))} gegossen` : 'Heute lief noch nichts'}</h1>
      <p class="leise">${lauf.length ? `${lauf.length} ${lauf.length === 1 ? 'Lauf' : 'Läufe'} seit Mitternacht. ` : ''}${!automatik ? 'Die Automatik ist aus, Zonen starten nur von Hand.' : auf === zu ? 'Die Automatik darf rund um die Uhr starten.' : `Von selbst startet nur zwischen ${fenster[0].slice(0, 5)} und ${fenster[1].slice(0, 5)} Uhr etwas.`}</p>
      <div class="zwei">
        <section><h2>Tagesplan</h2>
          <div class="tagplan"><div class="tz kopf"><span></span><div>${achse.map((s) => html`<small class=${classMap({ links: s === a, rechts: s === b })} style="left:${x(s)}%">${s}</small>`)}</div></div>
          ${zonen.filter((z) => !z.rasen || plan.has(z.id) || lauf.some((p) => p.zone === z.id)).map((z) => html`<div class="tz"><button class="flaeche" @click=${() => { this.zeige('garten'); this.waehle(z); }}>${z.name}</button>
            <div>${achse.filter((s) => s > a && s < b).map((s) => html`<u style="left:${x(s)}%"></u>`)}
              ${lauf.filter((p) => p.zone === z.id).map((p) => html`<i class=${classMap({ an: !p.bis })} title="${this.uhr(p.von)} bis ${this.uhr(p.bis ?? z.ende ?? jetzt)}, ${ARTEN[p.art]}" style="left:${x(h(p.von))}%;width:max(5px,${x(h(p.bis ?? jetzt)) - x(h(p.von))}%)"></i>`)}
              ${plan.has(z.id) ? html`<i class="plan" title=${startUm(z) ? `kommt um ${startUm(z)}` : 'wartet'} style="left:${x(plan.get(z.id))}%;width:max(6px,${z.lauf / 60 / (b - a) * 100}%)"></i>` : nothing}
              ${j >= a && j <= b ? html`<s style="left:${x(j)}%"></s>` : nothing}</div></div>`)}</div>
          <p class="legende"><span><i></i>gelaufen</span><span><i class="an"></i>läuft</span><span><i class="plan"></i>kommt noch</span><span><s></s>jetzt, ${this.uhr(jetzt)} Uhr</span></p>
        </section>
        <section><h2>Ablauf</h2>
          ${lauf.length ? html`<ol class="ablauf">${lauf.map((p) => html`<li><time>${this.uhr(p.von)}</time><span><b>${name(p.zone)}</b><small>${ARTEN[p.art]}</small></span><span class="wert">${p.bis || !this.zone(p.zone) ? minuten(Math.max(1, ((p.bis ?? jetzt) - p.von) / 60)) : html`<small class="dran">noch ${dauer(this.rest(this.zone(p.zone)))}</small>`}</span></li>`)}</ol>` : html`<p class="leise">Hier steht später, wann welche Zone lief und warum.</p>`}
        </section>
      </div></main>`;
  }

  // ---------------------------------------------------------------- Ausblasen
  ausblasen() {
    const { lauf, zuletzt, zonen: ids, minuten: je, gruppe, pause } = this.d.ausblasen;
    const liste = ids.map((id) => this.zone(id)).filter(Boolean), gruppen = [];
    for (let i = 0; i < liste.length; i += gruppe) gruppen.push(liste.slice(i, i + gruppe));
    const dran = lauf ? Math.max(0, lauf.nr - 1) : -1, rest = lauf?.bis ? Math.max(0, lauf.bis - this.jetzt) : 0, blaest = lauf?.phase === 'zone';
    const frisch = !lauf && zuletzt && this.jetzt - zuletzt.am < TAG;
    const text = !lauf ? (frisch ? (!/^Ausblasen fertig/.test(zuletzt.text) ? 'Ausblasen abgebrochen' : /erreichbar/.test(zuletzt.text) ? 'Nicht alle Zonen ausgeblasen' : 'Ausblasen ist fertig') : 'Leitungen winterfest machen')
      : { start: 'Ausblasen startet', vorlauf: 'Kompressor läuft an', pause: 'Kompressor kühlt ab', wechsel: 'Nächste Zone' }[lauf.phase] ?? `${liste[dran]?.name} wird ausgeblasen`;
    return html`<main class="seite schmal">
      <div class="jetzt winter"><h1>${text}</h1>
        ${lauf ? html`<div class="gross">${dauer(rest)}</div><p>${dran} von ${liste.length} Zonen fertig</p><button class="halt" @click=${() => this.tue(this.anlage.ausblasen(false), () => 'Ausblasen abgebrochen')}>${zeichen(Z.stopp, true)}Abbrechen</button>`
        : html`${zuletzt ? html`<p>${frisch ? zuletzt.text : `Zuletzt am ${this.datum(zuletzt.am)}: ${zuletzt.text}`}</p>` : nothing}
          <p>${liste.length ? `${liste.length} Zonen nacheinander, je ${zahl(je)} min. ${gruppen.length > 1 ? `Nach ${gruppe} Zonen macht der Kompressor ${zahl(pause)} min Pause. ` : ''}Dauert etwa ${minuten(liste.length * je + (gruppen.length - 1) * pause)}.` : 'Es ist keine Zone zum Ausblasen ausgewählt. Das stellst du in der Integration unter Konfigurieren, Ausblasen ein.'}</p>
          <button class="hell" ?disabled=${!liste.length} @click=${() => (this.frage = { art: 'ausblasen' })}>${frisch ? 'Noch einmal ausblasen' : 'Ausblasen starten'}</button>`}</div>
      ${gruppen.map((g, k) => html`${k && pause ? html`<p class=${classMap({ pause: true, an: lauf?.phase === 'pause' && dran === k * gruppe })}>${zeichen(Z.uhr)}${zahl(pause)} min Pause für den Kompressor</p>` : k ? html`<p class="pause"></p>` : nothing}
        <ol class="folge">${g.map((z, j) => { const i = k * gruppe + j, weg = lauf?.ausgelassen.includes(z.id), durch = lauf && i < dran && !weg, jetzt = blaest && i === dran;
          return html`<li class=${classMap({ fertig: !!durch, dran: jetzt })}><svg viewBox="0 0 160 90" aria-hidden="true">${bild(z)}</svg><b>${z.name}</b><span class=${classMap({ durstig: !!weg })}>${weg ? 'nicht erreichbar' : durch ? 'leer' : jetzt ? `noch ${dauer(rest)}` : `${zahl(je)} min`}</span>${jetzt ? html`<u style="width:${100 - rest / (je * 60) * 100}%"></u>` : nothing}</li>`; })}</ol>`)}
      ${this.d.zonen.some((z) => z.rasen) ? html`<p class="leise">Der Rasen ist nie dabei.</p>` : nothing}</main>`;
  }

  // ---------------------------------------------------------------- Aussehen
  static styles = css`
    :host { --grund: light-dark(#f3f2f0, #1b1b1c); --flaeche: light-dark(#fff, #242425); --hoch: light-dark(#ebe9e6, #303032); --tief: light-dark(#fff, #161617);
      --linie: light-dark(#d9d6d1, #3a3a3c); --schrift: light-dark(#1d1c1a, #efedea); --leise: light-dark(#605c56, #aaa69f);
      --akzent: light-dark(#0b6690, #74c7ee); --fuellung: #0d6c98; --hauch: light-dark(#dceef6, #16313f); --durst: light-dark(#9a4408, #f3a766);
      --himmel: light-dark(#dcedf0, #22343a); --erde: light-dark(#6d4a35, #4f3627); --erde2: light-dark(#5e3e2c, #432d20); --nass: light-dark(#1a78a8, #17688f); --tiefblau: light-dark(#0b4766, #0d3347);
      display: flex; flex-direction: column; height: 100%; position: relative; container-type: inline-size; background: var(--grund); color: var(--schrift); font: 16px/1.45 'IBM Plex Sans', Roboto, system-ui, sans-serif; overflow: hidden; }
    *, *::before { box-sizing: border-box; min-width: 0; }
    h1, h2, h3, p, dl, dd, ol { margin: 0; padding: 0; } h1 { font-size: 30px; line-height: 1.1; } h2 { font-size: 18px; } h3 { font-size: 16px; margin-bottom: 8px; } ol { list-style: none; }
    small { font-size: 14px; color: var(--leise); } .leise { color: var(--leise); } .durstig { color: var(--durst) !important; } .dran { color: var(--akzent) !important; font-weight: 600; font-variant-numeric: tabular-nums; }
    svg { flex: none; }
    button, input { font: inherit; color: inherit; border: 1px solid var(--linie); border-radius: 8px; background: var(--flaeche); min-height: 44px; padding: 0 14px; }
    button { cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px; touch-action: manipulation; } button:disabled { opacity: .4; cursor: default; }
    @media (hover: hover) { button:hover:not(:disabled) { border-color: var(--leise); } }
    :focus-visible { outline: 2px solid var(--akzent); outline-offset: 2px; }
    .haupt { background: var(--fuellung); border-color: var(--fuellung); color: #fff; font-weight: 600; } .halt { background: var(--schrift); border-color: var(--schrift); color: var(--grund); font-weight: 600; font-variant-numeric: tabular-nums; } .hell { background: #fff; border-color: #fff; color: #0b4766; font-weight: 600; }
    .tasten { display: flex; flex-wrap: wrap; gap: 8px; justify-content: end; }
    .rund { width: 48px; height: 48px; min-height: 0; padding: 0; border-radius: 50%; background: var(--fuellung); border-color: transparent; color: #fff; } .rund.an { background: var(--schrift); color: var(--grund); }

    header { display: flex; align-items: center; gap: 20px; padding: 10px 20px; background: var(--flaeche); border-bottom: 1px solid var(--linie); }
    .titel { display: flex; align-items: center; gap: 10px; font-size: 19px; }
    .marke { display: flex; gap: 2px; padding: 4px; border-radius: 7px; background: light-dark(#2b2a28, #0e0e0f); } .marke u { width: 5px; height: 22px; border-radius: 2px; background: #6b6862; transition: background .4s; } .marke u.an { background: #4db8ea; }
    .menue { width: 44px; padding: 0; border-color: transparent; background: none; margin-left: -10px; } .leer { flex: 1; display: grid; place-content: center; padding: 24px; text-align: center; color: var(--leise); }
    nav { display: flex; gap: 4px; } nav button { border-color: transparent; background: none; color: var(--leise); } nav button.an { background: var(--hauch); color: var(--akzent); font-weight: 600; }
    .auto { margin-left: auto; display: flex; align-items: center; gap: 10px; min-height: 44px; cursor: pointer; }
    .schalter { appearance: none; flex: none; width: 50px; min-height: 28px; height: 28px; border-radius: 14px; padding: 0; margin: 0; background: var(--hoch); position: relative; cursor: pointer; transition: background .15s; } .schalter::before { content: ''; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: var(--leise); transition: transform .15s; } .schalter:checked { background: var(--fuellung); border-color: var(--fuellung); } .schalter:checked::before { transform: translateX(22px); background: #fff; }
    .umschalter { display: flex; border: 1px solid var(--linie); border-radius: 8px; background: var(--flaeche); overflow: hidden; } .umschalter button { border: 0; border-radius: 0; background: none; color: var(--leise); min-height: 42px; font-size: 15px; } .umschalter button.an { background: var(--hauch); color: var(--akzent); font-weight: 600; } .umschalter button:focus-visible { outline-offset: -2px; }

    .garten { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 400px; } .haupt-spalte { overflow-y: auto; padding-bottom: 80px; } aside { overflow-y: auto; border-left: 1px solid var(--linie); background: var(--flaeche); }
    .haupt-spalte > section, .leiste { padding: 0 24px; } .leiste { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; margin: 18px 0 4px; }

    .jetzt { background: var(--tiefblau); color: #fff; padding: 24px; display: grid; gap: 10px; } .jetzt h1 { margin-bottom: 4px; } .jetzt p { color: #c5e2f0; } .jetzt p b { color: #fff; }
    .lauf { position: relative; overflow: hidden; display: flex; align-items: center; gap: 14px; min-height: 68px; padding: 8px 10px 8px 16px; border-radius: 14px; background: light-dark(#0a3a54, #0a2736); }
    .stand { position: absolute; inset: 0 auto 0 0; background: light-dark(#14719f, #125d83); } .stand svg { position: absolute; left: calc(100% - 1px); top: -25%; width: 10px; height: 150%; fill: light-dark(#14719f, #125d83); animation: welle 2.4s linear infinite; }
    @keyframes welle { to { transform: translateY(-16.66%); } }
    .lauf > :not(.stand) { position: relative; } .lname { flex: 1; display: grid; justify-content: start; justify-items: start; text-align: left; gap: 0; background: none; border: 0; padding: 0; color: #fff; } .lname b { font-size: 18px; } .lname small { color: #c5e2f0; } .zeit { font: 600 28px/1 'IBM Plex Mono', ui-monospace, monospace; letter-spacing: -.03em; } .lauf .rund { background: #fff; color: #0b4766; }

    .rohr { display: flex; align-items: center; gap: 12px; margin: 26px 0 12px; } .rohr h2 { white-space: nowrap; } .rohr small { white-space: nowrap; } .rohr.an small { color: var(--akzent); font-weight: 600; }
    .rohr i { flex: 1; height: 8px; border-radius: 4px; background: var(--hoch); overflow: hidden; } .rohr.an i { background: var(--nass); } .rohr.an i::before { content: ''; display: block; width: calc(100% + 48px); height: 100%; background: repeating-linear-gradient(90deg, #ffffff73 0 14px, transparent 14px 48px); animation: fluss 1.1s linear infinite; }
    @keyframes fluss { from { transform: translateX(-48px); } to { transform: translateX(0); } }
    .kacheln { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 14px; }
    .kachel { position: relative; border-radius: 14px; overflow: hidden; background: var(--flaeche); border: 1px solid var(--linie); display: flex; flex-direction: column; } .kachel.gewaehlt { box-shadow: 0 0 0 2px var(--akzent); border-color: transparent; }
    .flaeche { background: none; border: 0; padding: 0; } .kachel .flaeche { flex: 1; display: grid; justify-content: start; justify-items: start; align-content: start; gap: 0; text-align: left; padding: 10px 14px 14px; border-radius: 0; } .kachel .flaeche::after, .zeile .flaeche::after { content: ''; position: absolute; inset: 0; } .kachel .flaeche:focus-visible { outline: 0; } .kachel:has(.flaeche:focus-visible) { box-shadow: 0 0 0 2px var(--akzent); }
    .kachel > .rund { position: absolute; right: 10px; top: 103px; box-shadow: 0 2px 8px #0005; }
    .beet { background: var(--himmel); overflow: hidden; } .bild { display: block; overflow: visible; width: 100%; height: 88px; padding-top: 8px; }
    .boden { position: relative; height: 74px; background: linear-gradient(var(--erde) 0 60%, var(--erde2)); color: #fff; overflow: hidden; } .boden::before { content: ''; position: absolute; inset: 0; background: radial-gradient(circle, #ffffff2e 1.5px, transparent 2px) 3px 5px / 23px 19px, radial-gradient(circle, #0003 2px, transparent 2.5px) 12px 0 / 31px 27px; }
    .boden b { position: absolute; left: 14px; bottom: 6px; font-size: 30px; line-height: 1.1; } .boden b small { font-size: 16px; color: #fff; } .boden .ohne { font-size: 16px; bottom: 12px; }
    .nass { position: absolute; inset: auto 0 0; background: var(--nass); transition: height .5s linear; } .nass svg { position: absolute; bottom: calc(100% - 1px); left: 0; width: 200%; height: 6px; fill: var(--nass); } .laeuft .nass svg { animation: wellen 3s linear infinite; } @keyframes wellen { to { transform: translateX(-50%); } }
    .soll { position: absolute; left: 0; right: 0; border-top: 2px dashed #ffffffd9; } .soll em { position: absolute; right: 14px; bottom: 3px; font-style: normal; font-size: 14px; line-height: 1.2; }
    .gross .bild { height: 170px; padding-top: 18px; } .gross .boden { height: 116px; } .gross .boden b { font-size: 46px; bottom: 8px; left: 20px; } .gross .boden b small { font-size: 22px; } .gross .boden .ohne { font-size: 20px; }
    .tropfen path { fill: light-dark(#1f86ba, #74c7ee); animation: fallen 1.1s linear infinite; } @keyframes fallen { from { transform: translateY(-14px); } to { transform: translateY(78px); } } .bogen path { stroke: light-dark(#1f86ba, #74c7ee); stroke-width: 2.500; stroke-dasharray: 5 7; animation: spritzen .7s linear infinite; } @keyframes spritzen { to { stroke-dashoffset: -12; } }

    .liste { border: 1px solid var(--linie); border-radius: 14px; background: var(--flaeche); overflow: hidden; } .zeile { position: relative; display: flex; align-items: center; gap: 12px; padding: 8px 12px 8px 16px; min-height: 66px; } .zeile + .zeile { border-top: 1px solid var(--linie); } .zeile.gewaehlt { background: var(--hauch); } .zeile .flaeche { flex: 1; display: grid; justify-content: start; justify-items: start; gap: 0; text-align: left; } .zeile .flaeche:focus-visible { outline: 0; } .zeile:has(.flaeche:focus-visible) { outline: 2px solid var(--akzent); outline-offset: -2px; } .zeile .rund { position: relative; }
    .mini { width: 26cqi; max-width: 220px; display: grid; gap: 4px; justify-items: end; } .mini small { font-variant-numeric: tabular-nums; } .messer { position: relative; width: 100%; height: 10px; border-radius: 5px; background: var(--hoch); } .messer u { display: block; height: 100%; border-radius: 5px; background: var(--nass); } .messer i { position: absolute; top: -3px; width: 2px; height: 16px; background: var(--schrift); }

    .detail { position: relative; } .rumpf { padding: 18px 20px 40px; display: grid; gap: 20px; } .rumpf h2 { font-size: 26px; line-height: 1.15; } .breit { width: 100%; min-height: 54px; font-size: 17px; border-radius: 12px; } .schliessen { position: absolute; right: 12px; top: 12px; z-index: 1; background: var(--flaeche); color: var(--schrift); }
    .warn { display: flex; gap: 10px; color: var(--durst); }
    .einst { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 60px; border-top: 1px solid var(--linie); } .stellen { display: flex; align-items: center; gap: 4px; } .stellen label { min-width: 74px; display: flex; align-items: center; justify-content: center; gap: 2px; font-weight: 600; } .einst .stellen input { appearance: textfield; width: 40px; border-color: transparent; background: none; padding: 0; text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; } .stellen input::-webkit-inner-spin-button { appearance: none; margin: 0; } .stellen button { width: 44px; padding: 0; font-size: 20px; } .einst input { background: var(--tief); padding: 0 10px; }
    dl { display: grid; grid-template-columns: 130px 1fr; border-top: 1px solid var(--linie); padding-top: 10px; } dt, dd { padding: 5px 0; } dt { color: var(--leise); }
    .plot { position: relative; padding-left: 42px; margin-top: 14px; } .ax { position: absolute; left: 0; transform: translateY(-50%); font-size: 13px; color: var(--leise); } .feld { position: relative; height: 130px; border-bottom: 1px solid var(--linie); border-top: 1px solid var(--linie); touch-action: pan-y; cursor: crosshair; } .feld svg { width: 100%; height: 100%; display: block; overflow: visible; }
    .linie, .sollinie { fill: none; vector-effect: non-scaling-stroke; stroke-linejoin: round; } .linie { stroke: light-dark(#1a78a8, #4aaedd); stroke-width: 2; } .wash { fill: light-dark(#1a78a81a, #4aaedd1f); } .sollinie { stroke: var(--leise); stroke-width: 1.500; stroke-dasharray: 6 4; } .feld em { position: absolute; left: 6px; transform: translateY(2px); font-style: normal; font-size: 13px; color: var(--leise); background: var(--flaeche); padding: 0 4px; border-radius: 4px; }
    .faden { position: absolute; inset: 0 auto; width: 1px; background: var(--leise); } .dot { position: absolute; width: 10px; height: 10px; margin: -5px; border-radius: 50%; background: light-dark(#1a78a8, #4aaedd); box-shadow: 0 0 0 2px var(--flaeche); } .tipp { position: absolute; bottom: calc(100% + 4px); white-space: nowrap; font-size: 14px; padding: 4px 10px; border-radius: 8px; background: #333130; color: #fff; pointer-events: none; }
    .laeufe { position: relative; height: 18px; margin: 4px 0 0 42px; } .laeufe i { position: absolute; transform: translateX(-50%); color: light-dark(#1a78a8, #4aaedd); } .laeufe svg { width: 14px; height: 14px; display: block; } .tage { display: flex; justify-content: space-between; margin-left: 42px; font-size: 13px; color: var(--leise); }

    dialog { border: 0; padding: 0; background: var(--flaeche); color: inherit; } dialog::backdrop { background: #000a; } .blatt { width: 100%; max-width: 560px; max-height: 92dvh; margin: auto auto 0; border-radius: 20px 20px 0 0; overflow-y: auto; animation: hoch .22s ease-out; } @keyframes hoch { from { transform: translateY(60px); } } .frage { width: min(460px, calc(100vw - 32px)); border-radius: 16px; padding: 20px; } .frage p { margin: 10px 0 20px; }
    .hinweis { position: fixed; inset: auto auto calc(18px + env(safe-area-inset-bottom)) 50%; transform: translateX(-50%); margin: 0; border: 0; padding: 11px 18px; border-radius: 12px; background: #333130; color: #fff; box-shadow: 0 8px 30px #0006; width: max-content; max-width: calc(100% - 24px); }

    .seite { flex: 1; overflow-y: auto; padding: 28px 24px 90px; } .seite > * { max-width: 1240px; margin-inline: auto; } .seite.schmal > * { max-width: 760px; } .seite > h1 + p { margin-top: 6px; } .zwei { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(280px, 1fr); gap: 20px; margin-top: 24px; align-items: start; } .zwei section { background: var(--flaeche); border: 1px solid var(--linie); border-radius: 14px; padding: 18px 20px; }
    .tagplan { margin-top: 12px; } .tz { display: grid; grid-template-columns: 124px minmax(0, 1fr); gap: 12px; align-items: center; } .tz > button { justify-content: start; text-align: left; font-size: 15px; min-height: 34px; } .tz > div { position: relative; height: 34px; border-top: 1px solid var(--linie); } .kopf > div { border: 0; height: 22px; } .kopf small { position: absolute; transform: translateX(-50%); } .kopf .links { transform: none; } .kopf .rechts { transform: translateX(-100%); }
    .tz i { position: absolute; top: 9px; height: 16px; border-radius: 4px; background: var(--nass); } .tz u { position: absolute; inset: 0 auto; width: 1px; background: var(--linie); } .tz s { position: absolute; inset: 0 auto; width: 2px; background: var(--schrift); } .tz i.an, .legende i.an { background: light-dark(#0b3f5b, #a5dcf5); } .tz i.plan, .legende i.plan { background: none; border: 2px solid var(--nass); }
    .legende { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 14px; font-size: 14px; color: var(--leise); } .legende span { display: flex; align-items: center; gap: 7px; } .legende i { width: 14px; height: 14px; border-radius: 4px; background: var(--nass); } .legende s { width: 2px; height: 14px; background: var(--schrift); }
    .ablauf { margin-top: 8px; } .ablauf li { display: grid; grid-template-columns: 52px 1fr auto; gap: 10px; padding: 10px 0; border-top: 1px solid var(--linie); } .ablauf time, .wert { font-variant-numeric: tabular-nums; } .ablauf time { color: var(--leise); } .ablauf li > span:nth-child(2) { display: grid; }

    .winter { border-radius: 18px; justify-items: start; margin-bottom: 24px; } .winter button { margin-top: 8px; } .gross:not(.beet) { font: 600 64px/1 'IBM Plex Mono', ui-monospace, monospace; letter-spacing: -.04em; }
    .folge { border: 1px solid var(--linie); border-radius: 14px; background: var(--flaeche); overflow: hidden; } .folge li { position: relative; display: flex; align-items: center; gap: 14px; padding: 8px 16px 8px 10px; } .folge li + li { border-top: 1px solid var(--linie); } .folge b { flex: 1; } .folge span { color: var(--leise); font-variant-numeric: tabular-nums; } .folge svg { width: 78px; height: 44px; border-radius: 8px; background: var(--himmel); padding-top: 3px; } .folge .fertig svg { opacity: .4; } .folge .fertig b { color: var(--leise); } .folge .dran { background: var(--hauch); color: inherit !important; font-weight: inherit; } .folge .dran span { color: var(--akzent); font-weight: 600; } .folge u { position: absolute; left: 0; bottom: 0; height: 4px; background: var(--nass); }
    .pause { display: flex; align-items: center; gap: 10px; padding: 12px 16px; color: var(--leise); } .pause.an { color: var(--akzent); font-weight: 600; } .seite .leise { margin-top: 14px; }

    @container (max-width: 899px) {
      header { flex-wrap: wrap; gap: 4px 10px; padding: 8px 16px 0; } nav { order: 1; flex: 1 0 calc(100% + 32px); margin: 0 -16px; } nav button { flex: 1; border-radius: 0; border-bottom: 3px solid transparent; } nav button.an { background: none; border-bottom-color: var(--akzent); }
      .garten { grid-template-columns: minmax(0, 1fr); } .haupt-spalte > section, .leiste { padding: 0 16px; } .jetzt { padding: 18px 16px; } .winter { padding: 22px 20px; } h1 { font-size: 26px; } .seite { padding: 20px 16px 90px; } .zwei { grid-template-columns: minmax(0, 1fr); } .zwei section { padding: 16px 14px; } .tz { grid-template-columns: 120px minmax(0, 1fr); gap: 8px; }
      .kacheln { grid-template-columns: repeat(auto-fill, minmax(155px, 1fr)); gap: 12px; }
    }
    @container (max-width: 459px) { .umschalter button { padding: 0 11px; } .einst .umschalter button { padding: 0 10px; } .kachel .flaeche { padding: 9px 12px 12px; } .boden b { left: 12px; } }
    @media (prefers-reduced-motion: reduce) { *, *::before { transition: none !important; animation: none !important; } .tropfen path:nth-child(even) { transform: translateY(24px); } .tropfen path { transform: translateY(6px); } }`;
}
customElements.define('bewaesserung-seite', BewaesserungSeite);
