import * as vscode from "vscode";
import type { RunConclusion, RunStatus } from "./github/types.js";

export interface StatusDisplay {
	icon: vscode.ThemeIcon;
	label: string;
}

const green = new vscode.ThemeColor("charts.green");
const red = new vscode.ThemeColor("errorForeground");
const yellow = new vscode.ThemeColor("charts.yellow");
const grey = new vscode.ThemeColor("disabledForeground");

export function getStatusDisplay(
	status: RunStatus,
	conclusion: RunConclusion,
): StatusDisplay {
	if (status !== "completed") {
		switch (status) {
			case "in_progress":
				return {
					icon: new vscode.ThemeIcon("loading~spin"),
					label: "running",
				};
			case "queued":
				return {
					icon: new vscode.ThemeIcon("clock", yellow),
					label: "queued",
				};
			case "waiting":
				return {
					icon: new vscode.ThemeIcon("watch", yellow),
					label: "waiting",
				};
			case "pending":
			case "requested":
				return {
					icon: new vscode.ThemeIcon("circle-outline", yellow),
					label: "pending",
				};
		}
	}

	switch (conclusion) {
		case "success":
			return {
				icon: new vscode.ThemeIcon("pass-filled", green),
				label: "passed",
			};
		case "failure":
			return {
				icon: new vscode.ThemeIcon("error", red),
				label: "failed",
			};
		case "cancelled":
			return {
				icon: new vscode.ThemeIcon("circle-slash", grey),
				label: "cancelled",
			};
		case "skipped":
			return {
				icon: new vscode.ThemeIcon("debug-step-over", grey),
				label: "skipped",
			};
		case "timed_out":
			return {
				icon: new vscode.ThemeIcon("warning", yellow),
				label: "timed out",
			};
		case "action_required":
			return {
				icon: new vscode.ThemeIcon("bell", yellow),
				label: "action required",
			};
		default:
			return {
				icon: new vscode.ThemeIcon("question", grey),
				label: "unknown",
			};
	}
}

export function relativeTime(dateStr: string): string {
	const seconds = Math.floor(
		(Date.now() - new Date(dateStr).getTime()) / 1000,
	);
	if (seconds < 0) return "just now";
	if (seconds < 60) return `${seconds}s ago`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.floor(hours / 24);
	return `${days}d ago`;
}

export function formatDuration(
	startedAt: string | null,
	completedAt: string | null,
): string {
	if (!startedAt) return "";
	const start = new Date(startedAt).getTime();
	const end = completedAt ? new Date(completedAt).getTime() : Date.now();
	const seconds = Math.floor((end - start) / 1000);
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.floor(seconds / 60);
	const remainSec = seconds % 60;
	return `${minutes}m ${remainSec}s`;
}

export const MAX_LOG_SIZE = 500 * 1024; // 500KB
