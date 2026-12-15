# Kilo Instructions

Only rules specific to Kilo belong here. Everything shared between agents lives in `CLAUDE.md`, which `kilo.jsonc` loads alongside this file.

## Pacing

- When working from a checklist or a larger prompt, break the work into small, self-contained subtasks and delegate them via the `task` tool rather than doing one giant monolithic pass.
- Do not bundle unrelated features into a single subtask.
- Always remember the boundary of a given task - if you do something incorrectly or without permission, that task -- and only that task -- must be revertible.

## Output

- Briefly explain the key decisions behind a proposal.
- Never put open questions only inside a collapsed `<details>` block.
