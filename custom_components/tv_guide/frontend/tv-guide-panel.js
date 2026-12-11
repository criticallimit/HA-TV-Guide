import "./tv-guide-card.js?v=56";

class TVGuidePanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode:"open"});
    this.shadowRoot.innerHTML = `
      <style>
        :host {display:block;height:100%;overflow:auto;background:var(--primary-background-color)}
        .navigation {display:flex;align-items:center;height:56px;box-sizing:border-box;padding:0 4px;
          position:sticky;top:0;z-index:2;background:var(--app-header-background-color,var(--primary-background-color));
          color:var(--app-header-text-color,var(--primary-text-color))}
        .navigation[hidden] {display:none}
        button {display:grid;place-items:center;width:48px;height:48px;padding:12px;border:0;border-radius:50%;
          color:inherit;background:transparent;cursor:pointer}
        button:focus-visible {outline:2px solid currentColor;outline-offset:-2px}
        svg {width:24px;height:24px;fill:currentColor}
        tv-guide-card {display:block}
      </style>
      <div class="navigation" hidden>
        <button type="button" aria-label="Open navigation menu" title="Open navigation menu">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z"/></svg>
        </button>
      </div>
      <tv-guide-card></tv-guide-card>`;
    this._navigation = this.shadowRoot.querySelector(".navigation");
    this._button = this._navigation.querySelector("button");
    this._card = this.shadowRoot.querySelector("tv-guide-card");
    this._button.addEventListener("click", () => {
      this._button.dispatchEvent(new Event("hass-toggle-menu", {bubbles:true, composed:true}));
    });
    this._resize = () => {
      const narrow = this._narrow ?? window.matchMedia("(max-width: 870px)").matches;
      this._navigation.hidden = !(narrow || this._hass?.dockedSidebar === "always_hidden");
      this._card.setConfig({height:Math.max(240,window.innerHeight - (this._navigation.hidden ? 0 : 56))});
    };
  }
  set narrow(value) {
    this._narrow = value;
    this._resize();
  }
  set hass(hass) {
    const previous = this._hass?.dockedSidebar;
    this._hass = hass;
    this._card.hass = hass;
    const label = hass?.localize?.("ui.sidebar.sidebar_toggle") || "Open navigation menu";
    this._button.setAttribute("aria-label", label);
    this._button.title = label;
    if (previous !== hass?.dockedSidebar) this._resize();
  }
  connectedCallback() { this._resize();window.addEventListener("resize",this._resize); }
  disconnectedCallback() { window.removeEventListener("resize",this._resize); }
}
if (!customElements.get("tv-guide-panel")) customElements.define("tv-guide-panel",TVGuidePanel);
