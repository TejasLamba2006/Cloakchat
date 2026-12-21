import React from 'react';
import useSettingState from '../../../../hooks/useSettingState';
import { Switch } from '@mantine/core';

const NAME = 'Upload Media as Snaps';
const DESCRIPTION = 'Uploaded images and videos (MP4/MOV/WebM) will be sent as snaps.';

function UploadImageSnaps() {
  const [enabled, setEnabled] = useSettingState('UPLOAD_SNAPS');
  return <Switch label={NAME} description={DESCRIPTION} checked={enabled} onChange={() => setEnabled(!enabled)} />;
}

export default {
  name: NAME,
  description: DESCRIPTION,
  component: UploadImageSnaps,
};
