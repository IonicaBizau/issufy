import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const CLAUDE_NO_ATTRIBUTION = JSON.stringify({ includeCoAuthoredBy: false, attribution: { commit: "", pr: "" } });

const short = (text, max = 80) => {
    text = String(text || "").replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max - 1) + "…" : text;
};

/**
 * How each supported AI CLI is started with a prompt.
 *
 *  - `interactive`: a session in the terminal, starting with the prompt.
 *  - `headless`: a one-shot run printing plain text. Nobody is there to
 *    approve anything, so the agent may edit files, unless it is `readOnly`.
 *  - `stream`: a one-shot run printing JSON events (used to run the agent
 *    in the background while showing its progress). With `resume`, it
 *    continues an earlier session.
 *  - `parse`: turns one JSON event into normalized events (see `Agent.run`).
 *  - `noAttribution`: extra arguments that stop the CLI from adding AI
 *    attribution (e.g. `Co-Authored-By`) to commits.
 */
const DEFINITIONS = {
    claude: {
        name: "Claude Code",
        bin: "claude",
        interactive: prompt => [prompt],
        headless: (prompt, { readOnly }) => ["-p", "--permission-mode", readOnly ? "plan" : "auto", "--", prompt],
        stream: (prompt, { readOnly, resume }) => [
            "-p", "--output-format", "stream-json", "--verbose",
            "--permission-mode", readOnly ? "plan" : "auto",
            ...(resume ? ["--resume", resume] : []),
            "--", prompt
        ],
        noAttribution: () => ["--settings", CLAUDE_NO_ATTRIBUTION],
        parse (event, { cwd }) {
            if (event.type === "system" && event.subtype === "init") {
                return [{ type: "session", id: event.session_id }];
            }
            if (event.type === "assistant" && event.message && Array.isArray(event.message.content)) {
                return event.message.content.map(part => {
                    if (part.type === "tool_use") { return { type: "activity", text: describeClaudeTool(part.name, part.input || {}, cwd) }; }
                    if (part.type === "text" && part.text.trim()) { return { type: "message", text: part.text }; }
                    return null;
                }).filter(Boolean);
            }
            if (event.type === "result") {
                return [{ type: "result", text: event.result || "", error: event.is_error ? (event.result || event.subtype || "failed") : null }];
            }
            return [];
        }
    },
    codex: {
        name: "Codex",
        bin: "codex",
        interactive: prompt => [prompt],
        headless: (prompt, { readOnly }) => ["exec", "--sandbox", readOnly ? "read-only" : "workspace-write", prompt],
        stream: (prompt, { readOnly, resume }) => {
            const sandbox = readOnly ? "read-only" : "workspace-write";
            return resume
                ? ["exec", "resume", "--json", "-c", `sandbox_mode="${sandbox}"`, resume, prompt]
                : ["exec", "--json", "--sandbox", sandbox, prompt];
        },
        parse (event, { cwd }) {
            const item = event.item || {};
            if (event.type === "thread.started") { return [{ type: "session", id: event.thread_id }]; }
            if (event.type === "item.started" && item.type === "command_execution") {
                return [{ type: "activity", text: `$ ${short(item.command)}` }];
            }
            if (event.type === "item.completed") {
                if (item.type === "agent_message" && item.text) { return [{ type: "message", text: item.text }]; }
                if (item.type === "file_change") {
                    const paths = (item.changes || []).map(ch => relative(ch.path, cwd)).join(", ");
                    return [{ type: "activity", text: `✎ ${short(paths)}`, edit: true }];
                }
                if (item.type === "web_search") { return [{ type: "activity", text: `Searching the web: ${short(item.query)}` }]; }
                if (item.type === "mcp_tool_call") { return [{ type: "activity", text: `${item.server}: ${item.tool}` }]; }
            }
            if (event.type === "turn.failed") { return [{ type: "result", error: (event.error && event.error.message) || "failed" }]; }
            if (event.type === "error") { return [{ type: "error", text: event.message }]; }
            if (event.type === "turn.completed") { return [{ type: "result" }]; }
            return [];
        }
    },
    gemini: {
        name: "Gemini CLI",
        bin: "gemini",
        interactive: prompt => ["-i", prompt],
        headless: (prompt, { readOnly }) => [...(readOnly ? [] : ["--approval-mode", "auto_edit"]), prompt],
        // Gemini CLI resumes by "latest" or index, not by id
        stream: (prompt, { readOnly, resume }) => [
            "-o", "stream-json",
            ...(readOnly ? [] : ["--approval-mode", "auto_edit"]),
            ...(resume ? ["--resume", "latest"] : []),
            prompt
        ],
        parse (event, { cwd }) {
            if (event.type === "init") { return [{ type: "session", id: event.session_id || "latest" }]; }
            if (event.type === "message" && event.role === "assistant" && event.content) {
                return [{ type: event.delta ? "delta" : "message", text: event.content }];
            }
            if (event.type === "tool_use") {
                const p = event.parameters || {};
                const target = p.command ? `$ ${short(p.command)}` : p.file_path || p.path ? relative(p.file_path || p.path, cwd) : "";
                const edit = /write|replace|edit/i.test(event.tool_name || "");
                return [{ type: "activity", text: edit ? `✎ ${target}` : target.startsWith("$") ? target : `${event.tool_name} ${target}`.trim(), edit }];
            }
            if (event.type === "error") { return [{ type: "error", text: event.message }]; }
            if (event.type === "result") {
                return [{ type: "result", error: event.status && event.status !== "success" ? (event.error && event.error.message) || event.status : null }];
            }
            return [];
        }
    }
};

