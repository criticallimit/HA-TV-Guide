// Optional Smart TV Manager integration. No network calls or timers.
const validSources = new Set(["active_session", "tuner_reported_selection"]);
const validReception = new Set(["satellite", "cable", "terrestrial"]);
const normalize = value => String(value ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
const withoutQuality = value => normalize(value).replace(/\s+(?:hd|sd|uhd|4k)$/i,"").trim();

// Exact receiver labels from the verified Fire TV regional channel policy.
// Only the German canonical broadcaster can be used as a logo fallback.
const regionalGuideIds = new Map([
  ["ndr fs nds hd", "ndr"],
  ["wdr hd duisburg", "wdr"],
  ["mdr thüringen hd", "mdr"],
  ["rbb berlin hd", "rbb"],
  ["br fernsehen süd hd", "br"],
  ["swr bw hd", "swr"],
  ["hr-fernsehen hd", "hr"]
]);
function isGermanChannel(channel, guideCountry, canonical) {
  const id = String(channel.id ?? "");
  const sourceCountry = channel.source_country ?? (id.includes(":") ? id.split(":", 1)[0] : guideCountry);
  const sourceId = channel.source_channel_id ?? (id.includes(":") ? id.slice(id.indexOf(":") + 1) : id);
  return sourceCountry === "de" && sourceId === canonical;
}

export function activeBroadcastChannel(hass, channels, guideCountry = null) {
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
  if (neutral && neutral !== name) {
    const matches = available.filter(channel => normalize(channel.name) === neutral);
    if (matches.length === 1) return String(matches[0].id);
    if (matches.length > 1) return null;
  }
  const canonical = regionalGuideIds.get(name);
  if (!canonical) return null;
  const regional = available.filter(channel => isGermanChannel(channel, guideCountry, canonical));
  return regional.length === 1 ? String(regional[0].id) : null;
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
