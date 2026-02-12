import * as vscode from "vscode";
import {
	formatDuration,
	getStatusDisplay,
	relativeTime,
} from "../constants.js";
import type {
	WorkflowJob,
	WorkflowRun,
	WorkflowStep,
} from "../github/types.js";

export class WorkflowRunNode extends vscode.TreeItem {
	override contextValue = "run";

	constructor(public readonly run: WorkflowRun) {
		super(run.name, vscode.TreeItemCollapsibleState.Collapsed);

		const display = getStatusDisplay(run.status, run.conclusion);
		this.iconPath = display.icon;
		this.description = `#${run.run_number} · ${relativeTime(run.updated_at)}`;
		this.tooltip = new vscode.MarkdownString(
			[
				`**${run.name}** #${run.run_number}`,
				`Status: ${display.label}`,
				`Event: \`${run.event}\``,
				`Branch: \`${run.head_branch}\``,
				`Commit: \`${run.head_sha.slice(0, 7)}\``,
			].join("  \n"),
		);
	}
}

export class JobNode extends vscode.TreeItem {
	override contextValue = "job";

	constructor(
		public readonly job: WorkflowJob,
		public readonly owner: string,
		public readonly repo: string,
	) {
		const hasSteps = job.steps.length > 0;
		super(
			job.name,
			hasSteps
				? vscode.TreeItemCollapsibleState.Collapsed
				: vscode.TreeItemCollapsibleState.None,
		);

		const display = getStatusDisplay(job.status, job.conclusion);
		this.iconPath = display.icon;
		this.description = formatDuration(job.started_at, job.completed_at);
		this.tooltip = new vscode.MarkdownString(
			[
				`**${job.name}**`,
				`Status: ${display.label}`,
				`Duration: ${this.description || "pending"}`,
			].join("  \n"),
		);
	}
}

export class StepNode extends vscode.TreeItem {
	override contextValue = "step";

	constructor(
		public readonly step: WorkflowStep,
		public readonly jobId: number,
		public readonly owner: string,
		public readonly repo: string,
	) {
		super(step.name, vscode.TreeItemCollapsibleState.None);

		const display = getStatusDisplay(step.status, step.conclusion);
		this.iconPath = display.icon;
		this.description = display.label;
	}
}

export class MessageNode extends vscode.TreeItem {
	override contextValue = "message";

	constructor(
		message: string,
		command?: vscode.Command,
	) {
		super(message, vscode.TreeItemCollapsibleState.None);
		if (command) this.command = command;
	}
}

export type TreeNode = WorkflowRunNode | JobNode | StepNode | MessageNode;
