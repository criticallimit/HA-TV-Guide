const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  const file = "custom_components/tv_guide/frontend/app/active-broadcast.js";
  const {activeBroadcastChannel:active, paintActiveBroadcast:paint} = await import(
    "data:text/javascript;base64," + Buffer.from(fs.readFileSync(file)).toString("base64"));
  const id = "sensor.smart_tv_manager_for_amazon_fire_tv_aktueller_tv_sender";
  const channels = [{id:"1",name:"Das Erste"},{id:"2",name:"ZDF"},{id:"3",name:"RTL HD"}];
  const attrs = {status:"live_tv",source:"active_session",reception:"satellite"};
  const hass = {services:{firetv_channel_manager:{tune_channel:{}}},states:{[id]:{state:"ZDF HD",attributes:attrs}}};
  assert.equal(active(hass,channels),"2");
  hass.states[id].state = "RTL HD";
  assert.equal(active(hass,channels),"3");
  hass.states[id].attributes = {...attrs,status:"off"};
  assert.equal(active(hass,channels),null);
  hass.states[id].attributes = attrs;
  hass.states[id].state = "unavailable";
  assert.equal(active(hass,channels),null);
  hass.states[id].state = "ZDF HD";
  assert.equal(active(hass,[...channels,{id:"4",name:"ZDF"}]),null);
  assert.equal(active(hass,[{id:"4",name:"ZDF SD"}]),null);
  assert.equal(active({...hass,services:{}},channels),null);
  assert.equal(active({...hass,states:{...hass.states,[id+"_2"]:hass.states[id]}},channels),null);
  assert.equal(active({...hass,entities:{[id]:{platform:"other"}}},channels),null);
  // Recorded diagnostic: receiver reports NDR FS NDS HD (slot 11),
  // followed by kabel eins HD (slot 6). No highlight from a click alone.
  const actual = {status:"live_tv",source:"tuner_reported_selection",reception:"satellite",
                  number_source:"verified_channel_list",number:11};
  const realGuide = [{id:"ndr",name:"NDR"},{id:"kabeleins",name:"Kabel Eins"},
                     {id:"wdr",name:"WDR"}];
  hass.states[id] = {state:"NDR FS NDS HD",attributes:actual};
  assert.equal(active(hass,realGuide,"de"),"ndr");
  assert.equal(active(hass,realGuide,"at"),null);
  assert.equal(active(hass,[{id:"de:ndr",source_country:"de",source_channel_id:"ndr",name:"NDR"}],"at"),"de:ndr");
  assert.equal(active(hass,[{id:"at:ndr",source_country:"at",source_channel_id:"ndr",name:"NDR"}],"de"),null);
  assert.equal(active(hass,[...realGuide,{id:"local",name:"NDR FS NDS HD"}],"de"),"local");
  assert.equal(active(hass,[...realGuide,{id:"de:ndr",name:"NDR"}],"de"),null);
  hass.states[id].state = "WDR HD Duisburg";
  assert.equal(active(hass,realGuide,"de"),"wdr");
  hass.states[id].state = "kabel eins HD";
  hass.states[id].attributes = {...actual,number:6};
  assert.equal(active(hass,realGuide,"de"),"kabeleins");
  hass.states[id].attributes = {...actual,status:"unknown_channel"};
  assert.equal(active(hass,realGuide,"de"),null);
  const makeCard=()=>{const classes=new Set();return {classes,element:{querySelector:()=>({classList:{add:v=>classes.add(v),remove:v=>classes.delete(v)}})}}};
  const cards = new Map([["2",makeCard()],["3",makeCard()]]);
  let prev=paint(null,"2",cards);
  assert(cards.get("2").classes.has("active-broadcast"));
  prev=paint(prev,"3",cards);
  assert(!cards.get("2").classes.has("active-broadcast"));
  assert(cards.get("3").classes.has("active-broadcast"));
  prev=paint(prev,null,cards);
  assert(!cards.get("3").classes.has("active-broadcast"));
  assert.equal(prev,null);
  console.log("Active broadcast selection and clearing passed");
})().catch(err=>{console.error(err);process.exit(1)});
