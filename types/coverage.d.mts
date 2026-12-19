/**
 * A URL or path as a route pattern: `/loads/123?tab=2` becomes `/loads/:id`. `patterns` (strings or `{ path }`,
 * with `:name` for one segment and a trailing `*` for the rest) win, most specific first; otherwise record ids
 * (digits, UUIDs, long hex, ULIDs) become `:id`. A hash router's `#/path` is read as the path.
 *
 * @param {string} input
 * @param {(string | { path: string })[]} [patterns]
 * @param {{ hash?: boolean }} [options] `hash: false` ignores `#/…` (API paths).
 */
export function normalizeRoute(input: string, patterns?: (string | {
    path: string;
})[], { hash }?: {
    hash?: boolean;
}): any;
/**
 * The stable identity of a control: its `data-testid` when it has one, else role + accessible name + route.
 * Digits are folded (`row-12` and `row-40` are one control) so a list does not become a thousand controls.
 *
 * @param {{ testid?: string | null, role?: string | null, name?: string | null, route?: string | null }} control
 */
export function controlKey({ testid, role, name, route }: {
    testid?: string | null;
    role?: string | null;
    name?: string | null;
    route?: string | null;
}): string;
/**
 * Add coverage states together: counts are summed, sets are joined. Used for "cumulative across waves".
 * @param {...any} states
 */
export function mergeCoverage(...states: any[]): {
    v: number;
    wave: string;
    started: string;
    updated: string;
    roles: {};
};
/**
 * The universe in one shape. Routes are strings or `{ path, app?, section?, area?, roles?, example? }`; API routes
 * `"GET /api/loads/:id"` or `{ method, path, roles? }`; controls `{ key | (testid, role, name, route), roles? }`.
 * No `roles` means every role.
 */
export function normalizeUniverse(universe?: {}): {
    routes: any[];
    api: any[];
    controls: any[];
};
/**
 * What the universe has that the workers never touched, and what they touched that the universe does not list.
 * `role` narrows both sides to one role.
 */
export function diffUniverse(state: any, universe: any, { role }?: {
    role?: any;
}): {
    routes: any[];
    api: any[];
    controls: any[];
    visited: Set<string>;
    called: Set<string>;
    neverVisited: any[];
    neverCalled: any[];
    neverUsed: any[];
    unlistedRoutes: string[];
    unlistedApi: string[];
};
/**
 * Coverage at three levels (pages, controls used, API endpoints), overall and per role. A level without a known
 * denominator has `pct: null`: unknown is never shown as 0% or 100%. Controls always have one: everything the
 * crawl listed plus everything the workers saw rendered.
 */
export function scoreCoverage(state: any, universe?: {}): {
    overall: {
        pages: {
            visited: number;
            covered: any;
            total: any;
            pct: number;
        };
        controls: {
            covered: any;
            total: any;
            pct: number;
        };
        api: {
            called: number;
            ok: number;
            covered: any;
            total: any;
            pct: number;
        };
        sections: {
            section: any;
            pages: {
                covered: any;
                total: any;
                pct: number;
            };
            controls: {
                covered: any;
                total: any;
                pct: number;
            };
            untouched: boolean;
        }[];
        neverUsed: {
            routes: {
                route: any;
                section: any;
                area: any;
                roles: any;
            }[];
            controls: {
                key: any;
                name: any;
                role: any;
                route: any;
                section: any;
            }[];
            api: any[];
        };
        failing: {
            key: any;
            name: any;
            role: any;
            route: any;
            section: any;
            used: any;
            failed: any;
            uiPermitted: any;
            last: any;
        }[];
        unlisted: {
            routes: string[];
            api: string[];
        };
    };
    roles: any;
};
/** Every wave's stored state in the folder, oldest first. */
export function readWaves(dir: any): any[];
/**
 * "This wave" and "cumulative across waves" with a trend, from the wave files in the run folder.
 * @param {{ dir: string, universe?: any, wave?: string | null }} options `wave` defaults to the newest.
 */
