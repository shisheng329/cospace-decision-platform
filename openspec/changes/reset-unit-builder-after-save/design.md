# Design

Unit Builder owns an explicit reset function that clears all transient editing state. The function is called when the project page mounts or changes and after a successful SpaceUnit save.

The legacy composition repository gains a project-scoped clear operation. Page entry clears only matching project drafts. Saving no longer writes Unit Builder state back as a draft.

The name remains empty and uses a localized placeholder. A successful save computes its final message first, resets the editor with that message, and then exits the saving state. Errors leave the editor unchanged.
