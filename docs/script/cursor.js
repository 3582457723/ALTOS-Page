/* Velocity-based elastic cursor. No pointer interception, canvas or external dependencies. */
(() => {
  "use strict";
  if (!window.PointerEvent || !window.requestAnimationFrame || !window.matchMedia) return;

  const enabled = window.matchMedia("(any-pointer: fine) and (any-hover: hover) and (prefers-reduced-motion: no-preference) and (forced-colors: none)");
  const body = document.body;
  if (!body) return;

  const cursor = document.createElement("div");
  cursor.className = "altos-inertial-cursor";
  cursor.setAttribute("aria-hidden", "true");
  cursor.hidden = true;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "-28 -12 36 24");
  svg.setAttribute("focusable", "false");
  const shape = document.createElementNS(ns, "path");
  // The point at (0, 0) is the actual mouse hotspot; the tail extends behind it.
  shape.setAttribute("d", "M 0 0 L -20 -7.5 L -16.5 0 L -20 7.5 Z");
  svg.appendChild(shape);
  cursor.appendChild(svg);
  body.appendChild(cursor);

  // Native controls, editing, embedded content and dragging keep their normal cursors.
  const nativeSelector = "input, textarea, select, option, iframe, embed, object, video, audio, [contenteditable]:not([contenteditable='false']), [draggable='true'], [data-native-cursor], [role='slider'], [role='textbox']";
  const actionSelector = "a[href], button:not(:disabled), summary, [role='button'], [role='link'], label[for]";
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const shortestArc = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const REST_ANGLE = -3 * Math.PI / 4;
  let x = 0, y = 0, vx = 0, vy = 0, targetVX = 0, targetVY = 0;
  let angle = REST_ANGLE, stretch = 1, lastMove = 0, lastFrame = 0;
  let active = false, pressed = false, overAction = false, dragging = false, raf = 0;

  function draw(now) {
    raf = 0;
    if (!active) return;
    const dt = clamp(lastFrame ? now - lastFrame : 16.67, 1, 50);
    lastFrame = now;
    const idle = Math.max(0, now - lastMove);
    // Momentum gradually dissipates instead of stopping in a single frame.
    const decay = Math.exp(-Math.max(0, idle - 35) / 65);
    const blend = 1 - Math.exp(-dt / 36);
    vx += (targetVX * decay - vx) * blend;
    vy += (targetVY * decay - vy) * blend;
    const speed = Math.hypot(vx, vy); // CSS pixels per millisecond
    const desiredAngle = speed > .075 ? Math.atan2(vy, vx) : (idle > 220 ? REST_ANGLE : angle);
    const turn = shortestArc(angle, desiredAngle);
    angle += turn * (1 - Math.exp(-dt / 42));
    const wanted = 1 + Math.min(1.25, speed * .48);
    stretch += (wanted - stretch) * (1 - Math.exp(-dt / 48));
    const pressScale = pressed ? .87 : 1;
    const hoverScale = overAction ? 1.08 : 1;
    const along = stretch * pressScale * hoverScale;
    const across = Math.max(.62, 1 / Math.sqrt(stretch)) * pressScale * hoverScale;
    // Translation is never eased: the arrow's point stays on the true pointer.
    cursor.style.transform = "translate3d(" + x + "px," + y + "px,0)";
    svg.style.transform = "rotate(" + angle + "rad) scale(" + along + "," + across + ")";
    if (idle < 260 || speed > .015 || Math.abs(stretch - 1) > .005 || Math.abs(turn) > .008) schedule();
  }
  function schedule() { if (active && !raf) raf = requestAnimationFrame(draw); }
  function hide() {
    active = false; pressed = false;
    body.classList.remove("altos-cursor-active");
    cursor.classList.remove("is-visible", "is-pressed", "is-link");
    cursor.hidden = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0; lastFrame = 0; vx = vy = targetVX = targetVY = 0;
    angle = REST_ANGLE; stretch = 1;
  }
  function onMove(event) {
    if (!enabled.matches || event.pointerType !== "mouse" || dragging || document.hidden || document.fullscreenElement || document.pointerLockElement) { hide(); return; }
    const target = event.target;
    if (!(target instanceof Element) || target.closest(nativeSelector)) { hide(); return; }
    const now = performance.now();
    if (!active) {
      x = event.clientX; y = event.clientY; lastMove = now;
      cursor.hidden = false;
      // If the stylesheet is missing, do not suppress the native cursor.
      if (getComputedStyle(cursor).position !== "fixed" || getComputedStyle(cursor).display === "none") { hide(); return; }
      active = true;
      cursor.classList.add("is-visible");
      body.classList.add("altos-cursor-active");
    } else {
      const dt = clamp(now - lastMove, 4, 100);
      targetVX = clamp((event.clientX - x) / dt, -8, 8);
      targetVY = clamp((event.clientY - y) / dt, -8, 8);
      x = event.clientX; y = event.clientY; lastMove = now;
    }
    overAction = !!target.closest(actionSelector);
    pressed = (event.buttons & 1) !== 0;
    cursor.classList.toggle("is-link", overAction);
    cursor.classList.toggle("is-pressed", pressed);
    // Update the hotspot immediately, even between animation frames.
    cursor.style.transform = "translate3d(" + x + "px," + y + "px,0)";
    schedule();
  }
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerdown", event => {
    if (event.pointerType !== "mouse") { hide(); return; }
    if (!active || !(event.target instanceof Element) || event.target.closest(nativeSelector)) { hide(); return; }
    pressed = event.button === 0;
    cursor.classList.toggle("is-pressed", pressed);
    schedule();
  }, { passive: true });
  window.addEventListener("pointerup", () => { pressed = false; cursor.classList.remove("is-pressed"); schedule(); }, { passive: true });
  document.addEventListener("pointerout", event => { if (!event.relatedTarget || (event.relatedTarget instanceof Element && event.relatedTarget.closest(nativeSelector))) hide(); }, { passive: true });
  document.addEventListener("pointerover", event => { if (event.target instanceof Element && event.target.closest(nativeSelector)) hide(); }, { passive: true });
  window.addEventListener("pointercancel", hide, { passive: true });
  window.addEventListener("blur", () => { dragging = false; hide(); });
  window.addEventListener("pagehide", () => { dragging = false; hide(); });
  document.addEventListener("visibilitychange", hide);
  document.addEventListener("fullscreenchange", hide);
  document.addEventListener("pointerlockchange", hide);
  document.addEventListener("contextmenu", hide);
  document.addEventListener("dragstart", () => { dragging = true; hide(); });
  document.addEventListener("dragend", () => { dragging = false; hide(); });
  window.addEventListener("keydown", hide);
  if (enabled.addEventListener) enabled.addEventListener("change", hide);
  else if (enabled.addListener) enabled.addListener(hide);
})();
