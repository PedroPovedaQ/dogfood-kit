/**
 * @typedef {object} Budget
 * @property {{ calls: number, usd: number }} usage
 * @property {(max: number) => (actual: number|null|undefined) => void} reserve Reserve a worst-case charge; call the returned function to settle it.
 *
 * @typedef {object} Model
 * @property {'openai'|'vercel'|'go'|'anthropic'} provider
 * @property {string} key API key, held in memory only and redacted from everything the model sees or says.
 * @property {string} name Model id as the provider names it.
 * @property {number} ceiling Conservative maximum USD charge for one request.
 * @property {number} [maxTokens]
 * @property {string} [baseUrl] HTTPS, or loopback HTTP for stubs.
 * @property {(response: any) => boolean} [allowed] Replaces the default allowance guard (OpenCode Go).
 *
 * @typedef {object} UsageRow
 * @property {string} provider
 * @property {'cheap'|'strong'} tier
 * @property {number|null} input
 * @property {number|null} output
 * @property {number|null} cached
 * @property {number} usd
 * @property {boolean} estimated
 * @property {number} ms
 *
 * @typedef {object} Chat
 * @property {(system: string, messages: {role: string, content: string}[], signal?: AbortSignal) => Promise<string>} ask
 * @property {((facts: any, signal?: AbortSignal) => Promise<string>) | undefined} [advise] Present when a `strong` model is configured.
 */
/**
 * An in-memory spend limit, shared within one Node process.
 * @param {{ calls: number, usd: number }} limits
 * @returns {Budget}
 */
export function budget({ calls, usd }: {
    calls: number;
    usd: number;
}): Budget;
/**
 * One conversation for one shift: a cheap model for every turn, an optional strong model for advice.
 * @param {{ cheap: Model, strong?: Model, meter: Budget, wave?: Budget, onUsage?: (row: UsageRow) => void, request?: typeof fetch }} options
 * @returns {Chat}
 */
export function conversation({ cheap, strong, meter, wave, onUsage, request }: {
    cheap: Model;
    strong?: Model;
    meter: Budget;
    wave?: Budget;
    onUsage?: (row: UsageRow) => void;
    request?: typeof fetch;
}): Chat;
/**
 * Build the message history, masking superseded navigation while keeping all evidence verbatim.
 * @param {any} opening
 * @param {{ decision: any, observation: any }[]} turns
 * @returns {{ role: string, content: string }[]}
 */
export function history(opening: any, turns: {
    decision: any;
    observation: any;
}[]): {
    role: string;
    content: string;
}[];
export { Stop };
export type Budget = {
    usage: {
        calls: number;
        usd: number;
    };
    /**
     * Reserve a worst-case charge; call the returned function to settle it.
     */
    reserve: (max: number) => (actual: number | null | undefined) => void;
};
export type Model = {
    provider: "openai" | "vercel" | "go" | "anthropic";
    /**
     * API key, held in memory only and redacted from everything the model sees or says.
     */
    key: string;
    /**
     * Model id as the provider names it.
     */
    name: string;
    /**
     * Conservative maximum USD charge for one request.
     */
    ceiling: number;
    maxTokens?: number;
    /**
     * HTTPS, or loopback HTTP for stubs.
     */
    baseUrl?: string;
    /**
     * Replaces the default allowance guard (OpenCode Go).
     */
    allowed?: (response: any) => boolean;
};
export type UsageRow = {
    provider: string;
    tier: "cheap" | "strong";
    input: number | null;
    output: number | null;
    cached: number | null;
    usd: number;
    estimated: boolean;
    ms: number;
};
export type Chat = {
    ask: (system: string, messages: {
        role: string;
        content: string;
    }[], signal?: AbortSignal) => Promise<string>;
    /**
     * Present when a `strong` model is configured.
     */
    advise?: ((facts: any, signal?: AbortSignal) => Promise<string>) | undefined;
};
import { Stop } from './persona-route.mjs';
