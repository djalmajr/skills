# Agile Workflow

Skills for agile delivery management powered by AI agents.

## Workflow

```mermaid
flowchart TD
    A["/agile-intake"] --> B["/agile-roadmap"]
    B --> C["/agile-epic"]
    C --> D["/agile-story"]
    D --> E[execution]
    E --> F["/agile-status<br>(checkpoint)"]
    F --> G["/agile-status<br>(consolidation)"]
    G --> H["/agile-status<br>(closure)"]
    H --> R["/agile-reconcile"]
    R --> I["/agile-review"]
    I --> J["/agile-retro"]
    J --> K["/agile-sprint"]
    K --> D

    M["/agile-refinement"] -.-> C
    M -.-> E

    style M fill:#f9f,stroke:#333,stroke-width:2px
    style F fill:#bbf,stroke:#333,stroke-width:2px
    style G fill:#bbf,stroke:#333,stroke-width:2px
    style H fill:#bbf,stroke:#333,stroke-width:2px
```

## Guides

Scenario-based guides showing how skills chain together in real situations.

| Guide                                                              | What you'll learn                                                 |
| ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| [From Idea to Delivery](guides/from-idea-to-delivery.md)           | End-to-end: intake -> epic/task -> refinement -> status           |
| [Managing Large Initiatives](guides/managing-large-initiatives.md) | Epic-scale: roadmap -> epic -> task -> status                     |
| [Sprint Lifecycle](guides/sprint-lifecycle.md)                     | Ceremonies: planning -> status -> review (with metrics) -> retro |
| [Getting Started](guides/getting-started.md)                       | Onboarding, prototyping, decision trees, and cheat sheet          |

## Skills

Each skill README contains full documentation with examples, tips, and chaining info.

### Intake & Planning

| Skill | Usage |
|-------|-------|
| [intake](../skills/agile-intake.md) | Vague problems -> structured intake document |
| [roadmap](../skills/agile-roadmap.md) | Quarterly or initiative roadmap |
| [epic](../skills/agile-epic.md) | Large initiative -> story backlog + roadmap |
| [task](../skills/agile-story.md) | Small, localized change -> execution plan |

### Validation & Review

| Skill | Usage |
|-------|-------|
| [refinement](../skills/agile-refinement.md) | Validate planning artifacts + review code |
| [tdd](../skills/agile-tdd.md) | TDD cycle + pragmatic testing strategy |

### Delivery & Tracking

| Skill | Usage |
|-------|-------|
| [status](../skills/agile-status.md) | Progress tracking: checkpoint, consolidation, closure |

### Sprint Ceremonies

| Skill | Usage |
|-------|-------|
| [planning](../skills/agile-sprint.md) | Plan cycle: objective, items, capacity |
| [reconcile](../skills/agile-reconcile.md) | Planned scope vs work done, added value outside the plan, card map |
| [release](../skills/agile-release.md) | Client-facing release record of a version, built from the reconciliation |
| [review](../skills/agile-review.md) | Review, metrics, and demo for stakeholders |
| [retro](../skills/agile-retro.md) | Retrospective with improvement actions |

### Routing & Prototyping

| Skill | Usage |
|-------|-------|
| [router](../skills/agile-router.md) | Guidance on which skill to use |
| [proto](../skills/agile-proto.md) | Static browser prototype process (UI via `htm-ui` skill) |
| [design](../skills/agile-design.md) | Screens, states, and flows in any design tool |

### Onboarding

| Skill | Usage |
|-------|-------|
| [onboarding](../skills/agile-onboarding.md) | New member onboarding guide |
