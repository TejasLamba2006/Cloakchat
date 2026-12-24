import React from 'react';
import Fuse from 'fuse.js';
import {
  IconBell,
  IconBrandDiscord,
  IconBrowser,
  IconCamera,
  IconEye,
  IconEyeOff,
  IconKeyboard,
  IconMessage,
  IconSearch,
  IconSend,
  IconSettings,
  IconUser,
  IconX,
} from '@tabler/icons-react';
import useSettingState from '../../hooks/useSettingState';
import { BitmojiPresence, defaultSettingValues, ExternalUrls, SettingsButtonLayout } from '../../lib/constants';
import { LOGO } from '../../lib/logo';
import settingsManager from '../../lib/settings';
import { getSnapchatStore } from '../../utils/snapchat';
import { Section, SECTIONS, SettingDefinition, SETTINGS } from './settings';

const store = getSnapchatStore();
const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
const fuse = new Fuse(SETTINGS, { keys: ['name', 'description', 'keywords'], threshold: 0.3, ignoreLocation: true });

const SECTION_ICONS: Record<Section, typeof IconBell> = {
  Privacy: IconEyeOff,
  Messages: IconMessage,
  Sending: IconSend,
  Browsing: IconBrowser,
  Alerts: IconBell,
  Cloakchat: IconSettings,
};

function getTheme(): 'dark' | 'light' {
  const theme = store.getState().localSettings.appTheme;
  return theme === 'dark' || theme === 'light' ? theme : darkMedia.matches ? 'dark' : 'light';
}

function useTheme() {
  const [theme, setTheme] = React.useState(getTheme);
  React.useEffect(() => {
    const update = () => setTheme(getTheme());
    darkMedia.addEventListener('change', update);
    const unsubscribe = store.subscribe(update);
    return () => {
      darkMedia.removeEventListener('change', update);
      unsubscribe();
    };
  }, []);
  return theme;
}

