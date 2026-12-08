/* Sky-to-Street result showcases: one interactive stage per benchmark task, built from assets/data/showcase/*.
   site.js calls S2SShowcase.mount(taskId, hostElement, { results }) whenever a task tab is shown. */
window.S2SShowcase = (() => {
  'use strict';
  const getJSON = u => fetch(u, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const built = {};      // task -> stage element (kept alive across tab switches)
  const builders = {};   // task -> async (stage, ctx) => void

  function mount(task, host, ctx) {
    if (!builders[task]) { host.innerHTML = ''; return; }
    if (!built[task]) {
      const wrap = document.createElement('div');
      wrap.className = 'stages';
      built[task] = wrap;
      builders[task](wrap, ctx).catch(err => { console.error('showcase', task, err); wrap.insertAdjacentHTML('beforeend', '<p class="stage-err">This demo could not be loaded.</p>'); });
    }
    host.innerHTML = '';
    host.appendChild(built[task]);
    built[task].querySelectorAll('.stage').forEach(s => s.dispatchEvent(new Event('stage:shown')));
  }
  const newStage = (wrap, cls) => { const s = document.createElement('div'); s.className = 'stage ' + cls; wrap.appendChild(s); return s; };
  const ease = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const loadImg = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
  const whenVisible = (el, fn) => new IntersectionObserver(es => fn(es[0].isIntersecting)).observe(el);
  // fiducial marks in the corners of an aerial image drawn at (x, y) with side s: the page's signature detail
  const fiducials = (c2, x, y, s, dpr) => {
    const inset = 14 * dpr, arm = 7 * dpr;
    for (const [cx, cy] of [[x + inset, y + inset], [x + s - inset, y + inset], [x + inset, y + s - inset], [x + s - inset, y + s - inset]]) {
      for (const [w, col] of [[3, 'rgba(0,0,0,.5)'], [1.2, '#fff']]) {
        c2.beginPath(); c2.moveTo(cx - arm, cy); c2.lineTo(cx + arm, cy); c2.moveTo(cx, cy - arm); c2.lineTo(cx, cy + arm);
        c2.lineWidth = w * dpr; c2.strokeStyle = col; c2.stroke();
      }
    }
  };

  const rowOf = (results, task, prefix) => {
    const t = results.tasks.find(x => x.id === task);
    for (const g of t.groups) for (const r of g.rows) if (r[0].startsWith(prefix)) return r;
    return null;
  };

  /* ---------------- small mat4 helpers (column-major) ---------------- */
  const M4 = {
    persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); },
    look(e, c, u) {
      let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; let l = Math.hypot(...z); z = z.map(v => v / l);
      let x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]]; l = Math.hypot(...x); x = x.map(v => v / l);
      const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
      const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -d(x, e), -d(y, e), -d(z, e), 1]);
    },
    mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
  };

  /* ---------------- Task 4: 3D map completion viewer ---------------- */
  builders.t4 = async (wrap, ctx) => {
    // official numbers of the benchmark (results.json): single maps and maps merged with the ground LiDAR of other runs
    const OFF = { M0: rowOf(ctx.results, 't4', 'M0 ·'), M1: rowOf(ctx.results, 't4', 'M1 ·'), M2: rowOf(ctx.results, 't4', 'M2 ·'), G: rowOf(ctx.results, 't4', 'Ground'),
                  'M0+G': rowOf(ctx.results, 't4', 'M0 + ground'), 'M1+G': rowOf(ctx.results, 't4', 'M1 + ground'), 'M2+G': rowOf(ctx.results, 't4', 'M2 + ground') };
    const MW = (ctx.results.tasks.find(x => x.id === 't4') || {}).multiwindow;
    const MWKEY = { M0: 'M0', M1: 'M1', G: 'Ground', 'M0+G': 'M0 + ground', 'M1+G': 'M1 + ground' };
    const stage = newStage(wrap, 'stage-t4');
    stage.innerHTML = `
      <div class="viewport dark">
        <canvas aria-label="3D view of the LiDAR points seen by the robot in the Seq03 test window"></canvas>
        <div class="vp-hint">Drag to orbit · scroll or pinch to zoom · right-drag to pan · double-click to reset</div>
        <div class="vp-load"><span></span>Loading points…</div>
        <button class="vp-reset" aria-label="Reset view" title="Reset view"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg></button>
      </div>
      <div class="side">
        <h4>What the drone map misses</h4>
        <p>Everything the robot's LiDAR saw along one run, coloured by whether the drone map has it. Under the trees, most of it is missing, and LiDAR of other runs fills it in.</p>
        <div class="seg" role="group" aria-label="Colour by map"><button data-m="M0" class="on">M0 · 2024</button><button data-m="M1">M1 · 2021</button><button data-m="M1+G">M1 + ground LiDAR</button></div>
        <div class="legend3d" data-l="map"><span><i style="background:#2ec4b6"></i>in the map</span><span><i style="background:#ff4f9a"></i>missing</span></div>
        <div class="legend3d hidden" data-l="h"><span><i style="background:#cdbb9e"></i>road</span><span><i style="background:#f0a463"></i>0.3–3 m</span><span><i style="background:#7cc47f"></i>3–8 m</span><span><i style="background:#79a8e0"></i>&gt; 8 m</span></div>
        <div class="bigstat"><b class="v">—</b><span class="k"></span></div>
        <div class="bands"></div>
        <p class="mw"></p>
        <p class="fine">Points thinned to one per 0.3 m for the browser; the percentages are those of the benchmark.</p>
      </div>`;
    const canvas = stage.querySelector('canvas'), vp = stage.querySelector('.viewport');
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) { vp.querySelector('.vp-load').textContent = 'WebGL is not available in this browser.'; return; }
    const [meta, buf] = await Promise.all([getJSON('assets/data/showcase/t4_meta.json'), fetch('assets/data/showcase/t4_points.bin', { cache: 'no-cache' }).then(r => r.arrayBuffer())]);
    const n = meta.n, dv = new DataView(buf), s = meta.scale;
    const pos = new Float32Array(n * 3), flags = new Uint8Array(n), band = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 8;
      pos[i * 3] = dv.getInt16(o, true) * s; pos[i * 3 + 1] = dv.getInt16(o + 2, true) * s; pos[i * 3 + 2] = dv.getInt16(o + 4, true) * s;
      flags[i] = dv.getUint8(o + 6); band[i] = dv.getUint8(o + 7) >> 2;
    }
    vp.querySelector('.vp-load').remove();

    const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const prog = (vs, fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); return p; };
    const P = prog(`attribute vec3 p; attribute vec3 ca; attribute vec3 cb; uniform mat4 mvp; uniform float k; uniform float t; varying vec3 vc;
      void main(){ vec4 q = mvp * vec4(p, 1.0); gl_Position = q; gl_PointSize = clamp(k / q.w, 1.2, 7.0); vc = mix(ca, cb, t); }`,
      `precision mediump float; varying vec3 vc; void main(){ vec2 d = gl_PointCoord - 0.5; if (dot(d, d) > 0.25) discard; gl_FragColor = vec4(vc, 1.0); }`);
    const L = prog(`attribute vec3 p; uniform mat4 mvp; uniform float k; void main(){ vec4 q = mvp * vec4(p, 1.0); gl_Position = q; gl_PointSize = clamp(2.2 * k / q.w, 3.0, 9.0); }`,
      `precision mediump float; uniform vec3 c; void main(){ vec2 d = gl_PointCoord - 0.5; if (dot(d, d) > 0.25) discard; gl_FragColor = vec4(c, 1.0); }`);
    const mkbuf = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    const bPos = mkbuf(pos);
    const colA = new Uint8Array(n * 3), colB = new Uint8Array(n * 3);
    const bA = mkbuf(colA), bB = mkbuf(colB);
    const fr = new Float32Array(meta.frames.flat());
    const bFr = mkbuf(fr);

    const C_IN = [46, 196, 182], C_OUT = [255, 79, 154], C_H = [[205, 187, 158], [240, 164, 99], [124, 196, 127], [121, 168, 224]];
    const B = meta.bits;
    const MASK = { M0: B.M0, M1: B.M1, M2: B.M2, G: B.G, 'M0+G': B.M0 | B.G, 'M1+G': B.M1 | B.G, 'M2+G': B.M2 | B.G };
    const colours = (mode, out) => {
      for (let i = 0; i < n; i++) {
        const c = mode === 'H' ? C_H[band[i]] : (flags[i] & MASK[mode] ? C_IN : C_OUT);
        out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2];
      }
    };
    let mode = 'M0', mixT = 1, mixStart = 0;
    colours(mode, colB); colA.set(colB);
    gl.bindBuffer(gl.ARRAY_BUFFER, bA); gl.bufferData(gl.ARRAY_BUFFER, colA, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, bB); gl.bufferData(gl.ARRAY_BUFFER, colB, gl.STATIC_DRAW);

    // camera
    const HOME = { yaw: -2.2, pitch: 0.58, dist: Math.max(...meta.extent) * 0.72, tx: 0, ty: 0, tz: -4 };
    let cam = { ...HOME }, touched = false, dirty = true;
    let base = 'M0', plusG = false;
    const addg = stage.querySelector('.addg');
    const setMode = m => {
      if (m === mode) return;
      colA.set(colB); colours(m, colB); mode = m;
      gl.bindBuffer(gl.ARRAY_BUFFER, bA); gl.bufferData(gl.ARRAY_BUFFER, colA, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bB); gl.bufferData(gl.ARRAY_BUFFER, colB, gl.STATIC_DRAW);
      mixT = 0; mixStart = performance.now(); dirty = true;
      stats();
    };
    const apply = () => {
      const aerial = base === 'M0' || base === 'M1' || base === 'M2';
      if (addg) { addg.disabled = !aerial; addg.classList.toggle('on', aerial && plusG); addg.setAttribute('aria-pressed', aerial && plusG); }
      stage.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b.dataset.m === base));
      stage.querySelector('[data-l="map"]').classList.toggle('hidden', base === 'H');
      stage.querySelector('[data-l="h"]').classList.toggle('hidden', base !== 'H');
      setMode(aerial && plusG ? base + '+G' : base);
    };
    const NAME = { M0: 'M0', M1: 'M1', M2: 'M2', G: 'the ground LiDAR of three other runs', 'M0+G': 'M0 merged with the ground LiDAR of other runs',
                   'M1+G': 'M1 merged with the ground LiDAR of other runs', 'M2+G': 'M2 merged with the ground LiDAR of other runs' };
    const stats = () => {
      const v = stage.querySelector('.bigstat .v'), k = stage.querySelector('.bigstat .k'), bands = stage.querySelector('.bands'), mw = stage.querySelector('.mw');
      if (mode === 'H') { v.textContent = '76%'; k.textContent = 'of the points lie 0.3–8 m above the road, where the drone sees crowns and roofs'; bands.innerHTML = ''; mw.textContent = ''; return; }
      const r = OFF[mode];
      if (!r) { v.textContent = '—'; k.textContent = ''; bands.innerHTML = ''; return; }
      v.textContent = r[2] + '%';
      k.textContent = `of what the robot sees is in ${NAME[mode]} (within 0.5 m)`;
      bands.innerHTML = [['Along buildings', r[4]], ['Under canopy', r[5]], ['0.3–8 m above road', r[6]]]
        .map(([n2, x]) => `<div class="band"><span>${n2}</span><i><b style="width:${x}%"></b></i><em>${x}%</em></div>`).join('');
      const mk = MWKEY[mode];
      mw.textContent = MW && mk && MW.within_0_5m[mk] != null ? `Across ${MW.windows} test windows (${MW.note}): ${MW.within_0_5m[mk]}%.` : '';
    };
    stage.querySelectorAll('.seg button').forEach(b => b.onclick = () => { base = b.dataset.m; apply(); });
    if (addg) addg.onclick = () => { if (!addg.disabled) { plusG = !plusG; apply(); } };
    stats();

    // interaction
    const ptrs = new Map(); let pinch0 = 0, dist0 = 0;
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button, sh: e.shiftKey }); touched = true;
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = cam.dist; } canvas.style.cursor = 'grabbing'; });
    canvas.addEventListener('pointermove', e => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch0) cam.dist = Math.min(700, Math.max(15, dist0 * pinch0 / d)); }
      else if (p.b === 2 || p.sh) { const f = cam.dist / 900; cam.tx += (-dx * Math.sin(cam.yaw) - dy * Math.cos(cam.yaw)) * f; cam.ty += (dx * Math.cos(cam.yaw) - dy * Math.sin(cam.yaw)) * f; }
      else { cam.yaw -= dx * 0.006; cam.pitch = Math.min(1.5, Math.max(0.06, cam.pitch + dy * 0.005)); }
      dirty = true;
    });
    const up = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = 0; canvas.style.cursor = ''; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => { e.preventDefault(); cam.dist = Math.min(700, Math.max(15, cam.dist * Math.exp(e.deltaY * 0.0012))); touched = true; dirty = true; }, { passive: false });
    const reset = () => { cam = { ...HOME }; touched = false; dirty = true; };
    canvas.addEventListener('dblclick', reset);
    stage.querySelector('.vp-reset').onclick = reset;

    let visible = false, last = performance.now();
    new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) { last = performance.now(); requestAnimationFrame(frame); } }).observe(vp);
    stage.addEventListener('stage:shown', () => { dirty = true; requestAnimationFrame(frame); });
    new ResizeObserver(() => { dirty = true; }).observe(vp);

    function frame(t) {
      if (!visible || !stage.isConnected) return;
      const dt = Math.min(64, t - last); last = t;
      if (!touched && !reduced) { cam.yaw += dt * 0.00006; dirty = true; }
      if (mixT < 1) { mixT = Math.min(1, (t - mixStart) / 450); dirty = true; }
      if (dirty) draw();
      requestAnimationFrame(frame);
    }
    function draw() {
      dirty = false;
      const dpr = Math.min(2, devicePixelRatio || 1), w = vp.clientWidth, h = vp.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
      const c = [cam.tx, cam.ty, cam.tz];
      const e = [c[0] + cam.dist * Math.cos(cam.pitch) * Math.cos(cam.yaw), c[1] + cam.dist * Math.cos(cam.pitch) * Math.sin(cam.yaw), c[2] + cam.dist * Math.sin(cam.pitch)];
      const mvp = M4.mul(M4.persp(0.8, w / h, 1, 3000), M4.look(e, c, [0, 0, 1]));
      const k = 420 * dpr;
      gl.useProgram(P);
      gl.uniformMatrix4fv(gl.getUniformLocation(P, 'mvp'), false, mvp);
      gl.uniform1f(gl.getUniformLocation(P, 'k'), k);
      gl.uniform1f(gl.getUniformLocation(P, 't'), mixT * mixT * (3 - 2 * mixT));
      const attr = (prg, name, b, size, type, norm) => { const l = gl.getAttribLocation(prg, name); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, type, norm, 0, 0); return l; };
      const la = attr(P, 'p', bPos, 3, gl.FLOAT, false), lb = attr(P, 'ca', bA, 3, gl.UNSIGNED_BYTE, true), lc = attr(P, 'cb', bB, 3, gl.UNSIGNED_BYTE, true);
      gl.drawArrays(gl.POINTS, 0, n);
      gl.disableVertexAttribArray(lb); gl.disableVertexAttribArray(lc);
      gl.useProgram(L);
      gl.uniformMatrix4fv(gl.getUniformLocation(L, 'mvp'), false, mvp);
      gl.uniform1f(gl.getUniformLocation(L, 'k'), k);
      gl.uniform3f(gl.getUniformLocation(L, 'c'), 1.0, 0.97, 0.9);
      attr(L, 'p', bFr, 3, gl.FLOAT, false);
      gl.drawArrays(gl.POINTS, 0, fr.length / 3);
      gl.disableVertexAttribArray(la);
    }
    dirty = true; requestAnimationFrame(frame);
    stage.__debug = { draw, setMode, gl, canvas };   // for automated checks (hidden browser panes do not run rAF)
  };

  /* ---------------- Task 1: registration replay + tracking playback ---------------- */
  const CLS = { 0: 'Open', 1: 'Along buildings', 2: 'Under canopy' };
  const H_COL = ['#ffe08a', '#ff9f43', '#3ee3c4', '#8cc8ff'];   // road, 0.4–2 m, 2–6 m, > 6 m (body-frame z)
  const hcls = z => z < -0.4 ? 0 : z < 2 ? 1 : z < 6 ? 2 : 3;

  builders.t1 = async (wrap, ctx) => {
    const stage = newStage(wrap, 'stage-replay');
    stage.innerHTML = `
      <div class="viewport square">
        <canvas aria-label="Top view of the aerial map with the robot's LiDAR submap"></canvas>
        <div class="vp-badge" aria-live="polite"></div>
        <button class="vp-reset" aria-label="Replay" title="Replay"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg></button>
      </div>
      <div class="side">
        <h4>Same scan, maps three years apart</h4>
        <p>The robot's LiDAR scan starts near its true position and is registered to the drone map, once in the fresh map and once in the old one.</p>
        <div class="qlist" role="listbox" aria-label="Queries"></div>
        <div class="ctl"><span>Map</span><div class="seg maps"></div></div>
        <div class="ctl"><span>Method</span><div class="seg methods"></div></div>
        <div class="readout"></div>
        <div class="legend3d small"><span><i style="background:${H_COL[0]}"></i>road</span><span><i style="background:${H_COL[1]}"></i>&lt; 2 m</span><span><i style="background:${H_COL[2]}"></i>2–6 m</span><span><i style="background:${H_COL[3]}"></i>&gt; 6 m</span><span><b class="star">★</b>reference</span><span><b class="ring">◯</b>prior</span></div>
      </div>`;
    const data = await getJSON('assets/data/showcase/t1_replay.json');
    // keep the demo simple: three places, the fresh map against the three-year-old one, GICP
    const PICK = ['Seq04_013', 'Seq00_012', 'Seq01_025'];
    data.queries = PICK.map(id => data.queries.find(x => x.id === id)).filter(Boolean);
    data.maps = ['M0', 'M1']; data.methods = ['gicp'];
    const canvas = stage.querySelector('canvas'), vp = stage.querySelector('.viewport'), c2 = canvas.getContext('2d');
    const badge = stage.querySelector('.vp-badge'), readout = stage.querySelector('.readout');
    const S = data.crop_m;
    let qi = 0, map = 'M0', method = data.methods[0], anim = null, img = null, imgPrev = null, fadeT = 1;
    const imgs = {};
    const q = () => data.queries[qi];
    const imgFor = (qq, m) => imgs[qq.id + m] || (imgs[qq.id + m] = loadImg(`assets/img/showcase/t1/${qq.id}_${m}.jpg`));
    const est = () => (q().est && q().est[method] && q().est[method][map]) || null;
    const covered = (qq, m) => (qq.fill[m] || 0) > 0.05;
    const refPose = () => q().ref[map];   // the reference each result was evaluated against (REF-indep for M0, REF-full otherwise)

    // controls
    const qlist = stage.querySelector('.qlist');
    const outcome = (qq, m) => { const e = qq.est && qq.est[method] && qq.est[method][m]; if (!covered(qq, m)) return 'na'; return !e ? 'pend' : e[5] ? 'ok' : 'bad'; };
    const renderList = () => {
      qlist.innerHTML = data.queries.map((qq, k) => `<button class="qcard${k === qi ? ' on' : ''}" data-k="${k}" role="option" aria-selected="${k === qi}">
        <b>${qq.label}</b><small>${qq.id.replace('_', ' · #')} · ${CLS[qq.cls]}</small>
        <span class="dots">${data.maps.map(m => `<i class="${outcome(qq, m)}" title="${m}">${m}</i>`).join('')}</span></button>`).join('');
      qlist.querySelectorAll('.qcard').forEach(b => b.onclick = () => { qi = +b.dataset.k; if (!covered(q(), map)) map = 'M0'; renderList(); renderSegs(); start(); });
    };
    const renderSegs = () => {
      stage.querySelector('.maps').innerHTML = data.maps.map(m => `<button data-m="${m}" class="${m === map ? 'on' : ''}" ${covered(q(), m) ? '' : 'disabled title="Not covered by this epoch"'}>${m}</button>`).join('');
      stage.querySelector('.methods').innerHTML = data.methods.map(m => `<button data-m="${m}" class="${m === method ? 'on' : ''}">${data.method_labels[m] || m}</button>`).join('');
      stage.querySelectorAll('.maps button').forEach(b => b.onclick = () => { if (b.disabled) return; map = b.dataset.m; renderSegs(); start(); });
      stage.querySelector('.methods').parentElement.hidden = data.methods.length < 2;
      stage.querySelectorAll('.methods button').forEach(b => b.onclick = () => { method = b.dataset.m; renderList(); renderSegs(); start(); });
    };

    const fmt = e => `${e[3] < 10 ? e[3].toFixed(1) : Math.round(e[3])} m, ${e[4].toFixed(1)}°`;
    const priorErr = () => { const p = q().prior[map], r = refPose(); return [Math.hypot(p[0] - r[0], p[1] - r[1]), Math.abs(angDiff(p[2], r[2])) * 180 / Math.PI]; };
    function start() {
      imgPrev = img; fadeT = 0;
      imgFor(q(), map).then(im => { img = im; dirty = true; });
      const e = est(), p = q().prior[map];
      anim = { t0: performance.now(), from: p, to: e ? e.slice(0, 3) : p, e };
      badge.className = 'vp-badge'; badge.textContent = '';
      const pe = priorErr();
      readout.innerHTML = `<div><span>Prior</span><b>${pe[0].toFixed(1)} m, ${pe[1].toFixed(1)}° off</b></div>` +
        (e ? `<div><span>${data.method_labels[method] || method}</span><b class="${e[5] ? 'ok' : 'bad'}">${fmt(e)} off · ${e[5] ? 'localized' : 'lost'}</b></div>`
           : `<div><span>${data.method_labels[method] || method}</span><b class="pend">result pending</b></div>`) +
        `<div class="note">${q().note || ''}</div>`;
      dirty = true; kick();
    }

    // drawing
    let dirty = true, visible = false, raf = 0;
    const kick = () => { if (!raf && visible) raf = requestAnimationFrame(frame); };
    whenVisible(vp, v => { visible = v; if (v) { dirty = true; kick(); } });
    stage.addEventListener('stage:shown', () => { dirty = true; kick(); });
    new ResizeObserver(() => { dirty = true; kick(); }).observe(vp);
    function frame(t) {
      raf = 0;
      if (!visible || !stage.isConnected) return;
      let more = false;
      if (fadeT < 1) { fadeT = Math.min(1, fadeT + 0.06); more = true; }
      const k = anim ? Math.min(1, Math.max(0, (t - anim.t0 - 450) / (reduced ? 1 : 1700))) : 1;
      if (anim && k < 1) more = true;
      if (anim && k >= 1 && !anim.landed) { anim.landed = true; land(); }
      draw(k);
      if (more || dirty) { dirty = false; raf = requestAnimationFrame(frame); }
    }
    function land() {
      const e = anim.e;
      if (!e) return;
      badge.className = 'vp-badge show ' + (e[5] ? 'ok' : 'bad');
      badge.textContent = e[5] ? `Localized · ${fmt(e)}` : `Lost · ${fmt(e)} off`;
    }
    function draw(k) {
      const dpr = Math.min(2, devicePixelRatio || 1), w = vp.clientWidth, h = vp.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      const W = canvas.width, Hh = canvas.height, side = Math.min(W, Hh), ox = (W - side) / 2, oy = (Hh - side) / 2, sc = side / S;
      const cx = q().centre[0], cy = q().centre[1];
      const X = x => ox + (x - (cx - S / 2)) * sc, Y = y => oy + ((cy + S / 2) - y) * sc;
      c2.fillStyle = '#1e1813'; c2.fillRect(0, 0, W, Hh);
      if (imgPrev && fadeT < 1) { c2.globalAlpha = 1; c2.drawImage(imgPrev, ox, oy, side, side); }
      if (img) { c2.globalAlpha = fadeT; c2.drawImage(img, ox, oy, side, side); c2.globalAlpha = 1; }
      c2.fillStyle = 'rgba(20,15,10,.18)'; c2.fillRect(ox, oy, side, side);   // calm the imagery so the points read
      fiducials(c2, ox, oy, side, dpr);
      // 10 m scale bar, clear of the corner mark
      c2.strokeStyle = '#fff'; c2.lineWidth = 2 * dpr; c2.beginPath();
      const bx = ox + 32 * dpr, by = oy + side - 28 * dpr;
      c2.moveTo(bx, by - 6 * dpr); c2.lineTo(bx, by); c2.lineTo(bx + 10 * sc, by); c2.lineTo(bx + 10 * sc, by - 6 * dpr); c2.stroke();
      c2.font = `${12 * dpr}px ui-monospace, Consolas, monospace`; c2.fillStyle = '#fff'; c2.fillText('10 m', bx, by - 10 * dpr);
      c2.save(); c2.beginPath(); c2.rect(ox, oy, side, side); c2.clip();
      if (!anim) { c2.restore(); return; }
      const e = ease(k), a = anim.from, b = anim.to;
      const pose = [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + angDiff(a[2], b[2]) * e];
      const r = refPose();
      // prior marker and travelled path
      c2.lineWidth = 1.6 * dpr; c2.setLineDash([5 * dpr, 4 * dpr]); c2.strokeStyle = 'rgba(255,247,236,.85)';
      c2.beginPath(); c2.moveTo(X(a[0]), Y(a[1])); c2.lineTo(X(pose[0]), Y(pose[1])); c2.stroke(); c2.setLineDash([]);
      c2.beginPath(); c2.arc(X(a[0]), Y(a[1]), 7 * dpr, 0, 7); c2.stroke();
      // points
      const cs = Math.cos(pose[2]), sn = Math.sin(pose[2]), ps = 2.1 * dpr;
      const pts = q().points;
      for (let hc = 0; hc < 4; hc++) {
        c2.fillStyle = H_COL[hc]; c2.globalAlpha = .92;
        c2.beginPath();
        for (const p of pts) { if (hcls(p[2]) !== hc) continue; const wx = pose[0] + cs * p[0] - sn * p[1], wy = pose[1] + sn * p[0] + cs * p[1]; c2.rect(X(wx) - ps / 2, Y(wy) - ps / 2, ps, ps); }
        c2.fill();
      }
      c2.globalAlpha = 1;
      // robot glyph at the current pose
      c2.save(); c2.translate(X(pose[0]), Y(pose[1])); c2.rotate(-pose[2]);
      c2.fillStyle = '#fff7ec'; c2.strokeStyle = '#2a2118'; c2.lineWidth = 1.5 * dpr;
      c2.beginPath(); c2.moveTo(11 * dpr, 0); c2.lineTo(-7 * dpr, 6 * dpr); c2.lineTo(-4 * dpr, 0); c2.lineTo(-7 * dpr, -6 * dpr); c2.closePath(); c2.fill(); c2.stroke(); c2.restore();
      // reference star
      star(X(r[0]), Y(r[1]), 8 * dpr);
      if (k >= 1 && anim.e) {
        const ok = anim.e[5];
        c2.strokeStyle = ok ? '#38d39f' : '#ff5c5c'; c2.lineWidth = 3 * dpr;
        c2.beginPath(); c2.arc(X(pose[0]), Y(pose[1]), 15 * dpr, 0, 7); c2.stroke();
        if (!ok) { c2.setLineDash([3 * dpr, 3 * dpr]); c2.beginPath(); c2.moveTo(X(pose[0]), Y(pose[1])); c2.lineTo(X(r[0]), Y(r[1])); c2.stroke(); c2.setLineDash([]); }
      }
      c2.restore();
    }
    function star(x, y, R) {
      c2.save(); c2.translate(x, y); c2.beginPath();
      for (let i = 0; i < 10; i++) { const rr = i % 2 ? R * .45 : R, an = -Math.PI / 2 + i * Math.PI / 5; c2.lineTo(rr * Math.cos(an), rr * Math.sin(an)); }
      c2.closePath(); c2.fillStyle = '#ffd43b'; c2.strokeStyle = '#2a2118'; c2.lineWidth = 1.6; c2.fill(); c2.stroke(); c2.restore();
    }
    stage.querySelector('.vp-reset').onclick = start;
    renderList(); renderSegs(); start();
    stage.__debug = { draw, data, set: (i, m, me) => { qi = i; map = m; if (me) method = me; renderList(); renderSegs(); start(); }, canvas };

  };

  /* ---------------- Task 2: where does the camera think it is? ---------------- */
  builders.t2 = async (wrap, ctx) => {
    const D = await getJSON('assets/data/showcase/t2_cameras.json');
    D.maps = ['M0', 'M1'];
    D.methods = D.methods.filter(([k]) => ['roma', 'roma+g', 'mast3r'].includes(k));
    if (!D.ready) {
      // Task 2 is being re-run (final reference, anonymized images, estimated poses saved); the viewer below is
      // switched on by "ready": true in t2_cameras.json once that data is in.
      const p = newStage(wrap, 'stage-pairs');
      p.innerHTML = `<div class="viewport pending"><div class="pend-box"><b>Camera viewer</b><span>The ground image next to the aerial top view, with the reference, the prior and the camera poses estimated by each method. It appears here with the revised Task 2 results.</span></div></div>
        <div class="side"><h4>Camera pose against the drone model</h4><p>Until then, the table below gives the share of images each method localizes within 1 m / 10° and 5 m / 10°.</p></div>`;
      return;
    }
    const stage = newStage(wrap, 'stage-cam');
    const EST = { roma: '#ff6b35', 'roma+g': '#20c997', mast3r: '#9775fa', 'mast3r+g': '#4dabf7' };   // estimated camera of each method
    const priorRow = rowOf(ctx.results, 't2', 'Prior only');
    const priorShare = priorRow ? Math.round(parseFloat(priorRow[1].split('/')[1])) : null;
    stage.innerHTML = `
      <div class="viewport camview">
        <div class="cam-img"><img alt="Ground camera image (faces and licence plates blurred)"><span class="tag">ground camera · blurred</span></div>
        <div class="cam-map"><canvas aria-label="Top view of the aerial map with the reference, prior and estimated camera poses"></canvas><span class="tag map-tag"></span></div>
      </div>
      <div class="side two-col">
        <div class="col">
          <h4>Camera pose against the drone model</h4>
          <p>Each ground image is matched with oblique aerial images around a 2 m prior. A method counts as localized within 5 m and 10°${priorShare != null ? `; the prior alone lies there for ${priorShare}% of the images` : ''}.</p>
          <div class="qlist small"></div>
          <div class="ctl"><span>Map</span><div class="seg maps"></div></div>
        </div>
        <div class="col">
          <div class="restab"></div>
          <div class="readout"><div class="note"></div></div>
          <div class="legend3d small"><span><i style="background:#ffd43b;border:1px solid #2a2118"></i>reference camera</span><span><i style="background:#fff7ec;border:1px dashed #2a2118"></i>prior</span><span>estimates in the colour of each method; ▲ at the edge: outside the view</span></div>
        </div>
      </div>`;
    const img = stage.querySelector('.cam-img img'), canvas = stage.querySelector('canvas'), c2 = canvas.getContext('2d'), mapBox = stage.querySelector('.cam-map');
    let qi = 0, map = 'M0', bg = null, visible = false;
    const q = () => D.queries[qi];
    const covered = (qq, m) => (qq.fill[m] || 0) > 0.05;
    const ok = e => e && e[0] != null && e[0] <= 5 && e[1] <= 10;
    const renderList = () => {
      const ql = stage.querySelector('.qlist');
      ql.innerHTML = D.queries.map((qq, k) => `<button class="qcard${k === qi ? ' on' : ''}" data-k="${k}"><b>${qq.label}</b><small>${qq.id.replace('_', ' · #')} · ${CLS[qq.cls]}</small></button>`).join('');
      ql.querySelectorAll('.qcard').forEach(b => b.onclick = () => { qi = +b.dataset.k; if (!covered(q(), map)) map = 'M0'; update(); });
    };
    const update = () => {
      renderList();
      stage.querySelector('.maps').innerHTML = D.maps.map(m => `<button data-m="${m}" class="${m === map ? 'on' : ''}" ${covered(q(), m) ? '' : 'disabled'}>${m}</button>`).join('');
      stage.querySelectorAll('.maps button').forEach(b => b.onclick = () => { if (!b.disabled) { map = b.dataset.m; update(); } });
      img.src = `assets/img/showcase/t2/${q().id}.jpg`;
      const E = q().err[map];
      const cell = e => !e || e[0] == null ? '<td class="pend">no pose</td>' : `<td class="${ok(e) ? 'ok' : 'bad'}">${e[0] < 10 ? e[0].toFixed(1) : Math.round(e[0])} m · ${e[1] < 10 ? e[1].toFixed(1) : Math.round(e[1])}°</td>`;
      stage.querySelector('.restab').innerHTML = `<table class="mini"><tbody><tr class="pri"><td>Prior alone</td><td class="${ok(E.prior) ? 'ok' : 'bad'}">${E.prior[0].toFixed(1)} m · ${E.prior[1].toFixed(1)}°</td></tr>` +
        D.methods.map(([k, lab]) => `<tr><td><i class="dot" style="background:${EST[k]}"></i>${lab}</td>${cell(E[k])}</tr>`).join('') + '</tbody></table>';
      stage.querySelector('.readout .note').textContent = q().note;
      stage.querySelector('.map-tag').textContent = `${map} · top view, 80 m`;
      loadImg(`assets/img/showcase/t1/${q().id}_${map}.jpg`).then(im => { bg = im; draw(); });
    };
    const draw = () => {
      if (!visible || !bg) return;
      const dpr = Math.min(2, devicePixelRatio || 1), w = mapBox.clientWidth, h = mapBox.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      const S = D.crop_m, side = Math.min(canvas.width, canvas.height), ox = (canvas.width - side) / 2, oy = (canvas.height - side) / 2, sc = side / S;
      const cx = q().centre[0], cy = q().centre[1];
      const X = x => ox + (x - (cx - S / 2)) * sc, Y = y => oy + ((cy + S / 2) - y) * sc;
      c2.fillStyle = '#e2dcd2'; c2.fillRect(0, 0, canvas.width, canvas.height);
      c2.drawImage(bg, ox, oy, side, side);
      c2.fillStyle = 'rgba(20,15,10,.15)'; c2.fillRect(ox, oy, side, side);
      fiducials(c2, ox, oy, side, dpr);
      const fov = 1.2;  // drawn horizontal field of view (rad), close to the camera's
      const cam = (p, fill, dash, len) => {
        c2.save(); c2.translate(X(p[0]), Y(p[1])); c2.rotate(-p[2]);
        c2.beginPath(); c2.moveTo(0, 0); c2.lineTo(len * Math.cos(fov / 2), len * Math.sin(fov / 2)); c2.lineTo(len * Math.cos(fov / 2), -len * Math.sin(fov / 2)); c2.closePath();
        c2.fillStyle = fill; c2.globalAlpha = .55; c2.fill(); c2.globalAlpha = 1; c2.setLineDash(dash); c2.lineWidth = 1.8 * dpr; c2.strokeStyle = '#2a2118'; c2.stroke(); c2.setLineDash([]);
        c2.beginPath(); c2.arc(0, 0, 4.5 * dpr, 0, 7); c2.fillStyle = fill; c2.fill(); c2.stroke(); c2.restore();
      };
      // an estimate outside the 80 m view: a marker at the edge, pointing towards it
      const edge = (p, fill) => {
        const dx = p[0] - cx, dy = p[1] - cy, m = Math.max(Math.abs(dx), Math.abs(dy)), hs = side / 2 - 14 * dpr;
        c2.save(); c2.translate(ox + side / 2 + dx / m * hs, oy + side / 2 - dy / m * hs); c2.rotate(Math.atan2(-dy, dx));
        c2.beginPath(); c2.moveTo(10 * dpr, 0); c2.lineTo(-6 * dpr, 7 * dpr); c2.lineTo(-6 * dpr, -7 * dpr); c2.closePath();
        c2.fillStyle = fill; c2.fill(); c2.lineWidth = 1.5 * dpr; c2.strokeStyle = '#2a2118'; c2.stroke(); c2.restore();
      };
      const ref = q().ref[map];
      cam(q().prior[map], '#fff7ec', [5 * dpr, 4 * dpr], 60 * dpr);
      cam(ref, '#ffd43b', [], 70 * dpr);
      const ests = (q().est && q().est[map]) || {};
      D.methods.forEach(([k]) => {
        const p = ests[k];
        if (!p) return;
        if (Math.abs(p[0] - cx) < S / 2 && Math.abs(p[1] - cy) < S / 2) cam(p, EST[k], [], 52 * dpr); else edge(p, EST[k]);
      });
    };
    whenVisible(stage, v => { visible = v; if (v) draw(); });
    new ResizeObserver(() => draw()).observe(mapBox);
    stage.addEventListener('stage:shown', () => draw());
    update();
  };

  /* ---------------- Task 3: aerial–ground pairs ---------------- */
  builders.t3 = async (wrap) => {
    const stage = newStage(wrap, 'stage-pairs');
    let D = null;
    try { D = await getJSON('assets/data/showcase/t3_matches.json'); } catch (_) { D = null; }
    if (!D || !D.ready) { stage.remove(); return; }   // the match viewer appears once its data is exported; until then only the table
  };

  async function trackingStage(wrap, src) {
    const stage = newStage(wrap, 'stage-track');
    const T = await getJSON(src);
    stage.innerHTML = `
      <div class="viewport">
        <svg class="trk" aria-label="Map-aided tracking without GNSS"></svg>
        <div class="vp-badge show neutral trk-km"></div>
      </div>
      <div class="side">
        <h4>Tracking without GNSS</h4>
        <p>${T.caption}</p>
        <div class="trk-play"><button class="play" aria-label="Play"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></button><input type="range" min="0" max="${T.reference.length - 1}" value="0" aria-label="Keyframe"></div>
        <div class="trk-legend"></div>
        <svg class="trk-chart" viewBox="0 0 320 120" aria-label="Height error along the run"></svg>
      </div>`;
    const svg = stage.querySelector('svg.trk'), chart = stage.querySelector('.trk-chart'), slider = stage.querySelector('input'), legend = stage.querySelector('.trk-legend');
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, at, p) => { const n = document.createElementNS(NS, tag); for (const k in at) n.setAttribute(k, at[k]); (p || svg).appendChild(n); return n; };
    const e = T.extent, W = e[1] - e[0], H = e[3] - e[2];
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const X = x => (x - e[0]).toFixed(1), Y = y => (e[3] - y).toFixed(1);
    const be = T.basemap_extent;
    mk('image', { href: T.basemap, x: be[0] - e[0], y: e[3] - be[3], width: be[1] - be[0], height: be[3] - be[2], preserveAspectRatio: 'none', opacity: .9 });
    const pathD = pts => pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]) + ' ' + Y(p[1])).join('');
    mk('path', { d: pathD(T.reference), class: 'trk-ref' });
    // draw order: odometry, then the older map, the fresh map last so that it stays visible where the two coincide
    const order = ['LIO', 'M2', 'M1', 'M0'];
    const drawn = [...T.tracks].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    const byKey = {};
    drawn.forEach(tr => { byKey[tr.key] = mk('path', { d: pathD(tr.xyz), class: 'trk-line', stroke: tr.colour }); });
    const tracks = T.tracks.map(tr => ({ ...tr, path: byKey[tr.key], dot: null }));
    tracks.forEach(tr => { tr.dot = mk('circle', { r: Math.max(W, H) / 140, fill: tr.colour, stroke: '#fff', 'stroke-width': Math.max(W, H) / 700 }); tr.len = tr.path.getTotalLength(); });
    const refDot = mk('circle', { r: Math.max(W, H) / 170, fill: '#2a2118', stroke: '#fff', 'stroke-width': Math.max(W, H) / 700 });
    // height-error chart
    const n = T.reference.length, cw = 320, ch = 120, pad = 22;
    const zmax = Math.max(4, ...T.tracks.flatMap(tr => tr.xyz.map((p, i) => Math.abs(p[2] - T.reference[i][2]))));
    const cX = i => pad + (cw - pad - 6) * i / (n - 1), cY = v => ch - 18 - (ch - 30) * Math.min(1, Math.abs(v) / zmax);
    mk('line', { x1: pad, y1: ch - 18, x2: cw - 6, y2: ch - 18, class: 'axis' }, chart);
    const tk = mk('text', { x: 2, y: 12, class: 'lab' }, chart); tk.textContent = `|Δh| up to ${zmax.toFixed(0)} m`;
    T.tracks.forEach(tr => mk('path', { d: tr.xyz.map((p, i) => (i ? 'L' : 'M') + cX(i).toFixed(1) + ' ' + cY(p[2] - T.reference[i][2]).toFixed(1)).join(''), stroke: tr.colour, class: 'cl' }, chart));
    const cursor = mk('line', { x1: pad, y1: 8, x2: pad, y2: ch - 18, class: 'cur' }, chart);
    legend.innerHTML = T.tracks.map(tr => `<div><i style="background:${tr.colour}"></i><span>${tr.label}</span><b data-k="${tr.key}">—</b></div>`).join('');
    let i = 0, playing = false, last = 0, visible = false;
    const show = k => {
      i = Math.max(0, Math.min(n - 1, Math.round(k))); slider.value = i;
      const r = T.reference[i];
      refDot.setAttribute('cx', X(r[0])); refDot.setAttribute('cy', Y(r[1]));
      tracks.forEach(tr => {
        const p = tr.xyz[i]; tr.dot.setAttribute('cx', X(p[0])); tr.dot.setAttribute('cy', Y(p[1]));
        const frac = i / (n - 1); tr.path.style.strokeDasharray = tr.len; tr.path.style.strokeDashoffset = tr.len * (1 - frac);
        const eh = Math.hypot(p[0] - r[0], p[1] - r[1]), ev = p[2] - r[2];
        legend.querySelector(`b[data-k="${tr.key}"]`).textContent = `${eh < 10 ? eh.toFixed(1) : Math.round(eh)} m · Δh ${ev >= 0 ? '+' : ''}${ev.toFixed(1)} m`;
      });
      cursor.setAttribute('x1', cX(i)); cursor.setAttribute('x2', cX(i));
      stage.querySelector('.trk-km').textContent = `${(T.dist_m[i] / 1000).toFixed(2)} km of ${(T.dist_m[n - 1] / 1000).toFixed(2)} km`;
    };
    const setPlay = p => { playing = p; stage.querySelector('.play').innerHTML = p ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>' : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'; if (p) { if (i >= n - 1) show(0); last = performance.now(); requestAnimationFrame(tick); } };
    const tick = t => { if (!playing || !visible) return; const k = i + (t - last) * n / 18000; last = t; show(k); if (i >= n - 1) { setPlay(false); return; } requestAnimationFrame(tick); };
    stage.querySelector('.play').onclick = () => setPlay(!playing);
    slider.oninput = () => { setPlay(false); show(+slider.value); };
    whenVisible(stage, v => { visible = v; if (v && !stage.__started) { stage.__started = true; if (!reduced) setPlay(true); } if (v && playing) { last = performance.now(); requestAnimationFrame(tick); } });
    show(0);
  }

  return { mount, builders };
})();
