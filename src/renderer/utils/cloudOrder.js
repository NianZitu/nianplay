// Order of a playlist coming from the cloud ("Baixar da nuvem").
// Firestore returns the documents sorted by their id (a hash), so the order of the list has to
// come from the `position` field of each song.

const num = (v, fallback) => (Number.isFinite(v) ? v : fallback)

export function sortByPosition(rows) {
  return [...rows].sort((a, b) => num(a.position, Infinity) - num(b.position, Infinity) || 0)
}

// Groups play in the order of the list. Copies sent before 1.1.34 have no `position`: the
// creation date gives the same order.
export function sortGroups(groups) {
  return [...groups].sort((a, b) =>
    (num(a.position, Infinity) - num(b.position, Infinity)) || (num(a.created_at, 0) - num(b.created_at, 0)))
}

// Ids in the cloud order; what only exists on this device keeps its relative order, at the end.
export function mergeOrder(currentIds, cloudIds) {
  const here = new Set(currentIds)
  const first = [...new Set(cloudIds)].filter(id => here.has(id))
  const placed = new Set(first)
  return [...first, ...currentIds.filter(id => !placed.has(id))]
}

export const sameOrder = (a, b) => a.length === b.length && a.every((id, i) => id === b[i])

// Moves one item of a list; returns a new list.
export function moveItem(list, from, to) {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}
