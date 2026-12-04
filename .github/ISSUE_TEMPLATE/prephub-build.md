---
name: PREPHUB Build task
about: Dispatch one scoped PREPHUB task with a reproducible QC check.
title: ""
labels: ""
assignees: ""
---

## Goal

State the single deliverable. Estimate at most two hours. Split larger work into follow-up issues.

## Worker

Choose Mason, Nova, Iris, Dex, Ledger, Gate, or Doug. Apply the corresponding worker label and set Priority to P1, P2, or P3.

## Repo

Link DPAHelpCenter, helux-ai-workforce, or helux-ai-inbound-calls as appropriate.

## Acceptance check

Describe exactly what Quality Control should run and the evidence it should record. Use approved test leads when possible. Keep lead records and credentials out of GitHub.

## Links

Include related issues, PRs, deployments, and restricted evidence links as appropriate.

## Dispatch rules

- One Building task per worker. Each worker pulls the highest-priority item in its own lane. New requests go to the backlog.
- Set Started when work begins. Flag Building tasks after one hour without progress. After two failed QC attempts, route the task to Doug with the evidence.
- Use `Closes #N` in the PR. Move to In review when the PR opens and Live after a confirmed deploy.
- Quality Control alone moves a task to Verified after checking the applicable post-deploy cohort. Send failed checks back to the worker with the reason.
