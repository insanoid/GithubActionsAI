import * as vscode from "vscode";
import { type GitHubRepo, parseGitHubRemote } from "./remoteParser.js";

/** Minimal types from the vscode.git extension API */
interface GitExtension {
	getAPI(version: 1): GitAPI;
}

interface GitAPI {
	repositories: Repository[];
	onDidOpenRepository: vscode.Event<Repository>;
}

interface Repository {
	state: RepositoryState;
	rootUri: vscode.Uri;
}

interface RepositoryState {
	HEAD: Ref | undefined;
	remotes: Remote[];
	onDidChange: vscode.Event<void>;
}

interface Ref {
	name?: string;
	commit?: string;
}

interface Remote {
	name: string;
	fetchUrl?: string;
	pushUrl?: string;
}

export class GitService implements vscode.Disposable {
	private readonly disposables: vscode.Disposable[] = [];
	private readonly _onDidChangeBranch =
		new vscode.EventEmitter<string | undefined>();
	readonly onDidChangeBranch = this._onDidChangeBranch.event;

	private repo: Repository | undefined;
	private cachedGitHubRepo: GitHubRepo | undefined;
	private lastBranch: string | undefined;

	async init(): Promise<boolean> {
		const gitExt =
			vscode.extensions.getExtension<GitExtension>("vscode.git");
		if (!gitExt) return false;

		const git = gitExt.isActive
			? gitExt.exports
			: await gitExt.activate();
		const api = git.getAPI(1);

		this.repo = api.repositories[0];
		if (!this.repo) {
			// Wait for a repo to open
			const disposeWait = api.onDidOpenRepository((r) => {
				this.repo = r;
				this.setupListeners();
				disposeWait.dispose();
			});
			this.disposables.push(disposeWait);
			return false;
		}

		this.setupListeners();
		return true;
	}

	private setupListeners(): void {
		if (!this.repo) return;
		this.lastBranch = this.repo.state.HEAD?.name;

		const d = this.repo.state.onDidChange(() => {
			const current = this.repo?.state.HEAD?.name;
			if (current !== this.lastBranch) {
				this.lastBranch = current;
				this._onDidChangeBranch.fire(current);
			}
		});
		this.disposables.push(d);
	}

	getCurrentBranch(): string | undefined {
		return this.repo?.state.HEAD?.name;
	}

	getGitHubRepo(): GitHubRepo | undefined {
		if (this.cachedGitHubRepo) return this.cachedGitHubRepo;
		if (!this.repo) return undefined;

		const remotes = this.repo.state.remotes;

		// Prefer "origin"
		const origin = remotes.find((r) => r.name === "origin");
		if (origin) {
			const url = origin.fetchUrl ?? origin.pushUrl;
			if (url) {
				const parsed = parseGitHubRemote(url);
				if (parsed) {
					this.cachedGitHubRepo = parsed;
					return parsed;
				}
			}
		}

		// Fall back to first GitHub remote
		for (const remote of remotes) {
			const url = remote.fetchUrl ?? remote.pushUrl;
			if (url) {
				const parsed = parseGitHubRemote(url);
				if (parsed) {
					this.cachedGitHubRepo = parsed;
					return parsed;
				}
			}
		}

		return undefined;
	}

	dispose(): void {
		this._onDidChangeBranch.dispose();
		for (const d of this.disposables) d.dispose();
	}
}
