import * as vscode from "vscode";
import { ActionsChatParticipant } from "./chat/participant.js";
import { getConfig } from "./config.js";
import { GitService } from "./git/gitService.js";
import { GitHubAuth } from "./github/auth.js";
import { ResponseCache } from "./github/cache.js";
import { GitHubApiError, GitHubClient } from "./github/client.js";
import { PollingManager } from "./polling/manager.js";
import { JobNode, StepNode, WorkflowRunNode } from "./views/treeNodes.js";
import { LOG_SCHEME, LogDocumentProvider, buildLogUri } from "./views/logViewer.js";
import { StatusBarManager } from "./views/statusBar.js";
import { WorkflowTreeProvider } from "./views/treeProvider.js";

const OUTPUT_CHANNEL_NAME = "GitHub Actions Status";

export async function activate(
	context: vscode.ExtensionContext,
): Promise<void> {
	const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);
	context.subscriptions.push(output);

	output.appendLine("Activating GitHub Actions Status extension...");

	// 1. Git integration
	const gitService = new GitService();
	context.subscriptions.push(gitService);

	const ready = await gitService.init();
	if (!ready) {
		output.appendLine("No git repository found. Extension inactive.");
		vscode.commands.executeCommand(
			"setContext",
			"ghActionsStatus.hasGitHubRemote",
			false,
		);
		// Listen for repo opening, but guard against duplicate setup
		let setupDone = false;
		gitService.onDidChangeBranch(() => {
			if (setupDone) return;
			const repoInfo = gitService.getGitHubRepo();
			if (!repoInfo) return;
			setupDone = true;
			setupExtension(context, gitService, repoInfo, output);
		});
		return;
	}

	const repoInfo = gitService.getGitHubRepo();
	if (!repoInfo) {
		output.appendLine("No GitHub remote found. Extension inactive.");
		vscode.commands.executeCommand(
			"setContext",
			"ghActionsStatus.hasGitHubRemote",
			false,
		);
		return;
	}

	await setupExtension(context, gitService, repoInfo, output);
}

