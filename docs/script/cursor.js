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
  let heading = REST_ANGLE, angle = REST_ANGLE, middleAngle = REST_ANGLE, tailAngle = REST_ANGLE, lastMove = 0, lastFrame = 0;
  // Distance delay: the middle and tail follow the path already traveled by the tip.
  const MIDDLE_DISTANCE = 14, TAIL_DISTANCE = 30;
  let travel = 0, pendingX = 0, pendingY = 0;
  let directionTrail = [{ distance: -64, angle: heading }, { distance: 0, angle: heading }];
  function resetTrail() {
    travel = pendingX = pendingY = 0;
    directionTrail = [{ distance: -64, angle: heading }, { distance: 0, angle: heading }];
  }
  function recordDirection(dx, dy) {
    pendingX += dx; pendingY += dy;
    const distance = Math.hypot(pendingX, pendingY);
    if (distance < .5) return false;
    heading += shortestArc(heading, Math.atan2(pendingY, pendingX));
    travel += distance;
    directionTrail.push({ distance: travel, angle: heading });
    pendingX = pendingY = 0;
    while (directionTrail.length > 2 && directionTrail[1].distance < travel - 80) directionTrail.shift();
    return true;
  }
  function directionAt(distance) {
    if (distance <= directionTrail[0].distance) return directionTrail[0].angle;
    for (let i = directionTrail.length - 1; i > 0; i--) {
      const a = directionTrail[i-1], b = directionTrail[i];
      if (distance >= a.distance) {
        const fraction = clamp((distance-a.distance)/(b.distance-a.distance),0,1);
        return a.angle + (b.angle-a.angle)*fraction;
      }
    }
    return heading;
  }
  const length = { value: 1, velocity: 0 };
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
  // Bend the entire silhouette along a flexible centerline, not a rotating rigid triangle.
  // Independent head, middle and tail directions produce a traveling deformation.
  function deformPath(mid, tail) {
    if (Math.max(Math.abs(mid), Math.abs(tail)) < .002) return REST_PATH;
    mid = clamp(mid, -.85, .85);
    tail = clamp(tail, Math.max(-1.65, mid - .8), Math.min(1.65, mid + .8));
    const tangent = t => t <= .5 ? mid * t * 2 : mid + (tail - mid) * (t - .5) * 2;
    function center(t) {
      let px = 0, py = 0;
      const count = Math.max(1, Math.ceil(t * 24));
      const step = t / count;
      for (let i = 0; i < count; i++) {
        const dir = tangent((i + .5) * step);
        px -= 20 * Math.cos(dir) * step;
        py -= 20 * Math.sin(dir) * step;
      }
      return [px, py];
    }
    function edge(t, side) {
      const p = center(t), dir = tangent(t), width = 7.5 * t * side;
      return [p[0] - Math.sin(dir) * width, p[1] + Math.cos(dir) * width];
    }
    function derivative(t, side) {
      const lo = Math.max(0, t - .001), hi = Math.min(1, t + .001);
      const p = edge(lo, side), q = edge(hi, side);
      return [(q[0]-p[0])/(hi-lo), (q[1]-p[1])/(hi-lo)];
    }
    const fmt = p => p.map(v => Number(v.toFixed(3))).join(" ");
    function cubic(from, to, side) {
      const p = edge(from, side), q = edge(to, side);
      const d = derivative(from, side), e = derivative(to, side);
      const s = (to-from)/3;
      return " C " + fmt([p[0]+d[0]*s,p[1]+d[1]*s]) + " " +
        fmt([q[0]-e[0]*s,q[1]-e[1]*s]) + " " + fmt(q);
    }
    // The tip stays at zero, and the original rear notch follows the curved centerline.
    return "M 0 0" + cubic(0,.5,-1) + cubic(.5,1,-1) +
      " L " + fmt(center(.825)) + " L " + fmt(edge(1,1)) +
      cubic(1,.5,1) + cubic(.5,0,1) + " Z";
  }
  let active = false, pressed = false, overAction = false, dragging = false, raf = 0;

  function draw(now) {
    raf = 0;
    if (!active) return;
    const dt = clamp(lastFrame && now - lastFrame < 100 ? now - lastFrame : 12, 1, 33);
    lastFrame = now;
    const idle = Math.max(0, now - lastMove);
    // Momentum gradually dissipates instead of stopping in a single frame.
    const decay = Math.exp(-Math.max(0, idle - 35) / 65);
    const blend = 1 - Math.exp(-dt / 36);
    vx += (targetVX * decay - vx) * blend;
    vy += (targetVY * decay - vy) * blend;
    const speed = Math.hypot(vx, vy); // CSS pixels per millisecond
    // Tip follows the new heading immediately with a short viscous ease.
    // Middle and tail do not start the same turn until the corresponding distance has passed.
    // On stopping, relax the bent body toward the LAST heading, never the initial angle.
    const relax = clamp((idle - 100) / 320, 0, 1);
    const easedRelax = relax * relax * (3 - 2 * relax);
    const midTarget = directionAt(travel - MIDDLE_DISTANCE);
    const tailTarget = directionAt(travel - TAIL_DISTANCE);
    const midGoal = midTarget + (heading-midTarget)*easedRelax;
    const tailGoal = tailTarget + (heading-tailTarget)*easedRelax;
    angle += (heading - angle) * (1 - Math.exp(-dt / 36));
    middleAngle += (midGoal - middleAngle) * (1 - Math.exp(-dt / 78));
    tailAngle += (tailGoal - tailAngle) * (1 - Math.exp(-dt / 125));
    const turn = heading - angle;
    const midLag = middleAngle - angle;
    const tailLag = tailAngle - angle;
    const curvature = Math.max(Math.abs(midLag), Math.abs(tailLag));
    const wanted = 1 + Math.min(1.25, speed * .48 + Math.min(.28, curvature * .22));
    spring(length, wanted, dt, 150, 16, .86, 2.25);
    spring(squash, pressed ? .87 : 1, dt, 240, 24, .80, 1.04);
    const hoverScale = overAction ? 1.08 : 1;
    const along = length.value * squash.value * hoverScale;
    const across = Math.max(.62, 1 / Math.sqrt(length.value)) * squash.value * hoverScale;
    // Never delay translation or move the tip: all deformation is behind the true hotspot.
    cursor.style.transform = "translate3d(" + x + "px," + y + "px,0)";
    shape.setAttribute("d", deformPath(midLag, tailLag));
    svg.style.transform = "rotate(" + angle + "rad) scale(" + along + "," + across + ")";
    if (idle < 420 || speed > .015 || Math.abs(length.value - 1) > .001 ||
        Math.abs(length.velocity) > .008 || Math.abs(squash.value - (pressed ? .87 : 1)) > .001 ||
        Math.abs(squash.velocity) > .008 || Math.abs(turn) > .002 ||
        Math.abs(heading - middleAngle) > .002 || Math.abs(heading - tailAngle) > .002) {
      schedule();
    } else {
      length.value = 1; length.velocity = 0;
      squash.value = pressed ? .87 : 1; squash.velocity = 0;
      // Restore only the shape. Keep the final movement direction indefinitely.
      heading = Math.atan2(Math.sin(heading), Math.cos(heading));
      angle = middleAngle = tailAngle = heading;
      resetTrail();
      shape.setAttribute("d", REST_PATH);
      const scale = squash.value * hoverScale;
      svg.style.transform = "rotate(" + heading + "rad) scale(" + scale + "," + scale + ")";
      lastFrame = 0;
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
    heading = Math.atan2(Math.sin(heading), Math.cos(heading));
    angle = middleAngle = tailAngle = heading;
    resetTrail();
    length.value = squash.value = 1;
    length.velocity = squash.velocity = 0;
    shape.setAttribute("d", REST_PATH);
    svg.style.transform = "rotate(" + heading + "rad)";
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
      const dx = event.clientX - x, dy = event.clientY - y;
      targetVX = clamp(dx / dt, -8, 8);
      targetVY = clamp(dy / dt, -8, 8);
      if (recordDirection(dx, dy)) lastMove = now;
      x = event.clientX; y = event.clientY;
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
