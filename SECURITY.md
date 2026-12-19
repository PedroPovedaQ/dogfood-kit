# Security policy

## Supported versions

The latest release receives security fixes.

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** ([direct link](https://github.com/PedroPovedaQ/dogfood-kit/security/advisories/new)).

Include what you found, how to reproduce it and what an attacker could do with it. You can expect a first reply within a week. Once a fix is released you will be credited in the release notes, unless you prefer otherwise.

## Scope

Especially interesting:

- a worker escaping its confinement (the child process, the strings-only bridge, the action menu);
- a worker reaching another identity, another origin, or files outside its own folders;
- secrets or answer keys leaking into prompts, the board, events or findings;
- a budget that can be bypassed.

The [security model](docs/security.md) describes what the kit is designed to protect and its documented limits. Running workers against a production system or an untrusted website is outside the supported model.
