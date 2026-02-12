import * as vscode from "vscode";

const SECTION = "ghActionsStatus";

export interface ExtensionConfig {
	pollingInterval: number;
	pollingIntervalIdle: number;
	maxRuns: number;
	showStatusBar: boolean;
}

export function getConfig(): ExtensionConfig {
	const cfg = vscode.workspace.getConfiguration(SECTION);
	return {
		pollingInterval: cfg.get<number>("pollingInterval", 30),
		pollingIntervalIdle: cfg.get<number>("pollingIntervalIdle", 120),
		maxRuns: cfg.get<number>("maxRuns", 10),
		showStatusBar: cfg.get<boolean>("showStatusBar", true),
	};
}
