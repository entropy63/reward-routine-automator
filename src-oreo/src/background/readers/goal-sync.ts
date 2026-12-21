// Optional goal sync with Bing's own "Your goal" card (setting syncBingGoal,
// default OFF — when off nothing here reads or writes anything). Called at the
// end of a full stats read with the dashboard tab that read already waited
// out. The decision itself is pure (pure/redeem-catalog.ts decideGoalSync);
// this file only gathers inputs and applies the outcome, through injected
// deps so tests can drive it without chrome.
//
// Rules in short: Bing's goal is adopted on a read unless the extension goal
// changed since the last read (then the extension wins, and "Set as goal"
// is what pushes it to Bing). A failed or unparseable read changes nothing.
// Number goals are never replaced.

import { getSettings, saveSettings } from '../../shared/settings.ts'
import type { Settings } from '../../shared/settings.ts'
import { KEYS, getLocal, setLocal } from '../../shared/storage.ts'
import { decideGoalSync, goalSig, parseGoalText, planAdoption } from '../pure/redeem-catalog.ts'
import type { CatalogItem, GoalSyncState, RedeemCatalogDoc } from '../pure/redeem-catalog.ts'
import { readBingGoal } from '../injections/redeem-catalog-read.ts'

export interface GoalSyncDeps {
  settings: () => Promise<Settings>
  readGoalText: () => Promise<string | null>
  getCatalogItems: () => Promise<CatalogItem[]>
  balance: number | null
  load: (key: string) => Promise<unknown>
  save: (key: string, value: unknown) => Promise<void>
  patch: (patch: Partial<Settings>) => Promise<void>
}

export async function runGoalSync(deps: GoalSyncDeps): Promise<void> {
  const settings = await deps.settings()
  if (!settings.syncBingGoal) return
  let bing: { title: string; toGo: number | null } | null = null
  try {
    bing = parseGoalText(await deps.readGoalText())
  } catch (e) {
    console.warn('Goal sync: the goal read failed; keeping the extension goal.', e)
  }
  if (!bing) return

  const last = ((await deps.load(KEYS.goalSync)) as GoalSyncState | undefined) || null
  const decision = decideGoalSync({
    syncOn: true,
    goalMode: settings.goalMode,
    ext: { title: settings.goalRedeemTitle, label: settings.goalRedeemLabel },
    bing,
    last,
  })
  await deps.save(KEYS.lastBingGoal, { at: Date.now(), title: bing.title, toGo: bing.toGo })
  if (settings.goalMode === 'number') return

  let ext = { title: settings.goalRedeemTitle, label: settings.goalRedeemLabel }
  if (decision.action === 'adopt') {
    const patch = planAdoption(bing, await deps.getCatalogItems(), deps.balance)
    await deps.patch(patch)
    ext = { title: patch.goalRedeemTitle, label: patch.goalRedeemLabel }
  }
  // Remember both sides as seen, so the next read can tell which one moved.
  await deps.save(KEYS.goalSync, { extSig: goalSig(ext.title, ext.label), bingSig: goalSig(bing.title, '') })
}

// The chrome wiring: reads the goal card off an already-loaded dashboard tab.
export function syncGoalFromTab(tabId: number, balance: number | null, // The stats read's own bounded executeScript wrapper (generic, so loosely typed here).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run: (injection: any) => Promise<{ result?: any }[]>): Promise<void> {
  return runGoalSync({
    settings: getSettings,
    readGoalText: async () => {
      const [injection] = await run({ target: { tabId }, func: readBingGoal, args: [5000] })
      return (injection && injection.result && injection.result.text) || null
    },
    getCatalogItems: async () => ((await getLocal<RedeemCatalogDoc>(KEYS.redeemCatalog))?.items) || [],
    balance,
    load: (key) => getLocal(key),
    save: (key, value) => setLocal(key, value),
    patch: async (patch) => { await saveSettings(patch) },
  })
}
