import * as vscode from "vscode";

const SCOPES = ["repo"];

export class GitHubAuth implements vscode.Disposable {
	private readonly disposables: vscode.Disposable[] = [];
	private readonly _onDidChangeAuth = new vscode.EventEmitter<void>();
	readonly onDidChangeAuth = this._onDidChangeAuth.event;

	constructor() {
		const d = vscode.authentication.onDidChangeSessions((e) => {
			if (e.provider.id === "github") {
				this._onDidChangeAuth.fire();
			}
		});
		this.disposables.push(d);
	}

	async getToken(
		options: { createIfNone: boolean } = { createIfNone: false },
	): Promise<string | undefined> {
		const session = await vscode.authentication.getSession(
			"github",
			SCOPES,
			options,
		);
		return session?.accessToken;
	}

	async ensureAuthenticated(): Promise<boolean> {
		const token = await this.getToken({ createIfNone: true });
		return token !== undefined;
	}

	dispose(): void {
		this._onDidChangeAuth.dispose();
		for (const d of this.disposables) d.dispose();
	}
}
