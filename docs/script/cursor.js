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

  // Keep native special-purpose cursors, but animate text editing and clickable controls.
  const nativeSelector = "select, option, iframe, embed, object, video, audio, [draggable='true'], [data-native-cursor], [role='slider'], input[type='range'], input[type='color'], input[type='file'], input[type='date'], input[type='time'], input[type='month'], input[type='week'], input[type='datetime-local'], input[type='number']";
  const textSelector = "textarea, input:not([type]), input[type='text'], input[type='search'], input[type='email'], input[type='password'], input[type='url'], input[type='tel'], [contenteditable]:not([contenteditable='false']), [role='textbox']";
  const actionSelector = "a[href], button:not(:disabled), summary, [role='button'], [role='link'], label[for], input[type='checkbox'], input[type='radio'], input[type='button'], input[type='submit'], input[type='reset']";
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const shortestArc = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const REST_ANGLE = -3 * Math.PI / 4;
  let x = 0, y = 0, vx = 0, vy = 0, targetVX = 0, targetVY = 0;
  const REST_PATH = "M 0 0 L -20 -7.5 L -16.5 0 L -20 7.5 Z";
  let heading = REST_ANGLE, angle = REST_ANGLE, middleAngle = REST_ANGLE, tailAngle = REST_ANGLE, lastMove = 0, lastFrame = 0;
  // A traveling wave follows distance, rather than three concurrent time-based rotations.
  const MIDDLE_DELAY = 12, TAIL_DELAY = 27, TURN_BLEND = 7;
  let flowDistance = 0, pendingTravel = 0;
  let desiredHeading=heading, anchorX=0, anchorY=0;
  const DIRECTION_DEAD_ZONE=2.5;
  let directionIntent=0;
  let directionTrail = [{ at: -100, from: heading, to: heading }];
  const smooth = t => { t = clamp(t, 0, 1); return t*t*(3-2*t); };
  function directionAt(distance) {
    for (let i = directionTrail.length-1; i >= 0; i--) {
      const sample = directionTrail[i];
      if (distance >= sample.at || i === 0) {
        return sample.from + (sample.to-sample.from)*smooth((distance-sample.at)/TURN_BLEND);
      }
    }
    return heading;
  }
  function recordTurn(next) {
    const delta = shortestArc(heading, next);
    if (Math.abs(delta) < .001) return;
    const previous = directionAt(flowDistance);
    // Keep queued travel during continuous turns; resetting it every frame starves the tail.
    heading += delta;
    if (directionTrail[directionTrail.length-1].at === flowDistance) directionTrail.pop();
    directionTrail.push({at:flowDistance,from:previous,to:heading});
  }
  function resetWave() {
    heading = Math.atan2(Math.sin(heading), Math.cos(heading));
    angle = middleAngle = tailAngle = desiredHeading = heading;
    directionIntent=0;
    flowDistance = pendingTravel = 0;
    directionTrail = [{at:-100,from:heading,to:heading}];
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
    mid = clamp(mid, -Math.PI, Math.PI);
    tail = clamp(tail, -Math.PI, Math.PI);
    // With the middle and rear still pointing in the old direction, only the
    // front third bends. Once the middle arrives, the rear third bends instead.
    const tangent = t => t <= .34 ? mid * smooth(t / .34) :
      t <= .66 ? mid : mid + (tail - mid) * smooth((t - .66) / .34);
    function center(t) {
      let px = 0, py = 0;
      const count = Math.max(1, Math.ceil(t * 36));
      const step = t / count;
      for (let i = 0; i < count; i++) {
        const dir = tangent((i + .5) * step);
        px -= 20 * Math.cos(dir) * step;
        py -= 20 * Math.sin(dir) * step;
      }
      return [px, py];
    }
    function edge(t, side) {
      const p = center(t), dir = tangent(t);
      // Narrow only tight folds to keep the inside contour from crossing itself.
      const lo = Math.max(0,t-.008), hi = Math.min(1,t+.008);
      const rate = Math.abs(tangent(hi)-tangent(lo))/Math.max(.001,hi-lo);
      const width = side * (7.5*t / Math.sqrt(1 + Math.pow(7.5*t*rate/13,2)));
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
    const knots = [0,.17,.34,.5,.66,.83,1];
    let d = "M 0 0";
    for (let i=0;i<knots.length-1;i++) d += cubic(knots[i],knots[i+1],-1);
    d += " L " + fmt(center(.825)) + " L " + fmt(edge(1,1));
    for (let i=knots.length-1;i>0;i--) d += cubic(knots[i],knots[i-1],1);
    return d + " Z";
  }
  // Closed outlines share a perimeter correspondence, enabling real shape morphing
  // rather than a crossfade between cursor icons. All coordinates are hotspot-relative.
  const HAND = [[0,0],[-2,-.7],[-3,1],[-3,9],[-5.2,6.8],[-7.3,7.3],[-8,9.5],[-4.8,15],[-3.5,20],[5.5,20],[8.4,15],[8.4,6.5],[6.5,5.4],[4.7,6.3],[4.2,4.4],[2.5,3.5],[1.8,4.5],[1.8,1]];
  const TEXT = [[0,-11],[-6,-11],[-6,-8],[-1.6,-8],[-1.6,8],[-6,8],[-6,11],[6,11],[6,8],[1.6,8],[1.6,-8],[6,-8],[6,-11]];
  const SAMPLE_COUNT = 80;
  const handMix = { value: 0, velocity: 0 }, textMix = { value: 0, velocity: 0 };
  // Independent viscoelastic ends: the insertion hotspot at the center is fixed.
  const textEnds = {
    topX:{value:0,velocity:0}, topY:{value:0,velocity:0},
    bottomX:{value:0,velocity:0}, bottomY:{value:0,velocity:0}
  };
  // Continuous directional force and turn envelope avoid jumps on event boundaries.
  let textForceX=0,textForceY=0,textTurn=0;
  const follow=(a,b,dt,tau)=>a+(b-a)*(-Math.expm1(-dt/tau));
  const softCap=(value,limit)=>limit*Math.tanh(value/limit);
  const smoother=t=>{t=clamp(t,0,1);return t*t*t*(t*(6*t-15)+10);};
  // Exact critically damped spring solution for a constant target over this frame.
  // It remains stable at 60/120/144Hz without Euler integration overshoot.
  function textSpring(state,target,dt,omega) {
    const seconds=dt/1000, error=state.value-target;
    const k=state.velocity+omega*error, decay=Math.exp(-omega*seconds);
    state.value=target+(error+k*seconds)*decay;
    state.velocity=(state.velocity-omega*k*seconds)*decay;
    if(Math.abs(state.value-target)<.0005&&Math.abs(state.velocity)<.005){
      state.value=target;state.velocity=0;
    }
  }
  function updateTextEnds(speed, midLag, tailLag, dt) {
    const turn=smoother(Math.max(Math.abs(midLag),Math.abs(tailLag))/(Math.PI/2));
    textTurn=follow(textTurn,turn,dt,turn>textTurn?38:155);
    const magnitude=8.5*(-Math.expm1(-speed/.72));
    // Follow a vector, not a discontinuous angle. A reversal flows through zero.
    textForceX=follow(textForceX,-Math.cos(heading)*magnitude,dt,38);
    textForceY=follow(textForceY,-Math.sin(heading)*magnitude,dt,38);
    const upperGain=1+1.05*textTurn,lowerGain=1-.55*textTurn;
    const targets={
      topX:softCap(textForceX*upperGain,16),
      topY:softCap(textForceY*upperGain*.44,4.8),
      bottomX:softCap(textForceX*lowerGain,9),
      bottomY:softCap(textForceY*lowerGain*.44,3.8)
    };
    for(const [key,state] of Object.entries(textEnds)){
      textSpring(state,targets[key],dt,key.startsWith("top")?15:23);
    }
  }
  function textEndsMoving() {
    return Math.hypot(textForceX,textForceY)>.001 || textTurn>.001 ||
      Object.values(textEnds).some(s=>Math.abs(s.value)>.002||Math.abs(s.velocity)>.01);
  }
  function resetTextEnds() {
    textForceX=textForceY=textTurn=0;
    Object.values(textEnds).forEach(s=>{s.value=0;s.velocity=0;});
  }
  function textPoint(p,along,across) {
    // A C2-continuous bend has no kink at the center or the cap junctions.
    // The actual text-selection hotspot remains precisely (0,0).
    const w=smoother(Math.abs(p[1])/8);
    const bx=p[1]<0?textEnds.topX.value:textEnds.bottomX.value;
    const by=p[1]<0?textEnds.topY.value:textEnds.bottomY.value;
    // Continuous deformation tensor: no instantaneous rotation of the I-beam.
    const norm=Math.hypot(textForceX,textForceY);
    const amount=norm/(norm+2);
    const nx=norm>.00001?textForceX/norm:0,ny=norm>.00001?textForceY/norm:0;
    const stretch=(along-across)*.23*amount;
    const base=1+(across-1)*.20;
    const projection=p[0]*nx+p[1]*ny;
    return [p[0]*base+stretch*projection*nx+bx*w,p[1]*base+stretch*projection*ny+by*w];
  }
  let mode = "arrow";
  const mix = (a,b,t) => a+(b-a)*t;
  const fmtPoint = p => p.map(n=>Number(n.toFixed(3))).join(" ");
  function sampleOutline(points) {
    const lengths = points.map((p,i)=>Math.hypot(points[(i+1)%points.length][0]-p[0],points[(i+1)%points.length][1]-p[1]));
    const total = lengths.reduce((a,b)=>a+b,0);
    let i=0, offset=0;
    return Array.from({length:SAMPLE_COUNT},(_,k)=>{
      const distance=k*total/SAMPLE_COUNT;
      while(i<lengths.length-1 && offset+lengths[i]<distance){offset+=lengths[i++];}
      const p=points[i], q=points[(i+1)%points.length], t=(distance-offset)/Math.max(.0001,lengths[i]);
      return [mix(p[0],q[0],t),mix(p[1],q[1],t)];
    });
  }
  const handOutline=sampleOutline(HAND), textOutline=sampleOutline(TEXT);
  function sampleArrow(d) {
    // The existing SVG path contains absolute M, L and C commands only.
    const tokens=d.match(/[MLCZ]|-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi)||[];
    const points=[]; let i=0, p=[0,0];
    const read=()=>[Number(tokens[i++]),Number(tokens[i++])];
    while(i<tokens.length) {
      const cmd=tokens[i++];
      if(cmd==="M"||cmd==="L"){p=read();points.push(p);}
      else if(cmd==="C"){
        const a=read(),b=read(),q=read(),start=p;
        for(let k=1;k<=6;k++){const t=k/6,u=1-t;points.push([u*u*u*start[0]+3*u*u*t*a[0]+3*u*t*t*b[0]+t*t*t*q[0],u*u*u*start[1]+3*u*u*t*a[1]+3*u*t*t*b[1]+t*t*t*q[1]]);}
        p=q;
      }else if(cmd==="Z")break;
      else break;
    }
    return sampleOutline(points);
  }
  function alternatePoint(p, along, across, midLag, tailLag) {
    // In the hand and I-beam, preserve their readable upright resting shapes.
    // Velocity still stretches along the actual heading, and bends propagate
    // across the contour using the same delayed middle and tail orientations.
    const c=Math.cos(heading), s=Math.sin(heading);
    const u=p[0]*c+p[1]*s, v=-p[0]*s+p[1]*c;
    const t=clamp(Math.hypot(p[0],p[1])/20,0,1);
    const lag=t<.5?midLag*smooth(t*2):mix(midLag,tailLag,smooth((t-.5)*2));
    const bend=Math.sin(lag)*5.5*t*t;
    const a=u*along, b=v*across+bend;
    return [a*c-b*s,a*s+b*c];
  }
  function contourPath(points) {
    let d="M "+fmtPoint(points[0]);
    for(let i=1;i<points.length;i++){
      const p=points[i],q=points[(i+1)%points.length];
      d+=" Q "+fmtPoint(p)+" "+fmtPoint([(p[0]+q[0])/2,(p[1]+q[1])/2]);
    }
    return d+" L "+fmtPoint(points[0])+" Z";
  }
  function renderShape(midLag,tailLag,along,across) {
    const total=Math.max(1,handMix.value+textMix.value);
    const h=handMix.value/total,t=textMix.value/total,a=1-h-t;
    if(h<.001 && t<.001){
      shape.setAttribute("d",deformPath(midLag,tailLag));
      svg.style.transform="rotate("+angle+"rad) scale("+along+","+across+")";
      return;
    }
    // Interpolate actual contour coordinates in screen orientation.
    const c=Math.cos(angle),s=Math.sin(angle);
    const arrow=a>.001?sampleArrow(deformPath(midLag,tailLag)):null;
    const altAlong=1+(along-1)*.72,altAcross=1+(across-1)*.82;
    const bulge=1+.09*(1-Math.max(a,h,t));
    const points=Array.from({length:SAMPLE_COUNT},(_,i)=>{
      let ax=0,ay=0;
      if(arrow){const p=arrow[i];ax=p[0]*along*c-p[1]*across*s;ay=p[0]*along*s+p[1]*across*c;}
      const hp=alternatePoint(handOutline[i],altAlong,altAcross,midLag,tailLag);
      const tp=textPoint(textOutline[i],along,across);
      return [(a*ax+h*hp[0]+t*tp[0])*bulge,(a*ay+h*hp[1]+t*tp[1])*bulge];
    });
    shape.setAttribute("d",contourPath(points));
    svg.style.transform="none";
  }
  function isTextAt(target,px,py) {
    if(target.closest(textSelector))return true;
    if(!target.closest("p, h1, h2, h3, h4, h5, h6, li, td, th, span, strong, em, small, pre, code, dt, dd, div"))return false;
    if(getComputedStyle(target).userSelect==="none")return false;
    // Only text glyphs, not the empty space across an entire paragraph.
    try{
      const hit=document.caretPositionFromPoint?document.caretPositionFromPoint(px,py):null;
      const range=!hit&&document.caretRangeFromPoint?document.caretRangeFromPoint(px,py):null;
      const node=hit?hit.offsetNode:range?.startContainer;
      const offset=hit?hit.offset:range?.startOffset;
      if(!node||node.nodeType!==3||!node.parentElement||!target.contains(node)&&!node.parentElement.contains(target))return false;
      const r=document.createRange();
      r.setStart(node,Math.max(0,offset-1));r.setEnd(node,Math.min(node.length,offset+1));
      const margin=mode==="text"?2.5:0;
      return Array.from(r.getClientRects()).some(b=>px>=b.left-margin&&px<=b.right+margin&&py>=b.top-margin&&py<=b.bottom+margin);
    }catch{return false;}
  }
  // Hysteresis prevents rapid arrow/text/hand switching at glyph and button edges.
  let modeTarget=null, modeDirty=false, candidateMode="arrow", candidateSince=0;
  function setMode(target,px,py) {
    modeTarget=target;modeDirty=true;
  }
  function updateMode(now) {
    if(modeDirty){
      modeDirty=false;
      const target=modeTarget;
      const next=target&&target.closest(actionSelector)?"hand":target&&isTextAt(target,x,y)?"text":"arrow";
      if(next!==candidateMode){candidateMode=next;candidateSince=now;}
    }
    if(candidateMode===mode)return false;
    const hold=candidateMode==="hand"?34:65;
    if(now-candidateSince<hold)return true;
    mode=candidateMode;overAction=mode==="hand";
    cursor.classList.toggle("is-link",overAction);
    cursor.classList.toggle("is-text",mode==="text");
    return false;
  }
  let active = false, pressed = false, overAction = false, dragging = false, raf = 0;

  function draw(now) {
    raf = 0;
    if (!active) return;
    const dt = clamp(lastFrame && now - lastFrame < 100 ? now - lastFrame : 12, .25, 50);
    lastFrame = now;
    const idle = Math.max(0, now - lastMove);
    const modePending=updateMode(now);
    // Momentum gradually dissipates instead of stopping in a single frame.
    const decay = Math.exp(-Math.max(0, idle - 35) / 65);
    const blend = 1 - Math.exp(-dt / 36);
    vx += (targetVX * decay - vx) * blend;
    vy += (targetVY * decay - vy) * blend;
    const speed = Math.hypot(vx, vy); // CSS pixels per millisecond
    // The tip takes the new heading immediately. The bend then travels backward
    // with actual mouse travel, keeping the middle and tail in their old orientation.
    // Commit at most one bounded directional change per animation frame.
    // Keep the last intended heading after stopping; never restore the initial angle.
    const headingError=desiredHeading-heading;
    const maxStep=dt*.016;
    if(Math.abs(headingError)>.001) recordTurn(heading+clamp(headingError,-maxStep,maxStep));
    const latest = directionTrail[directionTrail.length-1];
    const remaining = Math.max(0, latest.at + TAIL_DELAY + TURN_BLEND - flowDistance);
    // Bound propagation per frame so even a single fast pointer event shows the wave.
    // When motion stops, let residual deformation settle toward the LAST heading.
    const travel = Math.min(dt * .24, pendingTravel + (idle > 120 ? remaining : 0));
    flowDistance += travel;
    pendingTravel = Math.max(0, pendingTravel-travel);
    angle = heading;
    middleAngle = directionAt(flowDistance-MIDDLE_DELAY);
    tailAngle = directionAt(flowDistance-TAIL_DELAY);
    while (directionTrail.length > 1 && directionTrail[1].at + TURN_BLEND < flowDistance-TAIL_DELAY) directionTrail.shift();
    // Unwrapped history avoids a +pi/-pi sign flip near a 180-degree turn.
    const midLag = clamp(middleAngle-angle,-Math.PI,Math.PI);
    const tailLag = clamp(tailAngle-angle,-Math.PI,Math.PI);
    const curvature = Math.max(Math.abs(midLag), Math.abs(tailLag));
    const wanted = 1 + Math.min(1.25, speed * .48 + Math.min(.28, curvature * .22));
    spring(length, wanted, dt, 150, 16, .86, 2.25);
    spring(squash, pressed ? .87 : 1, dt, 240, 24, .80, 1.04);
    spring(handMix,mode==="hand"?1:0,dt,195,23,0,1);
    spring(textMix,mode==="text"?1:0,dt,195,23,0,1);
    if(mode==="text"||textMix.value>.001) updateTextEnds(speed,midLag,tailLag,dt);
    else resetTextEnds();
    const hoverScale = 1+.08*handMix.value;
    const along = length.value * squash.value * hoverScale;
    const across = Math.max(.62, 1 / Math.sqrt(length.value)) * squash.value * hoverScale;
    // Never delay translation or move the tip: all deformation is behind the true hotspot.
    cursor.style.transform = "translate3d(" + x + "px," + y + "px,0)";
    renderShape(midLag,tailLag,along,across);
    if (modePending || modeDirty || Math.abs(desiredHeading-heading)>.002 || idle < 420 || speed > .015 || Math.abs(length.value - 1) > .001 ||
        Math.abs(length.velocity) > .008 || Math.abs(squash.value - (pressed ? .87 : 1)) > .001 ||
        Math.abs(squash.velocity) > .008 || pendingTravel > .001 ||
        Math.abs(midLag) > .002 || Math.abs(tailLag) > .002 ||
        Math.abs(handMix.value-(mode==="hand"?1:0))>.001 || Math.abs(handMix.velocity)>.008 ||
        Math.abs(textMix.value-(mode==="text"?1:0))>.001 || Math.abs(textMix.velocity)>.008 || textEndsMoving() ||
        latest.at + TAIL_DELAY + TURN_BLEND - flowDistance > .001) {
      schedule();
    } else {
      length.value = 1; length.velocity = 0;
      squash.value = pressed ? .87 : 1; squash.velocity = 0;
      // Restore only the shape. Keep the final movement direction indefinitely.
      resetWave();
      handMix.value=mode==="hand"?1:0;textMix.value=mode==="text"?1:0;
      handMix.velocity=textMix.velocity=0;
      resetTextEnds();
      const scale = squash.value * (1+.08*handMix.value);
      renderShape(0,0,scale,scale);
      lastFrame = 0;
    }
  }
  function schedule() { if (active && !raf) raf = requestAnimationFrame(draw); }
  function hide() {
    active = false; pressed = false;
    body.classList.remove("altos-cursor-active");
    cursor.classList.remove("is-visible", "is-pressed", "is-link", "is-text");
    cursor.hidden = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0; lastFrame = 0; vx = vy = targetVX = targetVY = 0;
    resetWave();
    mode=candidateMode="arrow";candidateSince=0;modeTarget=null;modeDirty=false;
    overAction=false;handMix.value=textMix.value=handMix.velocity=textMix.velocity=0;
    resetTextEnds();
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
      x = anchorX = event.clientX; y = anchorY = event.clientY; lastMove = now;
      cursor.hidden = false;
      // If the stylesheet is missing, do not suppress the native cursor.
      if (getComputedStyle(cursor).position !== "fixed" || getComputedStyle(cursor).display === "none") { hide(); return; }
      active = true;
      cursor.classList.add("is-visible");
      body.classList.add("altos-cursor-active");
    } else {
      const dt = clamp(now - lastMove, 4, 100);
      const dx = event.clientX - x, dy = event.clientY - y;
      const weight=1-Math.exp(-dt/22);
      targetVX += (clamp(dx / dt,-8,8)-targetVX)*weight;
      targetVY += (clamp(dy / dt,-8,8)-targetVY)*weight;
      // Small involuntary movements still move the hotspot, but not the orientation.
      const ax=event.clientX-anchorX,ay=event.clientY-anchorY;
      if(Math.hypot(ax,ay)>=DIRECTION_DEAD_ZONE){
        const next=Math.atan2(ay,ax);
        let delta=shortestArc(desiredHeading,next);
        if(Math.abs(Math.abs(delta)-Math.PI)<.04)delta=(directionIntent<0?-1:1)*Math.PI;
        if(Math.abs(delta)>.018){
          directionIntent=delta;
          // Rebase around the rendered heading instead of accumulating multiple full turns.
          desiredHeading=heading+shortestArc(heading,desiredHeading)+delta;
          desiredHeading=heading+clamp(desiredHeading-heading,-Math.PI,Math.PI);
        }
        anchorX=event.clientX;anchorY=event.clientY;
        pendingTravel=Math.min(48,pendingTravel+Math.hypot(ax,ay));
      }
      x = event.clientX; y = event.clientY; lastMove = now;
    }
    setMode(target,event.clientX,event.clientY);
    pressed = (event.buttons & 1) !== 0;
    cursor.classList.toggle("is-pressed", pressed);
    // Update the hotspot immediately, even between animation frames.
    cursor.style.transform = "translate3d(" + x + "px," + y + "px,0)";
    schedule();
  }
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerdown", event => {
    if (event.pointerType !== "mouse") { hide(); return; }
    if (!active || !(event.target instanceof Element) || event.target.closest(nativeSelector)) { hide(); return; }
    setMode(event.target,event.clientX,event.clientY);
    pressed = event.button === 0;
    cursor.classList.toggle("is-pressed", pressed);
    schedule();
  }, { passive: true });
  window.addEventListener("pointerup", () => { pressed = false; cursor.classList.remove("is-pressed"); schedule(); }, { passive: true });
  document.addEventListener("pointerout", event => { if (!event.relatedTarget || (event.relatedTarget instanceof Element && event.relatedTarget.closest(nativeSelector))) hide(); }, { passive: true });
  document.addEventListener("pointerover", event => { if (event.target instanceof Element && event.target.closest(nativeSelector)) hide(); }, { passive: true });
  // Scrolling can move a different control underneath a stationary pointer.
  window.addEventListener("scroll", () => {
    if(!active||!document.elementFromPoint)return;
    const target=document.elementFromPoint(x,y);
    if(!target||target.closest(nativeSelector)){hide();return;}
    setMode(target,x,y);schedule();
  }, {passive:true});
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
