// The process a worker's browser script runs in (started by worker-browser.mjs, one per call). It holds no secret
// and can read no file: the daemon starts it with an empty environment, `--permission` (file reads only of this
// file, no writes, no child processes, no worker threads) and `--disallow-code-generation-from-strings`.
// Inside, the script runs in a vm context whose only way out is a string-in / string-out bridge: every value that
// crosses is JSON, no object of this realm is ever handed to the script, so `x.constructor.constructor('return
// process')()` has nothing to start from (and code generation from strings is off on both sides anyway).
// The facade looks like the Playwright subset the guide documents (P, page.goto, getByRole..., snap, shot, issues,
// print, api GET), but every action is a named operation the daemon carries out for this worker's own identity.
import vm from 'node:vm';

const BOOT = String.raw`(function (bridge, setResolver, initJson, main) {
  'use strict';
  const parse = JSON.parse, stringify = JSON.stringify, P_ = Promise, E_ = Error, isArray = Array.isArray, RE = RegExp, keys = Object.keys, D_ = Date;
  const init = parse(initJson);
  const pending = new Map();
  const urls = {};
  const issueBox = {};
  let seq = 0;
  setResolver(function (id, payload) {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    let r;
    try { r = parse(payload); } catch (e) { p.rej(new E_('bad reply from the daemon')); return; }
    if (r.h !== undefined && r.url !== undefined) urls[r.h] = r.url;
    if (r.h !== undefined && r.issues) (issueBox[r.h] = issueBox[r.h] || []).push(...r.issues);
    if (r.ok) p.res(r.value); else p.rej(new E_(String(r.error)));
  });
  function enc(v, depth) {
    depth = depth || 0;
    if (depth > 8) return null;
    if (v instanceof RE) return { __re: v.source, flags: v.flags };
    if (v instanceof Loc) return { __chain: v.__c };
    if (v instanceof D_) return v.toISOString();
    if (isArray(v)) return v.map((x) => enc(x, depth + 1));
    if (v && typeof v === 'object') { const o = {}; for (const k of keys(v)) o[k] = enc(v[k], depth + 1); return o; }
    if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') return null;
    return v;
  }
  function call(op, args) {
    return new P_((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); bridge(op, stringify(enc(args)), id); });
  }
  function sync(op, args) {
    const r = parse(bridge(op, stringify(enc(args)), 0));
    if (!r.ok) throw new E_(String(r.error));
    return r.value;
  }
  const fmt = (x) => {
    if (typeof x === 'string') return x;
    if (x instanceof E_) return String(x.stack || x.message);
    try { const s = stringify(x, null, 1); return s === undefined ? String(x) : s; } catch (e) { return String(x); }
  };
  const print = (...a) => { sync('print', a.map(fmt).join(' ')); };

  // Locators: a chain of named steps, resolved by the daemon on this worker's page.
  function Loc(h, chain) { this.__h = h; this.__c = chain; }
  const BUILD = ['getByRole', 'getByLabel', 'getByText', 'getByTestId', 'getByPlaceholder', 'getByAltText', 'getByTitle', 'locator', 'first', 'last', 'nth', 'filter', 'and', 'or'];
  const ACT = ['click', 'dblclick', 'fill', 'type', 'pressSequentially', 'press', 'check', 'uncheck', 'setChecked', 'selectOption', 'hover', 'focus', 'blur', 'clear',
    'scrollIntoViewIfNeeded', 'setInputFiles', 'waitFor', 'count', 'textContent', 'innerText', 'inputValue', 'isVisible', 'isHidden', 'isEnabled', 'isDisabled',
    'isChecked', 'isEditable', 'getAttribute', 'allTextContents', 'allInnerTexts', 'ariaSnapshot', 'boundingBox'];
  for (const m of BUILD) Loc.prototype[m] = function (...a) { return new Loc(this.__h, this.__c.concat([{ m, a: enc(a) }])); };
  for (const m of ACT) Loc.prototype[m] = function (...a) { return call('loc', { h: this.__h, chain: this.__c, act: m, args: a }); };
  for (const m of ['evaluate', 'evaluateAll']) Loc.prototype[m] = function () {
    throw new E_('DOM callbacks unavailable. Use allInnerTexts(), allTextContents(), count() or nth(i).getAttribute(name).');
  };
  Loc.prototype.all = async function () { const n = await this.count(); const out = []; for (let i = 0; i < n; i++) out.push(this.nth(i)); return out; };

  function Page(h) {
    this.__h = h;
    const go = (act) => (...args) => call('page', { h, act, args });
    this.keyboard = { press: go('keyboard.press'), type: go('keyboard.type'), down: go('keyboard.down'), up: go('keyboard.up'), insertText: go('keyboard.insertText') };
    this.mouse = { wheel: go('mouse.wheel') };
  }
  for (const m of BUILD.slice(0, 8)) Page.prototype[m] = function (...a) { return new Loc(this.__h, [{ m, a: enc(a) }]); };
  for (const m of ['goto', 'reload', 'goBack', 'goForward', 'waitForTimeout', 'waitForLoadState', 'waitForURL', 'setViewportSize', 'title', 'waitForSelector'])
    Page.prototype[m] = function (...args) { return call('page', { h: this.__h, act: m, args }); };
  Page.prototype.url = function () { return urls[this.__h] || ''; };
  Page.prototype.viewportSize = function () { return null; };
  Page.prototype.isClosed = function () { return false; };
  /** A download: armed before the click (Promise.all([page.waitForEvent('download'), button.click()])); the daemon saves it. */
  Page.prototype.waitForEvent = function (ev, o) {
    if (ev !== 'download') return P_.reject(new E_('only waitForEvent("download") is available'));
    return call('page', { h: this.__h, act: 'waitForDownload', args: [o || {}] }).then((d) => ({
      suggestedFilename: () => d.suggested,
      saveAs: () => P_.resolve(d),
      path: () => P_.resolve(d.file),
      info: d,
    }));
  };
  for (const m of ['evaluate', 'evaluateHandle', 'context', 'route', 'exposeFunction', 'addInitScript', 'setContent', 'content', '$', '$$', '$eval', '$$eval', 'screenshot', 'pdf', 'request'])
    Page.prototype[m] = function () { throw new E_('page.' + m + ' is not available to workers: use the page through its UI (getByRole..., snap, shot)'); };

  const P = (email, opts) => call('open', { email: email == null ? null : String(email), opts: opts || {} }).then((r) => new Page(r));
  const snap = (page, sel, max, o) => call('snap', { h: page && page.__h, sel, max, o });
  const text = (page, sel) => call('text', { h: page && page.__h, sel });
  const shot = (page, name) => call('shot', { h: page && page.__h, name });
  const issues = (page) => { const h = page && page.__h; const out = issueBox[h] || []; issueBox[h] = []; return [...new Set(out)].slice(0, 8); };
  const api = (method, path, _email, body) => call('api', { method, path, body: body === undefined ? null : body });
  const status = (t) => { sync('status', String(t)); };
  const log = (_who, t) => { sync('log', String(t === undefined ? _who : t)); };
  const uploads = () => call('uploads', {});
  const offset = init.offset || 0;
  const lib = Object.freeze({ now: () => new D_(D_.now() + offset), WEB: init.WEB, ALT: init.ALT });
  const nope = (what) => new Proxy({}, { get() { throw new E_(what + ' is not available to workers'); } });
  const fs = nope('fs (files: shot() for screenshots, the download helper for exports, uploads() for documents: the ones you were given and the ones you downloaded)');
  const done = (o) => { bridge('__done', stringify(o), 0); };
  let r;
  try {
    r = main(P, snap, shot, issues, print, text, api, log, status, init.state || {}, lib, init.WEB, init.ALT, uploads, fs, {});
  } catch (e) { done({ error: String((e && e.stack) || e) }); return; }
  P_.resolve(r).then((v) => { if (v !== undefined) print(v); done({ ok: true }); }, (e) => done({ error: String((e && e.stack) || e) }));
})`;

