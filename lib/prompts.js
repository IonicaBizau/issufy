import { AI_LEVELS, CHANGE_SCOPES, TEST_MODES, ENHANCE_AREAS } from "./options.js";

const bullets = lines => lines.map(l => `- ${l}`).join("\n");

const truncate = (text, max) => text && text.length > max ? text.slice(0, max) + "\n…(truncated)" : (text || "");

/**
 * Prompts
 * Builds the prompts handed over to the AI agents.
 */
export class Prompts {

    /**
     * fix
     * Builds the prompt sent to the AI agent for fixing one or more issues.
     *
     * With `commit`, the agent commits every fix in its own commit, without
     * any AI attribution (no `Co-Authored-By` trailers).
     *
     * @name fix
     * @function
     * @param {Object} options `{ owner, repo, issue | issues, aiLevel, scope, tests, extra, commit, dirty }`:
     *  - `issues` (Array): The issues to fix, in order (or a single `issue`).
     *  - `commit` (Boolean): Commit each fix separately (default: `false`).
     *  - `dirty` (Array): Paths that already had uncommitted changes, which must never be committed.
     * @return {String} The prompt.
     */
    static fix ({ owner, repo, issue, issues, aiLevel = "pair", scope = "focused", tests = "none", extra, commit = false, dirty = [] }) {
        const level = AI_LEVELS[aiLevel]
            , changeScope = CHANGE_SCOPES[scope]
            , testMode = TEST_MODES[tests]
            ;

        issues = issues || (issue ? [issue] : []);
        if (!issues.length) { throw new Error("No issue to fix."); }
        if (!level) { throw new Error(`Unknown AI level: ${aiLevel}`); }
        if (!changeScope) { throw new Error(`Unknown change scope: ${scope}`); }
        if (!testMode) { throw new Error(`Unknown test mode: ${tests}`); }

        const many = issues.length > 1
            , advisory = aiLevel === "guide"
            , bodyLimit = Math.max(3000, Math.floor(12000 / issues.length))
            , refs = issues.map(i => `#${i.number}`).join(", ")
            ;

        const describe = (issue, index) => {
            const labels = (issue.labels || []).map(l => typeof l === "string" ? l : l.name).filter(Boolean);
            const comments = (issue.comments_list || []).map(c =>
                `**@${c.user && c.user.login}** (${(c.created_at || "").slice(0, 10)}):\n${truncate(c.body, 4000)}`
            );
            return [
                many ? `## Issue ${index + 1} of ${issues.length}: #${issue.number}` : "## The issue",
                "",
                `**#${issue.number}: ${issue.title}**`,
                `URL: ${issue.html_url}`,
                `Opened by @${issue.user && issue.user.login}${labels.length ? ` · Labels: ${labels.join(", ")}` : ""}`,
                "",
                truncate(issue.body, bodyLimit).trim() || "_No description provided._",
                ...(comments.length ? ["", "### Discussion", "", comments.join("\n\n---\n\n")] : [])
            ].join("\n");
        };

        // The shared instructions talk about one issue
        const plural = lines => many ? lines.map(l => l.replace(/\b(this|the) issue\b/g, "each issue")) : lines;

        // In "guide" mode the agent does not edit, so tests can only be proposed
        const testInstructions = plural(advisory && tests !== "none"
            ? [`Also propose the tests (as code) that should accompany ${many ? "each" : "the"} fix, following the guidance below.`, ...testMode.instructions]
            : testMode.instructions);

        const workflow = [
            "- First, explore the repository to understand its structure, conventions and how the affected code works.",
            "- Reproduce or reason about the problem before changing anything.",
            `- If ${many ? "an" : "the"} issue is unclear, invalid, already fixed, or not reproducible, say so and explain why instead of forcing a change.`
        ];
        if (many) {
            workflow.push(
                "- Work on the issues one at a time, in the order given. Finish one (including its tests) before starting the next.",
                "- Keep the fixes independent: each fix should only contain the changes for its own issue.",
                "- If you have to skip an issue, move on to the next one."
            );
        }

        let commitSection;
        if (commit && !advisory) {
            commitSection = [
                "## Commits",
                "",
                bullets([
                    `Commit ${many ? "each fix in its own, separate commit, right after finishing it" : "the fix when you are done"}, using the git identity that is already configured.`,
                    "Stage only the files you changed for that issue (`git add <paths>`, never `git add -A` / `git add .`)." + (many ? " Don't mix changes of different issues in one commit." : ""),
                    "Commit message: follow the style of the existing history (check `git log`). If there is no clear style, use `Fix #<number>: <short summary>` as the subject. Always put `Fixes #<number>` in the body.",
                    "Do NOT add any AI attribution to the commits: no `Co-Authored-By` trailers, no \"Generated with\" lines, no mention of the AI tool.",
                    "Don't skip hooks (`--no-verify`), don't amend or rewrite existing commits, don't push, and don't open pull requests.",
                    "Don't commit an issue you skipped or could not fix."
                ]),
                ...(dirty.length ? [
                    "",
                    "These paths already had uncommitted changes before you started. They are not yours: never stage or commit them, and leave them as they are:",
                    "",
                    dirty.map(d => `    ${d}`).join("\n")
                ] : [])
            ].join("\n");
        } else if (advisory) {
            commitSection = "Do not modify files, commit, push, or open pull requests.";
        } else {
            commitSection = "Do not commit, push, or open pull requests: leave the changes in the working tree for me to review.";
        }

        const summary = many
            ? `At the end, give a short summary per issue: what you changed${commit && !advisory ? " and the commit hash" : ""}, or why you skipped it.`
            : null;

        return [
            `You are working in a local clone of the GitHub repository ${owner}/${repo}.`,
            many ? `Your task: resolve these ${issues.length} GitHub issues: ${refs}.` : `Your task: resolve GitHub issue #${issues[0].number}.`,
            "",
            issues.map(describe).join("\n\n"),
            "",
            "## How to work",
            "",
            ...workflow,
            "",
            `### AI involvement: ${level.name}`,
            bullets(plural(level.instructions)),
            "",
            `### Size of the change: ${changeScope.name}`,
            bullets(plural(changeScope.instructions)),
            "",
            `### Tests: ${many ? testMode.name.replace("this issue", "each issue") : testMode.name}`,
            bullets(testInstructions),
            ...(extra ? ["", "### Additional notes from the maintainer", extra.trim()] : []),
            "",
            commitSection,
            ...(summary ? ["", summary] : [])
        ].join("\n");
    }

