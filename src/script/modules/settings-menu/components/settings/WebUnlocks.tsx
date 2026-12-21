import React from 'react';
import { Stack, Switch } from '@mantine/core';
import useSettingState from '../../../../hooks/useSettingState';
import { SettingId } from '../../../../lib/constants';

const TOGGLES: { id: SettingId; name: string; description: string }[] = [
  {
    id: 'PREVENT_AUTO_RELOAD',
    name: 'Prevent Auto Reload',
    description: 'Stop Snapchat reloading the page after 24 hours idle (keeps drafts).',
  },
  { id: 'STORY_REPLIES', name: 'Story Replies', description: "Reply to friends' stories from web." },
  { id: 'BLOCK_ADS', name: 'Block Ads', description: 'Turn off ads on Snapchat Web.' },
  {
    id: 'HIGH_QUALITY_SNAPS',
    name: 'High Quality Snaps',
    description: 'Capture camera snaps as high-quality WebP instead of JPEG.',
  },
  {
    id: 'HIDE_WEB_LABEL',
    name: 'Hide "Using Snapchat Web"',
    description:
      'Block the "IS USING SNAPCHAT FOR WEB" notice from being sent when you first message a chat. Requires page reload.',
  },
  {
    id: 'ANTI_DELETE',
    name: 'Anti-Delete Messages',
    description:
      'Keep messages other people delete, even after a reload, and track message edits. Deleted messages show with a badge.',
  },
  {
    id: 'PERSONALIZATION_OPT_OUT',
    name: 'Personalization Opt-Out',
    description:
      'Show the EU-only "Why am I seeing this content?" menu on Spotlight, which lets you turn off personalized recommendations.',
  },
  {
    id: 'STREAK_KEEPER',
    name: 'Streak Keeper',
    description:
      'Send a 1-pixel black snap to any streak expiring within 4 hours. Off by default: sends real snaps from your account.',
  },
  {
    id: 'SNAP_PEEK',
    name: 'Snap Peek (experimental)',
    description:
      'Add a "Peek" button to new snaps in the feed to view them without opening. Not guaranteed undetectable.',
  },
];

function Toggle({ id, name, description }: (typeof TOGGLES)[number]) {
  const [enabled, setEnabled] = useSettingState(id);
  return <Switch label={name} description={description} checked={!!enabled} onChange={() => setEnabled(!enabled)} />;
}

function WebUnlocks() {
  return (
    <Stack>
      {TOGGLES.map((toggle) => (
        <Toggle key={toggle.id} {...toggle} />
      ))}
    </Stack>
  );
}

export default {
  name: TOGGLES.map(({ name }) => name),
  description: TOGGLES.map(({ description }) => description),
  component: WebUnlocks,
};
