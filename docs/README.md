# Documentation index

Start here, then follow the links. "Rota" in older documents is the
product's working name. The product is **Evenrota**.

| Document | What it is | Status |
|---|---|---|
| [`spec.md`](spec.md) | The agreed product. Section 9 records settled decisions; section 10 lists what is deliberately later | Living. If code and spec disagree, ask the owner; do not guess |
| [`adr/0001-optimiser-engine-with-rule-tiers.md`](adr/0001-optimiser-engine-with-rule-tiers.md) | Why the engine is an optimiser with Hard, Strict and Soft rule tiers | Frozen decision record |
| [`adr/0002-apple-app-architecture.md`](adr/0002-apple-app-architecture.md) | Why the Apple app hosts the TypeScript engine in a hidden web view | Frozen decision record |
| [`phase1-checklist.md`](phase1-checklist.md) | Every phase-1 spec bullet mapped to code and test | Frozen acceptance record (department names neutralised for sharing; verdicts unchanged) |
| [`research/pricing.md`](research/pricing.md) | Payments research for a deferred phase | Reference only. Payments are not being built |

Elsewhere:

- [`../CONTEXT.md`](../CONTEXT.md): the product's vocabulary. Use these
  words exactly.
- [`../SAFETY.md`](../SAFETY.md): what the solver does and does not
  guarantee. Read before real use.
- [`../packages/engine/README.md`](../packages/engine/README.md): the
  scheduling engine's API and solver stages.
- [`../apple/README.md`](../apple/README.md): Apple build, test and
  signing.
- [`../plans/README.md`](../plans/README.md): build plans, reports and
  status. History, plus the agent pipeline's paperwork. Humans start at
  [`../CONTRIBUTING.md`](../CONTRIBUTING.md).