const PARAMS =
  'P, snap, shot, issues, print, text, api, log, status, state, lib, WEB, ALT, uploads, fs, pages';

let resolver = null;
let finished = false;
function send(m) {
  if (process.connected) process.send(m);
}
process.on('message', (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'result' && resolver && typeof msg.id === 'number' && typeof msg.payload === 'string') {
    resolver(msg.id, msg.payload);
    return;
  }
  if (msg.type !== 'run' || typeof msg.code !== 'string' || typeof msg.init !== 'string') return;
  const ctx = vm.createContext({}, { name: 'worker', codeGeneration: { strings: false, wasm: false } });
  const syncOps = new Set(['print', 'status', 'log']);
  // The only function of this realm the script's realm ever holds. It takes strings, returns strings, never throws.
  const bridge = function (op, args, id) {
    try {
      if (
        typeof op !== 'string' ||
        typeof args !== 'string' ||
        typeof id !== 'number' ||
        args.length > 2_000_000
      )
        return '{"ok":false,"error":"bad call"}';
      if (finished) return '{"ok":false,"error":"this call is over"}';
      if (op === '__done') {
        finished = true;
        send({ type: 'done', payload: args });
        return '{"ok":true}';
      }
      if (syncOps.has(op)) {
        send({ type: 'sync', op, payload: args });
        return '{"ok":true,"value":null}';
      }
      send({ type: 'op', id, op, payload: args });
      return '{"ok":true,"value":null}';
    } catch {
      return '{"ok":false,"error":"bridge"}';
    }
  };
  const setResolver = function (fn) {
    if (!resolver && typeof fn === 'function') resolver = fn;
  };
  let main;
  try {
    main = new vm.Script(`'use strict';(async function (${PARAMS}) {\n${msg.code}\n})`, {
      filename: 'worker-script.js',
    }).runInContext(ctx, { timeout: 5000 });
  } catch (e) {
    finished = true;
    send({
      type: 'done',
      payload: JSON.stringify({
        error: `script does not compile: ${String(e?.message || e).split('\n')[0]}`,
      }),
    });
    return;
  }
  const boot = new vm.Script(BOOT, { filename: 'worker-facade.js' }).runInContext(ctx);
  try {
    boot(bridge, setResolver, msg.init, main);
  } catch (e) {
    finished = true;
    send({ type: 'done', payload: JSON.stringify({ error: String(e?.message || e).split('\n')[0] }) });
  }
});
send({ type: 'ready' });
