import { BitmojiPresence, ChatHandling, SettingId, SettingsButtonLayout } from '../../lib/constants';

export const SECTIONS = ['Privacy', 'Messages', 'Sending', 'Browsing', 'Alerts', 'Cloakchat'] as const;
export type Section = (typeof SECTIONS)[number];

export interface SettingDefinition {
  id: SettingId;
  section: Section;
  name: string;
  description: string;
  /** Other words people search for, including the setting's name before 1.6. */
  keywords: string;
  tag?: string;
  /** Stored values of a switch that is not a plain true/false. */
  values?: { on: string; off: string };
  /** Makes it a choice instead of a switch. */
  options?: { value: string; label: string }[];
  /** Needs the browser's notification permission before it can do anything. */
  notifies?: boolean;
}

export const SETTINGS: SettingDefinition[] = [
  {
    id: 'BITMOJI_PRESENCE',
    section: 'Privacy',
    name: 'Bitmoji in chats',
    description: 'How you appear while a chat is open.',
    keywords: 'Bitmoji Presence invisible',
    options: [
      { value: BitmojiPresence.DEFAULT, label: 'Normal' },
      { value: BitmojiPresence.MOBILE, label: 'On mobile' },
      { value: BitmojiPresence.HIDE, label: 'Hidden' },
    ],
  },
  {
    id: 'PREVENT_TYPING',
    section: 'Privacy',
    name: 'Hide typing',
    description: 'Friends don’t see the typing animation.',
    keywords: 'Actively Typing Animation',
  },
  {
    id: 'PREVENT_TYPING_NOTIFICATION',
    section: 'Privacy',
    name: 'Hide typing notification',
    description: 'Friends don’t get a push when you start typing.',
    keywords: 'Started Typing Notification',
  },
  {
    id: 'ALLOW_SCREENSHOT',
    section: 'Privacy',
    name: 'Hide screenshots',
    description: 'Snapchat isn’t told when you take one.',
    keywords: 'Screenshots detection bypass',
  },
  {
    id: 'PREVENT_STORY_READ_RECEIPTS',
    section: 'Privacy',
    name: 'Hide story views',
    description: 'You don’t show up in the list of viewers.',
    keywords: 'Story View-Receipts read receipts',
  },
  {
    id: 'ANTI_DELETE',
    section: 'Messages',
    name: 'Keep deleted messages',
    description: 'Messages friends delete stay, marked with a badge. Edits are tracked too.',
    keywords: 'Anti-Delete Messages unsend',
  },
  {
    id: 'SNAP_PEEK',
    section: 'Messages',
    name: 'Peek at snaps',
    description: 'Adds a Peek button that shows a new snap without opening it. Friends may still find out.',
    keywords: 'Snap Peek view',
    tag: 'Experimental',
  },
  {
    id: 'SAVE_IMAGE',
    section: 'Messages',
    name: 'Save photos and videos',
    description: 'Right-click any media in a chat to save it.',
    keywords: 'Media Saving download image',
  },
  {
    id: 'CHAT_HANDLING',
    section: 'Messages',
    name: 'Save every message',
    description: 'Saves messages in the chat you have open. Friends can see that you saved them.',
    keywords: 'Message Handling Auto-Save',
    values: { on: ChatHandling.AUTO_SAVE, off: ChatHandling.DEFAULT },
  },
  {
    id: 'SEND_UNSAVEABLE_MESSAGES',
    section: 'Messages',
    name: 'Send as unsaveable',
    description: 'Friends can’t save the chats and snaps you send.',
    keywords: 'Send Messages as Unsaveable',
  },
  {
    id: 'VOICE_NOTE_ENABLED',
    section: 'Sending',
    name: 'Voice notes',
    description: 'Record from the chat bar, listen back, then send.',
    keywords: 'microphone audio recording',
  },
  {
    id: 'SEND_STUDIO',
    section: 'Sending',
    name: 'Send Studio',
    description: 'Drop a file and send it as a snap, voice note or chat media, to as many chats as you like.',
    keywords: 'upload bulk multiple',
  },
  {
    id: 'UPLOAD_SNAPS',
    section: 'Sending',
    name: 'Turn uploads into snaps',
    description: 'Photos and videos you add in a chat are sent as snaps.',
    keywords: 'Upload Media as Snaps images gallery',
  },
  {
    id: 'SNAP_AS_MOBILE',
    section: 'Sending',
    name: 'Send snaps as mobile',
    description: 'Snaps don’t say they came from Snapchat Web.',
    keywords: 'phone',
  },
  {
    id: 'HIGH_QUALITY_SNAPS',
    section: 'Sending',
    name: 'High quality snaps',
    description: 'Camera snaps are sent as high-quality WebP instead of JPEG.',
    keywords: 'camera resolution',
  },
  {
    id: 'UNLIMITED_FILE_SIZE',
    section: 'Sending',
    name: 'Send files of any size',
    description: 'Removes Snapchat Web’s size check. Very large files can still fail.',
    keywords: 'Unrestricted Files limit',
  },
  {
    id: 'STORY_REPLIES',
    section: 'Sending',
    name: 'Reply to stories',
    description: 'Adds a reply box to friends’ stories.',
    keywords: 'Story Replies',
  },
  {
    id: 'STREAK_KEEPER',
    section: 'Sending',
    name: 'Keep streaks alive',
    description: 'Sends a black snap to any streak with under 4 hours left. These are real snaps from your account.',
    keywords: 'Streak Keeper automatic',
  },
  {
    id: 'BLOCK_ADS',
    section: 'Browsing',
    name: 'Block ads',
    description: 'Turns off ads on Snapchat Web.',
    keywords: 'sponsored',
  },
  {
    id: 'ALLOW_CROSS_TAB',
    section: 'Browsing',
    name: 'Use several tabs',
    description: 'Keep Snapchat open in more than one tab.',
    keywords: 'Multiple Snapchat Tabs',
  },
  {
    id: 'PREVENT_AUTO_RELOAD',
    section: 'Browsing',
    name: 'Stop automatic reloads',
    description: 'Snapchat normally reloads after 24 idle hours, which loses drafts.',
    keywords: 'Prevent Auto Reload refresh',
  },
  {
    id: 'ALWAYS_PRESENT',
    section: 'Browsing',
    name: 'Stay active',
    description: 'Snapchat doesn’t treat you as away when you leave the tab.',
    keywords: 'Always Present presence away',
  },
  {
    id: 'PERSONALIZATION_OPT_OUT',
    section: 'Browsing',
    name: 'Spotlight privacy menu',
    description: 'Shows the EU-only menu that turns off personalized recommendations.',
    keywords: 'Personalization Opt-Out why am I seeing this',
  },
  {
    id: 'HALF_SWIPE_NOTIFICATION',
    section: 'Alerts',
    name: 'Peek alerts',
    description: 'Get a notification when someone peeks at your chat.',
    keywords: 'Peeking Notification half swipe',
    notifies: true,
  },
  {
    id: 'PRESENCE_LOGGING',
    section: 'Alerts',
    name: 'Activity log',
    description: 'Writes who is typing, idle or peeking to the browser console.',
    keywords: 'Presence Logging developer',
  },
  {
    id: 'SETTINGS_BUTTON_LAYOUT',
    section: 'Cloakchat',
    name: 'Settings button',
    description: 'Shows the button on the right edge. Shift + Q opens settings either way.',
    keywords: 'Settings Button Layout hidden gear',
    values: { on: SettingsButtonLayout.RIGHT, off: SettingsButtonLayout.HIDDEN },
  },
];
