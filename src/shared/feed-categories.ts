import { openAlexCategories } from './openalex-catalog.js'

export interface FeedCategory {
  id: string
  name: string
  english: string
  children: FeedCategory[]
  leaves: string[]
}

export const fields: FeedCategory[] = []
export const categories = new Map<string, FeedCategory>()

// Two subfields currently have no topics. They are selectable leaves in their own right.
for (const [id, parent, name, english] of openAlexCategories) {
  const node: FeedCategory = { id, name, english, children: [], leaves: [] }
  categories.set(id, node)
  const siblings = parent ? categories.get(parent)!.children : fields
  siblings.push(node)
}
for (const node of [...categories.values()].reverse()) {
  node.leaves = node.children.length ? node.children.flatMap((child) => child.leaves) : [node.id]
}

export function selectedLeaves(ids: string[]): Set<string> {
  const leaves = new Set<string>()
  for (const id of ids) {
    const node = categories.get(id)
    if (!node) throw new Error('未知的 OpenAlex 分类。')
    for (const leaf of node.leaves) leaves.add(leaf)
  }
  return leaves
}

export function compactCategories(leaves: Set<string>): string[] {
  function visit(node: FeedCategory): string[] {
    if (node.leaves.every((id) => leaves.has(id))) return [node.id]
    return node.children.flatMap(visit)
  }
  return fields.flatMap(visit)
}
