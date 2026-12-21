import { createContext, useContext } from 'react'

// Actions the shell owns but other views may want (WP2 -> WP3/WP4).
//  - refreshStats: the points tile's "Updated ..." button calls it (the top bar
//    no longer has a Refresh icon; a copy stays in the "..." menu).
//  - openRunOptions: the "Run options" link target (tile 1, status chip). The
//    Run view is no longer a dock tab.
// Outside the shell (tests, dashboard) the defaults are harmless no-ops.
export interface ShellActions {
  refreshStats: () => void
  refreshing: boolean
  openRunOptions: () => void
}

export const ShellContext = createContext<ShellActions>({ refreshStats: () => {}, refreshing: false, openRunOptions: () => {} })
export const useShell = () => useContext(ShellContext)
