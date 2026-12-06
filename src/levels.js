// The ladder. A viewer's rank: -1 signed out, else ntf-id's rank (0 none, 1 resident, 2 senior, 3 consultant);
// admins read and edit everything. A page's level needs at least its rank.

export const LEVEL_RANK = { open: -1, signedin: 0, resident: 1, senior: 2, consultant: 3 };

export const LEVEL_LABEL = {
  open: 'Everyone',
  signedin: 'Anyone signed in',
  resident: 'Residents and above',
  senior: 'Senior residents and above',
  consultant: 'Consultants (AC and above)',
};

const MEMBER_LEVEL_LABEL = { none: 'not a member yet', resident: 'Resident', senior: 'Senior resident', consultant: 'Consultant' };

export function viewerRank(who) {
  if (!who) return -1;
  if (who.admin) return 3;
  const r = Number(who.rank);
  return Number.isInteger(r) && r >= 0 && r <= 3 ? r : 0;
}

// Unknown levels count as the highest, so a typo locks rather than opens.
export function levelRank(level) {
  return Object.hasOwn(LEVEL_RANK, level) ? LEVEL_RANK[level] : 3;
}

export function canRead(who, page) {
  return viewerRank(who) >= levelRank(page.read_level);
}

// Locked pages: whoever can read them (and is at the page's edit level, which the seed sets to the read level).
// Open pages: consultant level and admins only.
export function canEdit(who, page) {
  if (!who || !canRead(who, page)) return false;
  const rank = viewerRank(who);
  if (!isLocked(page) && rank < LEVEL_RANK.consultant) return false;
  return rank >= Math.max(0, levelRank(page.edit_level));
}

// A member: added at resident level or above, or an admin. Signing in with any Google account (level none) is not.
export function isMember(who) {
  return !!who && (!!who.admin || viewerRank(who) >= LEVEL_RANK.resident);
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
