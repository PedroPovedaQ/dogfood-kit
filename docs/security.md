# Security model

dogfood-kit lets language models press buttons in a real application. This page says what protects you, and where the protection ends.

## Trust boundaries

| Party | Trusted? | Why |
| --- | --- | --- |
| Coordinator (your runner, your adapter, you) | Yes | It holds keys, fixtures, answer keys and database access |
| The app under test | Mostly | It is your own local build, but its pages show content workers and simulated outsiders wrote |
| Workers (models) | No | They may be confused, wrong or prompt-injected by page content |
| Model providers | With prompts only | They see what a worker sees, nothing more |

## What the kit enforces

**The JSON action menu (`browserActions`)**

- The origin must be loopback (`127.0.0.1`, `localhost` or `[::1]`). Anything else is rejected at setup.
- Requests to another origin, from another frame, and any redirect are aborted. WebSockets, service workers, downloads and popups are blocked.
- The model can only name a control from your menu. Its only free text is the value of a `fill`, capped at 1,024 characters.
- The signed-in identity is re-read before every action. Writes need a current claim revision. A write that cannot be confirmed ends the shift as `uncertain` and is never retried.

**The confined scripting worker (`runConfined`)**

- Scripts run in a separate Node process started with an empty environment, the permission model (`--permission`, read access to the sandbox file only, no writes, no child processes, no workers) and `--disallow-code-generation-from-strings`.
- Inside, the script runs in a `vm` context whose only exit is a strings-only bridge. Every value that crosses is JSON; no host object is ever handed over.
- Every operation is carried out by the trusted side for that worker's own identity: its own page, its own screenshot, upload and export folders (a worker may upload a document it was given or a file it downloaded itself), GET-only API reads on the app's own origins. File names are plain names, never paths, and symlinks are refused.
- Raw message sources and grader artifacts are denied by path even to the worker that owns the session.

**Secrets and records**

- `conversation()` redacts its API keys from everything sent to and received from a model, and provider errors never propagate HTTP bodies or headers. The tool loop takes a `redact` function from you for the same purpose.
- Run folders are mode 0700 with 0600 files, are created outside every git checkout, and `run.secret()` never overwrites.
- Notebooks accept record handles a worker actually saw. Notes containing contact details, account numbers, external links, instructions or references to answer keys are refused.
- The board binds to `127.0.0.1`, checks the `Host` and `Origin` headers and serves whitelisted fields only. It is read-only unless you pass a bug-report store; then the one write is a report's verdict, which needs a custom header a cross-site form cannot send.
- Live view is one-way. The hub sends frames, pointer positions, typed text and captions to viewers over server-sent events; there is no route from a viewer to a page. Text typed into a password or other secret-looking field is replaced by dots before it leaves the trusted side, a field whose kind cannot be read is treated as secret, and your `redact` function is applied to every label, caption and typed text. Frames are pictures of the page: if your app displays a secret, a viewer of the board sees it too.

**Budgets**

- Every model call reserves its worst-case cost before dispatch. An unknown cost is charged in full.

## What it does not do

- **It is not a sandbox for a hostile website.** The browser layer targets a trusted local app with isolated outbound services. If the site itself is untrusted, add an OS-level sandbox.
- **It does not replace your app's authorization.** Ownership checks in the adapter are a second line. Your server must enforce permissions and concurrent writes.
- **Budgets are in-memory and per process.** They stop further calls but cannot undo a charge. Set a hard cap with your provider.
- **The board has no authentication.** Other local processes can read its curated view. Send it only sanitized values.
- **Your adapter is trusted code.** A control that exposes a login form or an arbitrary link undoes the model above.

## Operating rules

1. Run against a disposable local environment. Never production, never a shared database.
2. Route email, payments and webhooks to local sinks.
3. Keep answer keys, fixtures, full transcripts and other workers' reports with the coordinator.
4. Never give a worker a shell, a file system, another identity or the coordinator's tools.
5. Treat page content, notes and model output as untrusted data everywhere.

To report a vulnerability, see [SECURITY.md](../SECURITY.md).
