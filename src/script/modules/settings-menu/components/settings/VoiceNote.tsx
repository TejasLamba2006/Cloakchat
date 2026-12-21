import React from 'react';
import useSettingState from '../../../../hooks/useSettingState';
import { Switch } from '@mantine/core';

const NAME = 'Voice Notes';
const DESCRIPTION = 'Record voice notes from the chat input, with pause, preview and discard.';

function VoiceNote() {
  const [enabled, setEnabled] = useSettingState('VOICE_NOTE_ENABLED');
  return <Switch label={NAME} description={DESCRIPTION} checked={enabled} onChange={() => setEnabled(!enabled)} />;
}

export default {
  name: NAME,
  description: DESCRIPTION,
  component: VoiceNote,
};
