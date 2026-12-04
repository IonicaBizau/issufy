## Documentation

You can see below the API reference of this module.

### GitHub <sup><small><kbd>class</kbd></small></sup>

A small GitHub API client bound to one repository.

### `constructor(options)` <sup><small><kbd>method</kbd></small></sup>

#### Params
- **Object** `options`: `{ owner, repo, token }` (the token is optional).

### `readToken(configPath)` <sup><small><kbd>function</kbd></small></sup>

Reads the GitHub token from `~/.github-config.json` (`{ "token": "..." }`), falling back to the `GITHUB_TOKEN` / `GH_TOKEN` environment variables.

#### Params
- **String** `configPath`: Optional path to the config file.

#### Return
- **String|null** The token, or `null` if none is available.

### `parseUrl(url)` <sup><small><kbd>function</kbd></small></sup>

Extracts the owner and repository name from a GitHub remote url.

#### Params
- **String** `url`: A remote url (https, ssh, git+ssh, scp-like) or `owner/repo`.

#### Return
- **Object|null** `{ owner, repo }` or `null` if it is not a GitHub url.

### `request(endpoint, query)` <sup><small><kbd>function</kbd></small></sup>

Makes a GitHub API request (authenticated when a token is set).

#### Params
- **String** `endpoint`: The API path (e.g. `/repos/foo/bar/issues`).
- **Object** `query`: Query string parameters.

#### Return
- **Promise\<Object>** The parsed JSON response.

### `issues(options)` <sup><small><kbd>function</kbd></small></sup>

Fetches the issues of the repository (pull requests excluded), most recently updated first.

#### Params
- **Object** `options`: `{ state = "open", limit = 100 }`

#### Return
- **Promise\<Array>** The issues.

### `issue(number)` <sup><small><kbd>function</kbd></small></sup>

Fetches a single issue together with its comments.

#### Params
- **Number** `number`: The issue number.

#### Return
- **Promise\<Object>** The issue, with an extra `comments_list` array.

### Repository <sup><small><kbd>class</kbd></small></sup>

A local git repository that lives on GitHub.

### `constructor(options)` <sup><small><kbd>method</kbd></small></sup>

#### Params
- **Object** `options`: `{ owner, repo, root }`

### `git(args, cwd)` <sup><small><kbd>function</kbd></small></sup>

Runs a git command in a directory and returns its trimmed output.

#### Params
- **Array** `args`: The git arguments.
- **String** `cwd`: The directory.

#### Return
- **String** The output.

### `detect(cwd)` <sup><small><kbd>function</kbd></small></sup>

Detects the GitHub repository of a local git directory, using the `origin` remote (or the first GitHub remote).

#### Params
- **String** `cwd`: The directory (default: `process.cwd()`).

#### Return
- **Repository** The repository.

### `slugify(text)` <sup><small><kbd>function</kbd></small></sup>

Creates a branch-friendly slug.

#### Params
- **String** `text`: The input text.

#### Return
- **String** The slug.

### `branchName(issue)` <sup><small><kbd>function</kbd></small></sup>

The branch name for an issue (e.g. `issue-12-fix-crash`).

#### Params
- **Object** `issue`: The issue.

#### Return
- **String** The branch name.

### `createBranch(issueOrName)` <sup><small><kbd>function</kbd></small></sup>

Creates and checks out a branch.

#### Params
- **Object|String** `issueOrName`: An issue (the name is derived from it) or a branch name.

#### Return
- **String** The branch name.

### `dataDir()` <sup><small><kbd>function</kbd></small></sup>

A directory inside `.git` where issufy keeps its files (e.g. the logs of background runs), so they never show up as changes.

#### Return
- **String** The absolute path (not created).

### `head()` <sup><small><kbd>function</kbd></small></sup>

The current commit hash, or `null` when there are no commits yet.

#### Return
- **String|null** The hash.

### `commitsSince(ref)` <sup><small><kbd>function</kbd></small></sup>

The commits made after a given commit (oldest first).

#### Params
- **String|null** `ref`: The commit (`null` means from the beginning).

#### Return
- **Array\<Object>** `{ hash, subject, body }` objects.

### `dirtyPaths()` <sup><small><kbd>function</kbd></small></sup>

The paths that have uncommitted changes (including untracked files).

#### Return
- **Array\<String>** The paths.

### `status()` <sup><small><kbd>function</kbd></small></sup>

The short `git status` of the working tree.

#### Return
- **String** The status (empty when clean).

