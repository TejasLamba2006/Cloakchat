import { ExternalUrls } from './constants';
import { logError } from './debug';
import { showNotice } from './notice';

// Discord rejects messages over 2000 characters.
const MAX_DETAILS = 1500;
const errors: string[] = [];

// Reports get pasted in a public server: drop conversation/user ids and Firefox's per-install extension id.
function redact(text: string) {
  return text
    .replace(/(chrome|moz)-extension:\/\/[^/\s]+/g, 'cloakchat:/')
    .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '<id>');
}

/** Logs the error and shows it to the user with a button to report it. Keep names and message text out of `title`. */
export function reportError(title: string, error: unknown) {
  logError(`${title}:`, error);
  const description = error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error);
  errors.unshift(`${title}\n${description}`);

  const details = redact(`Cloakchat ${process.env.VERSION}\n${navigator.userAgent}\n\n${errors.join('\n\n')}`).slice(
    0,
    MAX_DETAILS,
  );

  showNotice({
    title: `Cloakchat: ${title}`,
    message:
      'To get it fixed, press Report on Discord. It copies the details below and opens our server; paste them there.',
    details,
    action: {
      label: 'Report on Discord',
      onClick: async () => {
        // Copy first: the clipboard needs this tab focused. If it is refused, the details stay on screen to copy by hand.
        await navigator.clipboard.writeText(`\`\`\`\n${details}\n\`\`\``).catch((e) => logError('Copy failed:', e));
        window.open(ExternalUrls.DISCORD, '_blank', 'noopener');
      },
    },
  });
}

/** Catches crashes nobody handled, but only when the failing code is ours: Snapchat's own errors are not our bugs. */
export function reportUncaughtErrors() {
  const ownScript = /(chrome|moz)-extension:\/\/[^/\s]+\/build\/script\.js/.exec(new Error().stack ?? '')?.[0];
  // The userscript build is an inline script with no URL of its own to match on.
  if (ownScript == null) return;

  let reported = false;
  const check = (error: unknown) => {
    const topFrame = error instanceof Error ? error.stack?.split('\n').find((line) => /:\d+:\d+/.test(line)) : null;
    if (reported || !topFrame?.includes(ownScript)) return;
    reported = true;
    reportError('something went wrong', error);
  };
  window.addEventListener('error', (event) => check(event.error));
  window.addEventListener('unhandledrejection', (event) => check(event.reason));
}
