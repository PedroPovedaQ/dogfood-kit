# Research behind the design

dogfood-kit borrows ideas from recent work on agent benchmarks, multi-agent failure analysis and LLM cost control. This page lists the main sources and what each one changed in the design. Any mistakes in applying them are ours.

## Evaluating agents on real work

**TheAgentCompany** ([arXiv:2412.14161](https://arxiv.org/abs/2412.14161)) puts agents inside a simulated software company with internal sites and coworkers, and scores them with checkpoints.
*What we took:* workers get roles, colleagues and whole jobs, and progress is measured at checkpoints (`survival`). The difference is that the "company" is your own production build.

**τ-bench** ([arXiv:2406.12045](https://arxiv.org/abs/2406.12045)) grades an agent by the final database state rather than by its conversation, and introduces pass^k: do all k attempts succeed?
*What we took:* the verdict comes from the transaction, never from the worker's message, and `panel` reports pass^k next to the ordinary success rate.

**Vending-Bench** ([arXiv:2502.15840](https://arxiv.org/abs/2502.15840)) runs a simple business over a long horizon and documents how agents derail: forgotten orders, misread deliveries, loops.
*What we took:* commitments are checked against current records at every shift boundary. The notebook holds witnessed record handles, not the model's own story, and anything unverified expires.

## Understanding failures

**MAST: Why Do Multi-Agent LLM Systems Fail?** ([arXiv:2503.13657](https://arxiv.org/abs/2503.13657)) groups failures into system design, inter-agent misalignment and task verification.
*What we took:* every finding carries the first evidenced MAST category (`design`, `misalignment`, `verification` or `unknown`) and, separately, a cause (`product`, `worker`, `fixture`, `environment`). Category and blame are different questions.

## Keeping it cheap

**FrugalGPT** ([arXiv:2305.05176](https://arxiv.org/abs/2305.05176)) shows that a cascade from cheap to expensive models can cut cost with little loss in quality.
**RouteLLM** ([arXiv:2406.18665](https://arxiv.org/abs/2406.18665)) learns when a query needs the stronger model.
*What we took:* cheap first, with the strong model consulted only after repeated failure, a capped number of times, and only for advice. We use a simple rule instead of a learned router. Measure whether escalation pays for itself on your own tasks.

**The Complexity Trap** ([arXiv:2508.21433](https://arxiv.org/abs/2508.21433)) finds that simply masking old observations is competitive with LLM summarization for agent context management.
*What we took:* superseded navigation output is masked, with no summarization call. Evidence (errors, amounts, ids, ownership, uncertain saves) is never masked, and the prompt prefix stays byte-stable so provider caching applies.

## Further reading

- WorkArena++ ([arXiv:2407.05291](https://arxiv.org/abs/2407.05291)): compositional knowledge-work tasks in a browser.
- τ²-bench ([arXiv:2506.07982](https://arxiv.org/abs/2506.07982)): a counterpart who can also act on the shared world.
- Generative Agents ([arXiv:2304.03442](https://arxiv.org/abs/2304.03442)): separating observation, reflection and planning in agent memory.
