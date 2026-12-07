/* Progressive enhancement: native select remains available without JavaScript. */
(() => {
  "use strict";
  const controllers = [];
  const chevron = '<svg class="altos-dropdown-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  function controller(root, trigger, panel, onClose = () => {}) {
    let open = false;
    panel.inert = true;
    function position() {
      const rect = trigger.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 16;
      const above = rect.top - 16;
      const desired = Math.min(panel.scrollHeight + 2, 360, window.innerHeight * .48);
      const up = below < desired && above > below;
      root.classList.toggle("opens-up", up);
      panel.style.maxHeight = Math.max(64, Math.min(desired, up ? above : below)) + "px";
    }
    const api = { root, get open() { return open; },
      show() {
        if (open) return;
        controllers.forEach(c => { if (c !== api) c.hide(); });
        open = true; panel.inert = false; position();
        root.classList.add("is-open"); trigger.setAttribute("aria-expanded", "true");
      },
      hide(focus = false) {
        if (!open) return;
        open = false; root.classList.remove("is-open");
        trigger.setAttribute("aria-expanded", "false");
        panel.inert = true; onClose();
        if (focus) trigger.focus();
      },
      toggle() { open ? api.hide() : api.show(); }, position
    };
    controllers.push(api); return api;
  }
  document.querySelectorAll("[data-nav-dropdown]").forEach(root => {
    const trigger = root.querySelector("button"), panel = root.querySelector(".altos-dropdown-panel");
    const api = controller(root, trigger, panel);
    trigger.addEventListener("click", () => api.toggle());
    trigger.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); api.show();
        const links = panel.querySelectorAll("a"); links[e.key === "ArrowDown" ? 0 : links.length - 1].focus();
      }
    });
    panel.addEventListener("keydown", e => {
      const links = Array.from(panel.querySelectorAll("a"));
      const i = links.indexOf(document.activeElement);
      if (["ArrowDown","ArrowUp","Home","End"].includes(e.key)) {
        e.preventDefault();
        links[e.key === "Home" ? 0 : e.key === "End" ? links.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length].focus();
      }
    });
    panel.addEventListener("click", e => { if (e.target.closest("a")) api.hide(true); });
    root.hidden = false;
  });
  document.querySelectorAll(".header-container").forEach(header => header.classList.add("is-nav-enhanced"));
  document.querySelectorAll("select[data-altos-select]").forEach(select => {
    const root = document.createElement("div");
    root.className = "altos-dropdown altos-select-dropdown";
    const trigger = document.createElement("button");
    trigger.type = "button"; trigger.className = "altos-dropdown-trigger";
    trigger.id = select.id + "-trigger";
    trigger.setAttribute("role", "combobox");
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-required", String(select.required));
    const label = document.createElement("span");
    label.id = select.id + "-value";
    trigger.append(label); trigger.insertAdjacentHTML("beforeend", chevron);
    const fieldLabel = document.querySelector('label[for="' + select.id + '"]');
    if (fieldLabel) {
      fieldLabel.id = select.id + "-label";
      trigger.setAttribute("aria-labelledby", fieldLabel.id + " " + label.id);
      fieldLabel.addEventListener("click", e => { e.preventDefault(); trigger.focus(); });
    }
    const panel = document.createElement("div");
    panel.className = "altos-dropdown-panel";
    panel.id = select.id + "-listbox"; panel.setAttribute("role", "listbox");
    if (fieldLabel) panel.setAttribute("aria-labelledby", fieldLabel.id);
    trigger.setAttribute("aria-controls", panel.id);
    const options = Array.from(select.options);
    const entries = options.map((option, i) => {
      const entry = document.createElement("div");
      entry.className = "altos-dropdown-option"; entry.id = select.id + "-option-" + i;
      entry.setAttribute("role", "option"); entry.textContent = option.text;
      if (option.disabled) entry.setAttribute("aria-disabled", "true");
      panel.append(entry); return entry;
    });
    const error = document.createElement("p");
    error.className = "altos-select-error"; error.id = select.id + "-error"; error.hidden = true;
    error.textContent = "エディションを選択してください。";
    error.setAttribute("role", "alert");
    root.append(trigger, panel); select.after(root, error);
    let active = Math.max(0, select.selectedIndex), typed = "", lastTyped = 0;
    const api = controller(root, trigger, panel, () => {
      trigger.removeAttribute("aria-activedescendant");
      entries.forEach(el => el.classList.remove("is-active"));
    });
    function sync() {
      const index = select.selectedIndex;
      label.textContent = options[index]?.text || "選択してください";
      entries.forEach((entry,i) => entry.setAttribute("aria-selected", String(i === index)));
      if (select.validity.valid) { trigger.removeAttribute("aria-invalid"); trigger.removeAttribute("aria-describedby"); error.hidden = true; }
      if (api.open && index >= 0) activate(index);
    }
    function activate(index) {
      active = index;
      entries.forEach((entry,i) => entry.classList.toggle("is-active", i === index));
      trigger.setAttribute("aria-activedescendant", entries[index].id);
      // Scroll only the popup, not the document.
      const entry = entries[index], top = entry.offsetTop, bottom = top + entry.offsetHeight;
      if (top < panel.scrollTop) panel.scrollTop = top;
      else if (bottom > panel.scrollTop + panel.clientHeight) panel.scrollTop = bottom - panel.clientHeight;
    }
    function move(delta) {
      let i = active;
      for (let attempts = 0; attempts < options.length; attempts++) {
        i = (i + delta + options.length) % options.length;
        if (!options[i].disabled) { activate(i); break; }
      }
    }
    function open() { api.show(); activate(Math.max(0,select.selectedIndex)); }
    function choose(i) {
      if (options[i].disabled) return;
      select.selectedIndex = i;
      select.dispatchEvent(new Event("input", {bubbles:true}));
      select.dispatchEvent(new Event("change", {bubbles:true}));
      api.hide(true);
    }
    trigger.addEventListener("click", () => api.open ? api.hide() : open());
    entries.forEach((entry,i) => {
      entry.addEventListener("pointerdown", e => e.preventDefault());
      entry.addEventListener("click", () => choose(i));
    });
    trigger.addEventListener("keydown", e => {
      if (["ArrowDown","ArrowUp","Home","End","Enter"," "].includes(e.key)) {
        e.preventDefault();
        if (!api.open) { open(); return; }
        if (e.key === "ArrowDown") move(1);
        else if (e.key === "ArrowUp") move(-1);
        else if (e.key === "Home") activate(options.findIndex(o => !o.disabled));
        else if (e.key === "End") { let i = options.length - 1; while (i > 0 && options[i].disabled) i--; activate(i); }
        else choose(active);
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); if (!api.open) open();
        const now = Date.now(); typed = (now - lastTyped > 700 ? "" : typed) + e.key.toLowerCase(); lastTyped = now;
        const i = options.findIndex(o => !o.disabled && o.text.toLowerCase().startsWith(typed));
        if (i !== -1) activate(i);
      } else if (e.key === "Tab") api.hide();
    });
    select.addEventListener("change", sync);
    select.addEventListener("invalid", e => {
      e.preventDefault(); trigger.setAttribute("aria-invalid", "true");
      trigger.setAttribute("aria-describedby", error.id); error.hidden = false; trigger.focus();
    });
    select.form?.addEventListener("reset", () => requestAnimationFrame(sync));
    window.addEventListener("pageshow", sync);
    sync(); select.tabIndex = -1; select.setAttribute("aria-hidden","true"); select.classList.add("is-enhanced");
  });
  document.addEventListener("pointerdown", e => controllers.forEach(c => { if (!c.root.contains(e.target)) c.hide(); }));
  document.addEventListener("focusin", e => controllers.forEach(c => { if (!c.root.contains(e.target)) c.hide(); }));
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") controllers.forEach(c => { if (c.open) { e.preventDefault(); c.hide(true); } });
  });
  window.addEventListener("resize", () => controllers.forEach(c => { if (c.open) c.position(); }));
  window.addEventListener("scroll", () => controllers.forEach(c => { if (c.open) c.position(); }), {passive:true});
})();
