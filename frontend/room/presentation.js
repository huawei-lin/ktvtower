// This module is also bundled independently. It must have no side effects or room state.
export { searchSongs, singers } from './search.js'
export { lines } from './lyrics.js'

export function queueActions(first, control, remove) {
  const actions = []
  if (!first && control) {
    actions.push(['ArrowUpToLine', '置顶', 'top'], ['ArrowUp', '上移', 'up'])
  }
  if (remove) actions.push(['Trash2', '删除', 'remove'])
  return actions
}
