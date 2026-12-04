import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GitHub, Repository, Agent, Prompts, AI_LEVELS, CHANGE_SCOPES } from "../lib/index.js";

test("GitHub.parseUrl handles common remote formats", () => {
    const expected = { owner: "IonicaBizau", repo: "issufy" };
    [
        "git+ssh://git@github.com/IonicaBizau/issufy.git",
        "git@github.com:IonicaBizau/issufy.git",
        "https://github.com/IonicaBizau/issufy",
        "https://github.com/IonicaBizau/issufy.git",
        "IonicaBizau/issufy"
    ].forEach(url => assert.deepStrictEqual(GitHub.parseUrl(url), expected, url));
    assert.strictEqual(GitHub.parseUrl("https://gitlab.com/foo/bar"), null);
});

test("Repository.slugify creates branch-friendly names", () => {
    assert.strictEqual(Repository.slugify("Fix: crash on Ünicode input!"), "fix-crash-on-unicode-input");
});

test("Repository.branchName derives the name from the issue", () => {
    assert.strictEqual(Repository.branchName({ number: 7, title: "Crash on start" }), "issue-7-crash-on-start");
});

test("Agent builds the right command line for each CLI", () => {
    assert.deepStrictEqual(Agent.ids(), ["claude", "codex", "gemini"]);
    assert.deepStrictEqual(Agent.get("claude").args("hi"), ["hi"]);
    assert.deepStrictEqual(Agent.get("claude").args("hi", { mode: "headless" }), ["-p", "--permission-mode", "auto", "--", "hi"]);
    assert.deepStrictEqual(Agent.get("claude").args("hi", { mode: "headless", readOnly: true }), ["-p", "--permission-mode", "plan", "--", "hi"]);
    assert.deepStrictEqual(Agent.get("claude").args("hi", { mode: "stream", resume: "abc" }),
        ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "auto", "--resume", "abc", "--", "hi"]);
    assert.deepStrictEqual(Agent.get("codex").args("hi", { mode: "headless" }), ["exec", "--sandbox", "workspace-write", "hi"]);
    assert.deepStrictEqual(Agent.get("codex").args("hi", { mode: "stream", resume: "t1", readOnly: true }),
        ["exec", "resume", "--json", "-c", 'sandbox_mode="read-only"', "t1", "hi"]);
    assert.deepStrictEqual(Agent.get("gemini").args("hi", { mode: "headless" }), ["--approval-mode", "auto_edit", "hi"]);
    assert.deepStrictEqual(Agent.get("gemini").args("hi"), ["-i", "hi"]);
    assert.throws(() => Agent.get("nope"), /Unknown agent/);
});

test("Agent parses the JSON events of each CLI", () => {
    const claude = Agent.get("claude"), codex = Agent.get("codex"), gemini = Agent.get("gemini");
    const cwd = "/repo";
    assert.deepStrictEqual(claude.parse('{"type":"system","subtype":"init","session_id":"s1"}'), [{ type: "session", id: "s1" }]);
    assert.deepStrictEqual(
        claude.parse(JSON.stringify({ type: "assistant", message: { content: [
            { type: "tool_use", name: "Edit", input: { file_path: "/repo/lib/a.js" } },
            { type: "tool_use", name: "Bash", input: { command: "npm test" } },
            { type: "text", text: "Done." }
        ] } }), { cwd }),
        [{ type: "activity", text: "✎ lib/a.js" }, { type: "activity", text: "$ npm test" }, { type: "message", text: "Done." }]
    );
    assert.deepStrictEqual(claude.parse('{"type":"result","result":"All good","is_error":false}'), [{ type: "result", text: "All good", error: null }]);
    assert.deepStrictEqual(codex.parse('{"type":"thread.started","thread_id":"t1"}'), [{ type: "session", id: "t1" }]);
    assert.deepStrictEqual(codex.parse('{"type":"item.started","item":{"type":"command_execution","command":"ls"}}'), [{ type: "activity", text: "$ ls" }]);
    assert.deepStrictEqual(codex.parse('{"type":"turn.failed","error":{"message":"nope"}}'), [{ type: "result", error: "nope" }]);
    assert.deepStrictEqual(gemini.parse('{"type":"tool_use","tool_name":"run_shell_command","parameters":{"command":"ls"}}'), [{ type: "activity", text: "$ ls", edit: false }]);
    assert.deepStrictEqual(claude.parse("not json"), []);
});

