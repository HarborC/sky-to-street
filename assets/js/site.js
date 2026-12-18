/* Sky-to-Street project page (simplified layout). Plain JS, no build step. Data: assets/data/*.json */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const SVGNS = 'http://www.w3.org/2000/svg';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // no-cache = revalidate with the server, so that updated data files (results.json, …) are never served stale
  const getJSON = u => fetch(u, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  const SEQ_COLORS = { Seq00: '#e8590c', Seq01: '#f59f00', Seq02: '#c99a3a', Seq03: '#2f9e44', Seq04: '#0c8599', Seq05: '#1c7ed6', Seq06: '#7048e8', Seq07: '#d6336c' };
  const EPOCHS = [
    { key: '2021-04', label: 'Apr 2021', short: 'Apr 21', season: 'spring' },
    { key: '2021-06_M2', label: 'Jun 2021 · M2', short: 'Jun 21', season: 'summer, full leaf' },
    { key: '2021-08', label: 'Aug 2021', short: 'Aug 21', season: 'summer' },
    { key: '2021-11_M1', label: 'Nov 2021 · M1', short: 'Nov 21', season: 'late autumn' },
    { key: '2024-12_M0', label: 'Dec 2024 · M0', short: 'Dec 24', season: 'early winter' }
  ];

  /* ---------- toast ---------- */
  let toastTimer;
  const toast = msg => { $('#toastText').textContent = msg; $('#toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 1800); };

  /* ---------- nav ---------- */
  const nav = $('#nav'), totop = $('#totop');
  const onScroll = () => { nav.classList.toggle('scrolled', scrollY > 8); totop.classList.toggle('on', scrollY > innerHeight * 1.2); };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  totop.onclick = () => scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  $('#navtoggle').onclick = () => { const o = nav.classList.toggle('open'); $('#navtoggle').setAttribute('aria-expanded', o); };
  $$('.nav a.link').forEach(a => a.addEventListener('click', () => { nav.classList.remove('open'); $('#navtoggle').setAttribute('aria-expanded', false); }));
  const spy = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) $$('.nav a.link').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id));
  }), { rootMargin: '-45% 0px -50% 0px' });
  $$('main section[id]').forEach(s => spy.observe(s));

  /* ---------- hero: time machine ---------- */
  (() => {
    const NOTES = {
      A: 'Place A: plane trees close over the road. In 2021 their crowns hide it; in December 2024 they are brown and thinning.',
      B: 'Place B: a low building was demolished in autumn 2021; by December 2024 its site had become a construction yard.'
    };
    const DWELL = 3400;
    const frame = $('#frame'), ticks = $('#ticks'), machine = $('#machine');
    const tks = EPOCHS.map((e, j) => {
      const b = document.createElement('button'); b.setAttribute('aria-label', e.label); b.innerHTML = `<span></span><em>${e.short}</em>`;
      b.onclick = () => { show(j); restart(); }; ticks.appendChild(b); return b;
    });
    ticks.style.setProperty('--dwell', DWELL + 'ms');
    let place = 'A', i = 0, playing = true, timer = null, visible = true, imgs = [];
    const load = () => {
      imgs.forEach(im => im.remove());
      imgs = EPOCHS.map(e => { const im = new Image(); im.decoding = 'async'; im.alt = ''; im.src = `assets/img/epochs/${place}_${e.key}.jpg`; frame.insertBefore(im, frame.firstChild); return im; });
      $('#placeNote').textContent = NOTES[place];
    };
    const show = j => {
      i = j;
      imgs.forEach((im, k) => im.classList.toggle('on', k === j));
      tks.forEach((t, k) => { t.classList.remove('on'); t.classList.toggle('done', k < j); if (k === j) { void t.offsetWidth; t.classList.add('on'); } });
      $('#stampDate').textContent = EPOCHS[j].label;
      $('#stampSub').textContent = `Place ${place} · ${EPOCHS[j].season}`;
    };
    const restart = () => { clearInterval(timer); if (playing && visible) timer = setInterval(() => show((i + 1) % EPOCHS.length), DWELL); };
    const setPlay = p => {
      playing = p; machine.classList.toggle('paused', !p);
      $('#play').setAttribute('aria-label', p ? 'Pause' : 'Play');
      $('#play').innerHTML = p ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
                               : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
      if (p) show(i); restart();
    };
    $('#play').onclick = () => setPlay(!playing);
    $$('#places button').forEach(b => b.onclick = () => { $$('#places button').forEach(x => x.classList.toggle('on', x === b)); place = b.dataset.p; load(); show(i); restart(); });
    machine.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') { show((i + 1) % EPOCHS.length); restart(); }
      if (e.key === 'ArrowLeft') { show((i + EPOCHS.length - 1) % EPOCHS.length); restart(); }
    });
    new IntersectionObserver(es => { visible = es[0].isIntersecting; restart(); }).observe(frame);
    document.addEventListener('visibilitychange', () => { visible = !document.hidden; restart(); });
    load(); show(0); setPlay(playing);
  })();

  /* ---------- copy buttons ---------- */
  document.addEventListener('click', async e => {
    const b = e.target.closest('.copy'); if (!b) return;
    const box = document.getElementById(b.dataset.copy);
    const text = Array.from(box.childNodes).filter(n => n !== b).map(n => n.textContent).join('').trim();
    try { await navigator.clipboard.writeText(text); }
    catch (_) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    toast(b.dataset.copy === 'bibtex' ? 'BibTeX copied' : 'Copied to clipboard');
  });

  /* ---------- tables ---------- */
  function renderTable(tbl, spec) {
    const head = `<thead><tr><th>${spec.first || 'Method'}</th>${spec.columns.map((c, k) => `<th>${esc(c)}${spec.colnotes && spec.colnotes[k] ? `<small>${esc(spec.colnotes[k])}</small>` : ''}</th>`).join('')}</tr></thead>`;
    const body = spec.groups.map(g => {
      const gl = g.label ? `<tr class="group"><td colspan="${spec.columns.length + 1}">${esc(g.label)}</td></tr>` : '';
      return gl + g.rows.map(r => {
        const name = r[0], best = spec.best && name === spec.best;
        const cells = r.slice(1).map(c => typeof c === 'object' ? `<td class="span" colspan="${c.span}">${esc(c.v)}</td>` : `<td>${esc(c)}</td>`).join('');
        return `<tr${best ? ' class="best"' : ''}><td>${esc(name)}</td>${cells}</tr>`;
      }).join('');
    }).join('');
    tbl.innerHTML = head + '<tbody>' + body + '</tbody>';
  }

  /* ---------- data-driven parts ---------- */
  Promise.all([getJSON('assets/data/meta.json'), getJSON('assets/data/results.json')]).then(([meta, res]) => {
    renderTable($('#seqTable'), {
      first: 'Run', columns: ['Date', 'Duration', 'Length', 'RTK-fixed', 'Sensors'],
      groups: [
        { label: 'November – December 2024', rows: meta.sequences.slice(0, 6).map(s => [s.id, s.date, s.duration_min.toFixed(1) + ' min', s.length_m.toLocaleString('en-US') + ' m', s.rtk == null ? '—' : s.rtk + '%', s.sensors]) },
        { label: 'March 2024 · LiDAR only', rows: meta.sequences.slice(6).map(s => [s.id, s.date, s.duration_min.toFixed(1) + ' min', s.length_m.toLocaleString('en-US') + ' m', '—', s.sensors]) }
      ]
    });
    const et = $('#epochTable');
    et.innerHTML = '<thead><tr><th>Survey</th><th>Season</th><th>Route coverage</th></tr></thead><tbody>' +
      meta.epochs.map(e => `<tr><td>${e.label}${e.map ? `<span class="mapbadge">${e.map}</span>` : ''}</td><td>${e.season}</td>` +
        `<td><span class="cov"><i><b style="width:${e.coverage}%"></b></i>${e.coverage}%</span></td></tr>`).join('') + '</tbody>';
    $('#parts').innerHTML = meta.release.parts.map(p => `<div class="part"><header><h3>${p.name}</h3><span class="size">${p.size}</span></header><p>${p.desc}</p>` +
      `<div class="dl"><a class="btn" href="https://gpcv.whu.edu.cn/data/Sky-to-Street.html" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0l-5-5m5 5l5-5M5 21h14"/></svg>Request access</a></div></div>`).join('');
    // benchmark: one demo and one table per task
    const panel = $('#taskpanel');
    const showTask = id => {
      const t = res.tasks.find(x => x.id === id);
      $$('#tasks .task').forEach(b => { const on = b.dataset.t === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
      // a result worth its own line, drawn as a short ranked list with the one that matters in the accent
      const f = t.finding;
      const finding = !f ? '' : `<div class="finding"><h4>${esc(f.title)}</h4><p>${esc(f.text)}</p><div class="fbars">` +
        f.bars.map(([lab, v], k) => `<div class="fbar${k === f.lead ? ' lead' : ''}"><span>${esc(lab)}</span><i><b style="width:${v}%"></b></i><em>${v.toFixed(1)}%</em></div>`).join('') + '</div></div>';
      panel.innerHTML = `<div class="fade-swap"><div class="stage-host"></div>${finding}` +
        `<details class="more results" open><summary>Results of the baselines${(t.provisional != null ? t.provisional : res.provisional) ? ' <span class="prov" title="' + esc(t.prov_note || res.note) + '">provisional</span>' : ''}</summary>` +
        `<p class="metric">${esc(t.metric)}</p><div class="tbl"><table></table></div></details></div>`;
      renderTable($('table', panel), { columns: t.columns, colnotes: t.colnotes, groups: t.groups, best: t.best });
      if (window.S2SShowcase) window.S2SShowcase.mount(id, $('.stage-host', panel), { results: res, meta });
    };
    $$('#tasks .task').forEach(b => b.onclick = () => showTask(b.dataset.t));
    showTask('t1');
    buildMap(meta);
    if (location.hash.length > 1) { const tg = document.getElementById(location.hash.slice(1)); if (tg) requestAnimationFrame(() => tg.scrollIntoView({ block: 'start' })); }
  }).catch(err => console.error('page data', err));

  /* ---------- site map: routes by run, one change layer ---------- */
  function buildMap(meta) {
    const svg = $('#sitemap'), view = $('#mapview'), tip = $('#maptip');
    getJSON('assets/data/routes.json').then(data => {
      const e = data.extent, W = e.x1 - e.x0, H = e.y1 - e.y0;
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const X = x => (x - e.x0).toFixed(1), Y = y => (e.y1 - y).toFixed(1);
      const mk = (tag, attrs, parent) => { const n = document.createElementNS(SVGNS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); (parent || svg).appendChild(n); return n; };
      const big = innerWidth * devicePixelRatio > 1300;
      mk('image', { href: `assets/img/map/basemap_M0_light_${big ? 2400 : 1200}.jpg`, width: W, height: H, preserveAspectRatio: 'none' });
      const ov = mk('image', { href: 'assets/img/map/change_M1_M0.png', width: W, height: H, preserveAspectRatio: 'none', class: 'overlay' });
      // fiducial marks in the corners, as on an aerial photograph
      const gFid = mk('g', { 'aria-hidden': 'true' }), arm = W / 90, inset = W / 60;
      [[inset, inset], [W - inset, inset], [inset, H - inset], [W - inset, H - inset]].forEach(([x, y]) => {
        const d = `M${x - arm} ${y}H${x + arm}M${x} ${y - arm}V${y + arm}`;
        mk('path', { d, fill: 'none', stroke: 'rgba(0,0,0,.5)', 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke' }, gFid);
        mk('path', { d, fill: 'none', stroke: '#fff', 'stroke-width': 1.2, 'vector-effect': 'non-scaling-stroke' }, gFid);
      });
      const gCase = mk('g', { class: 'casings' }), gRun = mk('g', { class: 'routes' });
      const paths = {};
      for (const [seq, pts] of Object.entries(data.routes)) {
        const d = pts.map((p, k) => (k ? 'L' : 'M') + X(p[0]) + ' ' + Y(p[1])).join('');
        mk('path', { d, class: 'casing' }, gCase);
        paths[seq] = mk('path', { d, class: 'route', stroke: SEQ_COLORS[seq], 'data-seq': seq }, gRun);
      }
      const info = Object.fromEntries(meta.sequences.map(s => [s.id, s]));
      const highlight = seq => {
        gRun.classList.toggle('dim', !!seq);
        Object.values(paths).forEach(p => p.classList.toggle('hl', p.dataset.seq === seq));
        $$('#legend .lg').forEach(l => l.classList.toggle('on', l.dataset.seq === seq));
      };
      const legend = $('#legend');
      const setLegend = () => {
        legend.innerHTML = Object.keys(paths).map(s => `<button class="lg" data-seq="${s}"><i style="background:${SEQ_COLORS[s]}"></i>${s}</button>`).join('') +
          (ov.classList.contains('on') ? `<span><i class="sq" style="background:#e84040"></i>Lost by 2024</span><span><i class="sq" style="background:#4078f0"></i>New in 2024</span>` : '');
        $$('.lg', legend).forEach(l => { l.onmouseenter = () => highlight(l.dataset.seq); l.onmouseleave = () => highlight(null); l.onfocus = () => highlight(l.dataset.seq); l.onblur = () => highlight(null); });
      };
      setLegend();
      const tg = $('#togChange');
      tg.onclick = () => { const on = !tg.classList.contains('on'); tg.classList.toggle('on', on); tg.setAttribute('aria-pressed', on); ov.classList.toggle('on', on); setLegend(); };
      Object.entries(paths).forEach(([seq, p]) => {
        const hit = mk('path', { d: p.getAttribute('d'), stroke: 'transparent', 'stroke-width': 14, fill: 'none' }, svg);
        hit.style.pointerEvents = 'stroke'; hit.style.cursor = 'pointer';
        hit.addEventListener('mousemove', ev => {
          highlight(seq);
          const s = info[seq], r = view.getBoundingClientRect();
          tip.innerHTML = `<b>${seq}</b> · ${s.date}<br>${s.length_m.toLocaleString('en-US')} m · ${s.duration_min.toFixed(1)} min${s.rtk == null ? ' · ' + s.note : ''}`;
          tip.style.left = Math.max(100, Math.min(r.width - 100, ev.clientX - r.left)) + 'px'; tip.style.top = (ev.clientY - r.top) + 'px'; tip.style.opacity = 1;
        });
        hit.addEventListener('mouseleave', () => { highlight(null); tip.style.opacity = 0; });
      });
      Object.values(paths).forEach(p => { const L = p.getTotalLength(); p.style.strokeDasharray = L; p.style.strokeDashoffset = L; });
      new IntersectionObserver((es, o) => es.forEach(x => {
        if (!x.isIntersecting) return; o.disconnect();
        Object.values(paths).forEach((p, k) => {
          p.getBoundingClientRect();
          p.style.transition = `stroke-dashoffset 2.4s cubic-bezier(.6,.05,.25,1) ${k * 160}ms`; p.style.strokeDashoffset = 0;
          setTimeout(() => { p.style.strokeDasharray = ''; p.style.transition = ''; }, 2600 + k * 160);
        });
      }), { threshold: .25 }).observe(view);
    }).catch(err => console.error('map', err));
  }
})();
