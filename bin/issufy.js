#!/usr/bin/env node

import fs, { readFileSync } from "node:fs";
import path from "node:path";
import Tilda from "tilda";
import c from "picocolors";
import { select, search, input, confirm, editor, checkbox } from "@inquirer/prompts";
import {
    GitHub,
    Repository,
    Agent,
    Prompts,
    AI_LEVELS,
    CHANGE_SCOPES,
    TEST_MODES,
    ENHANCE_AREAS
} from "../lib/index.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

const list = map => Object.keys(map).join(", ");

// Command line options, in the order they are displayed in the help
const OPTIONS = [
    { opts: ["issue", "i"], name: "numbers", type: String, desc: "Fix these issues, e.g. 12 or 12,15,20 (skips the issue picker)." },
    { opts: ["enhance", "e"], desc: "Review the code and functionality, and enhance the project." },
    { opts: ["tests", "t"], desc: "Write tests for the project in general." },
    { opts: ["level", "l"], name: "level", type: String, desc: `AI influence: ${list(AI_LEVELS)}.` },
    { opts: ["scope", "c"], name: "scope", type: String, desc: `Size of the change: ${list(CHANGE_SCOPES)}.` },
    { opts: ["test-mode", "T"], name: "mode", type: String, desc: `Tests for --issue / --enhance: ${list(TEST_MODES)}.` },
    { opts: ["areas", "A"], name: "list", type: String, desc: `Areas for --enhance (comma separated, or all): ${list(ENHANCE_AREAS)}.` },
    { opts: ["focus", "f"], name: "text", type: String, desc: "What to focus on (--tests / --enhance)." },
    { opts: ["notes", "n"], name: "text", type: String, desc: "Extra notes for the AI." },
    { opts: ["agent", "a"], name: "name", type: String, desc: `The AI CLI to use: ${Agent.ids().join(", ")}.` },
    { opts: ["commit", "C"], desc: "Commit each fix in its own commit (the default when fixing several issues)." },
    { opts: ["no-commit"], desc: "Leave the changes uncommitted." },
    { opts: ["branch", "b"], desc: "Create a branch for the work." },
    { opts: ["no-branch", "B"], desc: "Don't create a branch." },
    { opts: ["yes", "y"], desc: "Don't ask optional questions: use the defaults and start right away." },
    { opts: ["repo", "r"], name: "owner/name", type: String, desc: "Use this GitHub repository instead of detecting it." },
    { opts: ["state", "s"], name: "state", type: String, default: "open", desc: "Issues to list: open, closed or all." },
    { opts: ["background", "g"], desc: "Run the agent out of sight, showing its progress and then the result (the default with --yes)." },
    { opts: ["watch", "w"], desc: "Open the agent in this terminal, to watch it work." },
    { opts: ["headless"], desc: "With --watch: run the agent as a one-shot, non-interactive run." },
    { opts: ["print", "p"], desc: "Only print the generated prompt." }
];

const ICONS = {
    level: { guide: "🧭", pair: "🤝", autopilot: "🚀" },
    scope: { minimal: "🤏", focused: "🎯", free: "🌊" },
    tests: { none: "⏭️ ", issue: "🧪", all: "🧬" },
    areas: { features: "✨", ux: "💅", robustness: "🛡️ ", quality: "🧹", performance: "⚡", docs: "📚" }
};

// Friendlier spellings accepted on the command line
const ALIASES = {
    level: { guided: "guide", advisory: "guide", auto: "autopilot", full: "autopilot" },
    scope: { min: "minimal", small: "minimal", medium: "focused", any: "free", "doesnt-matter": "free", max: "free" },
    tests: { no: "none", false: "none", yes: "issue", new: "issue", general: "all", full: "all" }
};

const spinner = text => {
    if (!process.stderr.isTTY) {
        return { stop () {} };
    }
    const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
    let i = 0;
    const timer = setInterval(() => {
        process.stderr.write(`\r${c.cyan(frames[i++ % frames.length])} ${text}`);
    }, 80);
    return {
        stop () {
            clearInterval(timer);
            process.stderr.write("\r\x1b[2K");
        }
    };
};

