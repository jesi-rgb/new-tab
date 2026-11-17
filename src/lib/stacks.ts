import type { PrRefs, PullRequest } from './github';

/**
 * A run of PRs shown together. Stacks list their PRs in merge order: the PR
 * targeting the trunk first, then each PR built on top of it. Unstacked PRs
 * are single-member groups.
 */
export type PrGroup = {
	key: number;
	prs: PullRequest[];
	/** Branch the bottom of the group targets (e.g. `main`), once known. */
	base?: string;
};

/**
 * Group PRs into stacks: PR B sits on PR A when B's base branch is A's head
 * branch in the same repo. Fork heads never count, since their branch names
 * live in another repo. Groups appear where their most recent member would
 * have appeared in `prs`; siblings branching off the same parent are ordered
 * by PR number, each followed by its own descendants.
 */
export function groupStacks(
	prs: PullRequest[],
	refs: Record<number, PrRefs | undefined>
): PrGroup[] {
	const byHead = new Map<string, PullRequest>();
	for (const pr of prs) {
		const r = refs[pr.id];
		if (r && r.headRepo === pr.repo) byHead.set(`${pr.repo}:${r.head}`, pr);
	}

	const parent = new Map<number, PullRequest>();
	const children = new Map<number, PullRequest[]>();
	for (const pr of prs) {
		const r = refs[pr.id];
		if (!r) continue;
		const p = byHead.get(`${pr.repo}:${r.base}`);
		if (!p || p.id === pr.id) continue;
		parent.set(pr.id, p);
		const siblings = children.get(p.id);
		if (siblings) siblings.push(pr);
		else children.set(p.id, [pr]);
	}
	for (const siblings of children.values()) siblings.sort((a, b) => a.number - b.number);

	// Walk to the bottom of the stack; the seen-set stops at the first repeat
	// if two PRs target each other's branches.
	function rootOf(pr: PullRequest): PullRequest {
		const seen = new Set<number>([pr.id]);
		let node = pr;
		for (let p = parent.get(node.id); p && !seen.has(p.id); p = parent.get(node.id)) {
			seen.add(p.id);
			node = p;
		}
		return node;
	}

	const emitted = new Set<number>();
	const groups: PrGroup[] = [];
	for (const pr of prs) {
		if (emitted.has(pr.id)) continue;
		const root = rootOf(pr);
		const members: PullRequest[] = [];
		const visit = (node: PullRequest) => {
			if (emitted.has(node.id)) return;
			emitted.add(node.id);
			members.push(node);
			for (const child of children.get(node.id) ?? []) visit(child);
		};
		visit(root);
		groups.push({ key: root.id, prs: members, base: refs[root.id]?.base });
	}
	return groups;
}
