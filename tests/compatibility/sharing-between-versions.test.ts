import { hexToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import { readRoomFile } from '../../relay/src/room-file.ts';
import { readMessage } from '../../src/core/collaboration/messages';
import {
  createRelayAssembler,
  openRelayPresence,
} from '../../src/core/collaboration/relay/relay-envelope';
import { readRelayLink } from '../../src/core/collaboration/relay/relay-link';
import {
  readClientFrame,
  readRelayFrame,
  readRelayRecord,
  RELAY_WIRE_VERSION,
} from '../../src/core/collaboration/relay/relay-wire';
import { openSecureChannel } from '../../src/core/collaboration/secure/channel';
import {
  answerHostLink,
  LINK_VERSION,
  readIntroduction,
  startHostLink,
  type JoinSecret,
} from '../../src/core/collaboration/secure/link';
import { plainCompression, seededRandom } from '../../src/core/testing/test-crypto';
import { aesGcm } from '../../src/main/collaboration/aes-gcm';
import { EXCHANGES_OF_0_5_0 } from './exchanges-of-0.5.0';
import {
  JOIN_CODE,
  PLAN_KEY,
  recordedRelay,
  recordExchanges,
  SEED_GUEST,
  SEED_HOST,
  SEED_KEY_GUEST,
} from './record-exchanges';

const PROMISE =
  'Every 1.x version shares a plan with every other 1.x version: only a 2.0 may change this (docs/compatibility.md).';
const MESSAGE_KINDS = {
  messageStateVector: 'stateVector',
  messageUpdate: 'update',
  messagePresence: 'presence',
  messageParticipants: 'participants',
  messageRefused: 'refused',
};
const CLIENT_FRAMES = {
  clientCreate: 'create',
  clientHello: 'hello',
  clientAppend: 'append',
  clientPresence: 'presence',
  clientClose: 'close',
};
const RELAY_FRAMES = {
  serverWelcome: 'welcome',
  serverRecord: 'record',
  serverCaughtUp: 'caughtUp',
  serverPresence: 'presence',
  serverJoined: 'joined',
  serverLeft: 'left',
  serverRefused: 'refused',
  serverClosed: 'closed',
};
const ROOM_FILE_VERSION_OFFSET = 4;

/** Gives the bytes of a recorded exchange, failing the test when it was not recorded. */
function recorded(name: string): Uint8Array {
  const hex = EXCHANGES_OF_0_5_0[name];
  if (hex === undefined) {
    throw new Error(`No exchange of version 0.5.0 is named ${name}.`);
  }
  return hexToBytes(hex);
}

/** Gives the frames of a recorded message sealed in a channel. */
function recordedFrames(name: string): Uint8Array[] {
  return (EXCHANGES_OF_0_5_0[name] ?? '').split(',').map((hex) => hexToBytes(hex));
}

/** Opens a connection of this version with a host and a guest of version 0.5.0, as recorded, and reads the messages they sealed in their channel. */
function openWithVersion050(prefix: string, secret: JoinSecret, guestSeed: number) {
  const host = startHostLink({ code: JOIN_CODE, planKey: PLAN_KEY }, seededRandom(SEED_HOST));
  const answered = host.answer(recorded(`${prefix}Reply`));
  const guest = answerHostLink(recorded(`${prefix}Hello`), secret, seededRandom(guestSeed));
  if (!answered.ok || !guest.ok) {
    throw new Error('A side of this version refused the opening of version 0.5.0.');
  }
  const guestKeys = guest.value.finish(recorded(`${prefix}Confirm`));
  if (!guestKeys.ok) {
    throw new Error('The guest of this version refused the confirmation of version 0.5.0.');
  }
  const hostChannel = openSecureChannel(answered.value.keys, aesGcm, plainCompression);
  const guestChannel = openSecureChannel(guestKeys.value, aesGcm, plainCompression);
  const [introduction] = recordedFrames(`${prefix}GuestIntroduction`).map((frame) =>
    hostChannel.open(frame),
  );
  const received = [
    ...recordedFrames(`${prefix}HostPlanKey`),
    ...recordedFrames(`${prefix}HostPlan`),
  ].map((frame) => guestChannel.open(frame));
  return { introduction, received };
}

describe('sharing a plan with version 0.5.0', () => {
  it('writes every exchange exactly as version 0.5.0 did, given the same randomness', () => {
    expect(recordExchanges(), PROMISE).toEqual(EXCHANGES_OF_0_5_0);
  });

  it('reads every message of version 0.5.0', () => {
    const kinds = Object.entries(MESSAGE_KINDS).map(([name]) => {
      const read = readMessage(recorded(name));
      return read.ok ? read.value.kind : read.error;
    });

    expect(kinds, PROMISE).toEqual(Object.values(MESSAGE_KINDS));
  });

  it.each([
    ['code', { kind: 'code', code: JOIN_CODE } as const, SEED_GUEST],
    ['key', { kind: 'key', key: PLAN_KEY } as const, SEED_KEY_GUEST],
  ])(
    'opens a connection on the local network with version 0.5.0 by %s, in both roles',
    (prefix, secret, guestSeed) => {
      const { introduction, received } = openWithVersion050(prefix, secret, guestSeed);
      const opened = introduction?.ok === true ? introduction.value : null;
      const update = received[1]?.ok === true ? received[1].value : null;

      expect(
        [
          opened === null ? null : readIntroduction(opened.message)?.name,
          received[0]?.ok === true ? received[0].value?.kind : null,
          update === null ? null : readMessage(update.message).ok,
        ],
        PROMISE,
      ).toEqual(['Guest', 'planKey', true]);
    },
  );

  it('reads every frame a member or a relay of version 0.5.0 sends', () => {
    const client = Object.keys(CLIENT_FRAMES).map((name) => {
      const frame = readClientFrame(recorded(name));
      return typeof frame === 'object' && frame !== null ? frame.type : frame;
    });
    const relay = Object.keys(RELAY_FRAMES).map((name) => {
      const frame = readRelayFrame(recorded(name));
      return typeof frame === 'object' && frame !== null ? frame.type : frame;
    });

    expect([client, relay], PROMISE).toEqual([
      Object.values(CLIENT_FRAMES),
      Object.values(RELAY_FRAMES),
    ]);
  });

  it('opens the changes, snapshots and presence a member of version 0.5.0 sealed for a relay', () => {
    const { keys, crypto } = recordedRelay();
    const assembler = createRelayAssembler(keys, crypto);
    const update = assembler.take(1, recorded('relayUpdateRecord'));
    const snapshot = assembler.take(2, recorded('relaySnapshotRecord'));
    const presence = openRelayPresence(keys, 3, recorded('relayPresence'), crypto);

    expect(
      [
        update.ok ? update.value?.kind : update.error,
        snapshot.ok ? snapshot.value?.kind : snapshot.error,
        readRelayRecord(recorded('relaySnapshotRecord'))?.covers,
        presence?.canEdit,
      ],
      PROMISE,
    ).toEqual(['update', 'snapshot', 1, true]);
  });

  it('reads the links and the room files of version 0.5.0', () => {
    const edit = readRelayLink(EXCHANGES_OF_0_5_0['editLink'] ?? '');
    const view = readRelayLink(EXCHANGES_OF_0_5_0['viewLink'] ?? '');
    const room = readRoomFile(recorded('roomFile'));

    expect(
      [
        edit.ok ? edit.value.access.kind : edit.error,
        view.ok ? view.value.access.kind : view.error,
        room?.entries.map((entry) => entry.seq),
      ],
      PROMISE,
    ).toEqual(['edit', 'view', [1, 2]]);
  });

  it('keeps the version of every format two computers exchange', () => {
    const current = recordExchanges();

    expect(
      {
        localNetwork: LINK_VERSION,
        relayFrames: RELAY_WIRE_VERSION,
        messages: hexToBytes(current['messageRefused'] ?? '')[0],
        links: /#e(\d+)\./.exec(current['editLink'] ?? '')?.[1],
        roomFiles: hexToBytes(current['roomFile'] ?? '')[ROOM_FILE_VERSION_OFFSET],
      },
      PROMISE,
    ).toEqual({ localNetwork: 2, relayFrames: 2, messages: 1, links: '1', roomFiles: 2 });
  });
});
