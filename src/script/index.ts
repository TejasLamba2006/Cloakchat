import { logInfo, logWarn } from './lib/debug';
import { reportUncaughtErrors } from './lib/report';

(async () => {
  const { hostname, pathname } = new URL(location.href);
  if (!['web.snapchat.com', 'www.snapchat.com'].includes(hostname)) {
    return;
  }

  if (hostname === 'www.snapchat.com' && !pathname.startsWith('/web')) {
    return;
  }

  logInfo(`Cloakchat v${process.env.VERSION}`);
  reportUncaughtErrors();

  if (document.readyState === 'complete') {
    logWarn('Cloakchat did not inject immediately, page was already loaded.');
    // @ts-ignore glob import
    import('./modules/**/index.ts');
  } else {
    // @ts-ignore glob import
    import('./patches/*.ts');
    // @ts-ignore glob import
    document.addEventListener('DOMContentLoaded', () => import('./modules/**/index.ts'), { once: true });
  }
})();
