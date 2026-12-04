import path from "node:path";
import { execFileSync } from "node:child_process";
import { GitHub } from "./github.js";

/**
 * Repository
 * A local git repository that lives on GitHub.
 *
 * @example
 * const repository = Repository.detect();
 * console.log(repository.owner, repository.repo, repository.root);
 */
export class Repository {

    /**
     * @param {Object} options `{ owner, repo, root }`
     */
    constructor ({ owner, repo, root = process.cwd() }) {
        this.owner = owner;
        this.repo = repo;
        this.root = root;
    }

    get fullName () {
        return `${this.owner}/${this.repo}`;
    }

    /**
     * git
     * Runs a git command in a directory and returns its trimmed output.
     *
     * @name git
     * @function
     * @param {Array} args The git arguments.
     * @param {String} cwd The directory.
     * @return {String} The output.
     */
    static git (args, cwd = process.cwd()) {
        return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    }

    /**
     * detect
     * Detects the GitHub repository of a local git directory, using the
     * `origin` remote (or the first GitHub remote).
     *
     * @name detect
     * @function
     * @param {String} cwd The directory (default: `process.cwd()`).
     * @return {Repository} The repository.
     */
    static detect (cwd = process.cwd()) {
        let root;
        try {
            root = Repository.git(["rev-parse", "--show-toplevel"], cwd);
        } catch (e) {
            throw new Error("This is not a git repository. Run issufy inside a GitHub repository, or pass --repo owner/name.");
        }

        const remotes = Repository.git(["remote", "-v"], root).split("\n").filter(Boolean).map(line => {
            const [name, url] = line.split(/\s+/);
            return { name, url };
        });

        const remote = remotes.find(r => r.name === "origin" && GitHub.parseUrl(r.url))
                    || remotes.find(r => GitHub.parseUrl(r.url));

        if (!remote) {
            throw new Error("Could not find a GitHub remote in this repository.");
        }

        return new Repository({ ...GitHub.parseUrl(remote.url), root });
    }

    /**
     * slugify
     * Creates a branch-friendly slug.
     *
     * @name slugify
     * @function
     * @param {String} text The input text.
     * @return {String} The slug.
     */
    static slugify (text) {
        return String(text).toLowerCase()
            .normalize("NFKD").replace(/[̀-ͯ]/g, "")
            .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
            .slice(0, 40).replace(/-+$/, "");
    }

    /**
     * branchName
     * The branch name for an issue (e.g. `issue-12-fix-crash`).
     *
     * @name branchName
     * @function
     * @param {Object} issue The issue.
     * @return {String} The branch name.
     */
    static branchName (issue) {
        const slug = Repository.slugify(issue.title);
        return `issue-${issue.number}` + (slug ? `-${slug}` : "");
    }

    /**
     * createBranch
     * Creates and checks out a branch.
     *
     * @name createBranch
     * @function
     * @param {Object|String} issueOrName An issue (the name is derived from it) or a branch name.
     * @return {String} The branch name.
     */
    createBranch (issueOrName) {
        const name = typeof issueOrName === "object" ? Repository.branchName(issueOrName) : issueOrName;
        Repository.git(["checkout", "-b", name], this.root);
        return name;
    }

    /**
     * dataDir
     * A directory inside `.git` where issufy keeps its files (e.g. the logs
     * of background runs), so they never show up as changes.
     *
     * @name dataDir
     * @function
     * @return {String} The absolute path (not created).
     */
    dataDir () {
        const gitDir = Repository.git(["rev-parse", "--absolute-git-dir"], this.root);
        return path.join(gitDir, "issufy");
    }

    /**
     * head
     * The current commit hash, or `null` when there are no commits yet.
     *
     * @name head
     * @function
     * @return {String|null} The hash.
     */
    head () {
        try {
            return Repository.git(["rev-parse", "HEAD"], this.root);
        } catch (e) {
            return null;
        }
    }

    /**
     * commitsSince
     * The commits made after a given commit (oldest first).
     *
     * @name commitsSince
     * @function
     * @param {String|null} ref The commit (`null` means from the beginning).
     * @return {Array<Object>} `{ hash, subject, body }` objects.
     */
    commitsSince (ref) {
        const range = ref ? [`${ref}..HEAD`] : ["HEAD"];
        let out;
        try {
            out = Repository.git(["log", "--reverse", "--format=%h%x1f%s%x1f%b%x1e", ...range], this.root);
        } catch (e) {
            return [];
        }
        return out.split("\x1e").map(s => s.trim()).filter(Boolean).map(entry => {
            const [hash, subject, body] = entry.split("\x1f");
            return { hash, subject, body: body || "" };
        });
    }

    /**
     * dirtyPaths
     * The paths that have uncommitted changes (including untracked files).
     *
     * @name dirtyPaths
     * @function
     * @return {Array<String>} The paths.
     */
    dirtyPaths () {
        return execFileSync("git", ["status", "--porcelain"], { cwd: this.root, encoding: "utf8" })
            .split("\n").filter(Boolean).map(line => line.slice(3).replace(/^.* -> /, ""));
    }

    /**
     * status
     * The short `git status` of the working tree.
     *
     * @name status
     * @function
     * @return {String} The status (empty when clean).
     */
    status () {
        return Repository.git(["status", "--short"], this.root);
    }
}
