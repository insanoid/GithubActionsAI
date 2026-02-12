import * as vscode from "vscode";
import type { GitService } from "../git/gitService.js";
import type { GitHubClient } from "../github/client.js";
import type { WorkflowRun } from "../github/types.js";
import {
	JobNode,
	MessageNode,
	StepNode,
	type TreeNode,
	WorkflowRunNode,
} from "./treeNodes.js";

export class WorkflowTreeProvider
	implements vscode.TreeDataProvider<TreeNode>
{
	private readonly _onDidChangeTreeData =
		new vscode.EventEmitter<TreeNode | undefined>();
	readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

	private runs: WorkflowRun[] = [];
	private owner = "";
	private repo = "";
	private errorMessage: string | undefined;

	constructor(
		private readonly client: GitHubClient,
		private readonly gitService: GitService,
	) {}

	setRepoInfo(owner: string, repo: string): void {
		this.owner = owner;
		this.repo = repo;
	}

	updateRuns(runs: WorkflowRun[]): void {
		this.runs = runs;
		this.errorMessage = undefined;
		this._onDidChangeTreeData.fire(undefined);
	}

	showError(message: string): void {
		this.errorMessage = message;
		this.runs = [];
		this._onDidChangeTreeData.fire(undefined);
	}

	refresh(): void {
		this._onDidChangeTreeData.fire(undefined);
	}

	getTreeItem(element: TreeNode): vscode.TreeItem {
		return element;
	}

	async getChildren(element?: TreeNode): Promise<TreeNode[]> {
		// Error state
		if (!element && this.errorMessage) {
			return [new MessageNode(this.errorMessage)];
		}

		// Root: show workflow runs
		if (!element) {
			if (this.runs.length === 0) {
				const branch = this.gitService.getCurrentBranch();
				return [
					new MessageNode(
						`No workflow runs for ${branch ?? "this branch"}`,
					),
				];
			}
			return this.runs.map((run) => new WorkflowRunNode(run));
		}

		// Run → Jobs
		if (element instanceof WorkflowRunNode) {
			try {
				const isCompleted = element.run.status === "completed";
				const jobs = await this.client.getJobs(
					this.owner,
					this.repo,
					element.run.id,
					isCompleted,
				);
				return jobs.map(
					(job) => new JobNode(job, this.owner, this.repo),
				);
			} catch (err) {
				const msg =
					err instanceof Error ? err.message : "Failed to load jobs";
				return [new MessageNode(msg)];
			}
		}

		// Job → Steps
		if (element instanceof JobNode) {
			return element.job.steps.map(
				(step) =>
					new StepNode(
						step,
						element.job.id,
						element.owner,
						element.repo,
					),
			);
		}

		return [];
	}
}
