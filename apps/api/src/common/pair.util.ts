/** Canonical, order-independent pair so a Match row is unique per pair regardless of who was scored as "me". */
export function canonicalPair(userIdA: string, userIdB: string): [string, string] {
  return userIdA < userIdB ? [userIdA, userIdB] : [userIdB, userIdA];
}
