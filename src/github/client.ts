import type { GitHubAuth } from "./auth.js";
import type { ResponseCache } from "./cache.js";
import type {
	WorkflowJob,
	WorkflowJobsResponse,
	WorkflowRun,
	WorkflowRunsResponse,
} from "./types.js";

const API_BASE = "https://api.github.com";
const API_VERSION = "2022-11-28";

const CACHE_TTL_RUNS = 30_000;
const CACHE_TTL_JOBS_ACTIVE = 15_000;
const CACHE_TTL_JOBS_DONE = 5 * 60_000;
const CACHE_TTL_LOGS = 60 * 60_000;

export class GitHubClient {
	constructor(
		private readonly auth: GitHubAuth,
		private readonly cache: ResponseCache,
	) {}

	async getWorkflowRuns(
		owner: string,
		repo: string,
		branch: string,
		maxRuns: number,
	): Promise<WorkflowRun[]> {
		const cacheKey = `runs:${owner}/${repo}:${branch}`;
		const cached = this.cache.get<WorkflowRun[]>(cacheKey);
		if (cached) return cached;

		const params = new URLSearchParams({
			branch,
			per_page: String(maxRuns),
		});

		const data = await this.request<WorkflowRunsResponse>(
			`/repos/${owner}/${repo}/actions/runs?${params}`,
		);

		this.cache.set(cacheKey, data.workflow_runs, CACHE_TTL_RUNS);
		return data.workflow_runs;
	}

	async getJobs(
		owner: string,
		repo: string,
		runId: number,
		isCompleted: boolean,
	): Promise<WorkflowJob[]> {
		const cacheKey = `jobs:${owner}/${repo}:${runId}`;
		const cached = this.cache.get<WorkflowJob[]>(cacheKey);
		if (cached) return cached;

		const data = await this.request<WorkflowJobsResponse>(
			`/repos/${owner}/${repo}/actions/runs/${runId}/jobs`,
		);

		const ttl = isCompleted ? CACHE_TTL_JOBS_DONE : CACHE_TTL_JOBS_ACTIVE;
		this.cache.set(cacheKey, data.jobs, ttl);
		return data.jobs;
	}

	async getJobLogs(
		owner: string,
		repo: string,
		jobId: number,
	): Promise<string> {
		const cacheKey = `logs:${owner}/${repo}:${jobId}`;
		const cached = this.cache.get<string>(cacheKey);
		if (cached) return cached;

		const token = await this.auth.getToken({ createIfNone: true });
		if (!token) throw new Error("GitHub authentication required");

		const res = await fetch(
			`${API_BASE}/repos/${owner}/${repo}/actions/jobs/${jobId}/logs`,
			{
				headers: {
					Authorization: `Bearer ${token}`,
					"X-GitHub-Api-Version": API_VERSION,
				},
				redirect: "follow",
			},
		);

		if (!res.ok) {
			throw new GitHubApiError(res.status, await res.text());
		}

		const text = stripAnsi(await res.text());
		this.cache.set(cacheKey, text, CACHE_TTL_LOGS);
		return text;
	}

	async getStepLogs(
		owner: string,
		repo: string,
		jobId: number,
		stepName: string,
		stepNumber: number,
	): Promise<string> {
		const fullLogs = await this.getJobLogs(owner, repo, jobId);
		return extractStepLogs(fullLogs, stepName, stepNumber);
	}

	async rerunWorkflow(
		owner: string,
		repo: string,
		runId: number,
	): Promise<void> {
		await this.request(
			`/repos/${owner}/${repo}/actions/runs/${runId}/rerun`,
			"POST",
		);
		// Invalidate caches for this run
		this.cache.invalidatePrefix(`runs:${owner}/${repo}`);
		this.cache.invalidatePrefix(`jobs:${owner}/${repo}:${runId}`);
	}

	private async request<T>(path: string, method = "GET"): Promise<T> {
		const token = await this.auth.getToken({ createIfNone: true });
		if (!token) throw new Error("GitHub authentication required");

		const headers: Record<string, string> = {
			Authorization: `Bearer ${token}`,
			Accept: "application/vnd.github+json",
			"X-GitHub-Api-Version": API_VERSION,
		};

		const res = await fetch(`${API_BASE}${path}`, { method, headers });

		if (!res.ok) {
			throw new GitHubApiError(res.status, await res.text());
		}

		if (method === "POST" && res.status === 201) {
			return undefined as T;
		}

		const data = (await res.json()) as T;
		return data;
	}
}

export class GitHubApiError extends Error {
	constructor(
		public readonly status: number,
		public readonly body: string,
	) {
		super(`GitHub API error ${status}: ${body}`);
		this.name = "GitHubApiError";
	}
}

function stripAnsi(text: string): string {
	return text.replace(
		// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI escape sequences
		/[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nq-uy=><~]/g,
		"",
	);
}

/**
 * GitHub Actions job logs use timestamps with step markers.
 * Each step's output is prefixed with a timestamp line like:
 *   2024-01-15T10:30:00.1234567Z ##[group]Run actions/checkout@v4
 * Steps are delimited by ##[group] / ##[endgroup] markers, or by
 * the next step's timestamp block. We match by step number (1-indexed)
 * which GitHub embeds as the line-group prefix in some formats,
 * or by step name in ##[group] lines.
 */
function extractStepLogs(
	fullLogs: string,
	stepName: string,
	stepNumber: number,
): string {
	const lines = fullLogs.split("\n");

	// GitHub Actions logs have step headers that look like:
	// "##[group]Run <step-name>" or just the step name after a timestamp
	// Try to find boundaries by ##[group] markers first
	const groupStarts: { index: number; name: string }[] = [];
	for (let i = 0; i < lines.length; i++) {
		const groupMatch = lines[i].match(/##\[group\](.*)/);
		if (groupMatch) {
			groupStarts.push({ index: i, name: groupMatch[1].trim() });
		}
	}

	// Find the step by name match (fuzzy — step name may be a prefix)
	if (groupStarts.length > 0) {
		let stepIdx = groupStarts.findIndex(
			(g) =>
				g.name === stepName ||
				g.name.startsWith(`Run ${stepName}`) ||
				g.name.includes(stepName),
		);

		// Fall back to step number (0-indexed in groupStarts, 1-indexed in API)
		if (stepIdx < 0 && stepNumber > 0 && stepNumber <= groupStarts.length) {
			stepIdx = stepNumber - 1;
		}

		if (stepIdx >= 0) {
			const start = groupStarts[stepIdx].index;
			const end =
				stepIdx + 1 < groupStarts.length
					? groupStarts[stepIdx + 1].index
					: lines.length;
			return lines.slice(start, end).join("\n");
		}
	}

	// Fallback: search for the step name as a line substring and grab
	// a window of context around it
	for (let i = 0; i < lines.length; i++) {
		if (lines[i].includes(stepName)) {
			// Grab from this line to the next group marker or end
			let end = lines.length;
			for (let j = i + 1; j < lines.length; j++) {
				if (lines[j].includes("##[group]")) {
					end = j;
					break;
				}
			}
			return lines.slice(i, end).join("\n");
		}
	}

	// Last resort: return the full log
	return fullLogs;
}
