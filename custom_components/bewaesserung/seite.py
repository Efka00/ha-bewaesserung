"""Die Seite „Bewässerung“ in der Seitenleiste und ihre Verbindung zur Anlage.

Von hier kommt nur der Stand. Geschaltet und eingestellt wird über die
Entities, damit Rechte, Grenzen und Logbuch wie überall in HA gelten.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)
from homeassistant.loader import async_get_integration
from homeassistant.util import dt as dt_util

from .brain import Anlage, Zone
from .const import (
    CONF_AUSBLASEN_GRUPPE,
    CONF_AUSBLASEN_MINUTEN,
    CONF_AUSBLASEN_PAUSE,
    CONF_FENSTER_ENDE,
    CONF_FENSTER_START,
    DOMAIN,
)

PFAD = "bewaesserung"
"""Adresse der Seite in Home Assistant."""
SIGNAL = f"{DOMAIN}_seite"

# Entities je Zone, die die Seite bedient: Feld -> (Plattform, Schlüssel).
ZONEN_ENTITIES = {
    "hand": ("switch", "handstart"),
    "modus": ("select", "modus"),
    "start": ("time", "startzeit"),
    "lauf": ("number", "laufzeit"),
    "soll": ("number", "sollwert"),
    "wdh": ("number", "wiederholungen"),
}


async def async_vorbereiten(hass: HomeAssistant) -> None:
    """Dateien und Befehl bereitstellen. Einmal je Start."""
    await hass.http.async_register_static_paths([StaticPathConfig(
        await _adresse(hass), str(Path(__file__).parent / "seite"),
        cache_headers=True)])
    websocket_api.async_register_command(hass, _abonnieren)


async def async_anlegen(hass: HomeAssistant, entry: ConfigEntry,
                        anlage: Anlage) -> None:
    """Seite in die Seitenleiste stellen und mit der Anlage verbinden."""
    @callback
    def melden() -> None:
        async_dispatcher_send(hass, SIGNAL)

    entry.async_on_unload(anlage.async_add_listener(melden))
    # Nach dem Laden gleich den neuen Stand schicken.
    entry.async_on_unload(entry.async_on_state_change(melden))
    if PFAD in hass.data.get(frontend.DATA_PANELS, {}):
        return
    await panel_custom.async_register_panel(
        hass, frontend_url_path=PFAD, webcomponent_name="bewaesserung-panel",
        sidebar_title="Bewässerung", sidebar_icon="mdi:sprinkler-variant",
        module_url=f"{await _adresse(hass)}/panel.js", embed_iframe=False)


@callback
def entfernen(hass: HomeAssistant) -> None:
    """Seite aus der Seitenleiste nehmen."""
    frontend.async_remove_panel(hass, PFAD, warn_if_unknown=False)


async def _adresse(hass: HomeAssistant) -> str:
    """Mit Version, damit Browser nach einem Update nichts Altes zeigen."""
    version = (await async_get_integration(hass, DOMAIN)).version
    return f"/{DOMAIN}_seite/{version}"


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/abonnieren"})
@callback
def _abonnieren(hass: HomeAssistant,
                verbindung: websocket_api.ActiveConnection,
                msg: dict[str, Any]) -> None:
    """Stand jetzt und nach jeder Änderung schicken.

    Hängt am Signal statt an der Anlage: Die wird beim Speichern der
    Einstellungen neu geladen, die Seite bleibt dabei verbunden.
    """
    @callback
    def schicken() -> None:
        for entry in hass.config_entries.async_loaded_entries(DOMAIN):
            verbindung.send_message(websocket_api.event_message(
                msg["id"], _stand(hass, entry.runtime_data)))

    verbindung.subscriptions[msg["id"]] = async_dispatcher_connect(
        hass, SIGNAL, schicken)
    verbindung.send_result(msg["id"])
    schicken()


def _zeit(wert: datetime | str | None) -> float | None:
    """Zeitpunkt als Unix-Sekunden."""
    if isinstance(wert, str):
        wert = dt_util.parse_datetime(wert)
    return wert.timestamp() if wert else None


def _stand(hass: HomeAssistant, anlage: Anlage) -> dict[str, Any]:
    """Alles, was die Seite zeigt."""
    reg = er.async_get(hass)
    eid = anlage.entry.entry_id
    o = anlage.opt
    a = anlage.ausblasen_stand
    ausgeblasen = anlage.daten["anlage"].get("ausgeblasen")
    return {
        "jetzt": dt_util.utcnow().timestamp(),
        "tag": dt_util.start_of_local_day().timestamp(),
        "automatik": anlage.master,
        "fenster": [o.get(CONF_FENSTER_START), o.get(CONF_FENSTER_ENDE)],
        "entities": {
            "automatik": reg.async_get_entity_id(
                "switch", DOMAIN, f"{eid}_automatik"),
            "ausblasen": reg.async_get_entity_id(
                "switch", DOMAIN, f"{eid}_ausblasen"),
        },
        "zonen": [_zone(anlage, z, reg) for z in anlage.zonen_sortiert()],
        "protokoll": [
            {**p, "von": _zeit(p["von"]), "bis": _zeit(p["bis"])}
            for p in anlage.daten["protokoll"]],
        "ausblasen": {
            "zonen": [z.id for z in anlage.ausblas_zonen()],
            "minuten": float(o[CONF_AUSBLASEN_MINUTEN]),
            "gruppe": max(1, int(o[CONF_AUSBLASEN_GRUPPE])),
            "pause": float(o[CONF_AUSBLASEN_PAUSE]),
            "zuletzt": ausgeblasen and {
                "am": _zeit(ausgeblasen["am"]), "text": ausgeblasen["text"]},
            "lauf": a and {
                "phase": a["phase"], "nr": a["nr"], "bis": _zeit(a["bis"]),
                "ausgelassen": [z.id for z in a["ausgelassen"]]},
        },
    }


def _zone(anlage: Anlage, z: Zone, reg: er.EntityRegistry) -> dict[str, Any]:
    return {
        "id": z.id, "nr": z.nr, "name": z.name, "verteiler": z.verteiler,
        "exklusiv": z.exklusiv, "rasen": z.rasen,
        "ventil": z.ventil, "offen": anlage.ventil_offen(z),
        "sensor": z.sensor, "ist": anlage.feuchte(z),
        "soll": float(z.s["sollwert"]) if z.sensor else None,
        "lauf": z.laufzeit, "start": str(z.s["startzeit"])[:5],
        "modus": z.modus, "wdh": int(z.s["wiederholungen"]),
        "letzte": _zeit(z.letzte), "ende": _zeit(z.ende),
        "laeufe": int(z.s["laeufe"]), "laeuft": z.freigabe,
        "hand": z.handstart, "per_hand": bool(z.s.get("per_hand")),
        "nachholen": anlage.nachholen.get(z.nr),
        "zustand": z.zustand, "grund": z.grund, "prio": z.prio,
        "entities": {
            feld: reg.async_get_entity_id(plattform, DOMAIN, f"{z.id}_{key}")
            for feld, (plattform, key) in ZONEN_ENTITIES.items()},
    }
