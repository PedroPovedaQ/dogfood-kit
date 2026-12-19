#!/usr/bin/env node
export function chatJson({ message, usage, provider, model, finish_reason }: {
    message: any;
    usage?: {};
    provider?: string;
    model?: string;
    finish_reason?: any;
}): {
    id: string;
    model: string;
    choices: {
        index: number;
        message: any;
        finish_reason: any;
    }[];
    usage: {
        prompt_tokens: any;
        completion_tokens: any;
        prompt_tokens_details: {
            cached_tokens: any;
        };
    };
};
/**
 * Start a scripted OpenAI-compatible stub on loopback.
 * @param {{ port?: number, script?: (req: any, n: number) => any, usage?: any, models?: string[] }} [options]
 * @returns {Promise<{ port: number, requests: any[], close: () => Promise<void>, [key: string]: any }>}
 */
export function startStub({ port, script, usage, models, }?: {
    port?: number;
    script?: (req: any, n: number) => any;
    usage?: any;
    models?: string[];
}): Promise<{
    port: number;
    requests: any[];
    close: () => Promise<void>;
    [key: string]: any;
}>;
export function cli(): Promise<void>;
export function toolCall(name: any, args: any, id?: string): {
    id: string;
    type: string;
    function: {
        name: any;
        arguments: string;
    };
};
