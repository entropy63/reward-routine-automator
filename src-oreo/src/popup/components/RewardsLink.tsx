import { RewardsIcon } from './icons.tsx'

// "Bing Rewards" button: opens https://rewards.bing.com in a NEW tab (a plain
// link, so it is the user's own navigation, not an automation tab). `label`
// shows the words next to the icon; `short` uses "Rewards" for the tight popup bar.
export function RewardsLink({ label = false, short = false, className = '' }: { label?: boolean; short?: boolean; className?: string }) {
  return <a className={`${label ? 'btn rewards-link--label' : 'icon-btn'} rewards-link ${className}`}
    href="https://rewards.bing.com/" target="_blank" rel="noopener noreferrer"
    aria-label="Open Bing Rewards" title="Open Bing Rewards in a new tab" data-no-escape>
    <RewardsIcon aria-hidden="true" />
    {label && <span>{short ? 'Rewards' : 'Bing Rewards'}</span>}
  </a>
}
