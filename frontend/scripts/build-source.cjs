const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { lstatSync, readFileSync, readlinkSync } = require('node:fs');
const { join, resolve } = require('node:path');

const sourceRoots = ['frontend', 'packages'];

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function readBuildSource(root = resolve(__dirname, '../..'), declaredRevision = process.env.EAS_BUILD_GIT_COMMIT_HASH) {
  const declared = /^[0-9a-f]{40}$/i.test(declaredRevision ?? '') ? declaredRevision.toLowerCase() : null;
  let revision = null;
  try {
    revision = git(root, ['rev-parse', 'HEAD']).trim();
    const changed = git(root, ['diff', 'HEAD', '--no-renames', '--name-only', '-z', '--', ...sourceRoots]);
    const added = git(root, ['ls-files', '--others', '--exclude-standard', '-z', '--', ...sourceRoots]);
    const paths = [...new Set((changed + added).split('\0').filter(Boolean))].sort();
    if (paths.length === 0) return { revision, dirtyFingerprint: null, state: 'clean' };
    const hash = createHash('sha256').update(revision);
    for (const name of paths) {
      const file = join(root, name);
      hash.update('\0').update(name).update('\0');
      const stat = lstatSync(file, { throwIfNoEntry: false });
      if (!stat) {
        hash.update('missing');
      } else if (stat.isSymbolicLink()) {
        hash.update('symlink\0').update(readlinkSync(file));
      } else if (stat.isFile()) {
        hash.update('file\0').update(createHash('sha256').update(readFileSync(file)).digest());
      }
    }
    return { revision, dirtyFingerprint: hash.digest('hex'), state: 'dirty' };
  } catch {
    return { revision: revision ?? declared, dirtyFingerprint: null, state: 'unverified' };
  }
}

module.exports = { readBuildSource };
