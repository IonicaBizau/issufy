import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const API_URL = "https://api.github.com";

/**
 * GitHub
 * A small GitHub API client bound to one repository.
 *
 * @example
 * const github = new GitHub({ owner: "IonicaBizau", repo: "git-stats", token: GitHub.readToken() });
 * const issues = await github.issues();
 */
export class GitHub {

    /**
     * @param {Object} options `{ owner, repo, token }` (the token is optional).
     */
    constructor ({ owner, repo, token = null }) {
        this.owner = owner;
        this.repo = repo;
        this.token = token;
    }

    /**
     * readToken
     * Reads the GitHub token from `~/.github-config.json` (`{ "token": "..." }`),
     * falling back to the `GITHUB_TOKEN` / `GH_TOKEN` environment variables.
     *
     * @name readToken
     * @function
     * @param {String} configPath Optional path to the config file.
     * @return {String|null} The token, or `null` if none is available.
     */
    static readToken (configPath = path.join(os.homedir(), ".github-config.json")) {
        try {
            const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
            if (config && typeof config.token === "string" && config.token.trim()) {
                return config.token.trim();
            }
        } catch (e) {
            if (e.code !== "ENOENT") {
                throw new Error(`Cannot read ${configPath}: ${e.message}`);
            }
        }
        return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null;
    }

    /**
     * parseUrl
     * Extracts the owner and repository name from a GitHub remote url.
     *
     * @name parseUrl
     * @function
     * @param {String} url A remote url (https, ssh, git+ssh, scp-like) or `owner/repo`.
     * @return {Object|null} `{ owner, repo }` or `null` if it is not a GitHub url.
     */
    static parseUrl (url) {
        if (!url) { return null; }
        url = url.trim();
        const short = url.match(/^([\w.-]+)\/([\w.-]+)$/);
        const match = short || url.match(/github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
        if (!match) { return null; }
        return { owner: match[1], repo: match[2].replace(/\.git$/, "") };
    }

    /**
     * request
     * Makes a GitHub API request (authenticated when a token is set).
     *
     * @name request
     * @function
     * @param {String} endpoint The API path (e.g. `/repos/foo/bar/issues`).
     * @param {Object} query Query string parameters.
     * @return {Promise<Object>} The parsed JSON response.
     */
    async request (endpoint, query = {}) {
        const url = new URL(API_URL + endpoint);
        Object.entries(query).forEach(([k, v]) => v !== undefined && url.searchParams.set(k, v));

        const headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": "issufy",
            "X-GitHub-Api-Version": "2022-11-28"
        };
        if (this.token) { headers.Authorization = `Bearer ${this.token}`; }

        const res = await fetch(url, { headers });
        if (!res.ok) {
            let message = res.statusText;
            try { message = (await res.json()).message || message; } catch (e) {}
            if (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0") {
                message = "GitHub API rate limit exceeded." + (this.token ? "" : " Add a token to ~/.github-config.json to raise the limit.");
            } else if (res.status === 404 && !this.token) {
                message = "Repository not found. If it is private, add a token to ~/.github-config.json.";
            } else if (res.status === 401) {
                message = "Bad credentials: check the token in ~/.github-config.json.";
            }
            const err = new Error(`GitHub API error (${res.status}): ${message}`);
            err.status = res.status;
            throw err;
        }
        return res.json();
    }

    /**
     * issues
     * Fetches the issues of the repository (pull requests excluded),
     * most recently updated first.
     *
     * @name issues
     * @function
     * @param {Object} options `{ state = "open", limit = 100 }`
     * @return {Promise<Array>} The issues.
     */
    async issues ({ state = "open", limit = 100 } = {}) {
        const issues = [];
        for (let page = 1; issues.length < limit; ++page) {
            const batch = await this.request(`/repos/${this.owner}/${this.repo}/issues`, {
                state, per_page: 100, page, sort: "updated", direction: "desc"
            });
            issues.push(...batch.filter(i => !i.pull_request));
            if (batch.length < 100) { break; }
        }
        return issues.slice(0, limit);
    }

    /**
     * issue
     * Fetches a single issue together with its comments.
     *
     * @name issue
     * @function
     * @param {Number} number The issue number.
     * @return {Promise<Object>} The issue, with an extra `comments_list` array.
     */
    async issue (number) {
        const base = `/repos/${this.owner}/${this.repo}/issues/${number}`;
        let issue;
        try {
            issue = await this.request(base);
        } catch (err) {
            if (err.status === 404 || err.status === 410) {
                err.message = `Issue #${number} was not found in ${this.owner}/${this.repo}${err.status === 410 ? " (it was deleted)" : ""}.`;
            }
            throw err;
        }
        issue.comments_list = issue.comments
            ? await this.request(`${base}/comments`, { per_page: 100 })
            : [];
        return issue;
    }
}
