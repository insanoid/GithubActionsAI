export type RunStatus =
	| "queued"
	| "in_progress"
	| "completed"
	| "waiting"
	| "requested"
	| "pending";

export type RunConclusion =
	| "success"
	| "failure"
	| "cancelled"
	| "skipped"
	| "timed_out"
	| "action_required"
	| null;

export interface WorkflowRun {
	id: number;
	name: string;
	head_branch: string;
	head_sha: string;
	status: RunStatus;
	conclusion: RunConclusion;
	html_url: string;
	created_at: string;
	updated_at: string;
	run_number: number;
	run_attempt: number;
	workflow_id: number;
	event: string;
}

export interface WorkflowRunsResponse {
	total_count: number;
	workflow_runs: WorkflowRun[];
}

export interface WorkflowStep {
	name: string;
	status: "queued" | "in_progress" | "completed";
	conclusion:
		| "success"
		| "failure"
		| "cancelled"
		| "skipped"
		| null;
	number: number;
	started_at: string | null;
	completed_at: string | null;
}

export interface WorkflowJob {
	id: number;
	run_id: number;
	name: string;
	status: RunStatus;
	conclusion: RunConclusion;
	html_url: string;
	started_at: string | null;
	completed_at: string | null;
	steps: WorkflowStep[];
}

export interface WorkflowJobsResponse {
	total_count: number;
	jobs: WorkflowJob[];
}
