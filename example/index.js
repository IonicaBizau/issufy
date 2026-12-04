import { GitHub, Agent, Prompts } from "../lib/index.js";

const github = new GitHub({ owner: "IonicaBizau", repo: "git-stats", token: GitHub.readToken() });

const [first] = await github.issues({ limit: 1 });
const issue = await github.issue(first.number);

// The prompt that would be sent to Claude Code / Codex / Gemini CLI
const prompt = Prompts.fix({ owner: github.owner, repo: github.repo, issue, aiLevel: "pair", scope: "minimal", tests: "issue" });
console.log(prompt);

// To actually run it:
// await Agent.get("claude").run(prompt);
