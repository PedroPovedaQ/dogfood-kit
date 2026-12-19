// Watch workers live. The trusted side that holds the Playwright pages owns a hub: it screencasts each worker's
// page over CDP, and adds what the browser bridge knows (where the pointer went, what was typed into which field,
// why the worker is doing it). Viewers subscribe over server-sent events. Nothing travels the other way: a viewer
// can watch a worker, never drive it.

/**
 * @typedef {object} LiveEvent
 * @property {'frame'|'pointer'|'key'|'caption'|'gone'|'unavailable'|'hello'} type
 * @property {string} [worker]
 * @property {string} [data] Base64 JPEG (frame).
 * @property {number} [w] Viewport width in CSS pixels.
 * @property {number} [h] Viewport height in CSS pixels.
 * @property {number} [x] Pointer position in CSS pixels.
 * @property {number} [y]
 * @property {'move'|'click'} [kind]
 * @property {string} [label] What the pointer is on.
 * @property {string} [field] The field being typed into.
 * @property {string} [text] What was typed, masked when the field is secret.
 * @property {boolean} [secret]
 * @property {string} [why] The current step's reason.
 * @property {number} [at]
 */

const SECRET_NAME =
  /pass(word|code|phrase)?|secret|token|api[-_ ]?key|\bssn\b|social security|card ?(number|no)|\bcvv\b|\bcvc\b|\bpin\b|\botp\b|one[-_ ]time|routing|account (number|no)|\biban\b/i;
const SECRET_AUTOCOMPLETE = /password|one-time-code|cc-|bday/i;

/**
 * Is this field one whose typed value must never be shown? Judged from its attributes and label.
 * @param {{ type?: string|null, autocomplete?: string|null, name?: string|null, id?: string|null, label?: string|null, placeholder?: string|null }} field
 * @returns {boolean}
 */
export function looksSecret(field = {}) {
  if (String(field.type || '').toLowerCase() === 'password') return true;
  if (SECRET_AUTOCOMPLETE.test(String(field.autocomplete || ''))) return true;
  return [field.name, field.id, field.label, field.placeholder].some((v) => SECRET_NAME.test(String(v || '')));
}

/**
 * What a viewer may see of typed text: dots for a secret field, otherwise the redacted text, shortened.
 * @param {unknown} text
 * @param {{ secret?: boolean, redact?: (text: string) => string, max?: number }} [options]
 * @returns {string}
 */
export function maskTyped(text, { secret = false, redact = String, max = 80 } = {}) {
  const s = String(text ?? '');
  if (secret) return '•'.repeat(Math.min(Math.max(s.length, 1), 8));
  const shown = String(redact(s)).replace(/\s+/g, ' ');
  return shown.length > max ? shown.slice(0, max - 1) + '…' : shown;
}

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').slice(0, n);
const NAME = /^[a-z0-9][\w-]{0,40}$/i;

/**
 * A hub for live views of worker pages.
 *
 * @param {object} [options]
 * @param {number} [options.fps] Frames per second for a worker being watched closely (default 4).
 * @param {number} [options.totalFps] Frames per second shared by all workers in a grid (default 12).
 * @param {number} [options.quality] JPEG quality, 1 to 100 (default 45).
 * @param {number} [options.maxWidth]
 * @param {number} [options.maxHeight]
 * @param {(text: string) => string} [options.redact] Applied to every label, caption and typed text.
 * @param {() => number} [options.now]
 */
