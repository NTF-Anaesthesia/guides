// Old addresses: a retired page's (baby-mo, still in the database with its history) and a renamed page's (new-mo and
// junior, now start and work; migration 0009). Every address of theirs sends a signed-in member straight to the page
// there now (anyone who is not a member goes home), before any database read. A slug listed here has no card and no line
// in Recent changes.
export const RETIRED = new Map([['baby-mo', 'start'], ['new-mo', 'start'], ['junior', 'work']]);
