import * as vscode from "vscode";
import { MAX_LOG_SIZE } from "../constants.js";
import type { GitHubClient } from "../github/client.js";

export const LOG_SCHEME = "gh-actions-log";

export class LogDocumentProvider
	implements vscode.TextDocumentContentProvider
{
	private readonly _onDidChange =
		new vscode.EventEmitter<vscode.Uri>();
	readonly onDidChange = this._onDidChange.event;

	constructor(private readonly client: GitHubClient) {}

	async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
		// URI format: gh-actions-log://job/{owner}/{repo}/{jobId}/{jobName}
		const parts = uri.path.split("/").filter(Boolean);
		if (parts.length < 4) {
			return "Invalid log URI";
		}

		const [owner, repo, jobIdStr] = parts;
		const jobId = Number.parseInt(jobIdStr, 10);

		if (Number.isNaN(jobId)) {
			return "Invalid job ID";
		}

		try {
			let logs = await this.client.getJobLogs(owner, repo, jobId);

			if (logs.length > MAX_LOG_SIZE) {
				const truncated = logs.slice(-MAX_LOG_SIZE);
				const browserUrl = `https://github.com/${owner}/${repo}/actions`;
				logs = `[Log truncated — showing last ${Math.round(MAX_LOG_SIZE / 1024)}KB. View full log: ${browserUrl}]\n\n${truncated}`;
			}

			return logs;
		} catch (err) {
			const message =
				err instanceof Error ? err.message : "Failed to fetch logs";
			return `Error fetching logs: ${message}`;
		}
	}
}

export function buildLogUri(
	owner: string,
	repo: string,
	jobId: number,
	jobName: string,
): vscode.Uri {
	return vscode.Uri.parse(
		`${LOG_SCHEME}://job/${owner}/${repo}/${jobId}/${encodeURIComponent(jobName)}`,
	);
}