export function coverageReport({ dir, universe, wave }: {
    dir: string;
    universe?: any;
    wave?: string | null;
}): {
    wave: {
        overall: {
            pages: {
                visited: number;
                covered: any;
                total: any;
                pct: number;
            };
            controls: {
                covered: any;
                total: any;
                pct: number;
            };
            api: {
                called: number;
                ok: number;
                covered: any;
                total: any;
                pct: number;
            };
            sections: {
                section: any;
                pages: {
                    covered: any;
                    total: any;
                    pct: number;
                };
                controls: {
                    covered: any;
                    total: any;
                    pct: number;
                };
                untouched: boolean;
            }[];
            neverUsed: {
                routes: {
                    route: any;
                    section: any;
                    area: any;
                    roles: any;
                }[];
                controls: {
                    key: any;
                    name: any;
                    role: any;
                    route: any;
                    section: any;
                }[];
                api: any[];
            };
            failing: {
                key: any;
                name: any;
                role: any;
                route: any;
                section: any;
                used: any;
                failed: any;
                uiPermitted: any;
                last: any;
            }[];
            unlisted: {
                routes: string[];
                api: string[];
            };
        };
        roles: any;
        name: any;
        started: any;
        updated: any;
    };
    cumulative: {
        overall: {
            pages: {
                visited: number;
                covered: any;
                total: any;
                pct: number;
            };
            controls: {
                covered: any;
                total: any;
                pct: number;
            };
            api: {
                called: number;
                ok: number;
                covered: any;
                total: any;
                pct: number;
            };
            sections: {
                section: any;
                pages: {
                    covered: any;
                    total: any;
                    pct: number;
                };
                controls: {
                    covered: any;
                    total: any;
                    pct: number;
                };
                untouched: boolean;
            }[];
            neverUsed: {
                routes: {
                    route: any;
                    section: any;
                    area: any;
                    roles: any;
                }[];
                controls: {
                    key: any;
                    name: any;
                    role: any;
                    route: any;
                    section: any;
                }[];
                api: any[];
            };
            failing: {
                key: any;
                name: any;
                role: any;
                route: any;
                section: any;
                used: any;
                failed: any;
                uiPermitted: any;
                last: any;
            }[];
            unlisted: {
                routes: string[];
                api: string[];
            };
        };
        roles: any;
        waves: number;
    };
    trend: {
        cumulative: {
            pages: any;
            controls: any;
            api: any;
        };
        pages: any;
        controls: any;
        api: any;
        wave: any;
        at: any;
    }[];
};
/**
 * One or two places this role can reach and nobody has used, as short sentences for a standup. Rotates with
 * `seed` so the same two are not named to everyone. Returns '' when there is nothing to say.
 *
 * @param {ReturnType<typeof scoreCoverage>} score Usually the cumulative score.
 * @param {string} role
 * @param {{ max?: number, seed?: number, scope?: string }} [options]
 */
export function coverageHint(score: ReturnType<typeof scoreCoverage>, role: string, { max, seed, scope }?: {
    max?: number;
    seed?: number;
    scope?: string;
}): string;
/**
 * Record coverage for one wave in `<dir>/waves/<wave>.json`. `for({ worker, role, app })` gives the browser layer
 * a tracker: pass it to `makeOps({ coverage })` or `browserActions({ coverage })` and it fills in by itself.
 *
 * @param {object} options
 * @param {string} options.dir The run's coverage folder.
 * @param {string} [options.wave]
 * @param {any[]} [options.routes] Route patterns (the universe's routes).
 * @param {any[]} [options.apiRoutes] API route patterns (the universe's API routes).
 * @param {RegExp} [options.api] Which request paths are the app's API. Default `/api/…`.
 * @param {Record<string, string>} [options.bases] Path an app is served under, by app name: `{ driver: '/driver' }`.
 * @param {number} [options.maxScan] Controls read per page look.
 * @param {number} [options.saveMs] How long changes wait before they are written.
 * @param {() => Date} [options.now]
 */
