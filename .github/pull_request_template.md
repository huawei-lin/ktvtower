<!-- Write the PR title, body and all commit messages in English.
[English guide](https://github.com/huawei-lin/ktvtower/blob/main/CONTRIBUTING.en.md) · [Chinese guide](https://github.com/huawei-lin/ktvtower/blob/main/CONTRIBUTING.md)
Keep the headings. Replace the prompts with evidence. Put localized UI strings in backticks.
Never include room links, QR codes, real identities, secrets or raw logs. -->

## Context

<!-- What prompted this work? Identify the affected roles, user goal and related issue if any. -->

## Reproduction and expected behavior

<!-- List the setup and steps. Compare actual and expected results. For a feature, describe the current and proposed flows. -->

## Root cause or rationale

<!-- Explain why the defect occurred or why the new behavior is needed. State any uncertainty. -->

## Impact

<!-- Who is affected? Cover relevant guide IDs, permissions, privacy, mobile and screen behavior, traffic and compatibility. -->

## Changes

<!-- Explain how the change addresses the cause, any tradeoffs and what stays unchanged.
For UI work, reference the prior mockups and redacted results. Check all repository screenshots, including both READMEs, and refresh affected images in this PR. For a rule change, explain migration. Check both READMEs, the FAQ, configuration notes and repository description for stale features. Separate active providers from artwork and legacy data. -->

## Test evidence

<!-- Give commands, environment, checks, expected and observed results. Identify regression cases, device sizes and mocks. -->

- [ ] I ran `npm run test:all` against the local HTTPS Worker and it passed.
- [ ] I checked the applicable contribution rules, regression tests and bilingual documentation.
- [ ] I checked the diff for credentials, personal data, invitations and unauthorized media.

## Responsive layout evidence

<!-- For UI changes list the tested sizes and key states, including 320x568 phones, 667x375 landscape,
768x1024 and 1024x768 tablets, 1280x720 desktop and 1920x1080 TV. Report actual results for both
languages, long text, overlap, scrolling, hit targets, keyboard focus and rotation. Describe redacted
screenshot review and regression coverage. Separate browser emulation, hardware and untested cases.
For other changes explain why layout is unaffected. -->

## Risks and rollback

<!-- What remains unverified? Describe failure modes, monitoring and how to revert safely. -->