test("GitHub.readToken reads ~/.github-config.json", () => {
    const file = path.join(os.tmpdir(), `issufy-${process.pid}.json`);
    fs.writeFileSync(file, JSON.stringify({ token: " abc " }));
    try {
        assert.strictEqual(GitHub.readToken(file), "abc");
    } finally {
        fs.unlinkSync(file);
    }
});

const issue = {
    number: 42,
    title: "It crashes",
    html_url: "https://github.com/foo/bar/issues/42",
    user: { login: "alice" },
    labels: [{ name: "bug" }],
    body: "Steps to reproduce…",
    comments_list: [{ user: { login: "bob" }, created_at: "2024-01-01T00:00:00Z", body: "Same here" }]
};

test("Prompts.fix includes the issue and the chosen options", () => {
    const prompt = Prompts.fix({ owner: "foo", repo: "bar", issue, aiLevel: "autopilot", scope: "minimal", tests: "issue", extra: "Keep Node 18 support" });
    assert.match(prompt, /issue #42/);
    assert.match(prompt, /Labels: bug/);
    assert.match(prompt, /@bob/);
    assert.match(prompt, /Autopilot/);
    assert.match(prompt, /smallest possible change/);
    assert.match(prompt, /regression tests/);
    assert.match(prompt, /Keep Node 18 support/);
});

test("Prompts.fix rejects unknown options", () => {
    assert.throws(() => Prompts.fix({ owner: "foo", repo: "bar", issue, aiLevel: "nope" }), /Unknown AI level/);
});

test("Prompts.enhance includes the chosen areas and validates them", () => {
    const prompt = Prompts.enhance({ owner: "foo", repo: "bar", aiLevel: "pair", scope: "focused", tests: "issue", areas: ["ux", "docs"] });
    assert.match(prompt, /enhance it/);
    assert.match(prompt, /Usability/);
    assert.match(prompt, /Documentation/);
    assert.doesNotMatch(prompt, /Performance:/);
    assert.match(prompt, /STOP and let me choose/);
    assert.throws(() => Prompts.enhance({ owner: "foo", repo: "bar", areas: ["nope"] }), /Unknown enhancement area/);
    assert.throws(() => Prompts.enhance({ owner: "foo", repo: "bar", areas: [] }), /at least one/);
});

test("Prompts.tests covers every level and scope", () => {
    Object.keys(AI_LEVELS).forEach(aiLevel => {
        Object.keys(CHANGE_SCOPES).forEach(scope => {
            const prompt = Prompts.tests({ owner: "foo", repo: "bar", aiLevel, scope, focus: "parser" });
            assert.match(prompt, /test suite/);
            assert.match(prompt, /Focus on: parser/);
            assert.doesNotMatch(prompt, /undefined/);
        });
    });
});

test("Prompts.fix handles several issues, committing each one without AI attribution", () => {
    const second = { ...issue, number: 43, title: "It hangs", comments_list: [] };
    const prompt = Prompts.fix({ owner: "foo", repo: "bar", issues: [issue, second], aiLevel: "autopilot", scope: "minimal", tests: "issue", commit: true, dirty: ["notes.txt"] });
    assert.match(prompt, /resolve these 2 GitHub issues: #42, #43/);
    assert.match(prompt, /Issue 2 of 2: #43/);
    assert.match(prompt, /each fix in its own, separate commit/);
    assert.match(prompt, /Fixes #<number>/);
    assert.match(prompt, /no `Co-Authored-By` trailers/);
    assert.match(prompt, /notes\.txt/);
    assert.doesNotMatch(prompt, /this issue/);
});

test("Prompts.fix doesn't commit in advisory mode, or unless asked", () => {
    assert.doesNotMatch(Prompts.fix({ owner: "foo", repo: "bar", issue, aiLevel: "guide", commit: true }), /## Commits/);
    assert.match(Prompts.fix({ owner: "foo", repo: "bar", issue }), /Do not commit/);
});

test("Agent can disable Claude's commit attribution", () => {
    const args = Agent.get("claude").args("hi", { mode: "stream", noAttribution: true });
    assert.strictEqual(args[0], "--settings");
    assert.deepStrictEqual(JSON.parse(args[1]), { includeCoAuthoredBy: false, attribution: { commit: "", pr: "" } });
    assert.deepStrictEqual(Agent.get("codex").args("hi", { noAttribution: true }), ["hi"]);
});
