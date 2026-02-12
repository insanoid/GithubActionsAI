import * as vscode from "vscode";
import { getStatusDisplay } from "../constants.js";
import type { WorkflowRun } from "../github/types.js";

export class StatusBarManager implements vscode.Disposable {
	private readonly item: vscode.StatusBarItem;

	constructor() {
		this.item = vscode.window.createStatusBarItem(
			vscode.StatusBarAlignment.Left,
			100,
		);
		this.item.command = "ghActionsWorkflows.focus";
		this.item.name = "GitHub Actions Status";
	}

	update(runs: WorkflowRun[]): void {
		if (runs.length === 0) {
			this.item.text = "$(circle-slash) CI: no runs";
			this.item.tooltip = "No workflow runs for this branch";
			this.item.color = undefined;
			this.item.show();
			return;
		}

		const latest = runs[0];
		const display = getStatusDisplay(latest.status, latest.conclusion);
		this.item.text = `$(${display.icon.id}) CI: ${display.label}`;
		this.item.tooltip = `${latest.name} #${latest.run_number} — ${display.label}`;

		// Use background color for failure to make it stand out
		if (latest.conclusion === "failure") {
			this.item.backgroundColor = new vscode.ThemeColor(
				"statusBarItem.errorBackground",
			);
		} else if (
			latest.status === "in_progress" ||
			latest.status === "queued"
		) {
			this.item.backgroundColor = new vscode.ThemeColor(
				"statusBarItem.warningBackground",
			);
		} else {
			this.item.backgroundColor = undefined;
		}

		this.item.show();
	}

	showLoading(): void {
		this.item.text = "$(loading~spin) CI: loading...";
		this.item.tooltip = "Fetching workflow status...";
		this.item.backgroundColor = undefined;
		this.item.show();
	}

	showError(message: string): void {
		this.item.text = "$(warning) CI: error";
		this.item.tooltip = message;
		this.item.backgroundColor = new vscode.ThemeColor(
			"statusBarItem.errorBackground",
		);
		this.item.show();
	}

	hide(): void {
		this.item.hide();
	}

	dispose(): void {
		this.item.dispose();
	}
}
