/**
 * The choices offered to the user, and the prompt instructions they map to.
 */

/**
 * AI influence levels: how much freedom the agent has.
 */
export const AI_LEVELS = {
    guide: {
        name: "Guide me",
        description: "AI investigates and explains, proposes a plan and a patch, but does not edit files.",
        instructions: [
            "Do NOT modify any files. Your role is advisory.",
            "Investigate the codebase, find the root cause, and explain it clearly.",
            "Propose a concrete fix as a unified diff (or code snippets) that I can apply myself.",
            "Point out trade-offs and anything you are unsure about."
        ]
    },
    pair: {
        name: "Pair programming",
        description: "AI makes the changes, but checks in with you before any non-obvious decision.",
        instructions: [
            "Implement the fix, but treat me as your pair: before making a non-obvious design decision, touching public APIs, or adding dependencies, stop and ask me.",
            "Explain what you are changing and why as you go.",
            "Keep me in control: prefer asking over guessing when the issue is ambiguous."
        ]
    },
    autopilot: {
        name: "Autopilot",
        description: "AI takes the wheel and fixes the issue end-to-end on its own.",
        instructions: [
            "Fix the issue end-to-end autonomously. Make reasonable decisions without asking unless you are truly blocked.",
            "Run the existing build / lint / test commands (if any) to verify your work.",
            "When finished, summarize what you changed, why, and how you verified it."
        ]
    }
};

/**
 * Change scopes: how big the diff is allowed to be.
 */
export const CHANGE_SCOPES = {
    minimal: {
        name: "Minimal",
        description: "Smallest possible diff. Touch only what is strictly needed.",
        instructions: [
            "Make the smallest possible change that fixes the issue.",
            "Do not refactor, rename, reformat, or reorganize unrelated code.",
            "Match the existing code style exactly. Do not add dependencies."
        ]
    },
    focused: {
        name: "Focused",
        description: "Fix it properly, with small related cleanups where they clearly help.",
        instructions: [
            "Fix the issue properly, addressing the root cause rather than the symptom.",
            "Small, closely related cleanups are fine when they make the fix clearer, but stay focused on the issue.",
            "Avoid new dependencies unless clearly justified."
        ]
    },
    free: {
        name: "Doesn't matter",
        description: "Whatever produces the best result, including refactoring.",
        instructions: [
            "Optimize for the best long-term solution, even if that means a larger change.",
            "Refactoring the affected area is welcome when it improves correctness or maintainability.",
            "Still keep the change coherent and reviewable, and explain any larger restructuring."
        ]
    }
};

/**
 * Test strategies.
 */
export const TEST_MODES = {
    none: {
        name: "No new tests",
        description: "Just fix the issue (existing tests still have to pass).",
        instructions: [
            "Do not write new tests, but make sure existing tests (if any) still pass."
        ]
    },
    issue: {
        name: "Tests for this issue",
        description: "Add regression tests that fail before the fix and pass after it.",
        instructions: [
            "Add regression tests covering this issue: they should fail without the fix and pass with it.",
            "Use the project's existing test framework and conventions. If there is none, pick the most idiomatic lightweight option for this stack and wire it into the project's test script."
        ]
    },
    all: {
        name: "Tests for this issue + general coverage",
        description: "Regression tests for the issue, plus broader tests for the affected code.",
        instructions: [
            "Add regression tests covering this issue: they should fail without the fix and pass with it.",
            "Also improve general test coverage of the code you touched: happy paths, edge cases and error handling.",
            "Use the project's existing test framework and conventions. If there is none, pick the most idiomatic lightweight option for this stack and wire it into the project's test script."
        ]
    }
};

/**
 * Enhancement areas the AI can look at.
 */
export const ENHANCE_AREAS = {
    features: {
        name: "New features",
        description: "Missing functionality that naturally fits what the project does.",
        instructions: "New features: functionality users of this project would reasonably expect but is missing. It must fit the project's purpose; no scope creep."
    },
    ux: {
        name: "Usability & DX",
        description: "CLI/API ergonomics, defaults, output, error messages.",
        instructions: "Usability & developer experience: API/CLI ergonomics, sensible defaults, clearer output and error messages, configuration."
    },
    robustness: {
        name: "Robustness",
        description: "Bugs, edge cases, error handling, input validation.",
        instructions: "Robustness: bugs, unhandled edge cases, error handling, input validation, cross-platform issues."
    },
    quality: {
        name: "Code quality",
        description: "Readability, structure, duplication, dead code.",
        instructions: "Code quality: readability, structure, duplication, dead code, outdated patterns."
    },
    performance: {
        name: "Performance",
        description: "Speed, memory, unnecessary work, startup time.",
        instructions: "Performance: unnecessary work, slow paths, memory usage, startup time. Only where it measurably matters."
    },
    docs: {
        name: "Documentation",
        description: "README, usage examples, code comments.",
        instructions: "Documentation: README accuracy, usage examples, documenting public functions and options."
    }
};
