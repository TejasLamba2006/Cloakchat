import { LOGO } from './logo';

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
  :host { all: initial; position: fixed; right: 16px; z-index: 2147483647; width: 380px;
    max-width: calc(100vw - 32px); }
  .card { color-scheme: dark; box-sizing: border-box; padding: 18px; border-radius: 18px; background: #1c1826; color: #fff;
    border: 1px solid #383148; box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45);
    font: 14px/20px 'Avenir Next', Verdana, sans-serif; }
  h2 { display: flex; align-items: center; gap: 12px; margin: 0 0 8px; font-size: 16px; font-weight: 700; }
  .logo { flex: none; }
  p { margin: 0; color: #b5adc6; }
  pre { margin: 12px 0 0; padding: 10px 12px; max-height: 120px; overflow: auto; border-radius: 10px;
    background: #15111d; color: #b5adc6; font: 12px/17px ui-monospace, monospace; white-space: pre-wrap;
    overflow-wrap: anywhere; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
  button { height: 38px; padding: 0 16px; border: 0; border-radius: 19px; background: #322a45; color: #fff;
    font: inherit; font-weight: 700; cursor: pointer; }
  button.primary { background: #bba4ff; color: #24163f; }
  button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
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
  const heading = element('h2', title);
  heading.insertAdjacentHTML('afterbegin', LOGO);
  card.append(heading, element('p', message));
  if (details != null) card.append(element('pre', details));
  card.append(actions);

  host.attachShadow({ mode: 'closed' }).append(element('style', STYLES), card);
  document.documentElement.append(host);
}