function SettingRow({ setting }: { setting: SettingDefinition }) {
  const { id, name, description, tag, options, values, notifies } = setting;
  const [value, setValue] = useSettingState(id);
  const save = (next: unknown) => setValue(next as typeof value);

  const text = (
    <span className="text">
      <span className="name">
        {name}
        {tag != null ? <span className="tag">{tag}</span> : null}
      </span>
      <span className="description">{description}</span>
    </span>
  );

  if (options != null) {
    return (
      <div className="row" role="radiogroup" aria-label={name}>
        {text}
        <div className="choice">
          {options.map((option) => (
            <label key={option.value}>
              <input type="radio" name={id} checked={value === option.value} onChange={() => save(option.value)} />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </div>
    );
  }

  const enabled = values != null ? value === values.on : !!value;
  const toggle = async () => {
    if (notifies && !enabled && Notification.permission !== 'granted') await Notification.requestPermission();
    save(values != null ? (enabled ? values.off : values.on) : !enabled);
  };
  return (
    <label className="row">
      {text}
      <input type="checkbox" role="switch" checked={enabled} onChange={toggle} />
    </label>
  );
}

function PrivacySummary() {
  const [hideTyping] = useSettingState('PREVENT_TYPING');
  const [hideTypingNotification] = useSettingState('PREVENT_TYPING_NOTIFICATION');
  const [hideScreenshots] = useSettingState('ALLOW_SCREENSHOT');
  const [hideStoryViews] = useSettingState('PREVENT_STORY_READ_RECEIPTS');
  const [bitmoji] = useSettingState('BITMOJI_PRESENCE');

  const items = [
    { Icon: IconKeyboard, label: 'When you’re typing', hidden: hideTyping && hideTypingNotification },
    { Icon: IconCamera, label: 'Screenshots you take', hidden: hideScreenshots },
    { Icon: IconEye, label: 'Stories you’ve watched', hidden: hideStoryViews },
    { Icon: IconUser, label: 'Your Bitmoji in the chat', hidden: bitmoji === BitmojiPresence.HIDE },
    // Snapchat decides these two on its servers, so no setting can hide them.
    { Icon: IconMessage, label: 'When you open a chat', hidden: false },
    { Icon: IconBrowser, label: 'That you use Snapchat Web', hidden: false },
  ];
  const list = (hidden: boolean) => (
    <ul>
      {items
        .filter((item) => item.hidden === hidden)
        .map(({ Icon, label }) => (
          <li key={label}>
            <Icon size={18} />
            {label}
          </li>
        ))}
    </ul>
  );

  return (
    <div className="summary">
      <section className="hidden">
        <h3>Friends can’t see</h3>
        {items.some((item) => item.hidden) ? list(true) : <p>Nothing is hidden yet. Turn on a setting below.</p>}
      </section>
      <section>
        <h3>Friends can still see</h3>
        {list(false)}
      </section>
    </div>
  );
}

function About() {
  return (
    <>
      <div className="row">
        <span className="text">
          <span className="name">Reset settings</span>
          <span className="description">Puts every setting back to how it was when you installed Cloakchat.</span>
        </span>
        <button type="button" className="button" onClick={() => settingsManager.setSettings(defaultSettingValues)}>
          Reset
        </button>
      </div>
      <nav className="links" aria-label="Cloakchat links">
        <ExternalLink href={ExternalUrls.DISCORD}>Discord</ExternalLink>
        <ExternalLink href={ExternalUrls.WEBSITE}>Website</ExternalLink>
        <ExternalLink href={ExternalUrls.GITHUB}>GitHub</ExternalLink>
        <ExternalLink href={ExternalUrls.SPONSOR}>Sponsor</ExternalLink>
      </nav>
    </>
  );
}

function ExternalLink(props: React.ComponentProps<'a'>) {
  return <a target="_blank" rel="noopener noreferrer" {...props} />;
}

function SearchResults({ search }: { search: string }) {
  const found = fuse.search(search).map(({ item }) => item);
  if (found.length === 0) {
    return (
      <>
        <h2>No results</h2>
        <p className="description">Nothing matches “{search}”. Try a shorter word, like “typing” or “snap”.</p>
      </>
    );
  }
  return (
    <>
      <h2>{found.length === 1 ? '1 result' : `${found.length} results`}</h2>
      {SECTIONS.map((section) => ({ section, settings: found.filter((setting) => setting.section === section) }))
        .filter(({ settings }) => settings.length > 0)
        .map(({ section, settings }) => (
          <section key={section} className="group">
            <h3>{section}</h3>
            {settings.map((setting) => (
              <SettingRow key={setting.id} setting={setting} />
            ))}
          </section>
        ))}
    </>
  );
}

function Panel({ theme, onClose }: { theme: string; onClose: () => void }) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [section, setSection] = React.useState<Section>('Privacy');
  const [input, setInput] = React.useState('');
  const search = input.trim();

  React.useEffect(() => {
    dialogRef.current?.showModal();
    searchRef.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="panel"
      data-theme={theme}
      aria-label="Cloakchat settings"
      onClose={onClose}
      onClick={(event) => event.target === dialogRef.current && dialogRef.current?.close()}
      // Keys typed here must not trigger Snapchat's shortcuts or our own. Escape is handled by the dialog itself.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="layout">
        <aside>
          <div className="brand">
            <span dangerouslySetInnerHTML={{ __html: LOGO }} />
            Cloakchat
          </div>
          <nav aria-label="Settings sections">
            {SECTIONS.map((name) => {
              const Icon = SECTION_ICONS[name];
              return (
                <button
                  key={name}
                  type="button"
                  aria-current={search === '' && section === name ? 'page' : undefined}
                  onClick={() => {
                    setSection(name);
                    setInput('');
                  }}
                >
                  <Icon size={20} />
                  {name}
                </button>
              );
            })}
          </nav>
          <footer>
            <ExternalLink href={ExternalUrls.DISCORD}>
              <IconBrandDiscord size={20} />
              Get help on Discord
            </ExternalLink>
            <ExternalLink className="version" href={`${ExternalUrls.GITHUB}/releases/tag/v${process.env.VERSION}`}>
              Version {process.env.VERSION}
            </ExternalLink>
          </footer>
        </aside>
        <main>
          <header>
            <label className="search">
              <IconSearch size={18} />
              <input
                ref={searchRef}
                type="text"
                placeholder="Search settings"
                aria-label="Search settings"
                value={input}
                onInput={(event) => setInput(event.currentTarget.value)}
              />
            </label>
            <button type="button" className="close" aria-label="Close" onClick={() => dialogRef.current?.close()}>
              <IconX size={20} />
            </button>
          </header>
          {/* The key resets the scroll position when the content changes. */}
          <div className="content" key={search === '' ? section : 'search'}>
            {search !== '' ? (
              <SearchResults search={search} />
            ) : (
              <>
                <h2>{section}</h2>
                {section === 'Privacy' ? <PrivacySummary /> : null}
                {SETTINGS.filter((setting) => setting.section === section).map((setting) => (
                  <SettingRow key={setting.id} setting={setting} />
                ))}
                {section === 'Cloakchat' ? <About /> : null}
              </>
            )}
          </div>
        </main>
      </div>
    </dialog>
  );
}

export default function SettingsMenu() {
  const [open, setOpen] = React.useState(false);
  const [layout] = useSettingState('SETTINGS_BUTTON_LAYOUT');
  const theme = useTheme();

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!event.shiftKey || event.key !== 'Q') return;
      setOpen(true);
      event.preventDefault();
      event.stopPropagation();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      {layout !== SettingsButtonLayout.HIDDEN ? (
        <button
          type="button"
          className="settingsButton"
          title="Cloakchat settings (Shift + Q)"
          aria-label="Cloakchat settings"
          onClick={() => setOpen(true)}
        >
          <IconEyeOff size={24} />
        </button>
      ) : null}
      {open ? <Panel theme={theme} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