### Agent <sup><small><kbd>class</kbd></small></sup>

An AI coding CLI (Claude Code, Codex or Gemini CLI).

### `constructor(id)` <sup><small><kbd>method</kbd></small></sup>

#### Params
- **String** `id`: The agent id (`claude`, `codex`, `gemini`).

### `ids()` <sup><small><kbd>function</kbd></small></sup>

The ids of the supported agents.

#### Return
- **Array\<String>** The ids.

### `get(id)` <sup><small><kbd>function</kbd></small></sup>

Returns the agent with this id.

#### Params
- **String** `id`: The agent id.

#### Return
- **Agent** The agent.

### `which(bin)` <sup><small><kbd>function</kbd></small></sup>

Checks whether an executable exists in `PATH`.

#### Params
- **String** `bin`: The executable name.

#### Return
- **Boolean** `true` if found.

### `detect()` <sup><small><kbd>function</kbd></small></sup>

Returns the supported agents that are installed.

#### Return
- **Array\<Agent>** The installed agents.

### `args(prompt, options)` <sup><small><kbd>function</kbd></small></sup>

The command line arguments used to start the agent with a prompt.

#### Params
- **String** `prompt`: The prompt.
- **Object** `options`: `{ mode = "interactive", readOnly = false, noAttribution = false, resume }`, where `mode` is `interactive`, `headless` or `stream`.

#### Return
- **Array\<String>** The arguments.

### `parse(line, options)` <sup><small><kbd>function</kbd></small></sup>

Turns a line of the agent's JSON output into normalized events.

#### Params
- **String** `line`: A line of output.
- **Object** `options`: `{ cwd }` (used to shorten paths).

#### Return
- **Array\<Object>** The events (see `run`).

### `attach(prompt, options)` <sup><small><kbd>function</kbd></small></sup>

Runs the agent in the current terminal (you see it and can talk to it).

#### Params
- **String** `prompt`: The prompt.
- **Object** `options`: `{ cwd, headless = false, readOnly = false, noAttribution = false }`

#### Return
- **Promise\<Number>** The exit code.

### `run(prompt, options)` <sup><small><kbd>function</kbd></small></sup>

Runs the agent in the background (its output is not shown), reporting its progress as events:

 - `{ type: "session", id }`: the session id (to `resume` it later).
 - `{ type: "activity", text, edit }`: what it is doing (e.g. `$ npm test`).
 - `{ type: "message", text }` / `{ type: "delta", text }`: what it says.
 - `{ type: "error", text }`: a non-fatal error.
 - `{ type: "result", text, error }`: it finished.

#### Params
- **String** `prompt`: The prompt (or, with `resume`, the reply).
- **Object** `options`: `{ cwd, readOnly, noAttribution, resume, log, onEvent }`:
 - `resume` (String): A session id to continue.
 - `log` (String): A file where the raw output is appended.
 - `onEvent` (Function): Called with every event.

#### Return
- **Object** `{ stop, done }`: `stop()` stops the agent, `done` is a promise resolving `{ code, sessionId, text, error, stopped }`.

### Prompts <sup><small><kbd>class</kbd></small></sup>

Builds the prompts handed over to the AI agents.

### `fix(options)` <sup><small><kbd>function</kbd></small></sup>

Builds the prompt sent to the AI agent for fixing one or more issues.

With `commit`, the agent commits every fix in its own commit, without any AI attribution (no `Co-Authored-By` trailers).

#### Params
- **Object** `options`: `{ owner, repo, issue | issues, aiLevel, scope, tests, extra, commit, dirty }`:
 - `issues` (Array): The issues to fix, in order (or a single `issue`).
 - `commit` (Boolean): Commit each fix separately (default: `false`).
 - `dirty` (Array): Paths that already had uncommitted changes, which must never be committed.

#### Return
- **String** The prompt.

### `tests(options)` <sup><small><kbd>function</kbd></small></sup>

buildTestsPrompt Builds a prompt for creating tests for the project in general.

#### Params
- **Object** `options`: `{ owner, repo, aiLevel, scope, focus, extra }`

#### Return
- **String** The prompt.

### `enhance(options)` <sup><small><kbd>function</kbd></small></sup>

buildEnhancePrompt Builds a prompt that asks the agent to review the project's code and functionality and enhance it.

#### Params
- **Object** `options`: `{ owner, repo, aiLevel, scope, tests, areas, focus, extra }`

#### Return
- **String** The prompt.

