// Runs as an isolated content script: Snapchat's CSP blocks api.github.com for page (MAIN world) code.
// Not in the userscript build, where Tampermonkey updates through @updateURL.
import { showNotice } from '../script/lib/notice';

const LATEST_RELEASE = 'https://api.github.com/repos/TejasLamba2006/Cloakchat/releases/latest';
const INSTALL_GUIDE = 'https://tejas.is-a.dev/Cloakchat#install';
const CHECKED_KEY = 'cc_update_check';
const SNOOZED_KEY = 'cc_update_snoozed_until';
const DAY = 24 * 60 * 60 * 1000;
const VERSION = process.env.VERSION ?? '';

async function getLatestVersion(): Promise<string> {
  const cached = JSON.parse(localStorage.getItem(CHECKED_KEY) ?? 'null');
  if (cached != null && Date.now() - cached.at < DAY) return cached.version;

  const response = await fetch(LATEST_RELEASE);
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const version = /^v(\d+\.\d+\.\d+)$/.exec((await response.json()).tag_name)?.[1];
  if (version == null) throw new Error('Unexpected release tag');
  localStorage.setItem(CHECKED_KEY, JSON.stringify({ at: Date.now(), version }));
  return version;
}

async function checkForUpdate() {
  if (location.hostname !== 'web.snapchat.com' && !location.pathname.startsWith('/web')) return;
  if (Date.now() < Number(localStorage.getItem(SNOOZED_KEY))) return;

  const latest = await getLatestVersion();
  if (latest.localeCompare(VERSION, 'en', { numeric: true }) <= 0) return;

  showNotice({
    title: `Cloakchat ${latest} is out`,
    message: `You have ${VERSION}. Download the new version and install it over the old one; the guide shows how.`,
    action: { label: 'Get the update', onClick: () => window.open(INSTALL_GUIDE, '_blank', 'noopener') },
    dismissLabel: 'Later',
    onDismiss: () => localStorage.setItem(SNOOZED_KEY, String(Date.now() + 3 * DAY)),
  });
}

// Offline or rate-limited is not worth bothering anyone about; the next page load tries again.
checkForUpdate().catch((error) => console.debug('[Cloakchat] Update check failed:', error));