const ago = date => {
    const s = (Date.now() - new Date(date)) / 1000;
    const units = [["y", 31536000], ["mo", 2592000], ["d", 86400], ["h", 3600], ["m", 60]];
    for (const [u, n] of units) {
        if (s >= n) { return `${Math.floor(s / n)}${u} ago`; }
    }
    return "just now";
};

const today = () => new Date().toISOString().slice(0, 10);

const labelNames = issue => (issue.labels || []).map(l => typeof l === "string" ? l : l.name).filter(Boolean);

const toChoices = (map, icons, rename = s => s) => Object.entries(map).map(([value, o]) => ({
    value,
    name: `${icons[value]}  ${rename(o.name)}`,
    description: rename(o.description)
}));

// Validates an enum-like flag, accepting aliases
const pick = (value, map, aliases, flag) => {
    if (value === undefined) { return undefined; }
    const v = String(value).toLowerCase().trim();
    const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
    const resolved = has(map, v) ? v : has(aliases, v) ? aliases[v] : null;
    if (!resolved) {
        throw new Error(`Invalid ${flag} "${value}": use ${Object.keys(map).join(", ")}.`);
    }
    return resolved;
};

// Turns the Tilda options into a plain object: `undefined` when not provided
const readArgs = action => Object.fromEntries(OPTIONS.map(({ opts: [name] }) => {
    const opt = action.options[name];
    if (!opt.is_provided) { return [name, opt.default]; }
    return [name, typeof opt.value === "boolean" || opt.value === null ? true : String(opt.value)];
}));

const validate = args => {
    const actions = [args.issue !== undefined && "--issue", args.tests && "--tests", args.enhance && "--enhance"].filter(Boolean);
    if (actions.length > 1) {
        throw new Error(`Use only one of ${actions.join(", ")}.`);
    }
    if (args.branch && args["no-branch"]) {
        throw new Error("Use either --branch or --no-branch, not both.");
    }
    if (args.commit && args["no-commit"]) {
        throw new Error("Use either --commit or --no-commit, not both.");
    }
    if (args.background && args.watch) {
        throw new Error("Use either --background or --watch, not both.");
    }
    if (!["open", "closed", "all"].includes(args.state)) {
        throw new Error(`Invalid --state "${args.state}": use open, closed or all.`);
    }

    const opts = {
        action: args.issue !== undefined ? "fix" : args.tests ? "tests" : args.enhance ? "enhance" : undefined,
        issues: undefined,
        aiLevel: pick(args.level, AI_LEVELS, ALIASES.level, "--level"),
        scope: pick(args.scope, CHANGE_SCOPES, ALIASES.scope, "--scope"),
        tests: pick(args["test-mode"], TEST_MODES, ALIASES.tests, "--test-mode"),
        agent: args.agent === undefined ? undefined : pick(args.agent, Object.fromEntries(Agent.ids().map(id => [id, true])), null, "--agent"),
        areas: undefined,
        focus: args.focus,
        notes: args.notes,
        branch: args.branch ? true : args["no-branch"] ? false : undefined,
        background: args.background ? true : args.watch ? false : undefined,
        commit: args.commit ? true : args["no-commit"] ? false : undefined
    };

    if (args.issue !== undefined) {
        const parts = String(args.issue).split(/[\s,]+/).filter(Boolean);
        opts.issues = [...new Set(parts.map(part => {
            const number = /^#?\d+$/.test(part) && parseInt(part.replace(/^#/, ""), 10);
            if (!number) { throw new Error(`Invalid --issue "${part}": use issue numbers, e.g. 12 or 12,15,20.`); }
            return number;
        }))];
        if (!opts.issues.length) { throw new Error("--issue needs at least one issue number."); }
    }

    if (args.areas !== undefined) {
        opts.areas = args.areas.trim().toLowerCase() === "all"
            ? Object.keys(ENHANCE_AREAS)
            : args.areas.split(",").map(a => a.trim().toLowerCase()).filter(Boolean);
        opts.areas.forEach(a => {
            if (!ENHANCE_AREAS[a]) {
                throw new Error(`Invalid --areas "${a}": use ${Object.keys(ENHANCE_AREAS).join(", ")} or all.`);
            }
        });
        if (!opts.areas.length) { throw new Error("--areas cannot be empty."); }
    }

    // Warn about flags that don't apply to the chosen action
    const ignored = [];
    if (opts.action === "tests" && opts.tests) { ignored.push("--test-mode"); }
    if (opts.action && opts.action !== "enhance" && opts.areas) { ignored.push("--areas"); }
    if (opts.action === "fix" && opts.focus !== undefined) { ignored.push("--focus"); }
    if (opts.action && opts.action !== "fix" && opts.commit !== undefined) { ignored.push(opts.commit ? "--commit" : "--no-commit"); }
    if (args.headless && args.background) { ignored.push("--headless"); }
    if (ignored.length) {
        console.error(c.yellow(`⚠ ${ignored.join(", ")} ${ignored.length > 1 ? "are" : "is"} ignored${opts.action ? ` with --${opts.action === "fix" ? "issue" : opts.action}` : ""}.`));
    }

    return opts;
};

