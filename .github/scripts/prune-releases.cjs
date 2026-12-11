/* Retain two published stable releases; never delete tags or prereleases. */
module.exports = async function pruneReleases({github, context, core, dryRun = true, expectedTag, pause = ms => new Promise(resolve => setTimeout(resolve, ms))}) {
  const repository = {owner:context.repo.owner, repo:context.repo.repo};
  let releases;
  for (let attempt = 0; attempt < 20; attempt++) {
    releases = await github.paginate(github.rest.repos.listReleases, {...repository, per_page:100});
    if (!expectedTag || releases.some(r => r.tag_name === expectedTag && !r.draft && !r.prerelease)) break;
    if (attempt === 19) throw new Error('New stable release not visible; refusing to prune stale list');
    await pause(3000);
  }
  const stable = releases.filter(release => !release.draft && !release.prerelease)
    .sort((left, right) => Date.parse(right.published_at) - Date.parse(left.published_at) || right.id - left.id);
  const retained = stable.slice(0, 2);
  const removed = stable.slice(2);
  // Refuse a surprising publication event rather than delete the triggering release.
  if (expectedTag && !retained.some(release => release.tag_name === expectedTag)) {
    throw new Error('Expected stable release is not among the two newest');
  }
  const published = context.payload?.release;
  if (published && !published.draft && !published.prerelease && !retained.some(release => release.id === published.id)) {
    throw new Error('The triggering release is not among the two newest stable releases');
  }
  core.info(`Retain: ${retained.map(release => release.tag_name).join(', ')}`);
  for (const release of removed) {
    core.info(`${dryRun ? 'Would remove' : 'Remove'} release ${release.tag_name}; keep its tag`);
    if (!dryRun) await github.rest.repos.deleteRelease({...repository, release_id:release.id});
  }
  return {retained:retained.map(release => release.tag_name), removed:removed.map(release => release.tag_name)};
};
