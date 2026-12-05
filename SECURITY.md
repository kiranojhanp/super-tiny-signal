# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | ✅ |
| < 0.1 | ❌ |

## Reporting a vulnerability

Do not open a public issue for security problems.

Use GitHub’s private vulnerability reporting:

https://github.com/kiranojhanp/super-tiny-signal/security/advisories/new

Include:

- the affected version
- a minimal reproduction
- expected and actual behavior
- relevant browser and runtime details

We will acknowledge your report as soon as possible and coordinate a fix and
disclosure.

## Scope

Security-sensitive areas include:

- DOM attribute and text bindings, and URL sanitization
- persisted state validation and migration
- prototype pollution through store updates
- denial of service via cyclic or adversarially deep structures
- supply-chain and release configuration
