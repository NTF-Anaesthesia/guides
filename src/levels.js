// The ladder. A viewer's rank: -1 signed out, else from ntf-id's level name (0 none, 1 MOPEX, 2 resident, 3 senior,
// 4 consultant), never ntf-id's rank number (it shifts when a level is added); admins read and edit everything. A
// page's level needs at least its rank.

export const LEVEL_RANK = { open: -1, signedin: 0, mopex: 1, resident: 2, senior: 3, consultant: 4 };
const MEMBER_RANK = { none: 0, mopex: 1, resident: 2, senior: 3, consultant: 4 };
const TOP = LEVEL_RANK.consultant;

export const LEVEL_LABEL = {
  open: 'Everyone',
  signedin: 'Anyone signed in',
  mopex: 'MOPEX and above',
  resident: 'Residents and above',
  senior: 'Senior residents and above',
  consultant: 'Consultants (AC and above)',
};

const MEMBER_LEVEL_LABEL = { none: 'not a member yet', mopex: 'MOPEX', resident: 'Resident', senior: 'Senior resident', consultant: 'Consultant' };

export function viewerRank(who) {
  if (!who) return -1;
  if (who.admin) return TOP;
  return Object.hasOwn(MEMBER_RANK, who.level) ? MEMBER_RANK[who.level] : 0;
}

// Unknown levels count as the highest, so a typo locks rather than opens.
export function levelRank(level) {
  return Object.hasOwn(LEVEL_RANK, level) ? LEVEL_RANK[level] : TOP;
}

export function canRead(who, page) {
  return viewerRank(who) >= levelRank(page.read_level);
}

export function canEditMo(who) {
  return Boolean(who && (who.admin || (Array.isArray(who.tags) && who.tags.includes('mo-editor'))));
}

// A tagged page uses the tag in place of the edit rank.
// Untagged locked pages: whoever can read them (and is at the page's edit level, which the seed sets to the read level).
// Untagged open pages: consultant level and admins only.
export function canEdit(who, page) {
  if (!who || !canRead(who, page)) return false;
  if (page.edit_tag) return Boolean(who.admin || (Array.isArray(who.tags) && who.tags.includes(page.edit_tag)));
  const rank = viewerRank(who);
  if (!isLocked(page) && rank < LEVEL_RANK.consultant) return false;
  return rank >= Math.max(0, levelRank(page.edit_level));
}

// A member: added at MOPEX level or above, or an admin. Signing in with any Google account (level none) is not.
export function isMember(who) {
  return !!who && (!!who.admin || viewerRank(who) >= LEVEL_RANK.mopex);
}

// History, diffs, Recent changes and the editor's name show who saved what: for members who can read the page only.
export function canSeeHistory(who, page) {
  return isMember(who) && canRead(who, page);
}

// The page levels this viewer may read (for filtering lists in the database).
export function readableLevels(who) {
  return Object.keys(LEVEL_RANK).filter((l) => viewerRank(who) >= LEVEL_RANK[l]);
}

export function isLocked(page) {
  return page.read_level !== 'open';
}

export function memberLevelLabel(who) {
  if (!who) return '';
  if (who.admin) return 'Admin';
  return MEMBER_LEVEL_LABEL[who.level] || MEMBER_LEVEL_LABEL.none;
}
