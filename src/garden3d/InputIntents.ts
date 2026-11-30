export type IntentEventType =
  | 'gust'
  | 'ripple'
  | 'toggle_lily_at'
  | 'pet_cat'
  | 'call_cat'
  | 'grab_toy';

export interface IntentEvent {
  active: boolean;
  type: IntentEventType;
  x: number;
  y: number;
  z: number;
  normX: number;
  strength: number;
}

export interface SharedInputChannel {
  /** Unified point-of-interest tracked by butterfly & lilies (pointer or hand) */
  cursorWorldX: number;
  cursorWorldY: number;
  cursorWorldZ: number;
  cursorSpeed: number;
  cursorActive: boolean;
  handActive: boolean;
  handSampleTs: number;
  handVelocityX: number;
  handVelocityY: number;
  handPinchPending: boolean;
  handPinching: boolean;
  handIndexSteady: boolean;
  handNdcX: number;
  handNdcY: number;
  handGesture: 'open' | 'pinch' | 'point' | 'none';
  handWorldX: number;
  handWorldY: number;
  handWorldZ: number;
  /** Analog mobile joystick vector (-1..+1 horizontal/forward) updated off React state */
  moveX: number;
  moveY: number;
  /** Microphone breath level updated off main React state */
  breathActive: boolean;
  breathCalibrating: boolean;
  breathLevel: number;
  /** Latest queued pinch toggle / toy target read without extra allocations */
  lilyToggleSeq: number;
  lilyToggleX: number;
  lilyToggleY: number;
  lilyToggleZ: number;
  /** Ring buffer of discrete intents (max 16 slots, zero allocations) */
  ringCapacity: number;
  writeIdx: number;
  readIdx: number;
  events: IntentEvent[];
}

export function createSharedInputChannel(): SharedInputChannel {
  const cap = 16;
  const events: IntentEvent[] = [];
  for (let i = 0; i < cap; i++) {
    events.push({
      active: false,
      type: 'gust',
      x: 0,
      y: 0,
      z: 0,
      normX: 0.5,
      strength: 0,
    });
  }
  return {
    cursorWorldX: 0.45,
    cursorWorldY: 1.1,
    cursorWorldZ: 0.25,
    cursorSpeed: 0,
    cursorActive: false,
    handActive: false,
    handSampleTs: 0,
    handVelocityX: 0,
    handVelocityY: 0,
    handPinchPending: false,
    handPinching: false,
    handIndexSteady: false,
    handNdcX: 0,
    handNdcY: 0,
    handGesture: 'none',
    handWorldX: 0,
    handWorldY: 1.0,
    handWorldZ: 0.2,
    moveX: 0,
    moveY: 0,
    breathActive: false,
    breathCalibrating: false,
    breathLevel: 0,
    lilyToggleSeq: 0,
    lilyToggleX: 0,
    lilyToggleY: 0,
    lilyToggleZ: 0,
    ringCapacity: cap,
    writeIdx: 0,
    readIdx: 0,
    events,
  };
}

export function pushIntentEvent(
  ch: SharedInputChannel,
  type: IntentEventType,
  x: number,
  y: number,
  z: number,
  normX = 0.5,
  strength = 1.0
): void {
  const slot = ch.events[ch.writeIdx];
  slot.active = true;
  slot.type = type;
  slot.x = x;
  slot.y = y;
  slot.z = z;
  slot.normX = normX;
  slot.strength = strength;
  ch.writeIdx = (ch.writeIdx + 1) % ch.ringCapacity;
}

export function consumeIntentEvents(
  ch: SharedInputChannel,
  handler: (ev: IntentEvent) => void
): void {
  let guard = 0;
  while (guard < ch.ringCapacity) {
    const slot = ch.events[ch.readIdx];
    if (!slot.active) break;
    handler(slot);
    slot.active = false;
    ch.readIdx = (ch.readIdx + 1) % ch.ringCapacity;
    guard++;
  }
}

const consumedEvents = new WeakSet<Event>();

export function markEventConsumed(e: Event): void {
  consumedEvents.add(e);
}

export function wasEventConsumed(e: Event): boolean {
  return consumedEvents.has(e);
}
