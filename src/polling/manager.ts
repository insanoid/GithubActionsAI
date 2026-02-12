import * as vscode from "vscode";
import type { ExtensionConfig } from "../config.js";

export class PollingManager implements vscode.Disposable {
	private timer: ReturnType<typeof setTimeout> | undefined;
	private readonly _onShouldRefresh = new vscode.EventEmitter<void>();
	readonly onShouldRefresh = this._onShouldRefresh.event;
	private isActive = false;
	private currentIntervalMs: number;

	constructor(private config: ExtensionConfig) {
		this.currentIntervalMs = config.pollingInterval * 1000;
	}

	updateConfig(config: ExtensionConfig): void {
		this.config = config;
	}

	start(): void {
		if (this.isActive) return;
		this.isActive = true;
		this.scheduleNext();
	}

	stop(): void {
		this.isActive = false;
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = undefined;
		}
	}

	setActiveInterval(): void {
		this.currentIntervalMs = this.config.pollingInterval * 1000;
		this.reschedule();
	}

	setIdleInterval(): void {
		this.currentIntervalMs = this.config.pollingIntervalIdle * 1000;
		this.reschedule();
	}

	triggerNow(): void {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = undefined;
		}
		this._onShouldRefresh.fire();
		if (this.isActive) {
			this.scheduleNext();
		}
	}

	private scheduleNext(): void {
		if (!this.isActive) return;
		this.timer = setTimeout(() => {
			this._onShouldRefresh.fire();
			this.scheduleNext();
		}, this.currentIntervalMs);
	}

	private reschedule(): void {
		if (!this.isActive) return;
		if (this.timer) {
			clearTimeout(this.timer);
		}
		this.scheduleNext();
	}

	dispose(): void {
		this.stop();
		this._onShouldRefresh.dispose();
	}
}
