/* Liquid-like viscoelastic cursor. Original arrow silhouette and exact pointer hotspot. */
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
  const REST_PATH = "M 0 0 L -20 -7.5 L -16.5 0 L -20 7.5 Z";
  let angle = REST_ANGLE, tailAngle = REST_ANGLE, lastMove = 0, lastFrame = 0;
  const length = { value: 1, velocity: 0 };
  const bend = { value: 0, velocity: 0 };
  const squash = { value: 1, velocity: 0 };

  // A damped spring, integrated in small substeps for stable motion at different refresh rates.
  function spring(state, target, dt, stiffness, damping, lo, hi) {
    const steps = Math.max(1, Math.ceil(dt / 6));
    const step = dt / steps / 1000;
    for (let i = 0; i < steps; i++) {
      state.velocity += (stiffness * (target - state.value) - damping * state.velocity) * step;
      state.value += state.velocity * step;
      if (state.value < lo || state.value > hi) {
        state.value = clamp(state.value, lo, hi);
        state.velocity = 0;
      }
    }
    if (Math.abs(state.value - target) < .001 && Math.abs(state.velocity) < .008) {
      state.value = target;
      state.velocity = 0;
    }
  }
  function deformPath(b) {
    if (Math.abs(b) < .015) return REST_PATH;
    const n = v => Number(v.toFixed(3));
    // Both edges flow into the same bent tail. The original corners, notch and tip remain.
    return "M 0 0 C -5.6 " + n(-2.1 + .08*b) +
      " -13.6 " + n(-5.1 + .48*b) + " -20 " + n(-7.5+b) +
      " L -16.5 " + n(.72*b) + " L -20 " + n(7.5+b) +
      " C -13.6 " + n(5.1+.48*b) + " -5.6 " + n(2.1+.08*b) + " 0 0 Z";
  }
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
    // The head turns first; the tail retains its previous direction a little longer.
    tailAngle += shortestArc(tailAngle, angle) * (1 - Math.exp(-dt / 115));
    const wanted = 1 + Math.min(1.25, speed * .48);
    const tailLag = shortestArc(angle, tailAngle);
    const wantedBend = clamp(-Math.sin(tailLag) * 11 * Math.min(1, speed / .65), -9, 9);
    // Slightly underdamped length and curvature produce a soft liquid-like recoil.
    spring(length, wanted, dt, 150, 16, .86, 2.25);
    spring(bend, wantedBend, dt, 185, 19, -10, 10);
    spring(squash, pressed ? .87 : 1, dt, 240, 24, .80, 1.04);
    const hoverScale = overAction ? 1.08 : 1;
    const along = length.value * squash.value * hoverScale;
    const across = Math.max(.62, 1 / Math.sqrt(length.value)) * squash.value * hoverScale;
    // Never delay translation or move the tip: all deformation is behind the true hotspot.
    cursor.style.transform = "translate3d(" + x + "px," + y + "px,0)";
    shape.setAttribute("d", deformPath(bend.value));
    svg.style.transform = "rotate(" + angle + "rad) scale(" + along + "," + across + ")";
    if (idle < 260 || speed > .015 || Math.abs(length.value - 1) > .001 ||
        Math.abs(length.velocity) > .008 || Math.abs(bend.value) > .015 ||
        Math.abs(bend.velocity) > .008 || Math.abs(squash.value - (pressed ? .87 : 1)) > .001 ||
        Math.abs(squash.velocity) > .008 || Math.abs(turn) > .008 ||
        Math.abs(shortestArc(tailAngle, angle)) > .008) {
      schedule();
    } else {
      // Snap only subpixel residuals so the resting silhouette is exactly the original.
      length.value = 1; length.velocity = 0;
      bend.value = 0; bend.velocity = 0;
      squash.value = pressed ? .87 : 1; squash.velocity = 0;
      angle = tailAngle = REST_ANGLE;
      shape.setAttribute("d", REST_PATH);
      const scale = squash.value * hoverScale;
      svg.style.transform = "rotate(" + REST_ANGLE + "rad) scale(" + scale + "," + scale + ")";
    }
  }
  function schedule() { if (active && !raf) raf = requestAnimationFrame(draw); }
  function hide() {
    active = false; pressed = false;
    body.classList.remove("altos-cursor-active");
    cursor.classList.remove("is-visible", "is-pressed", "is-link");
    cursor.hidden = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0; lastFrame = 0; vx = vy = targetVX = targetVY = 0;
    angle = tailAngle = REST_ANGLE;
    length.value = squash.value = 1; bend.value = 0;
    length.velocity = bend.velocity = squash.velocity = 0;
    shape.setAttribute("d", REST_PATH);
    svg.style.transform = "rotate(" + REST_ANGLE + "rad)";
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
