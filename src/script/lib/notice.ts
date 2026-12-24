// Plain DOM on purpose: src/update-check bundles this too, and it must stay small and free of page globals.
export interface Notice {
  title: string;
  message: string;
  /** Shown in a selectable box, so people can see (and copy) exactly what a report contains. */
  details?: string;
  action?: { label: string; onClick: () => void };
  dismissLabel?: string;
  onDismiss?: () => void;
}

const STYLES = `
  :host { all: initial; position: fixed; right: 16px; z-index: 2147483647; width: 360px;
    max-width: calc(100vw - 32px); }
  .card { box-sizing: border-box; padding: 16px; border-radius: 12px; background: #1e1e1e; color: #fff;
    border: 1px solid #3a3a3a; box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45); font: 14px/1.45 system-ui, sans-serif; }
  h2 { margin: 0 0 4px; font-size: 15px; font-weight: 600; }
  p { margin: 0; color: #c9c9c9; }
  pre { margin: 12px 0 0; padding: 8px; max-height: 120px; overflow: auto; border-radius: 8px; background: #121212;
    color: #c9c9c9; font: 11px/1.4 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
  button { padding: 8px 14px; border: 0; border-radius: 999px; background: #3a3a3a; color: #fff; font: inherit;
    font-weight: 600; cursor: pointer; }
  button.primary { background: #fffc00; color: #000; }
  button:focus-visible { outline: 2px solid #0fadff; outline-offset: 2px; }
`;

let current: HTMLElement | null = null;

export function showNotice({ title, message, details, action, dismissLabel = 'OK', onDismiss }: Notice) {
  current?.remove();
  // The update check runs in its own script world with its own `current`, so its card is only visible through the DOM.
  const other = document.querySelector('[data-cc-notice]');
  const host = document.createElement('div');
  host.dataset.ccNotice = '';
  host.style.top = `${(other?.getBoundingClientRect().bottom ?? 0) + 16}px`;
  current = host;

  const element = (tag: string, text = '', className = '') => {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
  };
  const button = (label: string, className: string, onClick: () => void) => {
    const node = element('button', label, className);
    node.addEventListener('click', onClick);
    return node;
  };

  const actions = element('div', '', 'actions');
  actions.append(
    button(dismissLabel, '', () => {
      host.remove();
      onDismiss?.();
    }),
  );
  if (action != null) actions.append(button(action.label, 'primary', action.onClick));

  const card = element('div', '', 'card');
  card.setAttribute('role', 'alert');
  card.append(element('h2', title), element('p', message));
  if (details != null) card.append(element('pre', details));
  card.append(actions);

  host.attachShadow({ mode: 'closed' }).append(element('style', STYLES), card);
  document.documentElement.append(host);
}
