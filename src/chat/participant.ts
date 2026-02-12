import * as vscode from "vscode";
import type { GitService } from "../git/gitService.js";
import type { GitHubClient } from "../github/client.js";

const MAX_LOG_CONTEXT = 15_000;

export class ActionsChatParticipant implements vscode.Disposable {
	private participant: vscode.ChatParticipant | undefined;

	constructor(
		private readonly client: GitHubClient,
		private readonly gitService: GitService,
		private readonly owner: string,
		private readonly repo: string,
	) {
		this.tryRegister();
	}

	private tryRegister(): void {
		// Feature-detect: chat participant API may not exist in all editors
		if (typeof vscode.chat?.createChatParticipant !== "function") {
			return;
		}

		this.participant = vscode.chat.createChatParticipant(
			"ghActionsStatus.chat",
			this.handleRequest.bind(this),
		);
		this.participant.iconPath = new vscode.ThemeIcon("github-action");
	}

	private async handleRequest(
		request: vscode.ChatRequest,
		_context: vscode.ChatContext,
		stream: vscode.ChatResponseStream,
		_token: vscode.CancellationToken,
	): Promise<vscode.ChatResult> {
		const branch = this.gitService.getCurrentBranch();
		if (!branch) {
			stream.markdown("No active branch detected.");
			return {};
		}

		switch (request.command) {
			case "failures":
				return this.handleFailures(stream, branch);
			case "analyze":
				return this.handleAnalyze(stream, branch, request.prompt);
			default:
				return this.handleAnalyze(stream, branch, request.prompt);
		}
	}

	private async handleFailures(
		stream: vscode.ChatResponseStream,
		branch: string,
	): Promise<vscode.ChatResult> {
		try {
			const runs = await this.client.getWorkflowRuns(
				this.owner,
				this.repo,
				branch,
				10,
			);

			const failed = runs.filter((r) => r.conclusion === "failure");
			if (failed.length === 0) {
				stream.markdown(
					`No failed workflow runs on \`${branch}\`.`,
				);
				return {};
			}

			stream.markdown(
				`## Failed Workflows on \`${branch}\`\n\n`,
			);
			for (const run of failed) {
				stream.markdown(
					`- **${run.name}** #${run.run_number} — [View](${run.html_url})\n`,
				);
			}
			stream.markdown(
				"\nUse `/analyze` to get detailed logs from a failed job.",
			);
		} catch (err) {
			const msg =
				err instanceof Error ? err.message : "Failed to fetch runs";
			stream.markdown(`Error: ${msg}`);
		}
		return {};
	}

	private async handleAnalyze(
		stream: vscode.ChatResponseStream,
		branch: string,
		_prompt: string,
	): Promise<vscode.ChatResult> {
		try {
			stream.progress("Fetching workflow runs...");
			const runs = await this.client.getWorkflowRuns(
				this.owner,
				this.repo,
				branch,
				5,
			);

			const failedRun = runs.find((r) => r.conclusion === "failure");
			if (!failedRun) {
				stream.markdown(
					`No failed workflow runs found on \`${branch}\`.`,
				);
				return {};
			}

			stream.progress("Fetching jobs...");
			const jobs = await this.client.getJobs(
				this.owner,
				this.repo,
				failedRun.id,
				true,
			);
			const failedJob = jobs.find((j) => j.conclusion === "failure");
			if (!failedJob) {
				stream.markdown(
					"No failed jobs found in the most recent failed run.",
				);
				return {};
			}

			stream.progress("Fetching logs...");
			let logs = await this.client.getJobLogs(
				this.owner,
				this.repo,
				failedJob.id,
			);

			// Truncate to keep within chat context limits
			if (logs.length > MAX_LOG_CONTEXT) {
				logs = `...[truncated, showing last ${Math.round(MAX_LOG_CONTEXT / 1000)}KB]...\n${logs.slice(-MAX_LOG_CONTEXT)}`;
			}

			stream.markdown(
				`## Failed Job: ${failedJob.name}\n\n`,
			);
			stream.markdown(
				`**Workflow:** ${failedRun.name} #${failedRun.run_number}  \n`,
			);
			stream.markdown(
				`**Run:** [View on GitHub](${failedRun.html_url})\n\n`,
			);
			stream.markdown("### Logs\n\n");
			stream.markdown(`\`\`\`\n${logs}\n\`\`\`\n\n`);
			stream.markdown(
				"Please analyze the above CI logs and suggest a fix for the failure.",
			);
		} catch (err) {
			const msg =
				err instanceof Error ? err.message : "Failed to analyze";
			stream.markdown(`Error: ${msg}`);
		}
		return {};
	}

	dispose(): void {
		this.participant?.dispose();
	}
}
