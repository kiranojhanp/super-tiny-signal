# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.2.x | ✅ |
| 0.1.x | ✅ |
| < 0.1 | ❌ |

## Reporting a vulnerability

Please do not open a public issue for security problems.

Use GitHub’s private vulnerability reporting:

https://github.com/kiranojhanp/super-tiny-signal/security/advisories/new

Include:

- affected version
- a minimal reproduction
- expected vs actual behavior
- any relevant browser/runtime details

We will acknowledge reports as soon as possible and coordinate a fix and
disclosure.

## Scope

Security-sensitive areas include:

- DOM attribute/text bindings and URL sanitization
- persisted state validation and migration
- prototype pollution through store updates
- denial-of-service via cyclic or adversarially deep structures
- supply-chain and release configuration
