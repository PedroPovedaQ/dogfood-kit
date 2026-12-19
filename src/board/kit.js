// dogfood-kit board kit: the browser side of the live board. No dependencies, no build step. It is inlined into
// the board page and exposes window.DogfoodBoard = { table, findings, timeline, live, coverage }.
// Everything is built with DOM nodes and textContent: data from workers and pages is never parsed as HTML.
(function () {
  'use strict';
  const el = (tag, attrs, ...kids) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null) node.append(kid);
    return node;
  };
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem('dogfood-board:' + key);
        return v == null ? fallback : JSON.parse(v);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        if (value == null) localStorage.removeItem('dogfood-board:' + key);
        else localStorage.setItem('dogfood-board:' + key, JSON.stringify(value));
      } catch {
        /* private mode: the choice lasts for this page */
      }
    },
  };
  const safeHref = (href) => (typeof href === 'string' && /^(https?:\/\/|\/(?!\/)|#)/.test(href) ? href : null);
  const link = (label, href) => {
    const ok = safeHref(href);
    return ok
      ? el('a', { href: ok, target: ok.startsWith('#') ? null : '_blank', rel: 'noopener noreferrer', text: label })
      : document.createTextNode(label);
  };
  const ago = (iso) => {
    const ms = Date.now() - Date.parse(iso);
    if (!Number.isFinite(ms)) return '';
    const s = Math.max(0, Math.round(ms / 1000));
    return s < 90 ? s + ' s ago' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 172800 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago';
  };
  const TONES = { working: 'good', live: 'good', done: '', idle: '', waiting: 'warn', stalled: 'bad', died: 'bad', failed: 'bad', open: 'warn', confirmed: 'bad', fixed: 'good', verified: 'good' };
  const compare = (a, b, type) => {
    const blank = (v) => v == null || v === '';
    if (blank(a) || blank(b)) return blank(a) - blank(b); // blanks last, whichever direction
    if (type === 'number') return Number(a) - Number(b);
    if (type === 'time') return Date.parse(a) - Date.parse(b);
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  };

  /**
   * A table whose rows stay where they are. Rows keep the order in which they first appeared; live updates change
   * cells in place. The viewer picks a sort by clicking a column header (again to reverse); the choice is kept in
   * localStorage. Rows only move when the chosen sort depends on a value that changed.
   *   columns: [{ key, label, type: 'text'|'number'|'time'|'status', format(value, row), render(row), filter: true }]
   */
  function table(root, { id, columns, rowKey = 'id', onRow = null, search = false, empty = 'Nothing yet.', defaultSort = null }) {
    root.classList.add('dfk');
    const seen = new Map(); // key -> first-seen index: the stable order
    let rows = [];
    let sort = store.get(id + ':sort', defaultSort);
    if (sort && !columns.some((c) => c.key === sort.key)) sort = null;
    let query = '';
    const picked = store.get(id + ':filters', {});
    const bar = el('div', { class: 'dfk-bar' });
    const searchBox = search
      ? el('input', { type: 'search', placeholder: 'Filter…', 'aria-label': 'Filter rows', oninput: (e) => ((query = e.target.value.toLowerCase()), draw()) })
      : null;
    const selects = new Map();
    for (const c of columns.filter((c) => c.filter)) {
      const select = el('select', { 'aria-label': 'Filter by ' + c.label, onchange: (e) => ((picked[c.key] = e.target.value), store.set(id + ':filters', picked), draw()) });
      selects.set(c.key, select);
    }
    const reset = el('button', { class: 'dfk-btn', type: 'button', text: 'Default order', title: 'Back to the order rows arrived in', onclick: () => setSort(null) });
    const count = el('span', { class: 'dfk-muted' });
    bar.append(...[searchBox, ...selects.values(), reset, count].filter(Boolean));
    const heads = new Map();
    const headRow = el('tr');
    for (const c of columns) {
      const arrow = el('span', { class: 'dfk-arrow', 'aria-hidden': 'true' });
      const button = el('button', { type: 'button', title: 'Sort by ' + c.label.toLowerCase(), onclick: () => setSort(c.key) }, c.label, arrow);
      const th = el('th', { class: 'dfk-th', scope: 'col', 'data-key': c.key }, c.sortable === false ? c.label : button);
      heads.set(c.key, { th, arrow });
      headRow.append(th);
    }
    const body = el('tbody');
    const none = el('p', { class: 'dfk-empty', text: empty });
    root.replaceChildren(bar, el('div', { class: 'dfk-scroll' }, el('table', { class: 'dfk-table' }, el('thead', null, headRow), body)), none);

    function setSort(key) {
      if (key == null) sort = null;
      else if (sort && sort.key === key) sort = { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' };
      else sort = { key, dir: 'asc' };
      store.set(id + ':sort', sort);
      draw();
    }
    const valueOf = (row, c) => (c.value ? c.value(row) : row[c.key]);
    const textOf = (row, c) => {
      const v = valueOf(row, c);
      if (c.format) return String(c.format(v, row) ?? '');
      if (v == null || v === '') return '—';
      if (c.type === 'time') return ago(v);
      return String(v);
    };
    function fill(td, row, c) {
      const signature = c.render ? JSON.stringify([valueOf(row, c), c.signature ? c.signature(row) : null]) : textOf(row, c);
      if (td.dataset.v === signature) return; // unchanged: leave the cell (and any text selection) alone
      td.dataset.v = signature;
      if (c.render) td.replaceChildren(c.render(row));
      else if (c.type === 'status') {
        const v = String(valueOf(row, c) ?? '');
        td.replaceChildren(el('span', { class: 'dfk-status' }, el('span', { class: 'dfk-dot', 'data-tone': TONES[v.toLowerCase()] || '' }), textOf(row, c)));
      } else td.textContent = signature;
      if (c.type === 'time') td.title = String(valueOf(row, c) ?? '');
    }
    function draw() {
      for (const [key, { th, arrow }] of heads) {
        const on = sort && sort.key === key;
        if (on) th.setAttribute('aria-sort', sort.dir === 'asc' ? 'ascending' : 'descending');
        else th.removeAttribute('aria-sort');
        arrow.textContent = on ? (sort.dir === 'asc' ? '↑' : '↓') : '';
      }
      reset.hidden = !sort;
      for (const [key, select] of selects) {
        const c = columns.find((x) => x.key === key);
        const values = [...new Set(rows.map((r) => String(valueOf(r, c) ?? '')).filter(Boolean))].sort();
        const signature = values.join('\u0001');
        if (select.dataset.v !== signature) {
          select.dataset.v = signature;
          select.replaceChildren(el('option', { value: '', text: 'Any ' + c.label.toLowerCase() }), ...values.map((v) => el('option', { value: v, text: v })));
        }
        select.value = values.includes(picked[key]) ? picked[key] : '';
      }
      let shown = rows.filter((r) => {
        for (const [key, select] of selects) if (select.value && String(valueOf(r, columns.find((x) => x.key === key)) ?? '') !== select.value) return false;
        return !query || columns.some((c) => textOf(r, c).toLowerCase().includes(query));
      });
      const arrival = (r) => seen.get(String(r[rowKey]));
      shown = shown.slice().sort((a, b) => arrival(a) - arrival(b));
      if (sort) {
        const c = columns.find((x) => x.key === sort.key);
        const dir = sort.dir === 'asc' ? 1 : -1;
        shown.sort((a, b) => {
          const va = valueOf(a, c);
          const vb = valueOf(b, c);
          const blank = (v) => v == null || v === '';
          if (blank(va) || blank(vb)) return compare(va, vb, c.type) || arrival(a) - arrival(b);
          return dir * compare(va, vb, c.type) || arrival(a) - arrival(b);
        });
      }
      const existing = new Map([...body.children].map((tr) => [tr.dataset.key, tr]));
      const wanted = [];
      for (const row of shown) {
        const key = String(row[rowKey]);
        let tr = existing.get(key);
        if (!tr) {
          tr = el('tr', { 'data-key': key });
          for (const c of columns) tr.append(el('td', { class: c.type === 'number' ? 'dfk-num' : null, 'data-col': c.key }));
          if (onRow) {
            tr.dataset.clickable = '';
            tr.tabIndex = 0;
            const open = (e) => {
              if (e.target.closest('a,button,select,input')) return;
              if (e.type === 'keydown' && e.key !== 'Enter') return;
              onRow(tr.__row);
            };
            tr.addEventListener('click', open);
            tr.addEventListener('keydown', open);
          }
        }
        tr.__row = row;
        columns.forEach((c, i) => fill(tr.children[i], row, c));
        existing.delete(key);
        wanted.push(tr);
      }
      for (const tr of existing.values()) tr.remove();
      // Touch the DOM order only when it really differs, so nothing jumps on a refresh.
      const current = [...body.children];
      if (current.length !== wanted.length || current.some((tr, i) => tr !== wanted[i])) body.replaceChildren(...wanted);
      none.hidden = wanted.length > 0;
      count.textContent = shown.length === rows.length ? rows.length + (rows.length === 1 ? ' row' : ' rows') : shown.length + ' of ' + rows.length;
    }
    draw();
    return {
      update(next) {
        rows = Array.isArray(next) ? next : [];
        for (const r of rows) if (!seen.has(String(r[rowKey]))) seen.set(String(r[rowKey]), seen.size);
        draw();
      },
      get sort() {
        return sort;
      },
    };
  }

  /**
   * The findings table: reporter, status and a link to the evidence, sortable and filterable like any table.
   * With `triage: { url(id), headers }` the evidence dialog also lets the coordinator set a verdict.
   */
  function findings(root, { id = 'findings', triage = null, extraColumns = [], onChange = () => {} } = {}) {
    const dialog = el('dialog', { class: 'dfk dfk-dialog', 'aria-label': 'Finding' });
    document.body.append(dialog);
    const STATUS = { open: 'Open', confirmed: 'Confirmed', not_a_bug: 'Not a bug', env: 'Environment', tooling: 'Tooling', fixed: 'Fixed' };
    const label = (r) => (STATUS[r.status] || r.status || '') + (r.status === 'fixed' && r.ref ? ' in ' + r.ref : '');
    function open(r) {
      const body = el('div', { class: 'dfk-db' });
      const block = (title, value) => {
        const text = Array.isArray(value) ? value.join('\n') : value;
        if (text) body.append(el('h3', { text: title }), el('pre', { text: String(text) }));
      };
      body.append(el('p', null, el('strong', { text: r.title || r.symptom || '' })));
      body.append(el('p', { class: 'dfk-muted', text: [label(r), r.severity && 'severity ' + r.severity, r.reporters?.length ? 'reported by ' + r.reporters.join(', ') : r.reporter && 'reported by ' + r.reporter, r.page].filter(Boolean).join(' · ') }));
      if (r.note) block('Coordinator note', r.note);
      for (const [i, e] of (r.evidence || []).entries()) {
        if (typeof e === 'string') {
          block('Evidence', e);
          continue;
        }
        body.append(el('h3', { text: 'Report ' + (i + 1) + ' · ' + (e.worker || '') + (e.at ? ' · ' + new Date(e.at).toLocaleString() : '') }));
        block('Steps', e.steps);
        block('Expected', e.expected);
        block('Actual', e.actual);
        block('Exact error', e.error);
        block('Last actions (attached by the runner)', e.actions);
        block('Errors seen (attached by the runner)', e.errors);
        if (e.screenshot) {
          const href = typeof r.shotHref === 'string' && i === 0 ? r.shotHref : null;
          body.append(el('h3', { text: 'Screenshot' }), el('p', null, link(e.screenshot, href)));
        }
      }
      for (const [k, v] of Object.entries(r.fields || {})) block(k.replace(/_/g, ' '), String(v));
      if (triage && r.triage !== false) {
        const status = el('select', { id: 'dfk-t-status' }, ...Object.entries(STATUS).map(([v, t]) => el('option', { value: v, text: t })));
        status.value = STATUS[r.status] ? r.status : 'open';
        const ref = el('input', { id: 'dfk-t-ref', value: r.ref || '', placeholder: 'e.g. #294' });
        const note = el('textarea', { id: 'dfk-t-note', rows: 2, text: r.note || '' });
        const said = el('span', { class: 'dfk-muted', role: 'status' });
        const save = el('button', { class: 'dfk-btn', type: 'submit', text: 'Save verdict' });
        const form = el(
          'form',
          {
            class: 'dfk-form',
            onsubmit: async (e) => {
              e.preventDefault();
              save.disabled = true;
              said.textContent = 'Saving…';
              try {
                const res = await fetch(triage.url(r.id), {
                  method: 'POST',
                  headers: { 'content-type': 'application/json', ...(triage.headers || {}) },
                  body: JSON.stringify({ status: status.value, ref: ref.value, note: note.value }),
                });
                if (!res.ok) throw Error('The board refused it (' + res.status + ')');
                said.textContent = 'Saved. The reporter is told on their next turn.';
                onChange();
              } catch (err) {
                said.textContent = err.message + '. Nothing was changed.';
              }
              save.disabled = false;
            },
          },
          el('label', { for: 'dfk-t-status', text: 'Verdict' }),
          status,
          el('label', { for: 'dfk-t-ref', text: 'Fixed in' }),
          ref,
          el('label', { for: 'dfk-t-note', text: 'Note' }),
          note,
          el('div', { class: 'dfk-actions' }, save, said)
        );
        body.append(el('h3', { text: 'Triage' }), form);
      }
      dialog.replaceChildren(
        el('div', { class: 'dfk-dh' }, el('strong', { text: r.id }), el('button', { class: 'dfk-btn', type: 'button', text: 'Close', onclick: () => dialog.close() })),
        body
      );
      if (!dialog.open) dialog.showModal();
    }
    const t = table(root, {
      id,
      search: true,
      empty: 'No findings yet.',
      onRow: open,
      columns: [
        { key: 'id', label: 'Id', render: (r) => el('a', { href: '#finding-' + r.id, text: r.id, title: 'Open the evidence', onclick: (e) => (e.preventDefault(), open(r)) }) },
        { key: 'title', label: 'Finding', value: (r) => r.title || r.symptom || '' },
        { key: 'reporter', label: 'Reporter', filter: true, value: (r) => r.reporter || (r.reporters || [])[0] || '', format: (v, r) => (r.reporters?.length > 1 ? v + ' +' + (r.reporters.length - 1) : v || '—') },
        { key: 'severity', label: 'Severity', filter: true },
        { key: 'status', label: 'Status', filter: true, type: 'status', format: (v, r) => label(r) },
        ...extraColumns,
        { key: 'updated', label: 'Updated', type: 'time', value: (r) => r.updated || r.at || '' },
      ],
    });
    let rows = [];
    const fromHash = () => {
      const m = /^#finding-(.+)$/.exec(location.hash);
      const r = m && rows.find((x) => x.id === decodeURIComponent(m[1]));
      if (r) open(r);
    };
    window.addEventListener('hashchange', fromHash);
    let first = true;
    return {
      update(next) {
        rows = Array.isArray(next) ? next : [];
        t.update(rows);
        if (first) fromHash();
        first = false;
      },
    };
  }

  /**
   * "What happened" as a timeline: headline counters, at most three summary bullets, filters by person, role and
   * kind, and one collapsible group per hour or day. Long details stay collapsed.
   */
  function timeline(root, { id = 'timeline' } = {}) {
    root.classList.add('dfk');
    const filters = store.get(id + ':filters', { actor: '', role: '', kind: '' });
    const closed = new Set(store.get(id + ':closed', []));
    const opened = new Set(store.get(id + ':open', []));
    let data = null;
    let drawn = '';
    const HUES = [12, 38, 95, 150, 190, 215, 262, 300, 335];
    const hue = (name) => HUES[[...String(name)].reduce((n, ch) => (n * 31 + ch.codePointAt(0)) >>> 0, 7) % HUES.length];
    const pick = (key, label, options) => {
      const select = el('select', { 'aria-label': label, onchange: (e) => ((filters[key] = e.target.value), store.set(id + ':filters', filters), draw(true)) }, el('option', { value: '', text: label }), ...options.map(([v, t]) => el('option', { value: v, text: t })));
      select.value = options.some(([v]) => v === filters[key]) ? filters[key] : '';
      if (select.value !== filters[key]) filters[key] = '';
      return select;
    };
    function draw(force) {
      if (!data) return;
      const signature = JSON.stringify(data);
      if (!force && signature === drawn) return; // same facts: leave the page (and what is open) alone
      drawn = signature;
      const parts = [];
      if (data.counters?.length) parts.push(el('div', { class: 'dfk-counters' }, data.counters.map((c) => el('div', { class: 'dfk-counter' }, el('b', { text: c.value }), el('span', { text: c.label })))));
      const bullets = (data.summary || []).slice(0, 3);
      if (bullets.length) parts.push(el('ul', { class: 'dfk-summary', 'aria-label': 'Summary' }, bullets.map((b) => el('li', { text: b }))));
      const bar = el(
        'div',
        { class: 'dfk-bar' },
        pick('actor', 'Everyone', (data.actors || []).map((a) => [a.name, a.name + ' (' + a.count + ')'])),
        pick('role', 'Any role', (data.roles || []).map((r) => [r.id, r.id + ' (' + r.count + ')'])),
        (data.kinds || []).length
          ? el('span', { role: 'group', 'aria-label': 'Kind' }, [['', 'All']].concat(data.kinds.map((k) => [k.id, k.id])).map(([v, t]) => el('button', { class: 'dfk-btn', type: 'button', 'aria-pressed': String(filters.kind === v), text: t, onclick: () => ((filters.kind = v), store.set(id + ':filters', filters), draw(true)) })))
          : null
      );
      if (filters.kind && !(data.kinds || []).some((k) => k.id === filters.kind)) filters.kind = '';
      parts.push(bar);
      let any = 0;
      (data.groups || []).forEach((g, index) => {
        const entries = g.entries.filter((e) => (!filters.actor || e.actor === filters.actor) && (!filters.role || e.role === filters.role) && (!filters.kind || e.kind === filters.kind));
        if (!entries.length) return;
        any += entries.length;
        // The newest group starts open, and so does every match while a filter is on; the viewer's own choices win.
        const byDefault = index === 0 || !!(filters.actor || filters.role || filters.kind);
        const isOpen = opened.has(g.id) || (byDefault && !closed.has(g.id));
        const group = el(
          'details',
          {
            class: 'dfk-group',
            open: isOpen,
            ontoggle: (e) => {
              // Remember only what differs from the default.
              opened.delete(g.id);
              closed.delete(g.id);
              if (e.target.open !== byDefault) (e.target.open ? opened : closed).add(g.id);
              store.set(id + ':open', [...opened].slice(-200));
              store.set(id + ':closed', [...closed].slice(-200));
            },
          },
          el('summary', null, g.label, el('span', { text: entries.length + (entries.length === 1 ? ' entry' : ' entries') })),
          el(
            'ul',
            { class: 'dfk-entries' },
            entries.map((e) =>
              el(
                'li',
                { class: 'dfk-entry' },
                el('time', { datetime: e.at, text: e.time }),
                el('span', { class: 'dfk-avatar', style: 'background:hsl(' + hue(e.actor) + ' 45% 40%)', 'aria-hidden': 'true', text: e.initial }),
                el(
                  'div',
                  { class: 'dfk-what' },
                  el('span', { class: 'dfk-who', text: e.actor }),
                  e.role ? el('span', { class: 'dfk-role', text: e.role }) : null,
                  ' ' + e.verb + ' ',
                  e.record ? link(e.record.label, e.record.href) : null,
                  e.kind ? el('span', { class: 'dfk-chip', text: e.kind }) : null,
                  e.detail ? el('details', null, el('summary', { text: 'Details' }), el('div', { text: e.detail })) : null
                ),
                el('span', { class: 'dfk-n', text: e.number || '' })
              )
            )
          )
        );
        parts.push(group);
      });
      if (!any) parts.push(el('p', { class: 'dfk-empty', text: data.total ? 'Nothing matches these filters.' : 'Nothing happened in this period.' }));
      else if (data.dropped) parts.push(el('p', { class: 'dfk-muted', text: data.dropped + ' older entries are not shown.' }));
      root.replaceChildren(...parts);
    }
    return {
      update(next) {
        data = next;
        draw(false);
      },
    };
  }

  /**
   * Live workers: a grid of every worker's page and a focus view for one, with a moving pointer, click ripples,
   * a typing overlay and the current step's "why" as the caption. Watch only: nothing here can reach a worker.
   *   url: the server-sent events endpoint. Rows passed to update(): { identity, why?, screenshot?, status? }
   */
  function live(root, { url = '/live', title = (w) => w.identity } = {}) {
    root.classList.add('dfk');
    const tiles = new Map();
    let workers = [];
    let source = null;
    let focused = null;
    let retry = null;
    const grid = el('div', { class: 'dfk-grid' });
    const dialog = el('dialog', { class: 'dfk dfk-dialog dfk-focus', 'aria-label': 'Worker, live' });
    dialog.addEventListener('close', () => {
      focused = null;
      tiles.delete('focus:');
      connect();
    });
    document.body.append(dialog);
    const note = el('p', { class: 'dfk-empty', text: 'No workers yet.' });
    root.replaceChildren(grid, note);

    function makeTile(name, big) {
      const img = el('img', { alt: 'What ' + name + ' sees now' });
      const cursor = el('div', { class: 'dfk-cursor' });
      cursor.innerHTML = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M2 1l13 7-5.6 1.6L7.6 16z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
      const keys = el('div', { class: 'dfk-keys', 'aria-hidden': 'true' });
      const badge = el('span', { class: 'dfk-badge', 'data-mode': 'wait', text: 'waiting' });
      const screen = el('div', { class: 'dfk-screen', 'data-empty': true }, img, cursor, keys, badge);
      const name_ = el('strong', { text: name });
      const why = el('span', { class: 'dfk-why' });
      const cap = el('div', { class: 'dfk-cap' }, name_, why);
      const node = big ? el('div', null, screen, cap) : el('button', { class: 'dfk-tile', type: 'button', 'aria-label': 'Watch ' + name + ' live', onclick: () => focus(name) }, screen, cap);
      return { node, img, cursor, keys, badge, screen, why, name: name_, size: { w: 0, h: 0 }, gotFrame: 0, keyTimer: null };
    }
    const targets = (name) => [tiles.get(name), focused === name ? tiles.get('focus:') : null].filter(Boolean);

    const latest = new Map(); // worker -> the last frame / caption, for tiles that appear after the event
    const apply = (e, list) => {
      for (const t of list) {
        if (e.type === 'frame') {
          t.img.src = 'data:image/jpeg;base64,' + e.data;
          t.size = { w: e.w || t.size.w, h: e.h || t.size.h };
          t.gotFrame = Date.now();
          t.screen.removeAttribute('data-empty');
          t.badge.dataset.mode = 'live';
          t.badge.textContent = 'live';
        } else if (e.type === 'unavailable' || e.type === 'gone') {
          t.gotFrame = 0;
          fallback(t, workers.find((w) => w.identity === e.worker));
        } else if (e.type === 'caption') {
          t.why.textContent = e.why || '';
        } else if (e.type === 'pointer') {
          const w = e.w || t.size.w;
          const h = e.h || t.size.h;
          if (!w || !h) continue;
          // The image is letterboxed to the top-left: place the pointer on the picture, not on the box.
          const box = t.screen.getBoundingClientRect();
          const scale = Math.min(box.width / w, box.height / h);
          const left = e.x * scale;
          const top = e.y * scale;
          t.cursor.style.left = left + 'px';
          t.cursor.style.top = top + 'px';
          t.cursor.dataset.on = '';
          if (e.kind === 'click') {
            setTimeout(() => {
              const ripple = el('div', { class: 'dfk-ripple', style: 'left:' + left + 'px;top:' + top + 'px' });
              t.screen.append(ripple);
              setTimeout(() => ripple.remove(), 700);
            }, 380); // after the pointer has arrived
          }
        } else if (e.type === 'key') {
          t.keys.replaceChildren(el('b', { text: (e.field || 'typing') + ': ' }), e.text || '');
          t.keys.dataset.on = '';
          clearTimeout(t.keyTimer);
          t.keyTimer = setTimeout(() => t.keys.removeAttribute('data-on'), 2600);
        }
      }
    };
    function onEvent(e) {
      if (!e || !e.worker) return;
      if (e.type === 'frame' || e.type === 'caption') latest.set(e.worker + ':' + e.type, e);
      else if (e.type === 'unavailable' || e.type === 'gone') latest.delete(e.worker + ':frame');
      apply(e, targets(e.worker));
    }
    const replay = (name, t) => {
      for (const type of ['frame', 'caption']) if (latest.has(name + ':' + type)) apply(latest.get(name + ':' + type), [t]);
    };
    function fallback(t, w) {
      // No stream for this worker: show its latest screenshot instead, and say so.
      if (!t || Date.now() - t.gotFrame < 6000) return;
      if (w && w.screenshot) {
        const src = w.screenshot + (w.screenshot.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / 4000);
        if (t.img.dataset.shot !== src) {
          t.img.dataset.shot = src;
          t.img.src = src;
        }
        t.screen.removeAttribute('data-empty');
        t.badge.dataset.mode = 'shot';
        t.badge.textContent = 'snapshot';
      } else if (!t.gotFrame) {
        t.badge.dataset.mode = 'wait';
        t.badge.textContent = 'waiting';
      }
    }
    function connect() {
      clearTimeout(retry);
      if (source) source.close();
      source = null;
      // A hidden tab stops the stream; with nobody watching, the pages are no longer screencast at all.
      if (document.hidden || !window.EventSource) return;
      try {
        source = new EventSource(url + (focused ? (url.includes('?') ? '&' : '?') + 'focus=' + encodeURIComponent(focused) : ''));
        source.onmessage = (m) => {
          try {
            onEvent(JSON.parse(m.data));
          } catch {
            /* a partial event */
          }
        };
        source.onerror = () => {
          if (source) source.close();
          source = null;
          retry = setTimeout(connect, 5000);
        };
      } catch {
        source = null;
      }
    }
    function focus(name) {
      focused = name;
      const t = makeTile(name, true);
      tiles.set('focus:', t);
      replay(name, t);
      const small = tiles.get(name);
      if (small && !t.gotFrame) {
        t.why.textContent = small.why.textContent;
        fallback(t, workers.find((w) => String(w.identity) === name));
      }
      dialog.replaceChildren(el('div', { class: 'dfk-dh' }, el('strong', { text: name + ' · live' }), el('button', { class: 'dfk-btn', type: 'button', text: 'Back to all workers', onclick: () => dialog.close() })), el('div', { class: 'dfk-db' }, t.node));
      if (!dialog.open) dialog.showModal();
      connect();
    }
    document.addEventListener('visibilitychange', connect);
    connect();
    return {
      update(next) {
        workers = Array.isArray(next) ? next : [];
        const names = new Set(workers.map((w) => String(w.identity)));
        for (const w of workers) {
          const name = String(w.identity);
          let t = tiles.get(name);
          if (!t) {
            t = makeTile(name, false);
            tiles.set(name, t);
            grid.append(t.node); // appended once: tiles never reorder
            replay(name, t);
          }
          for (const x of targets(name)) {
            x.name.textContent = title(w) + (w.status ? ' · ' + w.status : '');
            if (w.why && !x.why.textContent) x.why.textContent = w.why;
            fallback(x, w);
          }
        }
        for (const [name, t] of tiles) if (name !== 'focus:' && !names.has(name)) (t.node.remove(), tiles.delete(name));
        note.hidden = workers.length > 0;
      },
      focus,
    };
  }

  /**
   * App coverage: headline numbers, a trend across waves, a heatmap per section, what was never used and what
   * was used but failed. "This wave" or "All waves", overall or one role; both choices are remembered.
   */
  function coverage(root, { id = 'coverage' } = {}) {
    root.classList.add('dfk');
    let data = null;
    let scope = store.get(id + ':scope', 'cumulative');
    let role = store.get(id + ':role', '');
    const scopes = [['wave', 'This wave'], ['cumulative', 'All waves']].map(([key, label]) =>
      el('button', { class: 'dfk-btn', type: 'button', text: label, 'data-scope': key, onclick: () => ((scope = key), store.set(id + ':scope', key), draw()) })
    );
    const roleSelect = el('select', { 'aria-label': 'Coverage for role', onchange: (e) => ((role = e.target.value), store.set(id + ':role', role), draw()) });
    const head = el('div', { class: 'dfk-counters' });
    const trend = el('div', { class: 'dfk-cov-trend', role: 'img' });
    const heat = el('div', { class: 'dfk-cov-heat' });
    const neverRoot = el('div');
    const failRoot = el('div');
    const neverNote = el('span', { class: 'dfk-muted' });
    const never = table(neverRoot, { id: id + ':never', search: true, empty: 'Everything known has been used.', columns: [
      { key: 'kind', label: 'Kind', filter: true },
      { key: 'name', label: 'Name' },
      { key: 'section', label: 'Section', filter: true },
      { key: 'route', label: 'Route' },
    ]});
    const failing = table(failRoot, { id: id + ':failing', empty: 'Nothing that was used has failed.', defaultSort: { key: 'failed', dir: 'desc' }, columns: [
      { key: 'name', label: 'Control' },
      { key: 'section', label: 'Section', filter: true },
      { key: 'route', label: 'Route' },
      { key: 'used', label: 'Used', type: 'number' },
      { key: 'failed', label: 'Failed', type: 'number' },
      { key: 'uiPermitted', label: 'UI allowed it', type: 'number' },
      { key: 'last', label: 'Last error' },
    ]});
    const none = el('p', { class: 'dfk-empty', text: 'No coverage recorded yet.' });
    const body = el('div', null,
      el('div', { class: 'dfk-bar' }, ...scopes, roleSelect),
      head, trend,
      el('h3', { class: 'dfk-h3', text: 'By section' }), heat,
      el('h3', { class: 'dfk-h3' }, 'Never used ', neverNote), neverRoot,
      el('h3', { class: 'dfk-h3', text: 'Used but failing' }), failRoot);
    root.replaceChildren(none, body);
    const pct = (r) => (r.pct == null ? '—' : r.pct + '%');
    const stat = (label, r, unit) =>
      el('div', { class: 'dfk-counter', 'data-level': label.toLowerCase() }, el('b', { text: pct(r) }),
        el('span', { text: label + ' · ' + (r.total ? r.covered + ' of ' + r.total : r.covered + ' ' + unit + ', total unknown') }));
    const cell = (r, label) => {
      const node = el('div', { class: 'dfk-cov-cell', title: label + ': ' + (r.total ? r.covered + ' of ' + r.total : 'none known') });
      if (r.total) {
        node.style.setProperty('--dfk-fill', String(Math.max(0.06, (r.pct || 0) / 100)));
        node.textContent = r.covered + '/' + r.total;
        if (!r.covered) node.dataset.untouched = '';
      } else node.textContent = '—';
      return node;
    };
    function draw() {
      body.hidden = !data;
      none.hidden = !!data;
      if (!data) return;
      for (const b of scopes) b.setAttribute('aria-pressed', String(b.dataset.scope === scope));
      const from = scope === 'wave' ? data.wave : data.cumulative;
      scopes[0].textContent = data.wave.name ? 'This wave (' + data.wave.name + ')' : 'This wave';
      const roles = Object.keys(from.roles || {}).sort();
      const signature = roles.join('\u0001');
      if (roleSelect.dataset.v !== signature) {
        roleSelect.dataset.v = signature;
        roleSelect.replaceChildren(el('option', { value: '', text: 'Everyone' }), ...roles.map((r) => el('option', { value: r, text: r })));
      }
      roleSelect.value = roles.includes(role) ? role : '';
      const s = (roleSelect.value && from.roles[roleSelect.value]) || from.overall;
      head.replaceChildren(stat('Pages', s.pages, 'visited'), stat('Controls used', s.controls, 'used'), stat('API endpoints', s.api, 'called'));
      const points = data.trend || [];
      trend.hidden = points.length < 2;
      trend.setAttribute('aria-label', 'Controls used per wave, cumulative: ' + points.map((t) => t.wave + ' ' + (t.cumulative.controls ?? '?') + '%').join(', '));
      trend.replaceChildren(el('span', { class: 'dfk-muted', text: 'Trend (controls used, all waves so far)' }),
        ...points.map((t) => {
          const bar = el('span', { class: 'dfk-cov-bar', title: t.wave + ': ' + (t.cumulative.controls ?? '?') + '% cumulative, ' + (t.controls ?? '?') + '% in the wave' });
          bar.style.height = Math.max(2, Math.round(((t.cumulative.controls || 0) / 100) * 28)) + 'px';
          return bar;
        }),
        el('span', { class: 'dfk-muted', text: points.length ? (points[0].cumulative.controls ?? '?') + '% → ' + (points[points.length - 1].cumulative.controls ?? '?') + '%' : '' }));
      heat.replaceChildren(
        el('div', { class: 'dfk-cov-row dfk-cov-headrow' }, el('span'), el('span', { text: 'Pages' }), el('span', { text: 'Controls' })),
        ...s.sections.map((x) =>
          el('div', { class: 'dfk-cov-row', 'data-section': x.section, 'data-untouched': x.untouched ? '' : null },
            el('span', { class: 'dfk-cov-name' }, x.section, x.untouched ? el('span', { class: 'dfk-chip dfk-cov-flag', text: 'untouched' }) : null),
            cell(x.pages, 'Pages'), cell(x.controls, 'Controls used'))));
      never.update(s.neverUsed);
      neverNote.textContent = s.neverUsedTotal > s.neverUsed.length ? '(first ' + s.neverUsed.length + ' of ' + s.neverUsedTotal + ')' : '';
      failing.update(s.failing);
    }
    draw();
    return {
      update(next) {
        data = next && next.cumulative ? next : null;
        draw();
      },
    };
  }

  window.DogfoodBoard = { table, findings, timeline, live, coverage, el };
})();