export function createCoverage({ dir, wave, routes, apiRoutes, api, bases, maxScan, saveMs, now }: {
    dir: string;
    wave?: string;
    routes?: any[];
    apiRoutes?: any[];
    api?: RegExp;
    bases?: Record<string, string>;
    maxScan?: number;
    saveMs?: number;
    now?: () => Date;
}): {
    file: string;
    wave: string;
    for: ({ worker, role, app }?: {
        worker?: string;
        role?: any;
        app?: string;
    }) => {
        worker: string;
        role: any;
        /** A page the worker is on. */
        visit(url: any): any;
        /** Controls rendered on a page the worker looked at. */
        seen(route: any, controls: any): void;
        /** A control the worker clicked, filled, selected or submitted. Returns its key. */
        used(route: any, control: any): any;
        /**
         * A use that the app refused or failed.
         * @param {string | null} key
         * @param {{ status?: number, method?: string, route?: string, uiPermitted?: boolean }} [failure]
         */
        outcome(key: string | null, { status, method, route, uiPermitted }?: {
            status?: number;
            method?: string;
            route?: string;
            uiPermitted?: boolean;
        }): void;
        /** One API call the app made. */
        api(method: any, url: any, status: any): void;
        /** Follow a Playwright page: its navigations and the API calls it makes. Safe to call again. */
        attach(page: any): void;
        /** Read the rendered controls of a page. Never throws, never clicks. */
        scan(page: any): Promise<void>;
        /** Note that the worker is about to use `target` (a locator). Returns the control's key, or null. */
        use(page: any, target: any): Promise<any>;
    };
    /** The wave's state so far (live object: do not change it). */
    state: () => {
        v: number;
        wave: string;
        started: string;
        updated: string;
        roles: {};
    };
    save: () => void;
    /** This wave and all waves, scored against `universe`. Writes pending changes first. */
    report(universe?: {
        routes: any[];
        api: any[];
    }): {
        wave: {
            overall: {
                pages: {
                    visited: number;
                    covered: any;
                    total: any;
                    pct: number;
                };
                controls: {
                    covered: any;
                    total: any;
                    pct: number;
                };
                api: {
                    called: number;
                    ok: number;
                    covered: any;
                    total: any;
                    pct: number;
                };
                sections: {
                    section: any;
                    pages: {
                        covered: any;
                        total: any;
                        pct: number;
                    };
                    controls: {
                        covered: any;
                        total: any;
                        pct: number;
                    };
                    untouched: boolean;
                }[];
                neverUsed: {
                    routes: {
                        route: any;
                        section: any;
                        area: any;
                        roles: any;
                    }[];
                    controls: {
                        key: any;
                        name: any;
                        role: any;
                        route: any;
                        section: any;
                    }[];
                    api: any[];
                };
                failing: {
                    key: any;
                    name: any;
                    role: any;
                    route: any;
                    section: any;
                    used: any;
                    failed: any;
                    uiPermitted: any;
                    last: any;
                }[];
                unlisted: {
                    routes: string[];
                    api: string[];
                };
            };
            roles: any;
            name: any;
            started: any;
            updated: any;
        };
        cumulative: {
            overall: {
                pages: {
                    visited: number;
                    covered: any;
                    total: any;
                    pct: number;
                };
                controls: {
                    covered: any;
                    total: any;
                    pct: number;
                };
                api: {
                    called: number;
                    ok: number;
                    covered: any;
                    total: any;
                    pct: number;
                };
                sections: {
                    section: any;
                    pages: {
                        covered: any;
                        total: any;
                        pct: number;
                    };
                    controls: {
                        covered: any;
                        total: any;
                        pct: number;
                    };
                    untouched: boolean;
                }[];
                neverUsed: {
                    routes: {
                        route: any;
                        section: any;
                        area: any;
                        roles: any;
                    }[];
                    controls: {
                        key: any;
                        name: any;
                        role: any;
                        route: any;
                        section: any;
                    }[];
                    api: any[];
                };
                failing: {
                    key: any;
                    name: any;
                    role: any;
                    route: any;
                    section: any;
                    used: any;
                    failed: any;
                    uiPermitted: any;
                    last: any;
                }[];
                unlisted: {
                    routes: string[];
                    api: string[];
                };
            };
            roles: any;
            waves: number;
        };
        trend: {
            cumulative: {
                pages: any;
                controls: any;
                api: any;
            };
            pages: any;
            controls: any;
            api: any;
            wave: any;
            at: any;
        }[];
    };
};
/**
 * Discover the denominator: sign in as each role, open every known route and list the controls it renders.
 * Nothing is clicked or typed, and by default every request that is not a read is refused, so a page cannot
 * write while it loads. A route with a parameter needs an `example` to be opened.
 *
 * @param {object} options
 * @param {{ role: string, app?: string, base?: string, open: () => Promise<any>, close?: (page: any) => Promise<void> | void }[]} options.roles
 *   `open()` returns that role's signed-in Playwright page.
 * @param {any[]} options.routes The universe's routes.
 * @param {string} [options.base] Origin to open routes on, when a role has none.
 * @param {Record<string, string>} [options.bases] Path an app is served under, by app name.
 * @param {number} [options.settleMs]
 * @param {number} [options.timeout]
 * @param {boolean} [options.readOnly] Refuse non-GET requests while crawling. Default true.
 * @param {number} [options.maxScan] Controls read per page.
 * @param {(event: { role: string, route: string, status: string }) => void} [options.onProgress]
 */
