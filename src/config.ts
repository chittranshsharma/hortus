// Editable project identity & hidden folded note message
export const SITE_NAME = 'The Lily Hour';
export const SITE_HEADLINE_TOP = 'Lilies';
export const SITE_HEADLINE_EM = 'at four.';

export const MESSAGE =
  'You asked for a flower and a garden.\nI made you a place to come back to\nwhenever you want to find me.';

export type TimePresetId = 'morning' | 'afternoon' | 'evening' | 'night';

export interface TimePresetMeta {
  id: TimePresetId;
  label: string;
  clock: string;
}

export const TIME_PRESETS: readonly TimePresetMeta[] = [
  { id: 'morning', label: 'Morning', clock: '7:00 AM' },
  { id: 'afternoon', label: 'Afternoon', clock: '4:00 PM' },
  { id: 'evening', label: 'Evening', clock: '7:30 PM' },
  { id: 'night', label: 'Night', clock: '11:00 PM' },
] as const;
