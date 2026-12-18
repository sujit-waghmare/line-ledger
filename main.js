/*!
 * Line Ledger for Acode
 * Records the lines of code you actually type, per language, and compacts
 * them automatically: daily -> weekly (after 7 days) -> monthly (after 4 weeks).
 * Pasted, dropped, formatted and other programmatic edits are never counted.
 * Only numeric counters are stored; no source code ever leaves the editor.
 */
(function () {
  'use strict';

  /* --- *
   * Configuration
   * --- */
  const PLUGIN_ID = 'com.sujitwaghmare.line-ledger';
  const SIDEBAR_ID = 'line-ledger';
  const COMMAND_OPEN = 'line-ledger:open';
  const STORE_KEY = 'line-ledger:v1';
  const STYLE_ID = 'line-ledger-style';
  const FA_ID = 'line-ledger-fontawesome';
  const FA_HREF = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.6.0/css/all.min.css';

  const CONFIG = {
    dailyRetentionDays: 7, // keep this many days as individual daily entries
    weeklyRetentionDays: 28, // keep weekly entries for 4 weeks, then fold into a month
    maxTypedBurst: 120, // a "typed" insertion longer than this is treated as a paste
    maxTypedNewlines: 2, // Enter between brackets inserts two newlines; more means paste
    saveDelayMs: 1500,
    liveRefreshMs: 4000,
    monthsShown: 12,
    chartVersion: '4.4.1',
  };

  /* --- *
   * Languages: [colour, ...extensions]
   * --- */
  const LANGUAGES = {
    JavaScript: ['#f1e05a', 'js', 'mjs', 'cjs', 'jsx'],
    TypeScript: ['#3178c6', 'ts', 'tsx', 'mts', 'cts'],
    Python: ['#4b8bbe', 'py', 'pyw', 'pyi'],
    Java: ['#b07219', 'java'],
    Kotlin: ['#a97bff', 'kt', 'kts'],
    C: ['#8f9aa5', 'c', 'h'],
    'C++': ['#f34b7d', 'cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx'],
    'C#': ['#2fa84f', 'cs'],
    Go: ['#00add8', 'go'],
    Rust: ['#dea584', 'rs'],
    PHP: ['#8892bf', 'php'],
    Ruby: ['#cc342d', 'rb'],
    Swift: ['#f05138', 'swift'],
    Dart: ['#00b4ab', 'dart'],
    Lua: ['#51a0cf', 'lua'],
    Shell: ['#89e051', 'sh', 'bash', 'zsh'],
    HTML: ['#e34c26', 'html', 'htm'],
    CSS: ['#7a5cbf', 'css'],
    SCSS: ['#c6538c', 'scss', 'sass'],
    Less: ['#4f7fbf', 'less'],
    JSON: ['#d9a441', 'json', 'jsonc'],
    YAML: ['#cb4b4b', 'yml', 'yaml'],
    XML: ['#3b8fd9', 'xml', 'svg', 'xsl'],
    Markdown: ['#519aba', 'md', 'markdown'],
    SQL: ['#e38c00', 'sql'],
    Vue: ['#41b883', 'vue'],
    Svelte: ['#ff3e00', 'svelte'],
    R: ['#198ce7', 'r'],
    Scala: ['#c22d40', 'scala'],
    Haskell: ['#8f7bc4', 'hs'],
    Elixir: ['#9b6fb5', 'ex', 'exs'],
    TOML: ['#c8734a', 'toml'],
    Docker: ['#4d8fa8'],
    Makefile: ['#6d8b3a'],
    'Plain Text': ['#9aa0a6', 'txt', 'log'],
  };
  const FILENAMES = { dockerfile: 'Docker', makefile: 'Makefile' };

  const EXT_TO_LANG = {};
  const LANG_COLOR = {};
  Object.keys(LANGUAGES).forEach(function (name) {
    const entry = LANGUAGES[name];
    LANG_COLOR[name] = entry[0];
    entry.slice(1).forEach(function (ext) {
      EXT_TO_LANG[ext] = name;
    });
  });

  function hashColor(text) {
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
    return 'hsl(' + (h % 360) + ', 55%, 58%)';
  }

  function languageOf(filename) {
    const base = String(filename || '').split('/').pop().toLowerCase();
    if (FILENAMES[base]) return FILENAMES[base];
    const dot = base.lastIndexOf('.');
    if (dot <= 0) return 'Plain Text';
    const ext = base.slice(dot + 1);
    if (!ext) return 'Plain Text';
    return EXT_TO_LANG[ext] || ext.toUpperCase();
  }

  const colorOf = (lang) => LANG_COLOR[lang] || hashColor(lang);

  /* --- *
   * Date helpers (device-local time)
   * --- */
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseYmd = (s) => {
    const p = s.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  };
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const weekStart = (d) => addDays(startOfDay(d), -((d.getDay() + 6) % 7)); // Monday
  const monthKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1);
  // ISO convention: the month containing a week's Thursday owns that week.
  const monthOfWeek = (weekKey) => monthKey(addDays(parseYmd(weekKey), 3));
  const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 864e5);
  const fmt = (n) => Number(n).toLocaleString();

  /* --- *
   * Data model and compaction
   * --- */
  const emptyDb = () => ({ v: 1, daily: {}, weekly: {}, monthly: {}, compactedOn: '' });

  function mergeInto(dst, src) {
    for (const k in src) dst[k] = (dst[k] || 0) + src[k];
    return dst;
  }
  function total(map) {
    let t = 0;
    for (const k in map) t += map[k];
    return t;
  }
  function bucket(map, key) {
    return map[key] || (map[key] = {});
  }

  function compactDb(db, now) {
    const today = startOfDay(now);
    Object.keys(db.daily).forEach(function (day) {
      if (daysBetween(parseYmd(day), today) >= CONFIG.dailyRetentionDays) {
        mergeInto(bucket(db.weekly, ymd(weekStart(parseYmd(day)))), db.daily[day]);
        delete db.daily[day];
      }
    });
    Object.keys(db.weekly).forEach(function (wk) {
      if (daysBetween(parseYmd(wk), today) >= CONFIG.weeklyRetentionDays) {
        mergeInto(bucket(db.monthly, monthOfWeek(wk)), db.weekly[wk]);
        delete db.weekly[wk];
      }
    });
    db.compactedOn = ymd(today);
    return db;
  }

  function buildViews(db, now) {
    const today = startOfDay(now);
    const thisWeek = ymd(weekStart(today));

    // Daily: the retained window, zero-filled.
    const days = [];
    for (let i = CONFIG.dailyRetentionDays - 1; i >= 0; i--) {
      const d = addDays(today, -i);
      const key = ymd(d);
      days.push({
        key: key,
        label: d.toLocaleDateString(undefined, { weekday: 'short' }),
        langs: db.daily[key] || {},
      });
    }

    // Weekly: stored weeks plus whatever still lives in daily entries.
    const weekMap = {};
    Object.keys(db.weekly).forEach((k) => mergeInto(bucket(weekMap, k), db.weekly[k]));
    Object.keys(db.daily).forEach((k) =>
      mergeInto(bucket(weekMap, ymd(weekStart(parseYmd(k)))), db.daily[k])
    );
    bucket(weekMap, thisWeek);
    const weekKeys = Object.keys(weekMap).sort();
    const weeks = [];
    let guard = 0;
    for (let d = parseYmd(weekKeys[0]); ymd(d) <= thisWeek && guard < 80; d = addDays(d, 7), guard++) {
      const k = ymd(d);
      weeks.push({
        key: k,
        label: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
        langs: weekMap[k] || {},
      });
    }

    // Monthly: stored months + stored weeks (Thursday rule) + exact daily entries.
    const monthMap = {};
    Object.keys(db.monthly).forEach((k) => mergeInto(bucket(monthMap, k), db.monthly[k]));
    Object.keys(db.weekly).forEach((k) => mergeInto(bucket(monthMap, monthOfWeek(k)), db.weekly[k]));
    Object.keys(db.daily).forEach((k) => mergeInto(bucket(monthMap, monthKey(parseYmd(k))), db.daily[k]));
    bucket(monthMap, monthKey(today));
    const monthKeys = Object.keys(monthMap).sort();
    let months = [];
    const first = monthKeys[0].split('-').map(Number);
    for (let y = first[0], m = first[1], g = 0; y + '-' + pad(m) <= monthKey(today) && g < 600; g++) {
      const k = y + '-' + pad(m);
      months.push({
        key: k,
        label: new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }),
        langs: monthMap[k] || {},
      });
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
    months = months.slice(-CONFIG.monthsShown);

    let allTime = 0;
    [db.daily, db.weekly, db.monthly].forEach((store) =>
      Object.keys(store).forEach((k) => (allTime += total(store[k])))
    );

    return {
      daily: days,
      weekly: weeks,
      monthly: months,
      summary: {
        today: total(db.daily[ymd(today)] || {}),
        week: total(weekMap[thisWeek] || {}),
        all: allTime,
      },
    };
  }

  /* --- *
   * Typing counter (pure logic, operates on CodeMirror 6 transactions)
   *
   * A line is credited when you press Enter on a non-blank line in which
   * you personally typed. Paste, drop, snippets over the burst limit, undo,
   * redo, format and search/replace never credit anything.
   * --- */
  const DENIED_INPUT_EVENTS = ['input.paste', 'input.drop', 'input.move', 'input.indent', 'input.replace'];

  function isTypedTransaction(tr) {
    return tr.isUserEvent('input') && !DENIED_INPUT_EVENTS.some((e) => tr.isUserEvent(e));
  }

  function createCounter(cfg) {
    const perFile = new WeakMap();
    return function process(file, tr) {
      if (!tr.docChanged) return 0;
      let typed = perFile.get(file);
      if (!typed) {
        typed = new Set();
        perFile.set(file, typed);
      }
      const before = tr.startState.doc;

      if (!isTypedTransaction(tr)) {
        // Foreign edit: line numbers may have shifted, so forget what we knew.
        if (before.lines !== tr.newDoc.lines) typed.clear();
        return 0;
      }

      let credited = 0;
      let brokeLine = false;
      let burst = false;
      tr.changes.iterChanges(function (fromA, toA, fromB, toB, inserted) {
        if (!inserted.length) return; // pure deletion
        const newlines = inserted.lines - 1;
        if (inserted.length > cfg.maxTypedBurst || newlines > cfg.maxTypedNewlines) {
          burst = true;
          return;
        }
        const line = before.lineAt(fromA);
        const text = inserted.toString();
        if (!newlines) {
          if (/\S/.test(text)) typed.add(line.number);
          return;
        }
        brokeLine = true;
        const finished = line.text.slice(0, fromA - line.from) + text.slice(0, text.indexOf('\n'));
        if (typed.has(line.number) && /\S/.test(finished)) credited++;
      });

      if (burst || brokeLine || before.lines !== tr.newDoc.lines) typed.clear();
      return burst ? 0 : credited;
    };
  }

  /* --- *
   * Small DOM helper
   * --- */
  function h(tag, props) {
    const el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        const v = props[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else el.setAttribute(k, v);
      });
    }
    Array.prototype.slice.call(arguments, 2).flat(Infinity).forEach(function (kid) {
      if (kid === null || kid === undefined || kid === false) return;
      el.appendChild(kid.nodeType ? kid : document.createTextNode(String(kid)));
    });
    return el;
  }

  function isOnScreen(el) {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight;
  }

  const STYLES = [
    ".icon.ll-sidebar-icon{display:inline-block;width:24px;height:24px;min-width:24px;background-color:currentColor;",
    "-webkit-mask:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M3 3v18h18'/><path d='M18 17V9'/><path d='M13 17V5'/><path d='M8 17v-3'/></svg>\") center/contain no-repeat;",
    "mask:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M3 3v18h18'/><path d='M18 17V9'/><path d='M13 17V5'/><path d='M8 17v-3'/></svg>\") center/contain no-repeat}",
    '.icon.ll-sidebar-icon::before{content:none!important}',
    '.ll-root{box-sizing:border-box;width:100%;padding:16px;display:flex;flex-direction:column;gap:16px;color:inherit;font-size:14px;line-height:1.4}',
    '.ll-head{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.ll-title{margin:0;font-size:16px;font-weight:600}',
    '.ll-actions{display:flex;gap:4px}',
    '.ll-btn{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid rgba(128,128,128,.3);border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12px}',
    '.ll-btn:active{background:rgba(128,128,128,.2)}',
    '.ll-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}',
    '.ll-stat{padding:12px;border-radius:12px;background:rgba(128,128,128,.12)}',
    '.ll-stat b{display:block;font-size:20px;font-variant-numeric:tabular-nums}',
    '.ll-stat span{font-size:12px;opacity:.7}',
    '.ll-tabs{display:flex;gap:4px;padding:4px;border-radius:12px;background:rgba(128,128,128,.12)}',
    '.ll-tab{flex:1;padding:8px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:13px}',
    '.ll-tab[aria-selected=true]{background:var(--active-color,#3b82f6);color:#fff}',
    '.ll-chart{position:relative;height:240px}',
    '.ll-chart.ll-lite{height:auto;display:flex;flex-direction:column;gap:8px}',
    '.ll-empty{display:flex;align-items:center;justify-content:center;height:100%;min-height:96px;opacity:.7;text-align:center}',
    '.ll-lite-row{display:grid;grid-template-columns:48px 1fr 48px;align-items:center;gap:8px;font-size:12px}',
    '.ll-lite-bar{display:flex;height:16px;border-radius:4px;overflow:hidden;background:rgba(128,128,128,.12)}',
    '.ll-lite-bar span{display:block;height:100%}',
    '.ll-lite-sum{text-align:right;font-variant-numeric:tabular-nums}',
    '.ll-note{font-size:12px;opacity:.7}',
    '.ll-langs{display:flex;flex-direction:column}',
    '.ll-lang{display:grid;grid-template-columns:12px 1fr auto;align-items:center;gap:8px;padding:8px 0}',
    '.ll-dot{width:12px;height:12px;border-radius:4px}',
    '.ll-count{font-variant-numeric:tabular-nums}',
    '.ll-count small{margin-left:8px;opacity:.65}',
    '.ll-bar{grid-column:1/-1;height:4px;border-radius:2px;background:rgba(128,128,128,.18);overflow:hidden}',
    '.ll-bar span{display:block;height:100%}',
  ].join('\n');

  /* --- *
   * Runtime (only created inside Acode)
   * --- */
  function createRuntime(baseUrl, $page) {
    let db = loadDb();
    let active = true;
    let saveTimer = null;
    let liveTimer = null;
    let uiDirty = false;
    let renderSeq = 0;
    let chartPromise = null;
    let chartFailedAt = 0;
    let sidebarDash = null;
    let fullDash = null;
    const hookedViews = [];
    const hookedMap = new WeakMap();
    const counter = createCounter(CONFIG);

    /* //* --------- storage ---------------- */
    function loadDb() {
      let raw = null;
      try {
        raw = localStorage.getItem(STORE_KEY);
      } catch (e) {
        return emptyDb();
      }
      if (!raw) return emptyDb();
      try {
        const p = JSON.parse(raw);
        if (p && p.v === 1) {
          return Object.assign(emptyDb(), {
            daily: p.daily || {},
            weekly: p.weekly || {},
            monthly: p.monthly || {},
            compactedOn: p.compactedOn || '',
          });
        }
      } catch (e) {
        /* fall through to the backup path */
      }
      try {
        localStorage.setItem(STORE_KEY + ':corrupt', raw);
      } catch (e) {
        /* nothing more we can do */
      }
      return emptyDb();
    }

    function persist() {
      saveTimer = null;
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(db));
      } catch (e) {
        notify('Line Ledger could not save: storage is full or unavailable.');
      }
    }
    function scheduleSave() {
      if (saveTimer === null) saveTimer = setTimeout(persist, CONFIG.saveDelayMs);
    }
    function flush() {
      if (saveTimer !== null) {
        clearTimeout(saveTimer);
        persist();
      }
    }

    function notify(msg) {
      try {
        (window.toast || acode.require('toast'))(msg, 3000);
      } catch (e) {
        console.log('[Line Ledger]', msg);
      }
    }

    /* //* --------- recording ---------------- */
    function bump(lang, n) {
      const now = new Date();
      const key = ymd(now);
      if (db.compactedOn !== key) compactDb(db, now);
      const day = bucket(db.daily, key);
      day[lang] = (day[lang] || 0) + n;
      uiDirty = true;
      scheduleSave();
    }

    function inspect(trs) {
      const file = editorManager.activeFile;
      if (!file) return;
      const name = file.filename || file.name || '';
      for (let i = 0; i < trs.length; i++) {
        const tr = trs[i];
        if (!tr || !tr.docChanged || typeof tr.isUserEvent !== 'function') continue;
        const lines = counter(file, tr);
        if (lines) bump(languageOf(name), lines);
      }
    }

    function hook(view) {
      if (!view || hookedMap.has(view)) return;
      const method =
        typeof view.dispatchTransactions === 'function'
          ? 'dispatchTransactions'
          : typeof view.update === 'function'
          ? 'update'
          : null;
      if (!method) return;
      const original = view[method];
      const wrapped = function (trs) {
        if (active && Array.isArray(trs)) {
          try {
            inspect(trs);
          } catch (err) {
            console.error('[Line Ledger]', err);
          }
        }
        return original.apply(this, arguments);
      };
      view[method] = wrapped;
      hookedMap.set(view, true);
      hookedViews.push({ view: view, method: method, original: original, wrapped: wrapped });
    }
    function ensureHooked() {
      try {
        hook(editorManager.editor);
      } catch (e) {
        console.error('[Line Ledger]', e);
      }
    }

    /* //* --------- chart loading ---------------- */
    function injectScript(src) {
      return new Promise(function (resolve, reject) {
        const s = document.createElement('script');
        const timer = setTimeout(function () {
          s.remove();
          reject(new Error('timeout ' + src));
        }, 8000);
        s.async = true;
        s.src = src;
        s.onload = function () {
          clearTimeout(timer);
          resolve();
        };
        s.onerror = function () {
          clearTimeout(timer);
          s.remove();
          reject(new Error('failed ' + src));
        };
        document.head.appendChild(s);
      });
    }

    function loadChart() {
      if (window.Chart) return Promise.resolve(window.Chart);
      if (chartPromise) return chartPromise;
      if (Date.now() - chartFailedAt < 60000) return Promise.resolve(null);
      const sources = [
        baseUrl + 'chart.umd.min.js', // optional offline copy bundled in the plugin zip
        'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/' + CONFIG.chartVersion + '/chart.umd.min.js',
      ];
      chartPromise = (async function () {
        for (let i = 0; i < sources.length; i++) {
          try {
            await injectScript(sources[i]);
            if (window.Chart) return window.Chart;
          } catch (e) {
            /* try the next source */
          }
        }
        chartFailedAt = Date.now();
        chartPromise = null;
        return null;
      })();
      return chartPromise;
    }

    /* //* --------- dashboard ---------------- */
    function createDashboard(host, opts) {
      const full = !!(opts && opts.full);
      let tab = 'daily';
      let chart = null;
      const root = h('div', { class: 'll-root' });
      host.appendChild(root);

      function destroyChart() {
        if (chart) {
          try {
            chart.destroy();
          } catch (e) {
            /* ignore */
          }
          chart = null;
        }
      }

      async function onReset() {
        let ok = false;
        try {
          ok = await acode.require('confirm')('Reset Line Ledger', 'Erase every recorded line count? This cannot be undone.');
        } catch (e) {
          ok = window.confirm('Erase every recorded line count?');
        }
        if (!ok) return;
        db = emptyDb();
        persist();
        refreshAll();
      }

      async function refresh() {
        const seq = ++renderSeq;
        const views = buildViews(db, new Date());
        const buckets = views[tab];
        const totals = {};
        buckets.forEach((b) => mergeInto(totals, b.langs));
        const langs = Object.keys(totals).filter((l) => totals[l] > 0).sort((a, b) => totals[b] - totals[a]);
        const grand = total(totals);

        destroyChart();
        root.textContent = '';

        const actions = h(
          'div',
          { class: 'll-actions' },
          h('button', { class: 'll-btn', type: 'button', 'aria-label': 'Refresh', onclick: refresh }, h('i', { class: 'fa-solid fa-arrows-rotate' }), 'Refresh'),
          full ? null : h('button', { class: 'll-btn', type: 'button', 'aria-label': 'Open full view', onclick: openFullView }, h('i', { class: 'fa-solid fa-expand' }), 'Expand'),
          h('button', { class: 'll-btn', type: 'button', 'aria-label': 'Reset statistics', onclick: onReset }, h('i', { class: 'fa-solid fa-trash-can' }), 'Reset')
        );
        root.appendChild(h('div', { class: 'll-head' }, h('h2', { class: 'll-title' }, 'Line Ledger'), actions));

        const stat = (label, value) => h('div', { class: 'll-stat' }, h('b', null, fmt(value)), h('span', null, label));
        root.appendChild(h('div', { class: 'll-stats' }, stat('Today', views.summary.today), stat('This week', views.summary.week), stat('All time', views.summary.all)));

        const tabs = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']];
        root.appendChild(
          h(
            'div',
            { class: 'll-tabs', role: 'tablist' },
            tabs.map((t) =>
              h(
                'button',
                {
                  class: 'll-tab',
                  type: 'button',
                  role: 'tab',
                  'aria-selected': String(tab === t[0]),
                  onclick: function () {
                    tab = t[0];
                    refresh();
                  },
                },
                t[1]
              )
            )
          )
        );

        const chartBox = h('div', { class: 'll-chart' });
        root.appendChild(chartBox);

        const list = h('div', { class: 'll-langs' });
        langs.forEach(function (l) {
          const pct = grand ? (totals[l] / grand) * 100 : 0;
          list.appendChild(
            h(
              'div',
              { class: 'll-lang' },
              h('span', { class: 'll-dot', style: { background: colorOf(l) } }),
              h('span', null, l),
              h('span', { class: 'll-count' }, fmt(totals[l]), h('small', null, pct.toFixed(pct < 10 ? 1 : 0) + '%')),
              h('div', { class: 'll-bar' }, h('span', { style: { width: pct + '%', background: colorOf(l) } }))
            )
          );
        });
        root.appendChild(list);
        root.appendChild(h('p', { class: 'll-note' }, 'Counts lines you type and finish with Enter. Pasted, dropped, formatted and programmatic edits are excluded.'));

        if (!grand) {
          chartBox.appendChild(h('div', { class: 'll-empty' }, 'No lines recorded for this range yet. Start typing.'));
          return;
        }
        const Chart = await loadChart();
        if (seq !== renderSeq || !root.isConnected) return;
        if (Chart) drawChart(chartBox, Chart, buckets, langs);
        else drawLite(chartBox, buckets, langs);
      }

      function drawChart(box, Chart, buckets, langs) {
        const canvas = h('canvas');
        box.appendChild(canvas);
        const style = getComputedStyle(box);
        const text = style.color || '#cbd5e1';
        Chart.defaults.font.family = style.fontFamily;
        chart = new Chart(canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: buckets.map((b) => b.label),
            datasets: langs.map((l) => ({
              label: l,
              data: buckets.map((b) => b.langs[l] || 0),
              backgroundColor: colorOf(l),
              borderRadius: 2,
              borderSkipped: false,
              maxBarThickness: 36,
            })),
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 250 },
            scales: {
              x: { stacked: true, grid: { display: false }, ticks: { color: text } },
              y: { stacked: true, beginAtZero: true, ticks: { precision: 0, color: text }, grid: { color: 'rgba(128,128,128,.2)' } },
            },
            plugins: {
              legend: { display: false },
              tooltip: {
                mode: 'index',
                intersect: false,
                filter: (item) => item.parsed.y > 0,
                callbacks: { footer: (items) => 'Total ' + fmt(items.reduce((a, i) => a + i.parsed.y, 0)) },
              },
            },
          },
        });
      }

      function drawLite(box, buckets, langs) {
        box.classList.add('ll-lite');
        const max = Math.max.apply(null, [1].concat(buckets.map((b) => total(b.langs))));
        buckets.forEach(function (b) {
          const segments = langs
            .filter((l) => b.langs[l])
            .map((l) => h('span', { title: l + ': ' + b.langs[l], style: { width: (b.langs[l] / max) * 100 + '%', background: colorOf(l) } }));
          box.appendChild(h('div', { class: 'll-lite-row' }, h('span', null, b.label), h('div', { class: 'll-lite-bar' }, segments), h('span', { class: 'll-lite-sum' }, fmt(total(b.langs)))));
        });
        box.appendChild(h('p', { class: 'll-note' }, 'Chart.js could not load (offline?). Showing the lite view. Add chart.umd.min.js to the plugin folder for offline charts.'));
      }

      return {
        root: root,
        refresh: refresh,
        destroy: function () {
          renderSeq++;
          destroyChart();
          root.remove();
        },
      };
    }

    function refreshAll() {
      [sidebarDash, fullDash].forEach((d) => d && d.refresh());
    }

    function openFullView() {
      try {
        if (!$page || typeof $page.show !== 'function') throw new Error('page unavailable');
        if (typeof $page.settitle === 'function') $page.settitle('Line Ledger');
        const body = $page.body instanceof HTMLElement ? $page.body : $page;
        if (!fullDash) fullDash = createDashboard(body, { full: true });
        fullDash.refresh();
        $page.show();
      } catch (e) {
        notify('Open the Line Ledger tab from the sidebar.');
      }
    }

    /* //* --------- lifecycle ---------------- */
    function onVisibility() {
      if (document.visibilityState === 'hidden') flush();
    }

    function start() {
      if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = STYLES;
        document.head.appendChild(style);
      }
      if (!document.getElementById(FA_ID)) {
        const link = document.createElement('link');
        link.id = FA_ID;
        link.rel = 'stylesheet';
        link.href = FA_HREF;
        document.head.appendChild(link);
      }

      compactDb(db, new Date());
      scheduleSave();

      if (typeof editorManager.isCodeMirror !== 'undefined' && !editorManager.isCodeMirror) {
        notify('Line Ledger needs the CodeMirror build of Acode.');
      }
      ensureHooked();
      editorManager.on('switch-file', ensureHooked);
      editorManager.on('file-loaded', ensureHooked);
      document.addEventListener('focusin', ensureHooked, true);
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('beforeunload', flush);
      document.addEventListener('pause', flush, false);

      try {
        acode.require('sidebarApps').add(
          'll-sidebar-icon',
          SIDEBAR_ID,
          'Line Ledger',
          function (container) {
            sidebarDash = createDashboard(container);
            sidebarDash.refresh();
          },
          false,
          function () {
            if (sidebarDash) sidebarDash.refresh();
          }
        );
      } catch (e) {
        console.warn('[Line Ledger] sidebar unavailable', e);
      }
      try {
        acode.require('commands').addCommand({
          name: COMMAND_OPEN,
          description: 'Line Ledger: open statistics',
          exec: openFullView,
        });
      } catch (e) {
        console.warn('[Line Ledger] command unavailable', e);
      }

      liveTimer = setInterval(function () {
        if (!uiDirty) return;
        const targets = [sidebarDash, fullDash].filter((d) => d && isOnScreen(d.root));
        if (!targets.length) return;
        uiDirty = false;
        targets.forEach((d) => d.refresh());
      }, CONFIG.liveRefreshMs);
    }

    function stop() {
      active = false;
      clearInterval(liveTimer);
      flush();
      try {
        editorManager.off('switch-file', ensureHooked);
        editorManager.off('file-loaded', ensureHooked);
      } catch (e) {
        /* off may be unavailable */
      }
      document.removeEventListener('focusin', ensureHooked, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('pause', flush, false);
      hookedViews.forEach(function (r) {
        if (r.view[r.method] === r.wrapped) r.view[r.method] = r.original;
      });
      try {
        acode.require('sidebarApps').remove(SIDEBAR_ID);
      } catch (e) {
        /* ignore */
      }
      try {
        acode.require('commands').removeCommand(COMMAND_OPEN);
      } catch (e) {
        /* ignore */
      }
      if (sidebarDash) sidebarDash.destroy();
      if (fullDash) fullDash.destroy();
      [STYLE_ID, FA_ID].forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.remove();
      });
    }

    return { start: start, stop: stop };
  }

  /* --- *
   * Registration
   * --- */
  if (typeof window !== 'undefined' && window.acode) {
    let runtime = null;
    window.acode.setPluginInit(PLUGIN_ID, function (baseUrl, $page) {
      if (baseUrl && !baseUrl.endsWith('/')) baseUrl += '/';
      runtime = createRuntime(baseUrl || '', $page);
      runtime.start();
    });
    window.acode.setPluginUnmount(PLUGIN_ID, function () {
      if (runtime) runtime.stop();
      runtime = null;
    });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CONFIG, languageOf, colorOf, compactDb, buildViews, createCounter, emptyDb, ymd, parseYmd, total };
  }
})();