const issueChoice = i => {
    const labels = labelNames(i);
    const meta = [
        i.state === "closed" ? c.red("closed") : null,
        labels.length ? c.yellow(labels.map(l => `[${l}]`).join(" ")) : null,
        i.comments ? c.dim(`💬 ${i.comments}`) : null,
        c.dim(ago(i.updated_at))
    ].filter(Boolean).join(" ");
    return {
        value: i.number,
        name: `${c.cyan(("#" + i.number).padEnd(6))} ${i.title}  ${meta}`,
        description: (i.body || "No description.").replace(/\s+/g, " ").trim().slice(0, 160),
        haystack: `#${i.number} ${i.number} ${i.title} ${labels.join(" ")} ${i.user && i.user.login}`.toLowerCase()
    };
};

// A searchable multi-select: ⏎ toggles an issue, "Done" finishes
const DONE = Symbol("done");
const pickIssues = async all => {
    const choices = all.map(issueChoice);
    const selected = [];

    for (;;) {
        const refs = selected.map(n => `#${n}`).join(", ");
        const picked = await search({
            message: "Which issues do you want to fix?" + (selected.length ? c.dim(` (${selected.length} selected)`) : ""),
            pageSize: 12,
            source: term => {
                const words = (term || "").toLowerCase().split(/\s+/).filter(Boolean);
                const items = choices
                    .filter(ch => words.every(w => ch.haystack.includes(w)))
                    .map(({ haystack, ...ch }) => ({
                        ...ch,
                        name: `${selected.includes(ch.value) ? c.green("◉") : c.dim("◯")} ${ch.name}`
                    }));
                // While filtering, ⏎ should pick the match, so "Done" only shows without a filter
                return selected.length && !words.length
                    ? [{ value: DONE, name: c.green(`✔ Done: fix ${refs}`), description: "Start working on the selected issues, in this order." }, ...items]
                    : items;
            }
        }, { clearPromptOnDone: true });

        if (picked === DONE) { break; }
        const index = selected.indexOf(picked);
        if (index === -1) {
            selected.push(picked);
        } else {
            selected.splice(index, 1);
        }
    }

    const titles = Object.fromEntries(all.map(i => [i.number, i.title]));
    console.log(`${c.green("✔")} ${c.bold("Issues to fix:")} ${selected.map(n => `${c.cyan(`#${n}`)} ${titles[n]}`).join(c.dim(" · "))}`);
    return selected;
};

