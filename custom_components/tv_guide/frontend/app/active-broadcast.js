// Optional Smart TV Manager integration. No network calls or timers.
const validSources = new Set(["active_session", "tuner_reported_selection"]);
const validReception = new Set(["satellite", "cable", "terrestrial"]);
const normalize = value => String(value ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
const withoutQuality = value => normalize(value).replace(/\s+(?:hd|sd|uhd|4k)$/i,"").trim();

export function activeBroadcastChannel(hass, channels) {
  if (!hass?.services?.firetv_channel_manager?.tune_channel) return null;
  const sensors = Object.entries(hass.states || {}).filter(([id, state]) => {
    if (!id.startsWith("sensor.")) return false;
    const registry = hass.entities?.[id];
    // Registry metadata may not be supplied by older HA frontend versions.
    if (registry?.platform && registry.platform !== "firetv_channel_manager") return false;
    const known = /(?:^|_)aktueller_tv_sender(?:_\d+)?$/.test(id) ||
      /(?:^|_)current_channel(?:_\d+)?$/.test(id) ||
      /(?:^|\s)aktueller tv-sender$/i.test(state.attributes?.friendly_name || "") ||
      (registry?.platform === "firetv_channel_manager" && /_current_channel$/.test(registry.unique_id || ""));
    return known;
  });
  // Do not guess which TV to control in a multiple-TV installation.
  if (sensors.length !== 1) return null;
  const state = sensors[0][1], attrs = state.attributes || {};
  if (attrs.status !== "live_tv" || !validSources.has(attrs.source) ||
      !validReception.has(attrs.reception)) return null;
  const name = normalize(state.state);
  if (!name || ["unknown", "unavailable", "none"].includes(name)) return null;
  const available = Array.from(channels);
  const exact = available.filter(channel => normalize(channel.name) === name);
  if (exact.length === 1) return String(exact[0].id);
  if (exact.length > 1) return null;
  // Guide catalogues often omit the broadcast quality suffix. Only fall
  // back to a unique quality-neutral station, never match another variant.
  const neutral = withoutQuality(name);
  if (!neutral || neutral === name) return null;
  const matches = available.filter(channel => normalize(channel.name) === neutral);
  return matches.length === 1 ? String(matches[0].id) : null;
}

export function paintActiveBroadcast(previous, next, cards) {
  if (previous !== null && previous !== next) {
    cards.get(previous)?.element.querySelector(".channel-brand")?.classList.remove("active-broadcast");
  }
  if (next !== null) {
    cards.get(next)?.element.querySelector(".channel-brand")?.classList.add("active-broadcast");
  }
  return next;
}