    /**
     * buildTestsPrompt
     * Builds a prompt for creating tests for the project in general.
     *
     * @name tests
     * @function
     * @param {Object} options `{ owner, repo, aiLevel, scope, focus, extra }`
     * @return {String} The prompt.
     */
    static tests ({ owner, repo, aiLevel = "pair", scope = "focused", focus, extra }) {
        const level = AI_LEVELS[aiLevel]
            , changeScope = CHANGE_SCOPES[scope]
            ;

        if (!level) { throw new Error(`Unknown AI level: ${aiLevel}`); }
        if (!changeScope) { throw new Error(`Unknown change scope: ${scope}`); }

        const levelInstructions = {
            guide: [
                "Do NOT modify any files. Your role is advisory.",
                "Analyze the project and propose a prioritized test plan plus the test code, ready for me to add."
            ],
            pair: [
                "Write the tests, but treat me as your pair: before choosing or installing a test framework, changing production code, or making a non-obvious decision, stop and ask me.",
                "Explain what you are testing and why as you go."
            ],
            autopilot: [
                "Write the tests autonomously, making reasonable decisions without asking unless you are truly blocked.",
                "Run them and iterate until the suite passes."
            ]
        }[aiLevel];

        const scopeInstructions = {
            minimal: [
                "Do not change production code. Only add test files and the minimum configuration needed to run them.",
                "If you find bugs, document them (e.g. as skipped/todo tests) instead of fixing them."
            ],
            focused: [
                "Prefer not to change production code. Small changes that make the code testable are acceptable if you explain them.",
                "If you find bugs, report them clearly; fix only trivial ones."
            ],
            free: [
                "You may refactor production code to improve testability where it clearly helps.",
                "If you find bugs, fix them and add tests that cover them."
            ]
        }[scope];

        return [
            `You are working in a local clone of the GitHub repository ${owner}/${repo}.`,
            "Your task: improve the automated test suite of this project.",
            "",
            "## How to work",
            "",
            "- Explore the repository: understand what it does, its public API, and how it is built and run.",
            "- Detect the existing test framework and conventions and follow them. If there is no test setup, pick the most idiomatic lightweight option for this stack, and wire it into the project's standard test command (e.g. `npm test`).",
            "- Prioritize: public API and core logic first, then edge cases and error handling. Prefer meaningful assertions over coverage padding.",
            "- Tests must be deterministic: no reliance on network, time or ordering unless mocked.",
            "- Run the test suite and make sure it passes.",
            ...(focus ? [`- Focus on: ${focus.trim()}`] : []),
            "",
            `### AI involvement: ${level.name}`,
            bullets(levelInstructions),
            "",
            `### Size of the change: ${changeScope.name}`,
            bullets(scopeInstructions),
            ...(extra ? ["", "### Additional notes from the maintainer", extra.trim()] : []),
            "",
            "Do not commit, push, or open pull requests: leave the changes in the working tree for me to review.",
            "At the end, summarize which tests you added, what they cover, and any bugs you discovered."
        ].join("\n");
    }

