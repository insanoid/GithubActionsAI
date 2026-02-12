export interface GitHubRepo {
	owner: string;
	repo: string;
}

const GITHUB_REMOTE_RE =
	/github\.com[:/](?<owner>[^/]+)\/(?<repo>[^/.]+?)(?:\.git)?$/;

export function parseGitHubRemote(
	remoteUrl: string,
): GitHubRepo | undefined {
	const match = remoteUrl.match(GITHUB_REMOTE_RE);
	if (!match?.groups) return undefined;
	const { owner, repo } = match.groups;
	if (!owner || !repo) return undefined;
	return { owner, repo };
}
