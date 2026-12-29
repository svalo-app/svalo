// What an app that somebody built says about its source, so that a report from it can be read right. A hint: whoever builds can write anything.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Whose commits are the published ones. */
const PUBLISHED = /github\.com[/:]svalo-app\/svalo(\.git)?$/i;
const git = (root, ...words) => {
  try {
    return execFileSync('git', ['-C', root, ...words], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
};
/**
 * root: the app's folder. One of these, the commit cut to 10 letters:
 * "a1b2c3d4e5"          nothing in app/ or body-viewer/ differs from this commit
 * "a1b2c3d4e5 changed"  something does, or there are commits on top of it that aren't published
 * "a1b2c3d4e5 zip"      from a ZIP of GitHub: nobody can tell whether it was changed since
 * "no commit"           neither git nor such a ZIP
 * Without the published repository among the remotes, as in a fork, a commit of one's own looks like any other: `git merge-base --is-ancestor <commit> origin/main` in a copy of the public repository says whether it is there.
 */
export function stampOf(root) {
  const packed = readFileSync(join(root, 'commit.txt'), 'utf8').trim();
  if (/^[0-9a-f]{40}$/.test(packed)) return `${packed.slice(0, 10)} zip`;
  // A folder that was only copied into somebody's repository says nothing about ours.
  const head = git(root, 'ls-files', '--error-unmatch', 'commit.txt') && git(root, 'rev-parse', '--verify', 'HEAD');
  if (!head) return 'no commit';
  const edited = git(root, 'status', '--porcelain', '--', '.', '../body-viewer') !== '';
  const ours = (git(root, 'remote') ?? '').split('\n').find(r => r && PUBLISHED.test(git(root, 'remote', 'get-url', r) ?? ''));
  const published = !ours || !!git(root, 'branch', '-r', '--contains', head, '--list', `${ours}/*`);
  const from = published ? head : git(root, 'merge-base', head, `${ours}/main`) || head;
  return from.slice(0, 10) + (edited || !published ? ' changed' : '');
}