export function liveHub({
  fps = 4,
  totalFps = 12,
  quality = 45,
  maxWidth = 960,
  maxHeight = 640,
  redact = String,
  now = Date.now,
} = {}) {
  /** @type {Map<string, { page: any, cdp: any, starting: Promise<void>|null, frame: LiveEvent|null, caption: LiveEvent|null, unavailable: boolean }>} */
  const workers = new Map();
  /** @type {Set<{ send: (e: LiveEvent) => void, focus: string|null, last: Map<string, number> }>} */
  const viewers = new Set();
  const safe = (text, n) => clip(redact(String(text ?? '')), n);

  function deliver(event) {
    for (const viewer of viewers) {
      if (event.type === 'frame') {
        // A viewer watching one worker gets it at full rate; in a grid everyone shares the total.
        const rate =
          viewer.focus === event.worker ? fps : Math.min(fps, totalFps / Math.max(1, workers.size));
        const last = viewer.last.get(event.worker) || 0;
        if (event.at - last < 1000 / rate - 5) continue;
        viewer.last.set(event.worker, event.at);
      }
      try {
        viewer.send(event);
      } catch {
        viewers.delete(viewer);
      }
    }
  }

  async function start(name) {
    const w = workers.get(name);
    if (!w || w.cdp || w.starting || w.unavailable || !viewers.size) return;
    w.starting = (async () => {
      try {
        if (w.page.isClosed?.()) throw Error('closed');
        const cdp = await w.page.context().newCDPSession(w.page);
        cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
          cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
          const frame = {
            type: 'frame',
            worker: name,
            data,
            w: Math.round(metadata?.deviceWidth || 0),
            h: Math.round(metadata?.deviceHeight || 0),
            at: now(),
          };
          w.frame = frame;
          deliver(frame);
        });
        await cdp.send('Page.startScreencast', { format: 'jpeg', quality, maxWidth, maxHeight, everyNthFrame: 1 });
        w.cdp = cdp;
      } catch {
        // Not Chromium, or the page is gone: viewers fall back to the latest screenshot.
        w.unavailable = true;
        deliver({ type: 'unavailable', worker: name, at: now() });
      } finally {
        w.starting = null;
      }
    })();
    await w.starting;
  }

  async function stop(name) {
    const w = workers.get(name);
    if (!w?.cdp) return;
    const cdp = w.cdp;
    w.cdp = null;
    await cdp.send('Page.stopScreencast').catch(() => {});
    await cdp.detach().catch(() => {});
  }

  const hub = {
    /** How many viewers are connected. Emitters can skip their work when nobody is watching. */
    get watching() {
      return viewers.size;
    },
    /** Names of the workers that have a page attached. */
    workers: () => [...workers.keys()],

    /**
     * Attach (or replace) a worker's page. Screencasting only runs while somebody is watching.
     * @param {string} worker
     * @param {any} page A Playwright Page.
     */
    async attach(worker, page) {
      if (!NAME.test(worker)) throw Error('invalid worker name');
      const known = workers.get(worker);
      if (known?.page === page) return;
      if (known) await stop(worker);
      workers.set(worker, { page, cdp: null, starting: null, frame: null, caption: known?.caption || null, unavailable: false });
      page.once?.('close', () => {
        if (workers.get(worker)?.page === page) hub.detach(worker);
      });
      await start(worker);
    },
    async detach(worker) {
      await stop(worker);
      if (workers.delete(worker)) deliver({ type: 'gone', worker, at: now() });
    },

    /** The pointer moved to, or clicked, a point in the page (CSS pixels of the viewport). */
    pointer(worker, { x, y, kind = 'move', label = '', w = 0, h = 0 }) {
      if (!viewers.size || !Number.isFinite(x) || !Number.isFinite(y)) return;
      deliver({
        type: 'pointer',
        worker,
        x: Math.round(x),
        y: Math.round(y),
        w: Math.round(w) || undefined,
        h: Math.round(h) || undefined,
        kind: kind === 'click' ? 'click' : 'move',
        label: safe(label, 80),
        at: now(),
      });
    },
    /** Text went into a field, or a key was pressed. Secret fields show dots. */
    key(worker, { field = '', text = '', secret = false }) {
      if (!viewers.size) return;
      const hidden = secret || looksSecret({ label: field });
      deliver({
        type: 'key',
        worker,
        field: safe(field, 60),
        text: maskTyped(text, { secret: hidden, redact }),
        secret: hidden,
        at: now(),
      });
    },
    /** Why the worker is doing its current step. Kept, so a viewer who joins later sees it. */
    caption(worker, why) {
      const event = { type: 'caption', worker, why: safe(why, 200), at: now() };
      const w = workers.get(worker);
      if (w) w.caption = event;
      deliver(event);
    },

    /**
     * Subscribe to events. Returns the function that unsubscribes.
     * @param {(event: LiveEvent) => void} send
     * @param {{ focus?: string|null }} [options]
     */
    subscribe(send, { focus = null } = {}) {
      const viewer = { send, focus: focus && NAME.test(focus) ? focus : null, last: new Map() };
      viewers.add(viewer);
      send({ type: 'hello', at: now() });
      for (const [name, w] of workers) {
        if (w.caption) send(w.caption);
        if (w.unavailable) send({ type: 'unavailable', worker: name, at: now() });
        else if (w.frame) send(w.frame);
        void start(name);
      }
      return () => {
        viewers.delete(viewer);
        if (!viewers.size) for (const name of workers.keys()) void stop(name);
      };
    },

    /**
     * Serve the stream as server-sent events. Mount it on a GET route of a loopback server.
     * @param {import('node:http').IncomingMessage} req
     * @param {import('node:http').ServerResponse} res
     */
    sse(req, res) {
      if (req.method !== 'GET') return void res.writeHead(405).end();
      let focus = null;
      try {
        focus = new URL(req.url || '/', 'http://x').searchParams.get('focus');
      } catch {
        /* no focus */
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      const off = hub.subscribe(
        (event) => {
          if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
        },
        { focus }
      );
      const ping = setInterval(() => res.writableEnded || res.write(': ping\n\n'), 20000);
      ping.unref?.();
      const done = () => {
        clearInterval(ping);
        off();
      };
      req.on('close', done);
      res.on('close', done);
    },

    /** An emitter bound to one worker, for the browser bridge (`makeOps({ live })`). */
    for(worker) {
      return {
        get watching() {
          return viewers.size > 0;
        },
        attach: (page) => hub.attach(worker, page),
        pointer: (p) => hub.pointer(worker, p),
        key: (k) => hub.key(worker, k),
        caption: (why) => hub.caption(worker, why),
      };
    },

    async close() {
      for (const name of [...workers.keys()]) await stop(name);
      workers.clear();
      viewers.clear();
    },
  };
  return hub;
}

/**
 * Relay another process's live stream (for a board that runs apart from the process holding the pages).
 * GET only; the upstream URL and headers are fixed by you, never by the viewer.
 * @param {string} url The upstream `hub.sse` endpoint, on loopback.
 * @param {{ headers?: Record<string, string>, fetchImpl?: typeof fetch }} [options]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function relayLive(url, { headers = {}, fetchImpl = fetch } = {}) {
  const upstream = new URL(url);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(upstream.hostname)) throw Error('live relay is loopback only');
  return async (req, res) => {
    if (req.method !== 'GET') return void res.writeHead(405).end();
    const abort = new AbortController();
    req.on('close', () => abort.abort());
    const target = new URL(upstream);
    try {
      const focus = new URL(req.url || '/', 'http://x').searchParams.get('focus');
      if (focus && NAME.test(focus)) target.searchParams.set('focus', focus);
    } catch {
      /* no focus */
    }
    try {
      const r = await fetchImpl(target, { headers, signal: abort.signal });
      if (!r.ok || !r.body) throw Error('upstream');
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      for await (const chunk of r.body) if (!res.writableEnded) res.write(chunk);
      res.end();
    } catch {
      if (!res.headersSent) res.writeHead(503);
      res.end();
    }
  };
}
