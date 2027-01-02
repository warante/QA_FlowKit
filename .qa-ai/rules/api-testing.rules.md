# API Testing Rules

**Enforced by:** prompt-only

Apply to API and integration automation (Playwright API, Postman, REST Assured, Karate, etc.).

- Use the API/integration framework configured in `.qa-ai/qa-ai.config.yaml` (`automation.api.framework`).
- Check existing API testing patterns before creating new ones.
- Use clients, fixtures and schemas for maintainability.
- Do not add dependencies without approval ([approval.rules.md](approval.rules.md)).
- Do not store secrets, tokens or environment-specific credentials in test files.
- If API framework is `none`, `undecided` or missing, create a proposal and keep tests as manual/blocked until decided.
- General automation principles: [automation.rules.md](automation.rules.md).

## State independence and integration depth

For each stateful API or integration case, plan test-owned synthetic data or an isolated fixture, explicit setup and
safe cleanup (including on failure). The case must not depend on execution order or state left by another test.
Read-only tests may use stable, documented reference data.

Distinguish the real service and persistence layers exercised from mocked or stubbed boundaries. A successful write
response alone is not evidence that the required state was persisted. When the criterion requires persistence, verify
the resulting state through a separate supported read or other authoritative observable, using the test-owned identity.
Use real disposable persistence when available and approved; do not require direct database access or new dependencies.

If the relevant persistence boundary is mocked, inaccessible or not safely testable, record the missing evidence and
residual risk in the existing implementation plan / PR summary. Do not claim real persistence coverage from a stub,
and do not bypass approval or cleanup constraints to obtain it. Smoke and contract tests remain useful at their own scope.