const relative = (file, cwd) => {
    if (!file) { return ""; }
    return cwd && path.isAbsolute(file) ? path.relative(cwd, file) || "." : file;
};

const describeClaudeTool = (name, input, cwd) => {
    const file = relative(input.file_path || input.notebook_path || input.path, cwd);
    switch (name) {
        case "Bash": return `$ ${short(input.command)}`;
        case "Edit": case "MultiEdit": case "Write": case "NotebookEdit": return `✎ ${file}`;
        case "Read": return `Reading ${file}`;
        case "Grep": return `Searching for ${short(input.pattern, 40)}`;
        case "Glob": return `Looking for ${short(input.pattern, 40)}`;
        case "WebFetch": return `Reading ${short(input.url, 60)}`;
        case "WebSearch": return `Searching the web: ${short(input.query, 50)}`;
        case "TodoWrite": return "Planning";
        case "Task": case "Agent": return `Delegating: ${short(input.description, 50)}`;
        default: return name;
    }
};

/**
 * Agent
 * An AI coding CLI (Claude Code, Codex or Gemini CLI).
 *
 * @example
 * const agent = Agent.get("claude");
 * await agent.run("Fix the bug in lib/index.js", { onEvent: e => console.log(e) }).done;
 */
export class Agent {

    /**
     * @param {String} id The agent id (`claude`, `codex`, `gemini`).
     */
    constructor (id) {
        const def = DEFINITIONS[id];
        if (!def) { throw new Error(`Unknown agent: ${id}`); }
        this.id = id;
        this.name = def.name;
        this.bin = def.bin;
        this.def = def;
    }

    /**
     * ids
     * The ids of the supported agents.
     *
     * @name ids
     * @function
     * @return {Array<String>} The ids.
     */
    static ids () {
        return Object.keys(DEFINITIONS);
    }

    /**
     * get
     * Returns the agent with this id.
     *
     * @name get
     * @function
     * @param {String} id The agent id.
     * @return {Agent} The agent.
     */
    static get (id) {
        return new Agent(id);
    }