    /**
     * buildEnhancePrompt
     * Builds a prompt that asks the agent to review the project's code and
     * functionality and enhance it.
     *
     * @name enhance
     * @function
     * @param {Object} options `{ owner, repo, aiLevel, scope, tests, areas, focus, extra }`
     * @return {String} The prompt.
     */
    static enhance ({ owner, repo, aiLevel = "pair", scope = "focused", tests = "none", areas = Object.keys(ENHANCE_AREAS), focus, extra }) {
        const level = AI_LEVELS[aiLevel]
            , changeScope = CHANGE_SCOPES[scope]
            ;

        if (!level) { throw new Error(`Unknown AI level: ${aiLevel}`); }
        if (!changeScope) { throw new Error(`Unknown change scope: ${scope}`); }
        if (!TEST_MODES[tests]) { throw new Error(`Unknown test mode: ${tests}`); }
        if (!areas.length) { throw new Error("Choose at least one enhancement area."); }
        areas.forEach(a => {
            if (!ENHANCE_AREAS[a]) { throw new Error(`Unknown enhancement area: ${a}`); }
        });

        const levelInstructions = {
            guide: [
                "Do NOT modify any files. Your role is advisory.",
                "Deliver a prioritized list of concrete enhancement proposals. For each: what and why, where in the code, estimated effort, risk, and a sketch of the implementation (code or diff)."
            ],
            pair: [
                "First present a short, prioritized list of the enhancements you propose (what, why, effort), then STOP and let me choose which ones to implement.",
                "Implement only the ones I approve, explaining what you change as you go. Ask before adding dependencies or changing public APIs."
            ],
            autopilot: [
                "Pick the most valuable enhancements yourself and implement them autonomously, making reasonable decisions without asking unless you are truly blocked.",
                "Run the existing build / lint / test commands (if any) to verify your work.",
                "When finished, summarize every change, why it is an improvement, and how you verified it. Also list the ideas you considered but did not implement."
            ]
        }[aiLevel];

        const scopeInstructions = {
            minimal: [
                "Only small, low-risk, self-contained improvements (a handful of quick wins). Keep each change tiny.",
                "No refactoring, no new dependencies, no breaking changes. Match the existing code style exactly."
            ],
            focused: [
                "A few meaningful improvements, each a coherent and reviewable change.",
                "Avoid breaking changes and new dependencies unless clearly justified."
            ],
            free: [
                "Aim for the most impactful improvements, even if they require larger changes or refactoring.",
                "Breaking changes are acceptable only if clearly worth it: call them out explicitly."
            ]
        }[scope];

        const testInstructions = {
            none: ["Do not write new tests, but make sure existing tests (if any) still pass."],
            issue: [
                "Add tests covering every enhancement you make.",
                "Use the project's existing test framework and conventions. If there is none, pick the most idiomatic lightweight option for this stack and wire it into the project's test script."
            ],
            all: [
                "Add tests covering every enhancement you make, and also improve the general test coverage of the project.",
                "Use the project's existing test framework and conventions. If there is none, pick the most idiomatic lightweight option for this stack and wire it into the project's test script."
            ]
        }[tests];
        if (aiLevel === "guide" && tests !== "none") {
            testInstructions.unshift("Also propose the tests (as code) that should accompany each enhancement.");
        }

        return [
            `You are working in a local clone of the GitHub repository ${owner}/${repo}.`,
            "Your task: review this project's code and functionality, and enhance it.",
            "",
            "## How to work",
            "",
            "- Explore the repository thoroughly: README, entry points, public API / CLI, configuration and tests. Understand what the project is for and who uses it.",
            "- Actually try it where possible (run the CLI, the examples, or the tests) to see how it behaves today.",
            "- Look for improvements in the areas below. Prefer a few high-value changes over many cosmetic ones, and respect the project's existing design and conventions.",
            "- Keep documentation (README, help output, comments) in sync with any behavior you change.",
            ...(focus ? [`- Focus on: ${focus.trim()}`] : []),
            "",
            "### Areas to look at",
            bullets(areas.map(a => ENHANCE_AREAS[a].instructions)),
            "",
            `### AI involvement: ${level.name}`,
            bullets(levelInstructions),
            "",
            `### Size of the change: ${changeScope.name}`,
            bullets(scopeInstructions),
            "",
            `### Tests: ${TEST_MODES[tests].name.replace("this issue", "the enhancements")}`,
            bullets(testInstructions),
            ...(extra ? ["", "### Additional notes from the maintainer", extra.trim()] : []),
            "",
            "Do not commit, push, or open pull requests: leave the changes in the working tree for me to review."
        ].join("\n");
    }
}
