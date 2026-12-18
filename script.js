(() => {
  'use strict';

  const C = {
    USD: { n: 'Доллар США', s: '$', b: '#dbeafe', c: '#1d4ed8' },
    RUB: { n: 'Российский рубль', s: '₽', b: '#e0f2fe', c: '#0369a1' },
    EUR: { n: 'Евро', s: '€', b: '#ede9fe', c: '#6d28d9' },
    KZT: { n: 'Тенге', s: '₸', b: '#dcfce7', c: '#15803d' },
    CNY: { n: 'Юань', s: '¥', b: '#fee2e2', c: '#b91c1c' },
    GBP: { n: 'Фунт стерлингов', s: '£', b: '#fce7f3', c: '#be185d' },
    TRY: { n: 'Турецкая лира', s: '₺', b: '#ffedd5', c: '#c2410c' },
    JPY: { n: 'Японская йена', s: '¥', b: '#fef3c7', c: '#b45309' },
    UAH: { n: 'Украинская гривна', s: '₴', b: '#e0f2fe', c: '#0369a1' },
    BYN: { n: 'Белорусский рубль', s: 'Br', b: '#f1f5f9', c: '#334155' }
  };

  const CODES = Object.keys(C);

  const LS = {
    get(key, def) {
      try {
        const v = localStorage.getItem(key);
        return v ? JSON.parse(v) : def;
      } catch {
        return def;
      }
    },
    set(key, val) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
      } catch {}
    }
  };

  const S = {
    amount: 1000,
    from: 'USD',
    to: 'RUB',
    fav: LS.get('valutnik_favorites', ['USD', 'RUB']),
    hist: LS.get('valutnik_history', []),
    latest: null,
    cache: {},
    updatedAt: null,
    status: 'idle',
    dd: null,
    ddTab: 'all',
    ddSearch: '',
    chart: {
      base: 'USD',
      target: 'RUB',
      days: 7,
      status: 'idle',
      points: [],
      reqId: 0
    },
    pending: null,
    saveTimer: null,
    lastSig: ''
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const D = {
    amt: $('#amount-input'),
    tag: $('#amount-currency-code'),
    ft: $('#from-trigger'),
    tt: $('#to-trigger'),
    fp: $('#from-popover'),
    tp: $('#to-popover'),
    res: $('#result-value'),
    rate: $('#result-rate'),
    upd: $('#updated-at'),
    ref: $('#refresh-btn'),
    retry: $('#retry-btn'),
    swap: $('#swap-btn'),
    cc: $('#converter-content'),
    sk: $('#converter-skeleton'),
    er: $('#converter-error'),
    cmpSub: $('#comparison-subtitle'),
    cmpList: $('#comparison-list'),
    pair: $('#chart-pair-select'),
    stage: $('#chart-stage'),
    unit: $('#chart-unit-text'),
    sMin: $('#stat-min'),
    sMax: $('#stat-max'),
    sChg: $('#stat-change'),
    hist: $('#history-content'),
    clr: $('#clear-history-btn'),
    mb: $('#modal-backdrop'),
    mTitle: $('#modal-title'),
    mText: $('#modal-text'),
    mCancel: $('#modal-cancel'),
    mConfirm: $('#modal-confirm'),
    toast: $('#toast'),
    themeBtn: $('#theme-btn')
  };

  function parseAmt(v) {
    const n = parseFloat(
      String(v).replace(/\s/g, '').replace(',', '.').replace(/[^\d.]/g, '')
    );
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function fNum(v, a = 2, b = 2) {
    return new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: a,
      maximumFractionDigits: b
    }).format(v);
  }

  function fMoney(v, code) {
    const small = v > 0 && v < 0.01;
    return `${fNum(v, small ? 4 : 2, small ? 4 : 2)} ${C[code]?.s || code}`;
  }

  function fRate(r) {
    if (!Number.isFinite(r)) return '—';
    if (r < 0.01) return fNum(r, 4, 6);
    if (r < 1) return fNum(r, 4, 4);
    return fNum(r, 2, 2);
  }

  function fDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d)
      .toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
      .replace('.', '');
  }

  function fTs(ts) {
    const d = new Date(ts);
    return `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '')}, ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  }

  function fUpd(d) {
    return d
      ? `Курс обновлён: ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
      : 'Курс обновлён: —';
  }

  function isoUTC(d) {
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }

  function subDays(d, n) {
    const x = new Date(d);
    x.setUTCDate(x.getUTCDate() - n);
    return x;
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  }

  function toast(msg) {
    D.toast.textContent = msg;
    D.toast.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => D.toast.hidden = true, 2200);
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    LS.set('valutnik_theme', theme);
  }

  function initTheme() {
    const saved = LS.get('valutnik_theme', 'light');
    document.documentElement.dataset.theme = saved === 'dark' ? 'dark' : 'light';
  }

  async function fetchJson(urls) {
    let err;
    for (const u of urls) {
      try {
        const r = await fetch(u, { cache: 'no-store' });
        if (!r.ok) throw 0;
        return await r.json();
      } catch (e) {
        err = e;
      }
    }
    throw err || new Error('Network');
  }

  async function getLatest(base) {
    const b = base.toLowerCase();
    const data = await fetchJson([
      `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${b}.json`,
      `https://latest.currency-api.pages.dev/v1/currencies/${b}.json`
    ]);
    return {
      date: data.date || isoUTC(new Date()),
      rates: data[b] || {}
    };
  }

  async function getDay(base, iso) {
    const b = base.toLowerCase();
    const k = `valutnik_day_${b}_${iso}`;
    const cached = LS.get(k, null);
    if (cached && cached[b]) return cached[b];

    const data = await fetchJson([
      `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${iso}/v1/currencies/${b}.json`,
      `https://${iso}.currency-api.pages.dev/v1/currencies/${b}.json`
    ]);

    if (data && data[b]) {
      LS.set(k, data);
      return data[b];
    }

    throw new Error('Bad history');
  }

  function setConvStatus(st) {
    S.status = st;
    D.cc.hidden = st !== 'ready' && st !== 'idle';
    D.sk.hidden = st !== 'loading';
    D.er.hidden = st !== 'error';
  }

  async function loadRates(force = false) {
    setConvStatus('loading');

    try {
      const base = S.from;

      if (!force && S.cache[base]) {
        S.latest = { base, rates: S.cache[base] };
      } else {
        const r = await getLatest(base);
        S.cache[base] = r.rates;
        S.latest = { base, rates: r.rates, date: r.date };
      }

      S.updatedAt = new Date();
      setConvStatus('ready');
      renderConv();
      renderCmp();
      scheduleSave();
    } catch {
      setConvStatus('error');
    }
  }

  function currentRate() {
    if (!S.latest || S.latest.base !== S.from) return null;
    const r = S.latest.rates[S.to.toLowerCase()];
    return Number.isFinite(r) ? r : null;
  }

  function updateTrigger(which, code) {
    const tr = which === 'from' ? D.ft : D.tt;
    const badge = $('[data-badge]', tr);
    const label = $('[data-code]', tr);
    const star = $('[data-star]', tr);
    const m = C[code] || { b: '#e2e8f0', c: '#334155' };

    badge.textContent = code;
    badge.style.background = m.b;
    badge.style.color = m.c;
    label.textContent = code;
    star.classList.toggle('is-favorite', S.fav.includes(code));
  }

  function renderConv() {
    const r = currentRate();
    D.tag.textContent = S.from;
    updateTrigger('from', S.from);
    updateTrigger('to', S.to);

    if (!r) {
      D.res.textContent = '—';
      D.rate.textContent = `Нет курса ${S.from} → ${S.to}`;
      return;
    }

    D.res.textContent = fMoney(S.amount * r, S.to);
    D.rate.textContent = `1 ${S.from} = ${fRate(r)} ${S.to}`;
    D.upd.textContent = fUpd(S.updatedAt);
  }

  function openDD(which) {
    if (S.dd === which) {
      closeDD();
      return;
    }

    closeDD();
    S.dd = which;
    S.ddTab = 'all';
    S.ddSearch = '';
    renderDD(which);

    const tr = which === 'from' ? D.ft : D.tt;
    const pop = which === 'from' ? D.fp : D.tp;

    tr.setAttribute('aria-expanded', 'true');
    pop.hidden = false;
    tr.closest('.currency-select').classList.add('is-open');
  }

  function closeDD() {
    S.dd = null;

    [D.fp, D.tp].forEach(p => {
      p.hidden = true;
      p.closest('.currency-select')?.classList.remove('is-open');
    });

    [D.ft, D.tt].forEach(t => t.setAttribute('aria-expanded', 'false'));
  }

  function renderDD(which) {
    const pop = which === 'from' ? D.fp : D.tp;
    const sel = which === 'from' ? S.from : S.to;
    const q = S.ddSearch.trim().toLowerCase();

    const list = CODES.filter(code => {
      const m = C[code];
      const hitSearch =
        !q ||
        code.toLowerCase().includes(q) ||
        m.n.toLowerCase().includes(q);
      const hitTab = S.ddTab === 'all' || S.fav.includes(code);
      return hitSearch && hitTab;
    });

    const items = list.map(code => {
      const m = C[code];
      return `
        <div class="dropdown-item ${code === sel ? 'is-active' : ''}" data-pick="${code}" role="button" tabindex="0">
          <span class="currency-badge" style="background:${m.b};color:${m.c}">${code}</span>
          <span class="dropdown-item-info">
            <span class="dropdown-item-code">${code}</span>
            <span class="dropdown-item-name">${m.n}</span>
          </span>
          <span class="star-btn ${S.fav.includes(code) ? 'is-favorite' : ''}" data-fav="${code}" role="button" tabindex="0">
            <svg class="icon"><use href="#i-star"/></svg>
          </span>
        </div>
      `;
    }).join('');

    const emptyFav = `
      <div class="dropdown-empty">
        <div class="dropdown-empty-icon">
          <svg class="icon"><use href="#i-star"/></svg>
        </div>
        <strong>Нет избранных валют</strong>
        <div style="margin-top:6px;font-size:12px">
          Нажмите на звезду рядом с валютой, чтобы добавить её сюда.
        </div>
      </div>
    `;

    pop.innerHTML = `
      <div class="dropdown-tabs">
        <button type="button" class="dropdown-tab ${S.ddTab === 'all' ? 'is-active' : ''}" data-tab="all">Все валюты</button>
        <button type="button" class="dropdown-tab ${S.ddTab === 'favorites' ? 'is-active' : ''}" data-tab="favorites">Избранное</button>
      </div>
      <input type="text" class="dropdown-search" placeholder="Поиск валюты..." value="${esc(S.ddSearch)}">
      <div class="dropdown-list">
        ${list.length ? items : S.ddTab === 'favorites' && !S.fav.length ? emptyFav : '<div class="dropdown-empty">Ничего не найдено</div>'}
      </div>
    `;

    const inp = $('.dropdown-search', pop);

    if (inp) {
      inp.addEventListener('input', e => {
        S.ddSearch = e.target.value;
        renderDD(which);
        const ni = $('.dropdown-search', pop);

        if (ni) {
          ni.focus();
          ni.setSelectionRange(ni.value.length, ni.value.length);
        }
      });
    }
  }

  function toggleFav(code) {
    const i = S.fav.indexOf(code);

    if (i >= 0) {
      S.fav.splice(i, 1);
      toast(`${code} удалён из избранного`);
    } else {
      S.fav.push(code);
      toast(`${code} добавлен в избранное`);
    }

    LS.set('valutnik_favorites', S.fav);
    updateTrigger('from', S.from);
    updateTrigger('to', S.to);

    if (S.dd) renderDD(S.dd);
  }

  function pickCur(which, code) {
    if (which === 'from') S.from = code;
    else S.to = code;

    closeDD();

    if (!S.cache[S.from]) {
      loadRates();
    } else {
      S.latest = { base: S.from, rates: S.cache[S.from] };
      renderConv();
      renderCmp();
      scheduleSave();
    }
  }

  function renderCmp() {
    const r = currentRate();
    D.cmpSub.textContent = `Эквивалент ${fNum(S.amount, 0, 2)} ${S.from}`;

    const targets = ['EUR', 'KZT', 'CNY', 'USD', 'GBP', 'TRY']
      .filter(c => c !== S.from && c !== S.to)
      .slice(0, 3);

    if (!r || !S.latest) {
      D.cmpList.innerHTML = '';
      return;
    }

    D.cmpList.innerHTML = targets.map(code => {
      const m = C[code];
      const cr = S.latest.rates[code.toLowerCase()];
      const val = Number.isFinite(cr) ? S.amount * cr : 0;

      return `
        <div class="comparison-item">
          <div class="comparison-left">
            <span class="currency-badge" style="background:${m.b};color:${m.c}">${code}</span>
            <div class="comparison-meta">
              <span class="comparison-code">${code}</span>
              <span class="comparison-name">${m.n}</span>
            </div>
          </div>
          <div class="comparison-value">${fMoney(val, code)}</div>
        </div>
      `;
    }).join('');
  }

  function scheduleSave() {
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(saveHist, 800);
  }

  function saveHist() {
    const r = currentRate();
    if (!r || S.amount <= 0) return;

    const sig = `${S.from}_${S.to}_${S.amount.toFixed(4)}_${r.toFixed(6)}`;
    if (sig === S.lastSig) return;
    S.lastSig = sig;

    S.hist.unshift({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      amount: S.amount,
      from: S.from,
      to: S.to,
      rate: r,
      ts: Date.now()
    });

    if (S.hist.length > 50) S.hist.length = 50;
    LS.set('valutnik_history', S.hist);
    renderHist();
  }

  function renderHist() {
    if (!S.hist.length) {
      D.hist.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">
            <svg class="icon"><use href="#i-history"/></svg>
          </div>
          <h3>Операций пока нет</h3>
          <p>Здесь появятся ваши конвертации.</p>
        </div>
      `;
      D.clr.hidden = true;
      return;
    }

    D.clr.hidden = false;

    const rows = S.hist.map(it => `
      <div class="history-row">
        <div class="history-amount">${fNum(it.amount, 0, 2)} ${it.from}</div>
        <div class="history-pair">${it.from} / ${it.to}</div>
        <div class="history-rate">Курс ${fRate(it.rate)}</div>
        <div class="history-date">${fTs(it.ts)}</div>
        <button type="button" class="history-delete" data-del="${it.id}">✕</button>
      </div>
    `).join('');

    D.hist.innerHTML = `
      <div class="history-table-head">
        <span>Сумма</span>
        <span>Пара</span>
        <span>Курс</span>
        <span>Дата</span>
        <span></span>
      </div>
      <div class="history-list">${rows}</div>
    `;
  }

  function openModal(p) {
    S.pending = p;

    if (p.type === 'all') {
      D.mTitle.textContent = 'Очистить всю историю?';
      D.mText.textContent = 'Все сохранённые операции будут удалены без возможности восстановления.';
      D.mConfirm.textContent = 'Очистить';
    } else {
      D.mTitle.textContent = 'Удалить операцию?';
      D.mText.textContent = 'Запись будет удалена из истории. Отменить это действие нельзя.';
      D.mConfirm.textContent = 'Удалить';
    }

    D.mb.hidden = false;
  }

  function closeModal() {
    S.pending = null;
    D.mb.hidden = true;
  }

  function confirmDel() {
    if (!S.pending) return;

    if (S.pending.type === 'all') {
      S.hist = [];
    } else {
      S.hist = S.hist.filter(x => x.id !== S.pending.id);
    }

    LS.set('valutnik_history', S.hist);
    closeModal();
    renderHist();
    toast('История обновлена');
  }

  function setChartStatus(st, msg = '') {
    S.chart.status = st;

    if (st === 'loading') {
      D.stage.innerHTML = `<div class="chart-state-box">Загружаем данные графика...</div>`;
      D.sMin.textContent = '—';
      D.sMax.textContent = '—';
      D.sChg.textContent = '—';
      D.sChg.className = 'stat-value';
    } else if (st === 'error') {
      D.stage.innerHTML = `<div class="chart-state-box">${msg || 'Не удалось загрузить историю курса. Попробуйте позже.'}</div>`;
      D.sMin.textContent = '—';
      D.sMax.textContent = '—';
      D.sChg.textContent = '—';
      D.sChg.className = 'stat-value';
    }
  }

  async function pool(tasks, lim = 6) {
    const res = new Array(tasks.length);
    let i = 0;

    async function worker() {
      while (i < tasks.length) {
        const cur = i++;

        try {
          res[cur] = await tasks[cur]();
        } catch {
          res[cur] = null;
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(lim, tasks.length) }, worker));
    return res;
  }

  async function loadChart() {
    const reqId = ++S.chart.reqId;
    const { base, target, days } = S.chart;

    D.unit.textContent = `${C[target]?.s || target} за 1 ${base}`;
    setChartStatus('loading');

    try {
      const today = new Date();
      const dates = [];

      for (let i = days - 1; i >= 0; i--) {
        dates.push(subDays(today, i));
      }

      const isos = dates.map(isoUTC);
      const tKey = target.toLowerCase();

      const tasks = isos.map(iso => async () => {
        try {
          const r = await getDay(base, iso);

          if (Number.isFinite(r[tKey])) {
            return { date: iso, value: r[tKey] };
          }
        } catch {}

        if (iso === isos[isos.length - 1]) {
          const l = await getLatest(base);

          if (Number.isFinite(l.rates[tKey])) {
            return { date: iso, value: l.rates[tKey] };
          }
        }

        return null;
      });

      const raw = await pool(tasks);
      if (reqId !== S.chart.reqId) return;

      const pts = raw.filter(Boolean);

      if (pts.length < 2) {
        setChartStatus('error', 'Недостаточно данных для построения графика.');
        return;
      }

      S.chart.points = pts;
      S.chart.status = 'ready';
      renderChart();
    } catch {
      if (reqId !== S.chart.reqId) return;
      setChartStatus('error');
    }
  }

  function renderChart() {
    const { points, target, days } = S.chart;
    const vals = points.map(p => p.value);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const first = vals[0];
    const last = vals[vals.length - 1];
    const chg = first ? ((last - first) / first) * 100 : 0;
    const sym = C[target]?.s || target;

    D.sMin.textContent = fMoney(minV, target);
    D.sMax.textContent = fMoney(maxV, target);
    D.sChg.textContent = `${chg > 0 ? '+' : ''}${fNum(chg, 2, 2)}%`;
    D.sChg.className = `stat-value ${chg > 0 ? 'is-positive' : chg < 0 ? 'is-negative' : ''}`;

    const W = 760;
    const H = 250;
    const pad = { l: 48, r: 18, t: 18, b: 34 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;

    const span = maxV - minV || maxV * 0.02 || 1;
    const yMin = minV - span * 0.15;
    const yMax = maxV + span * 0.15;
    const yr = yMax - yMin || 1;

    const coords = points.map((p, i) => ({
      x: pad.l + (i / (points.length - 1)) * pw,
      y: pad.t + (1 - (p.value - yMin) / yr) * ph,
      date: p.date,
      value: p.value
    }));

    const lastC = coords[coords.length - 1];
    const firstC = coords[0];

    const line = coords
      .map((c, i) => `${i ? 'L' : 'M'} ${c.x.toFixed(2)} ${c.y.toFixed(2)}`)
      .join(' ');

    const area = `${line} L ${lastC.x.toFixed(2)} ${(pad.t + ph).toFixed(2)} L ${firstC.x.toFixed(2)} ${(pad.t + ph).toFixed(2)} Z`;

    let grid = '';

    for (let i = 0; i < 5; i++) {
      const ratio = i / 4;
      const val = yMax - ratio * yr;
      const y = pad.t + ratio * ph;

      grid += `
        <line x1="${pad.l}" y1="${y.toFixed(2)}" x2="${W - pad.r}" y2="${y.toFixed(2)}" stroke="var(--chart-grid)"/>
        <text x="${pad.l - 10}" y="${(y + 4).toFixed(2)}" text-anchor="end" fill="var(--tm)" font-size="11">
          ${fNum(val, val < 10 ? 2 : 0, val < 10 ? 2 : 0)}
        </text>
      `;
    }

    const maxLbl = days <= 7 ? 5 : 6;
    const step = Math.max(1, Math.ceil((points.length - 1) / (maxLbl - 1)));
    let xl = '';

    for (let i = 0; i < points.length; i += step) {
      const c = coords[i];
      xl += `<text x="${c.x.toFixed(2)}" y="${H - 8}" text-anchor="middle" fill="var(--tm)" font-size="11">${fDate(c.date)}</text>`;
    }

    if (Math.floor((points.length - 1) / step) * step !== points.length - 1) {
      xl += `<text x="${lastC.x.toFixed(2)}" y="${H - 8}" text-anchor="middle" fill="var(--tm)" font-size="11">${fDate(lastC.date)}</text>`;
    }

    D.stage.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#2563eb" stop-opacity="0.18"/>
            <stop offset="100%" stop-color="#2563eb" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        ${grid}
        <path d="${area}" fill="url(#g)"/>
        <path d="${line}" fill="none" stroke="var(--pr)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="${lastC.x.toFixed(2)}" cy="${lastC.y.toFixed(2)}" r="4.5" fill="var(--pr)" stroke="var(--card)" stroke-width="2"/>
        <line class="chart-hover-line" x1="0" y1="${pad.t}" x2="0" y2="${pad.t + ph}" stroke="var(--tm)" stroke-dasharray="3 3" opacity="0"/>
        <circle class="chart-hover-dot" cx="0" cy="0" r="5" fill="var(--pr)" stroke="var(--card)" stroke-width="2" opacity="0"/>
        ${xl}
      </svg>
      <div class="chart-tooltip" hidden></div>
    `;

    const svg = $('.chart-svg', D.stage);
    const hl = $('.chart-hover-line', svg);
    const hd = $('.chart-hover-dot', svg);
    const tip = $('.chart-tooltip', D.stage);

    function move(clientX) {
      const rect = svg.getBoundingClientRect();
      const sx = ((clientX - rect.left) / rect.width) * W;

      let near = 0;
      let best = Infinity;

      coords.forEach((c, i) => {
        const d = Math.abs(c.x - sx);

        if (d < best) {
          best = d;
          near = i;
        }
      });

      const p = coords[near];
      hl.setAttribute('x1', p.x);
      hl.setAttribute('x2', p.x);
      hl.setAttribute('opacity', '1');
      hd.setAttribute('cx', p.x);
      hd.setAttribute('cy', p.y);
      hd.setAttribute('opacity', '1');

      tip.hidden = false;
      tip.innerHTML = `${fDate(p.date)}<br><strong>${fRate(p.value)} ${sym}</strong>`;
      tip.style.left = `${(p.x / W) * rect.width}px`;
      tip.style.top = `${(p.y / H) * rect.height}px`;
    }

    function leave() {
      hl.setAttribute('opacity', '0');
      hd.setAttribute('opacity', '0');
      tip.hidden = true;
    }

    svg.addEventListener('mousemove', e => move(e.clientX));
    svg.addEventListener('mouseleave', leave);
    svg.addEventListener('touchmove', e => {
      if (e.touches[0]) move(e.touches[0].clientX);
    }, { passive: true });
    svg.addEventListener('touchend', leave);
  }

  function bind() {
    initTheme();

    if (D.themeBtn) {
      D.themeBtn.addEventListener('click', () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        applyTheme(next);
      });
    }

    D.amt.addEventListener('input', e => {
      S.amount = parseAmt(e.target.value);
      renderConv();
      renderCmp();
      scheduleSave();
    });

    D.amt.addEventListener('blur', () => {
      if (S.amount > 0) D.amt.value = fNum(S.amount, 0, 2);
      saveHist();
    });

    D.amt.addEventListener('keydown', e => {
      if (e.key === 'Enter') D.amt.blur();
    });

    D.ft.addEventListener('click', e => {
      if (!e.target.closest('[data-star]')) openDD('from');
    });

    D.tt.addEventListener('click', e => {
      if (!e.target.closest('[data-star]')) openDD('to');
    });

    [D.ft, D.tt].forEach(tr => {
      tr.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        if (e.target.closest('[data-star]')) return;
        e.preventDefault();
        tr.click();
      });

      const star = $('[data-star]', tr);

      const act = e => {
        e.stopPropagation();
        toggleFav(tr === D.ft ? S.from : S.to);
      };

      star.addEventListener('click', act);
      star.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          act(e);
        }
      });
    });

    [D.fp, D.tp].forEach(pop => {
      pop.addEventListener('click', e => {
        const tab = e.target.closest('[data-tab]');

        if (tab) {
          S.ddTab = tab.dataset.tab;
          renderDD(pop === D.fp ? 'from' : 'to');
          return;
        }

        const fav = e.target.closest('[data-fav]');

        if (fav) {
          e.stopPropagation();
          toggleFav(fav.dataset.fav);
          return;
        }

        const pick = e.target.closest('[data-pick]');

        if (pick) {
          pickCur(pop === D.fp ? 'from' : 'to', pick.dataset.pick);
        }
      });

      pop.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const t = e.target;
        if (t.tagName === 'INPUT' || t.tagName === 'BUTTON') return;

        const fav = t.closest('[data-fav]');
        if (fav) {
          e.preventDefault();
          toggleFav(fav.dataset.fav);
          return;
        }

        const pick = t.closest('[data-pick]');
        if (pick) {
          e.preventDefault();
          pickCur(pop === D.fp ? 'from' : 'to', pick.dataset.pick);
        }
      });
    });

    document.addEventListener('click', e => {
      if (S.dd && !e.target.closest('.currency-select')) closeDD();
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        closeDD();

        if (!D.mb.hidden) closeModal();
      }
    });

    D.swap.addEventListener('click', () => {
      D.swap.classList.add('is-spinning');
      setTimeout(() => D.swap.classList.remove('is-spinning'), 250);

      const tmp = S.from;
      S.from = S.to;
      S.to = tmp;

      renderConv();
      renderCmp();

      if (!S.cache[S.from]) {
        loadRates();
      } else {
        S.latest = { base: S.from, rates: S.cache[S.from] };
        renderConv();
        renderCmp();
        scheduleSave();
      }
    });

    D.ref.addEventListener('click', () => {
      D.ref.classList.add('is-loading');
      loadRates(true).finally(() => D.ref.classList.remove('is-loading'));
    });

    D.retry.addEventListener('click', () => loadRates(true));

    $$('.seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.seg-btn').forEach(b => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        S.chart.days = Number(btn.dataset.days);
        loadChart();
      });
    });

    D.pair.addEventListener('change', e => {
      const [b, t] = e.target.value.split('/');
      S.chart.base = b;
      S.chart.target = t;
      loadChart();
    });

    D.clr.addEventListener('click', () => {
      if (S.hist.length) openModal({ type: 'all' });
    });

    D.hist.addEventListener('click', e => {
      const btn = e.target.closest('[data-del]');
      if (btn) openModal({ type: 'one', id: btn.dataset.del });
    });

    D.mCancel.addEventListener('click', closeModal);
    D.mConfirm.addEventListener('click', confirmDel);
    D.mb.addEventListener('click', e => {
      if (e.target === D.mb) closeModal();
    });

    $$('.nav-link').forEach(a => {
      a.addEventListener('click', () => {
        $$('.nav-link').forEach(x => x.classList.remove('is-active'));
        a.classList.add('is-active');
      });
    });
  }

  D.amt.value = fNum(S.amount, 0, 2);
  bind();
  renderHist();
  loadRates();
  loadChart();
})();