async function setupExtension(
	context: vscode.ExtensionContext,
	gitService: GitService,
	repoInfo: { owner: string; repo: string },
	output: vscode.OutputChannel,
): Promise<void> {
	const { owner, repo } = repoInfo;
	output.appendLine(`GitHub repo: ${owner}/${repo}`);

	vscode.commands.executeCommand(
		"setContext",
		"ghActionsStatus.hasGitHubRemote",
		true,
	);

	// 2. Auth + client
	const auth = new GitHubAuth();
	const cache = new ResponseCache();
	const client = new GitHubClient(auth, cache);
	context.subscriptions.push(auth);

	// 3. Views
	let config = getConfig();
	const treeProvider = new WorkflowTreeProvider(client, gitService);
	treeProvider.setRepoInfo(owner, repo);

	const statusBar = new StatusBarManager();
	const logProvider = new LogDocumentProvider(client);

	context.subscriptions.push(
		vscode.window.registerTreeDataProvider(
			"ghActionsWorkflows",
			treeProvider,
		),
		vscode.workspace.registerTextDocumentContentProvider(
			LOG_SCHEME,
			logProvider,
		),
		statusBar,
	);

	if (config.showStatusBar) {
		statusBar.showLoading();
	} else {
		statusBar.hide();
	}

	// 4. Polling
	const poller = new PollingManager(config);
	context.subscriptions.push(poller);

	const doRefresh = async () => {
		const branch = gitService.getCurrentBranch();
		if (!branch) return;

		try {
			const runs = await client.getWorkflowRuns(
				owner,
				repo,
				branch,
				config.maxRuns,
			);
			treeProvider.updateRuns(runs);

			if (config.showStatusBar) {
				statusBar.update(runs);
			}

			const hasActive = runs.some(
				(r) =>
					r.status === "in_progress" ||
					r.status === "queued" ||
					r.status === "waiting",
			);
			if (hasActive) {
				poller.setActiveInterval();
			} else {
				poller.setIdleInterval();
			}
		} catch (err) {
			if (err instanceof GitHubApiError && err.status === 401) {
				output.appendLine("Auth expired, requesting re-authentication");
				const ok = await auth.ensureAuthenticated();
				if (ok) poller.triggerNow();
				return;
			}

			const msg =
				err instanceof Error ? err.message : "Unknown error";
			output.appendLine(`Refresh error: ${msg}`);
			treeProvider.showError(msg);
			statusBar.showError(msg);
		}
	};

	poller.onShouldRefresh(doRefresh);
	poller.start();
	poller.triggerNow();

	// 5. Branch change → clear cache + refresh
	gitService.onDidChangeBranch(() => {
		cache.clear();
		poller.triggerNow();
	});

	// 6. Window focus → pause/resume polling
	context.subscriptions.push(
		vscode.window.onDidChangeWindowState((state) => {
			if (state.focused) {
				poller.start();
				poller.triggerNow();
			} else {
				poller.stop();
			}
		}),
	);

	// 7. Config change
	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration((e) => {
			if (e.affectsConfiguration("ghActionsStatus")) {
				config = getConfig();
				poller.updateConfig(config);
				if (config.showStatusBar) {
					statusBar.showLoading();
					poller.triggerNow();
				} else {
					statusBar.hide();
				}
			}
		}),
	);

	// 8. Auth change → refresh
	auth.onDidChangeAuth(() => {
		cache.clear();
		poller.triggerNow();
	});

	// 9. Commands
	context.subscriptions.push(
		vscode.commands.registerCommand("ghActionsStatus.refresh", () => {
			cache.clear();
			poller.triggerNow();
		}),

		vscode.commands.registerCommand(
			"ghActionsStatus.openInBrowser",
			(node: WorkflowRunNode | JobNode) => {
				let url: string | undefined;
				if (node instanceof WorkflowRunNode) {
					url = node.run.html_url;
				} else if (node instanceof JobNode) {
					url = node.job.html_url;
				}
				if (url) {
					vscode.env.openExternal(vscode.Uri.parse(url));
				}
			},
		),

		vscode.commands.registerCommand(
			"ghActionsStatus.viewLogs",
			async (node: JobNode | StepNode) => {
				if (node instanceof StepNode) {
					// Show just this step's logs
					const logs = await client.getStepLogs(
						node.owner,
						node.repo,
						node.jobId,
						node.step.name,
						node.step.number,
					);
					const doc = await vscode.workspace.openTextDocument({
						content: logs,
						language: "log",
					});
					await vscode.window.showTextDocument(doc, {
						preview: true,
						viewColumn: vscode.ViewColumn.Beside,
					});
				} else if (node instanceof JobNode) {
					const uri = buildLogUri(
						owner,
						repo,
						node.job.id,
						node.job.name,
					);
					const doc =
						await vscode.workspace.openTextDocument(uri);
					await vscode.window.showTextDocument(doc, {
						preview: true,
						viewColumn: vscode.ViewColumn.Beside,
					});
				}
			},
		),

		vscode.commands.registerCommand(
			"ghActionsStatus.rerunWorkflow",
			async (node: WorkflowRunNode) => {
				if (!(node instanceof WorkflowRunNode)) return;
				try {
					await client.rerunWorkflow(owner, repo, node.run.id);
					vscode.window.showInformationMessage(
						`Re-running: ${node.run.name} #${node.run.run_number}`,
					);
					poller.triggerNow();
				} catch (err) {
					const msg =
						err instanceof Error
							? err.message
							: "Failed to re-run workflow";
					vscode.window.showErrorMessage(msg);
				}
			},
		),

		vscode.commands.registerCommand(
			"ghActionsStatus.sendToChat",
			async (node: JobNode | StepNode) => {
				let logs: string;
				let label: string;

				if (node instanceof StepNode) {
					logs = await client.getStepLogs(
						node.owner,
						node.repo,
						node.jobId,
						node.step.name,
						node.step.number,
					);
					label = `step "${node.step.name}"`;
				} else if (node instanceof JobNode) {
					logs = await client.getJobLogs(
						owner,
						repo,
						node.job.id,
					);
					label = `job "${node.job.name}"`;
				} else {
					return;
				}

				const truncated =
					logs.length > 15_000
						? `...[truncated]...\n${logs.slice(-15_000)}`
						: logs;
				try {
					await vscode.commands.executeCommand(
						"workbench.action.chat.open",
						{
							query: `Analyze this CI failure from ${label}:\n\n\`\`\`\n${truncated}\n\`\`\``,
						},
					);
				} catch {
					await vscode.env.clipboard.writeText(logs);
					vscode.window.showInformationMessage(
						"Logs copied to clipboard. Paste into AI chat.",
					);
				}
			},
		),

		vscode.commands.registerCommand(
			"ghActionsStatus.feedAllErrors",
			async () => {
				const branch = gitService.getCurrentBranch();
				if (!branch) {
					vscode.window.showWarningMessage("No active branch.");
					return;
				}

				await vscode.window.withProgress(
					{
						location: vscode.ProgressLocation.Notification,
						title: "Collecting all CI errors...",
						cancellable: false,
					},
					async () => {
						const runs = await client.getWorkflowRuns(
							owner,
							repo,
							branch,
							config.maxRuns,
						);
						const failedRuns = runs.filter(
							(r) => r.conclusion === "failure",
						);

						if (failedRuns.length === 0) {
							vscode.window.showInformationMessage(
								"No failed workflow runs on this branch.",
							);
							return;
						}

						const sections: string[] = [];

						for (const run of failedRuns) {
							const jobs = await client.getJobs(
								owner,
								repo,
								run.id,
								true,
							);
							const failedJobs = jobs.filter(
								(j) => j.conclusion === "failure",
							);

							for (const job of failedJobs) {
								const failedSteps = job.steps.filter(
									(s) => s.conclusion === "failure",
								);

								for (const step of failedSteps) {
									const stepLogs =
										await client.getStepLogs(
											owner,
											repo,
											job.id,
											step.name,
											step.number,
										);
									sections.push(
										[
											`═══════════════════════════════════════`,
											`Workflow: ${run.name} #${run.run_number}`,
											`Job:     ${job.name}`,
											`Step:    ${step.name}`,
											`═══════════════════════════════════════`,
											"",
											stepLogs,
										].join("\n"),
									);
								}

								// If no individual failed steps found, include full job log
								if (failedSteps.length === 0) {
									const jobLogs =
										await client.getJobLogs(
											owner,
											repo,
											job.id,
										);
									sections.push(
										[
											`═══════════════════════════════════════`,
											`Workflow: ${run.name} #${run.run_number}`,
											`Job:     ${job.name}`,
											`═══════════════════════════════════════`,
											"",
											jobLogs,
										].join("\n"),
									);
								}
							}
						}

						if (sections.length === 0) {
							vscode.window.showInformationMessage(
								"No failed steps found.",
							);
							return;
						}

						const combined = sections.join(
							"\n\n",
						);
						const truncated =
							combined.length > 30_000
								? `...[truncated]...\n${combined.slice(-30_000)}`
								: combined;

						try {
							await vscode.commands.executeCommand(
								"workbench.action.chat.open",
								{
									query: `These are all the CI failures from branch "${branch}". Analyze each failure and suggest fixes:\n\n\`\`\`\n${truncated}\n\`\`\``,
								},
							);
						} catch {
							await vscode.env.clipboard.writeText(combined);
							vscode.window.showInformationMessage(
								"All error logs copied to clipboard. Paste into AI chat.",
							);
						}
					},
				);
			},
		),
	);

	// 10. Chat participant (conditional)
	const chatParticipant = new ActionsChatParticipant(
		client,
		gitService,
		owner,
		repo,
	);
	context.subscriptions.push(chatParticipant);

	output.appendLine("GitHub Actions Status extension activated.");
}

export function deactivate(): void {
	// All disposables cleaned up via context.subscriptions
}