const printIssue = (issue, lines) => {
    const labels = labelNames(issue);
    console.log(`  ${c.bold(c.cyan(`#${issue.number}`))} ${c.bold(issue.title)}`);
    console.log(`  ${c.dim(`by @${issue.user.login} · ${ago(issue.created_at)} · ${issue.comments} comment${issue.comments === 1 ? "" : "s"}`)}${labels.length ? "  " + c.yellow(labels.join(", ")) : ""}`);
    console.log(`  ${c.dim(c.underline(issue.html_url))}`);
    const body = (issue.body || "No description provided.").trim().split("\n").filter(l => l.trim()).slice(0, lines);
    console.log(c.dim(body.map(l => "  │ " + l.slice(0, 100)).join("\n")));
    console.log();
};

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const duration = ms => {
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};

// Runs the agent hidden, showing a live status line. Keys: v shows/hides the activity, Ctrl+C stops it.
const follow = (agent, prompt, { subject = "", ...options }) => new Promise((resolve, reject) => {
    const tty = process.stderr.isTTY;
    const keys = tty && process.stdin.isTTY;
    const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
    const start = Date.now();
    let frame = 0, activity = "Starting…", verbose = false, edits = 0, commands = 0, stopping = false;

    const render = () => {
        if (!tty) { return; }
        const width = (process.stderr.columns || 80) - 1;
        const status = `${agent.name} is working${subject} · ${duration(Date.now() - start)} · `;
        const rest = Math.max(10, width - status.length - 2);
        const what = activity.length > rest ? activity.slice(0, rest - 1) + "…" : activity;
        process.stderr.write(`\r\x1b[2K${c.cyan(frames[frame++ % frames.length])} ${c.dim(status)}${what}`);
    };
    const above = text => {
        if (tty) { process.stderr.write("\r\x1b[2K"); }
        console.log(text);
        render();
    };

    const job = agent.run(prompt, {
        ...options,
        onEvent (event) {
            if (event.type === "activity") {
                activity = event.text;
                if (event.edit || event.text.startsWith("✎")) { edits++; }
                if (event.text.startsWith("$")) { commands++; }
                if (verbose) { above(c.dim(`  ${event.text}`)); }
            } else if (event.type === "message" && verbose) {
                above(event.text.trim().split("\n").map(l => `  ${c.dim("│")} ${l}`).join("\n"));
            } else if (event.type === "error") {
                above(c.yellow(`  ⚠ ${event.text}`));
            }
        }
    });

    const onKey = key => {
        if (key === "\u0003") {
            if (stopping) { return; }
            stopping = true;
            activity = "Stopping…";
            job.stop();
        } else if (key.toLowerCase() === "v") {
            verbose = !verbose;
            above(c.dim(verbose ? "  Showing what it's doing (press v to hide)" : "  Hiding the activity (press v to show it)"));
        }
    };
    if (keys) {
        process.stdin.setRawMode(true);
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", onKey);
        process.stdin.resume();
    }
    const timer = tty ? setInterval(render, 100) : null;

    const cleanup = () => {
        if (timer) { clearInterval(timer); }
        if (tty) { process.stderr.write("\r\x1b[2K"); }
        if (keys) {
            process.stdin.off("data", onKey);
            process.stdin.setRawMode(false);
            process.stdin.pause();
        }
    };

    job.done.then(result => {
        cleanup();
        resolve({ ...result, elapsed: Date.now() - start, edits, commands });
    }, err => {
        cleanup();
        reject(err);
    });
});

// What the agent left behind: commits (one per issue?) and uncommitted changes
const summarize = ({ repository, startHead, commit, issues }) => {
    const commits = repository.commitsSince(startHead);
    if (commits.length) {
        console.log();
        console.log(c.bold(`Commits (${commits.length}):`));
        commits.forEach(cm => console.log(`  ${c.yellow(cm.hash)} ${cm.subject}`));
        const attributed = commits.filter(cm => /co-authored-by|generated with/i.test(cm.body));
        if (attributed.length) {
            console.log(c.yellow(`⚠ ${attributed.map(cm => cm.hash).join(", ")} still mention${attributed.length === 1 ? "s" : ""} an AI co-author: check the message${attributed.length === 1 ? "" : "s"}.`));
        }
    }
    if (commit) {
        const committed = new Set(commits.flatMap(cm => [...`${cm.subject}\n${cm.body}`.matchAll(/#(\d+)/g)].map(m => +m[1])));
        const missing = issues.filter(i => !committed.has(i.number)).map(i => `#${i.number}`);
        if (missing.length) {
            console.log(c.dim(`No commit for ${missing.join(", ")} (skipped, or not finished).`));
        }
    }
    try {
        const status = repository.status();
        console.log();
        if (status) {
            console.log(c.bold("Uncommitted changes:"));
            console.log(status.split("\n").map(l => "  " + l).join("\n"));
            console.log(c.dim("\nReview them with `git diff`."));
        } else if (!commits.length) {
            console.log(c.dim("No changes."));
        }
    } catch (e) {}
};

const run = async args => {
    const opts = validate(args);

    // Repository & authentication
    let repository;
    if (args.repo) {
        const parsed = GitHub.parseUrl(args.repo);
        if (!parsed) { throw new Error(`Invalid --repo "${args.repo}": use owner/name.`); }
        let root = process.cwd();
        try { root = Repository.detect().root; } catch (e) {}
        repository = new Repository({ ...parsed, root });
    } else {
        repository = Repository.detect();
    }
    const { owner, repo, root } = repository;
    const github = new GitHub({ owner, repo, token: GitHub.readToken() });

    console.log();
    console.log(`${c.bgMagenta(c.white(c.bold(" issufy ")))} ${c.bold(repository.fullName)} ${c.dim(github.token ? "· authenticated" : "· public access (no token found in ~/.github-config.json)")}`);
    console.log();

    // Which agents are available?
    const installed = Agent.detect();
    if (!args.print) {
        if (opts.agent && !installed.some(a => a.id === opts.agent)) {
            throw new Error(`${Agent.get(opts.agent).bin} is not installed or not in PATH.`);
        }
        if (!installed.length) {
            throw new Error(`No AI CLI found. Install one of: ${Agent.ids().join(", ")} (or use --print to just get the prompt).`);
        }
    }

    // What to do?
    const action = opts.action || await select({
        message: "What would you like to do?",
        choices: [
            { value: "fix", name: "🐛  Fix issues", description: "Pick one or more issues from GitHub and let the AI work on them." },
            { value: "enhance", name: "✨  Enhance the project", description: "Let the AI review the code and functionality, and improve it." },
            { value: "tests", name: "🧪  Write tests for the project", description: "Improve the test suite in general, not tied to an issue." }
        ]
    });

    let issues = [];

    if (action === "fix") {
        let numbers = opts.issues;

        if (!numbers) {
            const stateLabel = args.state === "all" ? "" : args.state + " ";
            const spin = spinner(`Fetching ${stateLabel}issues of ${repository.fullName}…`);
            let all;
            try {
                all = await github.issues({ state: args.state, limit: 300 });
            } finally {
                spin.stop();
            }

            if (!all.length) {
                console.log(c.green(`✨ No ${stateLabel}issues in ${repository.fullName}. Nothing to fix!`));
                console.log(c.dim(`   Try ${c.bold("issufy --enhance")} to improve the project instead.`));
                return;
            }
            console.log(c.dim(`Found ${all.length} issue${all.length === 1 ? "" : "s"}. Type to filter, ⏎ to select or unselect, then choose "Done".\n`));
            numbers = await pickIssues(all);
        }

        const spin = spinner(`Loading ${numbers.length === 1 ? `issue #${numbers[0]}` : `${numbers.length} issues`}…`);
        try {
            issues = await Promise.all(numbers.map(n => github.issue(n)));
        } finally {
            spin.stop();
        }
        const prs = issues.filter(i => i.pull_request).map(i => `#${i.number}`);
        if (prs.length) { throw new Error(`${prs.join(", ")} ${prs.length > 1 ? "are pull requests" : "is a pull request"}, not ${prs.length > 1 ? "issues" : "an issue"}.`); }

        console.log();
        issues.forEach(issue => printIssue(issue, issues.length > 1 ? 2 : 8));
    }

    // Enhancement areas
    let areas = opts.areas;
    if (action === "enhance" && !areas) {
        const defaults = ["features", "ux", "robustness"];
        areas = args.yes ? defaults : await checkbox({
            message: "Which areas should the AI look at?",
            required: true,
            choices: toChoices(ENHANCE_AREAS, ICONS.areas).map(ch => ({ ...ch, checked: defaults.includes(ch.value) }))
        });
    }

    // How much AI?
    const aiLevel = opts.aiLevel || await select({
        message: "How strong should the AI influence be?",
        default: "pair",
        choices: toChoices(AI_LEVELS, ICONS.level)
    });

    const scope = opts.scope || await select({
        message: {
            fix: "How big may the change be?",
            enhance: "How big may the enhancements be?",
            tests: "How much may production code change?"
        }[action],
        default: action === "enhance" ? "focused" : "minimal",
        choices: toChoices(CHANGE_SCOPES, ICONS.scope)
    });

    let tests = opts.tests;
    if (action !== "tests" && !tests) {
        const rename = action === "fix" ? s => s : s => s
            .replace(/this issue|the issue/g, "the enhancements")
            .replace("fail before the fix and pass after it", "cover the new behavior");
        tests = await select({
            message: "Should the AI write tests?",
            default: "issue",
            choices: toChoices(TEST_MODES, ICONS.tests, rename)
        });
    }

    let focus = opts.focus;
    if (action !== "fix" && focus === undefined && !args.yes) {
        focus = await input({
            message: `Anything specific to focus on? ${c.dim("(optional, enter for the whole project)")}`
        });
    }

    let notes = opts.notes;
    if (notes === undefined && !args.yes) {
        notes = await input({ message: `Extra notes for the AI? ${c.dim("(optional, enter to skip)")}` });
    }

    // Commits: one per issue, by default when fixing several (never in advisory mode)
    const commit = action === "fix" && aiLevel !== "guide" && (opts.commit !== undefined ? opts.commit : issues.length > 1);
    let dirty = [];
    if (commit) {
        try { dirty = repository.dirtyPaths(); } catch (e) {}
        if (dirty.length) {
            console.log(c.yellow(`⚠ There are uncommitted changes (${dirty.length} path${dirty.length === 1 ? "" : "s"}). The AI is told to leave them alone and to commit only its own changes.`));
        }
    }

    const common = { owner, repo, aiLevel, scope, extra: notes };
    let prompt = {
        fix: () => Prompts.fix({ ...common, issues, tests, commit, dirty }),
        enhance: () => Prompts.enhance({ ...common, tests, areas, focus }),
        tests: () => Prompts.tests({ ...common, focus })
    }[action]();

    if (args.print) {
        console.log("\n" + prompt);
        return;
    }

    let agent = opts.agent && Agent.get(opts.agent);
    if (!agent) {
        if (installed.length === 1 || args.yes) {
            agent = installed.find(a => a.id === "claude") || installed[0];
            console.log(c.dim(`Using ${agent.name}.`));
        } else {
            agent = await select({
                message: "Which AI should do the work?",
                choices: installed.map(a => ({ value: a, name: a.name, description: `Runs \`${a.bin}\` in ${root}` }))
            });
        }
    }

    // Final review: how to run it, or look at the prompt first
    let background = opts.background;
    if (background === undefined && args.yes) { background = true; }

    if (!args.yes) {
        for (;;) {
            const startChoices = background === undefined ? [
                { value: "background", name: "🌙  Run in the background", description: `${agent.name} works out of sight while issufy shows its progress, then the result. Press v to peek.` },
                { value: "watch", name: "👀  Run it here and watch it work", description: `Opens ${agent.name} in this terminal.` }
            ] : [
                { value: background ? "background" : "watch", name: `▶️   Start ${agent.name}${background ? " in the background" : ""}` }
            ];
            const next = await select({
                message: "Ready?",
                choices: [
                    ...startChoices,
                    { value: "preview", name: "📄  Preview the prompt" },
                    { value: "edit", name: "✏️   Edit the prompt in $EDITOR" },
                    { value: "cancel", name: "✖️   Cancel" }
                ]
            });

            if (next === "cancel") { return console.log(c.dim("Cancelled.")); }
            if (next === "preview") {
                console.log("\n" + c.dim("─".repeat(60)) + "\n" + prompt + "\n" + c.dim("─".repeat(60)) + "\n");
                continue;
            }
            if (next === "edit") {
                prompt = await editor({ message: "Edit the prompt", default: prompt, postfix: ".md", waitForUserInput: false });
                continue;
            }
            background = next === "background";
            break;
        }
    }

    // A dedicated branch keeps the work separate (pointless in advisory mode)
    const issuesBranch = () => {
        const numbers = issues.map(i => i.number);
        return `issufy/issues-${numbers.slice(0, 5).join("-")}${numbers.length > 5 ? `-and-${numbers.length - 5}-more` : ""}`;
    };
    const branchName = {
        fix: issues.length === 1 ? issues[0] : action === "fix" && issuesBranch(),
        enhance: `issufy/enhance-${today()}`,
        tests: `issufy/tests-${today()}`
    }[action];
    let wantsBranch = opts.branch;
    if (wantsBranch === undefined) {
        wantsBranch = aiLevel !== "guide" && (args.yes || await confirm({
            message: typeof branchName === "object" ? `Create a branch for #${branchName.number}?` : `Create a branch (${branchName})?`,
            default: true
        }));
    }
    if (wantsBranch) {
        try {
            const branch = repository.createBranch(branchName);
            console.log(c.green(`✔ Switched to branch ${c.bold(branch)}`));
        } catch (e) {
            console.log(c.yellow(`⚠ Could not create the branch (${(e.stderr || e.message).toString().trim()}). Continuing on the current one.`));
        }
    }

    const readOnly = aiLevel === "guide";
    const startHead = repository.head();
    const summary = () => summarize({ repository, startHead, commit: commit && action === "fix", issues });

    if (!background) {
        console.log(c.dim(`\nHanding over to ${agent.name}…\n`));
        process.exitCode = await agent.attach(prompt, { cwd: root, headless: args.headless, readOnly, noAttribution: commit });
        summary();
        return;
    }

    // In the background: show the progress, then the result, and allow replies
    let log;
    try {
        const dir = repository.dataDir();
        fs.mkdirSync(dir, { recursive: true });
        log = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${agent.id}.jsonl`);
    } catch (e) {}

    const subject = action === "fix" ? ` on ${issues.map(i => `#${i.number}`).join(", ")}` : action === "tests" ? " on the tests" : " on enhancements";
    console.log();
    console.log(`${c.magenta("🌙")} ${agent.name} is working${subject} in the background.` + (process.stdin.isTTY ? c.dim(" Press v to show what it's doing, Ctrl+C to stop it.") : ""));
    console.log();

    let message = prompt, sessionId = null, result;
    for (;;) {
        result = await follow(agent, message, { cwd: root, readOnly, noAttribution: commit, resume: sessionId, log, subject });
        sessionId = result.sessionId || sessionId;
        if (process.stderr.isTTY) { process.stderr.write("\x07"); }

        const stats = c.dim(` · ${plural(result.edits, "edit")} · ${plural(result.commands, "command")}`);
        if (result.stopped) {
            console.log(c.yellow(`■ Stopped ${agent.name} after ${duration(result.elapsed)}`) + stats);
        } else if (result.error) {
            console.log(c.red(`✖ ${agent.name} failed after ${duration(result.elapsed)}: ${result.error}`));
        } else {
            console.log(c.green(`✔ ${agent.name} finished in ${duration(result.elapsed)}`) + stats);
        }
        if (result.text) {
            console.log();
            console.log(result.text.split("\n").map(l => `  ${c.dim("│")} ${l}`).join("\n"));
        }
        summary();

        if (args.yes || !process.stdin.isTTY || result.stopped || !sessionId) { break; }
        console.log();
        const reply = await input({ message: `💬 Reply to ${agent.name} ${c.dim("(enter to finish)")}` });
        if (!reply.trim()) { break; }
        message = reply;
        console.log();
    }

    if (log) { console.log(c.dim(`\nFull log: ${log}`)); }
    process.exitCode = result.error ? 1 : 0;
};

new Tilda({
    name: "issufy",
    version: pkg.version,
    description: pkg.description,
    documentation: pkg.homepage,
    examples: [
        "issufy",
        "issufy -i 42 -l autopilot -c minimal -T issue -y",
        "issufy -i 12,15,20 -l autopilot -g",
        "issufy -e -A ux,robustness -l pair -a claude",
        "issufy -t -f 'the parser' -p > prompt.md",
        "issufy -i 42 -w"
    ],
    notes: "Run it inside a GitHub repository: pick one or more issues (or ask for tests, or a general enhancement), choose how much the AI should do, and hand it over to Claude Code, Codex or Gemini CLI. Every question answered by an option is skipped. "
         + "The GitHub token is read from ~/.github-config.json ({ \"token\": \"...\" }), or from GITHUB_TOKEN / GH_TOKEN. Without one, only public issues are fetched."
})
// Tilda lists the options in reverse order, and sorts their `opts` in place: give it copies
.option(OPTIONS.map(o => ({ ...o, opts: [...o.opts] })).reverse())
.main(action => {
    run(readArgs(action)).catch(err => {
        if (err && (err.name === "ExitPromptError" || err.name === "AbortPromptError")) {
            console.log(c.dim("\nBye! 👋"));
            process.exit(130);
        }
        console.error(c.red(`✖ ${err.message}`));
        process.exit(1);
    });
});