export function crawlCoverage({ roles, routes, base, bases, settleMs, timeout, readOnly, maxScan, onProgress }: {
    roles: {
        role: string;
        app?: string;
        base?: string;
        open: () => Promise<any>;
        close?: (page: any) => Promise<void> | void;
    }[];
    routes: any[];
    base?: string;
    bases?: Record<string, string>;
    settleMs?: number;
    timeout?: number;
    readOnly?: boolean;
    maxScan?: number;
    onProgress?: (event: {
        role: string;
        route: string;
        status: string;
    }) => void;
}): Promise<{
    controls: any[];
    reached: {};
    unreachable: ({
        role: string;
        route: any;
        landed: any;
        error?: undefined;
    } | {
        role: string;
        route: any;
        landed: any;
        error: string;
    })[];
    skipped: {
        role: string;
        route: any;
        reason: string;
    }[];
    at: string;
}>;
/**
 * Fold a crawl into the universe: its controls become the inventory, and a route that listed no roles is
 * narrowed to the roles that really reached it.
 */
export function applyCrawl(universe: any, crawl: any): {
    routes: {
        path: any;
        app: any;
        section: any;
        area: any;
        example: any;
        roles: any;
    }[];
    api: {
        method: any;
        path: any;
        roles: any;
    }[];
    controls: any[];
    crawled: any;
};
/** A coverage report reduced to what the board shows: numbers and short labels, long lists capped. */
export function cleanCoverage(report: any, { limit }?: {
    limit?: number;
}): {
    wave: {
        overall: {
            pages: {
                covered: any;
                total: any;
                pct: any;
            };
            controls: {
                covered: any;
                total: any;
                pct: any;
            };
            api: {
                covered: any;
                total: any;
                pct: any;
            };
            sections: any[];
            neverUsed: any[];
            neverUsedTotal: number;
            failing: any[];
        };
        roles: {
            [k: string]: {
                pages: {
                    covered: any;
                    total: any;
                    pct: any;
                };
                controls: {
                    covered: any;
                    total: any;
                    pct: any;
                };
                api: {
                    covered: any;
                    total: any;
                    pct: any;
                };
                sections: any[];
                neverUsed: any[];
                neverUsedTotal: number;
                failing: any[];
            };
        };
        name: string;
    };
    cumulative: {
        overall: {
            pages: {
                covered: any;
                total: any;
                pct: any;
            };
            controls: {
                covered: any;
                total: any;
                pct: any;
            };
            api: {
                covered: any;
                total: any;
                pct: any;
            };
            sections: any[];
            neverUsed: any[];
            neverUsedTotal: number;
            failing: any[];
        };
        roles: {
            [k: string]: {
                pages: {
                    covered: any;
                    total: any;
                    pct: any;
                };
                controls: {
                    covered: any;
                    total: any;
                    pct: any;
                };
                api: {
                    covered: any;
                    total: any;
                    pct: any;
                };
                sections: any[];
                neverUsed: any[];
                neverUsedTotal: number;
                failing: any[];
            };
        };
        waves: any;
    };
    trend: any;
};
export function routeKey(app: any, route: any): any;
/** What counts as a control on a page. Options and table rows are left out: they are data, not UI. */
export const INTERACTIVE: "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=textbox],[role=slider]";
export function emptyCoverage(wave?: string, at?: string): {
    v: number;
    wave: string;
    started: string;
    updated: string;
    roles: {};
};
