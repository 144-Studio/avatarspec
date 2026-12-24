# Security policy

## How to report a vulnerability

Report a vulnerability privately. Do not open a public issue or pull request for it.

- Email **security@avatarspec.org**. This address is a placeholder: the mailbox does not exist yet.
- Until the mailbox exists, use a private security advisory on this repository. Open the Security tab and choose "Report a vulnerability".

Tell us what you found, which file or section it affects, how to reproduce it and what the impact is. A test vector or a short proof of concept helps.

## What is in scope

- The host contract's sandbox and asset rules: the renderer sandbox and bridge, SVG and asset handling, and the server-side fetch rules (SPEC.md sections 7.4, 7.9, 8 and 11).
- The reference resolver in `resolver/`.
- The schemas in `schema/`, including any input a schema accepts that the specification says to refuse.
- The state stream: its frames, ordering and resume rules, and its privacy rules (STREAM.md).

A rule in the specification that lets a conforming host be attacked is a vulnerability, even when no code is wrong.

## Disclosure

We follow coordinated disclosure. The default embargo is 90 days from your report. We aim to fix the problem, or publish a mitigation, inside that time. If we need longer, or you want to publish sooner, we will agree a date with you. The details can be made public when the fix ships or the 90 days end, whichever comes first. We will credit you if you wish.

## Bounty

There is no bounty. We can thank you in the advisory and in the changelog.
