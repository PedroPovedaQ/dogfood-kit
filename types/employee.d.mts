/** standup() returns only this employee's authorized metrics. Clocks are injectable for replay. */
export function createEmployeeHooks({ persona, home, tenant, wave, arm, image, role, minutes, seconds, budgetCalls, adapter, toolsText, clock, businessNow, formatTime, pack: p, company, standup, introduction, liveChars, liveOpenChars, }: {
    persona: any;
    home: any;
    tenant: any;
    wave: any;
    arm: any;
    image: any;
    role: any;
    minutes?: number;
    seconds?: number;
    budgetCalls?: number;
    adapter?: {};
    toolsText: any;
    clock?: () => number;
    businessNow?: () => Date;
    formatTime?: (date: any) => any;
    pack: any;
    company: any;
    standup: any;
    introduction: any;
    liveChars?: number;
    liveOpenChars?: number;
}): {
    mode: string;
    /** Added to the runner's message when older steps are dropped. */
    compactNote: string;
    checkHandoff: any;
    role: any;
    extraTools: {
        type: string;
        function: {
            name: string;
            description: string;
            parameters: {
                type: string;
                properties: {
                    action: {
                        type: string;
                        enum: string[];
                    };
                    candidates: {
                        type: string;
                        maxItems: number;
                        items: {
                            type: string;
                            properties: {
                                what: {
                                    type: string;
                                };
                                evidence: {
                                    type: string;
                                };
                                deadline: {
                                    type: string;
                                };
                                owner: {
                                    type: string;
                                };
                                metric: {
                                    type: string;
                                };
                                next: {
                                    type: string;
                                };
                            };
                        };
                    };
                    pick: {
                        type: string;
                    };
                    record: {
                        type: string;
                        description: string;
                    };
                    state: {
                        type: string;
                        enum: string[];
                    };
                    fact: {
                        type: string;
                        description: string;
                    };
                    confidence: {
                        type: string;
                        description: string;
                    };
                    consequential: {
                        type: string;
                        description: string;
                    };
                    to: {
                        type: string;
                    };
                    why: {
                        type: string;
                    };
                    owner: {
                        type: string;
                    };
                    blocker: {
                        type: string;
                    };
                    next: {
                        type: string;
                    };
                    due: {
                        type: string;
                    };
                    acknowledged: {
                        type: string;
                    };
                    kind: {
                        type: string;
                        enum: string[];
                    };
                    decided: {
                        type: string;
                        description: string;
                    };
                    text: {
                        type: string;
                    };
                    name: {
                        type: string;
                    };
                    role: {
                        type: string;
                    };
                };
                required: string[];
            };
        };
    }[];
    /**
     * Before the first message (async): with `adapter.verifyOpenItem`, open notebook items whose work the app shows
     * as finished are marked resolved, so the worker is not sent to check them again.
     */
    prepare(): Promise<{
        resolved: any[];
    }>;
    systemPrompt(): any;
    firstMessage(ctx: any): string;
    /** Before each model call: phases, time updates, the hard stop. Returns { tools: bool, push: [messages], stop: bool }. */
    beforeTurn(turn: any, ctx: any): {
        tools: boolean;
        push: any[];
    } | Promise<{
        tools: boolean;
        push: any[];
    }>;
    /** The `shift` tool. Typed state only: nothing here touches the app. */
    onShift(a: any, ctx: any): string | Promise<string>;
    stateForReport(): {
        phase: string;
        active: any;
        waiting: any[];
        claims: any[];
        handoffs: any[];
        escalations: any[];
        progress: any[];
        choices: number;
        idle: number;
        idleWaits: number;
        lastIdleTurn: number;
        ended: any;
        notes: {
            accepted: number;
            refused: any[];
        };
        lastUpdateTurn: number;
        lastScore: any;
    };
    /** At the end: the notebook is written by the runner only, after the shift. */
    finish({ report }: {
        report: any;
    }): {
        notebook: string;
        notes: {
            accepted: number;
            refused: any[];
        };
    } | Promise<{
        notebook: string;
        notes: {
            accepted: number;
            refused: any[];
        };
    } | {
        resolved: string[];
        notebook: string;
        notes: {
            accepted: number;
            refused: any[];
        };
    }>;
    /** A report rendered from the runner's own records when the model can't write one (402, allowance, a crash). */
    localReport(ledger: any, reason: any): string;
};
export const EMPLOYEE_CALLS: 220;
export const REPORT_RESERVE_CALLS: 10;
export const CLOSE_MINUTES: 5;
export namespace SHIFT_TOOL {
    export let type: string;
    export namespace _function {
        let name: string;
        let description: string;
        namespace parameters {
            let type_1: string;
            export { type_1 as type };
            export namespace properties {
                export namespace action {
                    let type_2: string;
                    export { type_2 as type };
                    export { ACTIONS as enum };
                }
                export namespace candidates {
                    let type_3: string;
                    export { type_3 as type };
                    export let maxItems: number;
                    export namespace items {
                        let type_4: string;
                        export { type_4 as type };
                        export namespace properties_1 {
                            namespace what {
                                let type_5: string;
                                export { type_5 as type };
                            }
                            namespace evidence {
                                let type_6: string;
                                export { type_6 as type };
                            }
                            namespace deadline {
                                let type_7: string;
                                export { type_7 as type };
                            }
                            namespace owner {
                                let type_8: string;
                                export { type_8 as type };
                            }
                            namespace metric {
                                let type_9: string;
                                export { type_9 as type };
                            }
                            namespace next {
                                let type_10: string;
                                export { type_10 as type };
                            }
                        }
                        export { properties_1 as properties };
                    }
                }
                export namespace pick {
                    let type_11: string;
                    export { type_11 as type };
                }
                export namespace record {
                    let type_12: string;
                    export { type_12 as type };
                    let description_1: string;
                    export { description_1 as description };
                }
                export namespace state {
                    let type_13: string;
                    export { type_13 as type };
                    let _enum: string[];
                    export { _enum as enum };
                }
                export namespace fact {
                    let type_14: string;
                    export { type_14 as type };
                    let description_2: string;
                    export { description_2 as description };
                }
                export namespace confidence {
                    let type_15: string;
                    export { type_15 as type };
                    let description_3: string;
                    export { description_3 as description };
                }
                export namespace consequential {
                    let type_16: string;
                    export { type_16 as type };
                    let description_4: string;
                    export { description_4 as description };
                }
                export namespace to {
                    let type_17: string;
                    export { type_17 as type };
                }
                export namespace why {
                    let type_18: string;
                    export { type_18 as type };
                }
                export namespace owner_1 {
                    let type_19: string;
                    export { type_19 as type };
                }
                export { owner_1 as owner };
                export namespace blocker {
                    let type_20: string;
                    export { type_20 as type };
                }
                export namespace next_1 {
                    let type_21: string;
                    export { type_21 as type };
                }
                export { next_1 as next };
                export namespace due {
                    let type_22: string;
                    export { type_22 as type };
                }
                export namespace acknowledged {
                    let type_23: string;
                    export { type_23 as type };
                }
                export namespace kind {
                    let type_24: string;
                    export { type_24 as type };
                    let _enum_1: string[];
                    export { _enum_1 as enum };
                }
                export namespace decided {
                    let type_25: string;
                    export { type_25 as type };
                    let description_5: string;
                    export { description_5 as description };
                }
                export namespace text {
                    let type_26: string;
                    export { type_26 as type };
                }
                export namespace name_1 {
                    let type_27: string;
                    export { type_27 as type };
                }
                export { name_1 as name };
                export namespace role {
                    let type_28: string;
                    export { type_28 as type };
                }
            }
            export let required: string[];
        }
    }
    export { _function as function };
}
declare const ACTIONS: string[];
export {};