    /**
     * which
     * Checks whether an executable exists in `PATH`.
     *
     * @name which
     * @function
     * @param {String} bin The executable name.
     * @return {Boolean} `true` if found.
     */
    static which (bin) {
        const exts = process.platform === "win32" ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";") : [""];
        return (process.env.PATH || "").split(path.delimiter).some(dir =>
            exts.some(ext => {
                try {
                    fs.accessSync(path.join(dir, bin + ext), fs.constants.X_OK);
                    return true;
                } catch (e) {
                    return false;
                }
            })
        );
    }

    /**
     * detect
     * Returns the supported agents that are installed.
     *
     * @name detect
     * @function
     * @return {Array<Agent>} The installed agents.
     */
    static detect () {
        return Agent.ids().map(id => new Agent(id)).filter(agent => agent.installed);
    }

    get installed () {
        return Agent.which(this.bin);
    }

    /**
     * args
     * The command line arguments used to start the agent with a prompt.
     *
     * @name args
     * @function
     * @param {String} prompt The prompt.
     * @param {Object} options `{ mode = "interactive", readOnly = false, noAttribution = false, resume }`,
     * where `mode` is `interactive`, `headless` or `stream`.
     * @return {Array<String>} The arguments.
     */
    args (prompt, { mode = "interactive", readOnly = false, noAttribution = false, resume } = {}) {
        if (!this.def[mode]) { throw new Error(`Unknown mode: ${mode}`); }
        const extra = noAttribution && this.def.noAttribution ? this.def.noAttribution() : [];
        return [...extra, ...this.def[mode](prompt, { readOnly, resume })];
    }

    /**
     * parse
     * Turns a line of the agent's JSON output into normalized events.
     *
     * @name parse
     * @function
     * @param {String} line A line of output.
     * @param {Object} options `{ cwd }` (used to shorten paths).
     * @return {Array<Object>} The events (see `run`).
     */
    parse (line, { cwd } = {}) {
        let event;
        try {
            event = JSON.parse(line);
        } catch (e) {
            return [];
        }
        return this.def.parse(event, { cwd }) || [];
    }

    /**
     * attach
     * Runs the agent in the current terminal (you see it and can talk to it).
     *
     * @name attach
     * @function
     * @param {String} prompt The prompt.
     * @param {Object} options `{ cwd, headless = false, readOnly = false, noAttribution = false }`
     * @return {Promise<Number>} The exit code.
     */
    attach (prompt, { cwd = process.cwd(), headless = false, readOnly = false, noAttribution = false } = {}) {
        return new Promise((resolve, reject) => {
            const args = this.args(prompt, { mode: headless ? "headless" : "interactive", readOnly, noAttribution });
            const child = spawn(this.bin, args, { cwd, stdio: "inherit" });
            child.on("error", err => reject(err.code === "ENOENT" ? new Error(`${this.bin} is not installed or not in PATH.`) : err));
            child.on("exit", code => resolve(code === null ? 1 : code));
        });
    }

    /**
     * run
     * Runs the agent in the background (its output is not shown), reporting
     * its progress as events:
     *
     *  - `{ type: "session", id }`: the session id (to `resume` it later).
     *  - `{ type: "activity", text, edit }`: what it is doing (e.g. `$ npm test`).
     *  - `{ type: "message", text }` / `{ type: "delta", text }`: what it says.
     *  - `{ type: "error", text }`: a non-fatal error.
     *  - `{ type: "result", text, error }`: it finished.
     *
     * @name run
     * @function
     * @param {String} prompt The prompt (or, with `resume`, the reply).
     * @param {Object} options `{ cwd, readOnly, noAttribution, resume, log, onEvent }`:
     *  - `resume` (String): A session id to continue.
     *  - `log` (String): A file where the raw output is appended.
     *  - `onEvent` (Function): Called with every event.
     * @return {Object} `{ stop, done }`: `stop()` stops the agent, `done` is a
     * promise resolving `{ code, sessionId, text, error, stopped }`.
     */
    run (prompt, { cwd = process.cwd(), readOnly = false, noAttribution = false, resume, log, onEvent = () => {} } = {}) {
        const args = this.args(prompt, { mode: "stream", readOnly, noAttribution, resume });
        const child = spawn(this.bin, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
        const logStream = log ? fs.createWriteStream(log, { flags: "a" }) : null;

        const state = { sessionId: resume || null, text: "", error: null, stopped: false, stderr: "" };
        let buffer = "", lastMessage = "", deltas = "";

        const handle = event => {
            if (event.type === "session" && event.id) { state.sessionId = event.id; }
            if (event.type === "message") { lastMessage = event.text; deltas = ""; }
            if (event.type === "delta") { deltas += event.text; }
            if (event.type === "activity") { deltas = ""; }
            if (event.type === "error" && !state.error) { state.lastError = event.text; }
            if (event.type === "result") {
                state.text = event.text || deltas || lastMessage;
                state.error = event.error || null;
            }
            onEvent(event);
        };

        child.stdout.on("data", chunk => {
            if (logStream) { logStream.write(chunk); }
            buffer += chunk;
            const lines = buffer.split("\n");
            buffer = lines.pop();
            lines.forEach(line => line.trim() && this.parse(line, { cwd }).forEach(handle));
        });
        child.stderr.on("data", chunk => {
            if (logStream) { logStream.write(chunk); }
            state.stderr = (state.stderr + chunk).slice(-4000);
        });

        const done = new Promise((resolve, reject) => {
            child.on("error", err => {
                if (logStream) { logStream.end(); }
                reject(err.code === "ENOENT" ? new Error(`${this.bin} is not installed or not in PATH.`) : err);
            });
            child.on("close", code => {
                if (buffer.trim()) { this.parse(buffer, { cwd }).forEach(handle); }
                if (logStream) { logStream.end(); }
                code = code === null ? 1 : code;
                if (!state.text) { state.text = deltas || lastMessage; }
                if (code !== 0 && !state.error && !state.stopped) {
                    state.error = state.lastError || state.stderr.trim().split("\n").slice(-3).join("\n") || `${this.bin} exited with code ${code}`;
                }
                resolve({ code, sessionId: state.sessionId, text: state.text.trim(), error: state.error, stopped: state.stopped });
            });
        });

        const stop = () => {
            if (child.exitCode !== null) { return; }
            state.stopped = true;
            child.kill("SIGINT");
            setTimeout(() => child.exitCode === null && child.kill("SIGTERM"), 3000).unref();
        };

        return { stop, done };
    }
}
