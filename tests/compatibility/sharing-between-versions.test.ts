import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import { readRoomFile } from '../../relay/src/room-file.ts';
import { encodeMessage, readMessage } from '../../src/core/collaboration/messages';
import { DEFAULT_COLLABORATION_PORT } from '../../src/core/collaboration/ports';
import {
  createRelayAssembler,
  openRelayPresence,
  sealRelayMessage,
} from '../../src/core/collaboration/relay/relay-envelope';
import { viewAccessOf } from '../../src/core/collaboration/relay/relay-keys';
import { readRelayLink } from '../../src/core/collaboration/relay/relay-link';
import {
  MAX_RELAY_CHUNKS,
  MAX_RELAY_MEMBERS,
  MAX_RELAY_PRESENCE_BYTES,
  readClientFrame,
  readRelayFrame,
  readRelayRecord,
  RELAY_CHUNK_BYTES,
  RELAY_WIRE_VERSION,
  signedCloseBytes,
  signedCreateBytes,
  type RelayRefusal,
} from '../../src/core/collaboration/relay/relay-wire';
import {
  openSecureChannel,
  type ChannelMessage,
  type SecureChannel,
} from '../../src/core/collaboration/secure/channel';
import {
  answerHostLink,
  encodeIntroduction,
  LINK_VERSION,
  readIntroduction,
  startHostLink,
  type JoinSecret,
} from '../../src/core/collaboration/secure/link';
import { SHARING_ID_BYTES } from '../../src/core/collaboration/succession';
import {
  CHANNEL_CHUNK_BYTES,
  MAX_ENDPOINT_ADDRESS_LENGTH,
  MAX_ENDPOINT_ADDRESSES,
  MAX_INTRODUCTION_BYTES,
  MAX_PARTICIPANT_NAME_LENGTH,
  MAX_PARTICIPANTS,
  MAX_PROJECT_NAME_LENGTH,
  MAX_READ_ONLY_MESSAGE_BYTES,
  MAX_ROSTER_MESSAGE_BYTES,
  MAX_UNCOMPRESSED_BYTES,
} from '../../src/core/limits';
import { plainCompression, seededRandom } from '../../src/core/testing/test-crypto';
import { aesGcm } from '../../src/main/collaboration/aes-gcm';
import {
  ANNOUNCE_VERSION,
  MAX_TXT_VALUE_BYTES,
  readNearbyPlan,
  SERVICE_TYPE,
} from '../../src/main/collaboration/discovery';
import {
  CODE_REPLACED_CLOSE,
  HOST_LEFT_CLOSE,
  IDENTITY_TAKEN_CLOSE,
  TRY_LATER_CLOSE,
  TURNED_AWAY_CLOSE,
  WRONG_CODE_CLOSE,
  WRONG_KEY_CLOSE,
} from '../../src/main/collaboration/host-server';
import { zlibCompressor } from '../../src/main/zlib-compressor';
import { COMPRESSED_OF_0_5_0, EXCHANGES_OF_0_5_0 } from './exchanges-of-0.5.0';
import {
  ANNOUNCED_PLAN,
  GUEST_INTRODUCTION,
  HELLO_SINCE,
  HOST_INTRODUCTION,
  JOIN_CODE,
  largeMessage,
  MESSAGE_ID,
  MESSAGES,
  openLocally,
  PLAN_KEY,
  PLAN_MESSAGE,
  PRESENCE_MEMBER,
  PRESENCE_MESSAGE,
  RECORD_SEQUENCE,
  RELAY_ADDRESS,
  recordedRelay,
  recordExchanges,
  SEED_COMPRESSED_MESSAGES,
  SEED_GUEST,
  SEED_HOST,
  SEED_KEY_GUEST,
  SEED_LARGE_MESSAGE,
  SNAPSHOT_ID,
} from './record-exchanges';

const PROMISE =
  'Every 1.x version shares a plan with every other 1.x version: only a 2.0 may change this (docs/compatibility.md).';
const ROOM_FILE_VERSION_OFFSET = 4;
const GCM_TAG_BYTES = 16;
const LARGE_MESSAGE_TEST_TIMEOUT_MS = 60_000;
const ANNOUNCED_ADDRESS = '192.168.1.20';
const ANNOUNCED_FQDN = 'Tasklace host-1._tasklace._tcp.local';
const REFUSALS_OF_0_5_0: readonly RelayRefusal[] = [
  'UNSUPPORTED_VERSION',
  'MALFORMED',
  'NO_ROOM',
  'ROOM_EXISTS',
  'BAD_SIGNATURE',
  'TOO_LARGE',
  'ROOM_FULL',
  'RELAY_FULL',
  'TOO_MANY',
  'TOO_FAST',
  'STALE',
  'RELAY_FAILED',
];

type Opened = ChannelMessage | null | string;

/** Gives a value read by this version with every buffer of Node it holds as plain bytes, since the encryption and the compression of Node give buffers. */
function plainBytes(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return Uint8Array.from(value);
  }
  if (Array.isArray(value)) {
    return value.map(plainBytes);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, plainBytes(field)]));
}

/** Gives the SHA-256 fingerprint of bytes in hexadecimal. */
function digestOf(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

/** Gives the text of an exchange of version 0.5.0, failing the test when it was not recorded. */
function recordedText(name: string, exchanges = EXCHANGES_OF_0_5_0): string {
  const text = exchanges[name];
  if (text === undefined) {
    throw new Error(`No exchange of version 0.5.0 is named ${name}.`);
  }
  return text;
}

/** Gives the bytes of an exchange of version 0.5.0. */
function recorded(name: string, exchanges = EXCHANGES_OF_0_5_0): Uint8Array {
  return hexToBytes(recordedText(name, exchanges));
}

/** Gives the frames of a message version 0.5.0 sealed in a channel. */
function recordedFrames(name: string, exchanges = EXCHANGES_OF_0_5_0): Uint8Array[] {
  return recordedText(name, exchanges)
    .split(',')
    .map((hex) => hexToBytes(hex));
}

/** Opens frames one by one in a channel of this version, giving the message each one completes, null while one is incomplete, or why the channel broke. */
function openAll(channel: SecureChannel, frames: readonly Uint8Array[]): Opened[] {
  return frames.map((frame) => {
    const opened = channel.open(frame);
    return opened.ok ? opened.value : opened.error;
  });
}

/** Reads the introduction an opened message of a channel holds. */
function introductionIn(opened: Opened | undefined): unknown {
  return typeof opened === 'object' && opened !== null ? readIntroduction(opened.message) : opened;
}

/** Opens a connection on the local network between this version and the host and guest of version 0.5.0, each side of this version answering what the other side of version 0.5.0 sent, and gives the channels of this version. */
function openWithVersion050(
  prefix: string,
  secret: JoinSecret,
  guestSeed: number,
): { readonly host: SecureChannel; readonly guest: SecureChannel } {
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
  return {
    host: openSecureChannel(answered.value.keys, aesGcm, plainCompression),
    guest: openSecureChannel(guestKeys.value, aesGcm, plainCompression),
  };
}

/** Seals the large message of the recorded exchanges for a relay with this version, giving its records. */
function largeRelayRecords(large: Uint8Array): readonly Uint8Array[] {
  const { keys, crypto } = recordedRelay(plainCompression, SEED_LARGE_MESSAGE);
  const sealed = sealRelayMessage(
    keys,
    { kind: 'update', covers: 0, seen: 0, messageId: MESSAGE_ID, bytes: large },
    crypto,
  );
  if (!sealed.ok) {
    throw new Error(`The relay envelope refused to seal a large message: ${sealed.error}`);
  }
  return sealed.value;
}

/** Gives what a relay assembler gives for a whole change or snapshot holding a message. */
function openedRelayMessage(kind: 'update' | 'snapshot', bytes: Uint8Array): unknown {
  return kind === 'update'
    ? {
        ok: true,
        value: {
          kind,
          covers: 0,
          messageId: MESSAGE_ID,
          bytes,
          compressedBytes: bytes.length + GCM_TAG_BYTES,
        },
      }
    : {
        ok: true,
        value: {
          kind,
          covers: 1,
          messageId: SNAPSHOT_ID,
          bytes,
          compressedBytes: bytes.length + GCM_TAG_BYTES,
        },
      };
}

describe('sharing a plan with version 0.5.0', () => {
  it('writes every exchange exactly as version 0.5.0 did, given the same randomness', () => {
    expect(recordExchanges(), PROMISE).toEqual(EXCHANGES_OF_0_5_0);
  });

  it('reads every message of version 0.5.0 as it was written', () => {
    const read = Object.keys(MESSAGES).map((name) => readMessage(recorded(name)));

    expect(read, PROMISE).toEqual(Object.values(MESSAGES).map((value) => ({ ok: true, value })));
  });

  it.each([
    ['code', { kind: 'code', code: JOIN_CODE } as const, SEED_GUEST],
    ['key', { kind: 'key', key: PLAN_KEY } as const, SEED_KEY_GUEST],
  ])(
    'opens a connection on the local network with version 0.5.0 by %s, in both roles, and reads what it seals in the channel',
    (prefix, secret, guestSeed) => {
      const { host, guest } = openWithVersion050(prefix, secret, guestSeed);
      const guestSent = openAll(host, [
        ...recordedFrames(`${prefix}GuestIntroduction`),
        ...recordedFrames(`${prefix}GuestAskIdentity`),
      ]);
      const hostSent = openAll(guest, [
        ...recordedFrames(`${prefix}HostPlanKey`),
        ...recordedFrames(`${prefix}HostPlan`),
        ...recordedFrames(`${prefix}HostIdentity`),
      ]);

      expect(
        [guestSent, hostSent, introductionIn(guestSent[0]), introductionIn(hostSent[2])],
        PROMISE,
      ).toEqual([
        [
          { kind: 'plan', message: encodeIntroduction(GUEST_INTRODUCTION) },
          { kind: 'identity', message: new Uint8Array() },
        ],
        [
          { kind: 'planKey', message: PLAN_KEY },
          { kind: 'plan', message: encodeMessage(PLAN_MESSAGE) },
          { kind: 'identity', message: encodeIntroduction(HOST_INTRODUCTION) },
        ],
        GUEST_INTRODUCTION,
        HOST_INTRODUCTION,
      ]);
    },
  );

  it('reads every frame a member of version 0.5.0 sends a relay as it was written', () => {
    const { keys } = recordedRelay();
    const names = ['clientCreate', 'clientHello', 'clientAppend', 'clientPresence', 'clientClose'];

    expect(
      names.map((name) => readClientFrame(recorded(name))),
      PROMISE,
    ).toEqual([
      {
        type: 'create',
        roomId: keys.roomId,
        verifyKey: keys.verifyKey,
        signature: keys.sign(signedCreateBytes(keys.roomId, keys.verifyKey)),
      },
      { type: 'hello', roomId: keys.roomId, since: HELLO_SINCE },
      { type: 'append', record: recorded('relayUpdateRecord') },
      { type: 'presence', bytes: recorded('relayPresence') },
      { type: 'close', signature: keys.sign(signedCloseBytes(keys.roomId)) },
    ]);
  });

  it('reads every frame a relay of version 0.5.0 sends as it was written, each reason of a refusal included', () => {
    const { keys } = recordedRelay();
    const names = [
      'serverWelcome',
      'serverRecord',
      'serverCaughtUp',
      'serverPresence',
      'serverJoined',
      'serverLeft',
      'serverClosed',
      ...REFUSALS_OF_0_5_0.map((reason) => `serverRefused${reason}`),
    ];

    expect(
      names.map((name) => readRelayFrame(recorded(name))),
      PROMISE,
    ).toEqual([
      { type: 'welcome', member: PRESENCE_MEMBER, verifyKey: keys.verifyKey, members: [1, 2] },
      { type: 'record', seq: RECORD_SEQUENCE, record: recorded('relayUpdateRecord') },
      { type: 'caughtUp' },
      { type: 'presence', member: 2, bytes: recorded('relayPresence') },
      { type: 'joined', member: 4 },
      { type: 'left', member: 4 },
      { type: 'closed' },
      ...REFUSALS_OF_0_5_0.map((reason) => ({ type: 'refused', reason })),
    ]);
  });

  it('opens the changes, snapshots and presence a member of version 0.5.0 sealed for a relay', () => {
    const { keys, crypto } = recordedRelay();
    const assembler = createRelayAssembler(keys, crypto);
    const records = ['relayUpdateRecord', 'relaySnapshotRecord'].map((name) => {
      const record = readRelayRecord(recorded(name));
      return record === null
        ? null
        : [record.kind, record.covers, record.seen, record.index, record.count, record.messageId];
    });

    expect(
      [
        records,
        assembler.take(1, recorded('relayUpdateRecord')),
        assembler.take(2, recorded('relaySnapshotRecord')),
        openRelayPresence(keys, PRESENCE_MEMBER, recorded('relayPresence'), crypto),
      ].map(plainBytes),
      PROMISE,
    ).toEqual([
      [
        ['update', 0, 0, 0, 1, MESSAGE_ID],
        ['snapshot', 1, 1, 0, 1, SNAPSHOT_ID],
      ],
      openedRelayMessage('update', encodeMessage(PLAN_MESSAGE)),
      openedRelayMessage('snapshot', encodeMessage(PLAN_MESSAGE)),
      { bytes: encodeMessage(PRESENCE_MESSAGE), canEdit: true },
    ]);
  });

  it(
    'cuts a message too large for one frame or one record as version 0.5.0 did, and reads it whole',
    () => {
      const { host, guest } = openLocally(
        { kind: 'code', code: JOIN_CODE },
        SEED_GUEST,
        plainCompression,
      );
      const large = largeMessage();
      const sealed = host.seal(large, 'plan');
      const frames = sealed.ok ? sealed.value : [];
      const records = largeRelayRecords(large);
      const { keys, crypto } = recordedRelay(plainCompression, SEED_LARGE_MESSAGE);
      const assembler = createRelayAssembler(keys, crypto);
      const opened = openAll(guest, frames).map((message) =>
        typeof message === 'object' && message !== null
          ? { kind: message.kind, digest: digestOf(message.message) }
          : message,
      );
      const assembled = records.map((record, index) => {
        const taken = assembler.take(index + 1, record);
        return taken.ok && taken.value !== null
          ? { ...taken.value, bytes: digestOf(taken.value.bytes) }
          : taken;
      });

      expect(
        [frames.map(digestOf).join(','), records.map(digestOf).join(','), opened, assembled].map(
          plainBytes,
        ),
        PROMISE,
      ).toEqual([
        recordedText('largeChannelFrames'),
        recordedText('largeRelayRecords'),
        [null, { kind: 'plan', digest: digestOf(large) }],
        [
          { ok: true, value: null },
          {
            kind: 'update',
            covers: 0,
            messageId: MESSAGE_ID,
            bytes: digestOf(large),
            compressedBytes: large.length + GCM_TAG_BYTES,
          },
        ],
      ]);
    },
    LARGE_MESSAGE_TEST_TIMEOUT_MS,
  );

  it('reads messages version 0.5.0 compressed as Tasklace really compresses them', () => {
    const plan = encodeMessage(MESSAGES['messageParticipants'] ?? PLAN_MESSAGE);
    const { guest } = openLocally({ kind: 'code', code: JOIN_CODE }, SEED_GUEST, zlibCompressor);
    const { keys, crypto } = recordedRelay(zlibCompressor, SEED_COMPRESSED_MESSAGES);
    const record = createRelayAssembler(keys, crypto).take(
      1,
      recorded('compressedRelayRecord', COMPRESSED_OF_0_5_0),
    );

    expect(
      [
        zlibCompressor.decompress(
          recorded('compressedStream', COMPRESSED_OF_0_5_0),
          MAX_UNCOMPRESSED_BYTES,
        ),
        openAll(guest, recordedFrames('compressedChannelFrames', COMPRESSED_OF_0_5_0)),
        record.ok ? record.value?.bytes : record.error,
      ].map(plainBytes),
      PROMISE,
    ).toEqual([{ ok: true, value: plan }, [{ kind: 'plan', message: plan }], plan]);
  });

  it('reads the links and the room files of version 0.5.0 as they were written', () => {
    const { access, keys } = recordedRelay();

    expect(
      [
        readRelayLink(recordedText('editLink')),
        readRelayLink(recordedText('viewLink')),
        readRoomFile(recorded('roomFile')),
      ],
      PROMISE,
    ).toEqual([
      { ok: true, value: { address: RELAY_ADDRESS, access } },
      { ok: true, value: { address: RELAY_ADDRESS, access: viewAccessOf(access) } },
      {
        verifyKey: keys.verifyKey,
        entries: [
          { seq: 1, record: recorded('relayUpdateRecord') },
          { seq: 2, record: recorded('relaySnapshotRecord') },
        ],
        validBytes: recorded('roomFile').length,
      },
    ]);
  });

  it('finds a plan announced nearby by version 0.5.0', () => {
    const announced = JSON.parse(recordedText('announcement')) as {
      readonly name: string;
      readonly port: number;
      readonly txt: unknown;
    };

    expect(
      readNearbyPlan({ ...announced, addresses: [ANNOUNCED_ADDRESS], fqdn: ANNOUNCED_FQDN }),
      PROMISE,
    ).toEqual({
      key: ANNOUNCED_FQDN,
      instance: announced.name,
      planName: ANNOUNCED_PLAN.planName,
      hostName: ANNOUNCED_PLAN.hostName,
      sharingId: recordedText('sharingId'),
      rank: ANNOUNCED_PLAN.rank,
      addresses: [ANNOUNCED_ADDRESS],
      port: ANNOUNCED_PLAN.port,
    });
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
        announcements: ANNOUNCE_VERSION,
        service: SERVICE_TYPE,
      },
      PROMISE,
    ).toEqual({
      localNetwork: 2,
      relayFrames: 2,
      messages: 1,
      links: '1',
      roomFiles: 2,
      announcements: '1',
      service: 'tasklace',
    });
  });

  it('keeps the codes a host closes a connection with, which a guest reads to know whether to come back', () => {
    expect(
      {
        WRONG_CODE_CLOSE,
        CODE_REPLACED_CLOSE,
        WRONG_KEY_CLOSE,
        IDENTITY_TAKEN_CLOSE,
        TURNED_AWAY_CLOSE,
        HOST_LEFT_CLOSE,
        TRY_LATER_CLOSE,
      },
      PROMISE,
    ).toEqual({
      WRONG_CODE_CLOSE: 4_001,
      CODE_REPLACED_CLOSE: 4_002,
      WRONG_KEY_CLOSE: 4_003,
      IDENTITY_TAKEN_CLOSE: 4_004,
      TURNED_AWAY_CLOSE: 4_005,
      HOST_LEFT_CLOSE: 4_006,
      TRY_LATER_CLOSE: 4_007,
    });
  });

  it('keeps the limits of what one computer accepts from another, so that no 1.x version refuses what another one sends', () => {
    expect(
      {
        CHANNEL_CHUNK_BYTES,
        RELAY_CHUNK_BYTES,
        MAX_RELAY_CHUNKS,
        MAX_RELAY_PRESENCE_BYTES,
        MAX_RELAY_MEMBERS,
        MAX_ROSTER_MESSAGE_BYTES,
        MAX_ENDPOINT_ADDRESSES,
        MAX_ENDPOINT_ADDRESS_LENGTH,
        MAX_INTRODUCTION_BYTES,
        MAX_PARTICIPANTS,
        MAX_PARTICIPANT_NAME_LENGTH,
        MAX_PROJECT_NAME_LENGTH,
        MAX_READ_ONLY_MESSAGE_BYTES,
        MAX_TXT_VALUE_BYTES,
        SHARING_ID_BYTES,
        DEFAULT_COLLABORATION_PORT,
      },
      PROMISE,
    ).toEqual({
      CHANNEL_CHUNK_BYTES: 1_048_576,
      RELAY_CHUNK_BYTES: 1_048_576,
      MAX_RELAY_CHUNKS: 256,
      MAX_RELAY_PRESENCE_BYTES: 4_096,
      MAX_RELAY_MEMBERS: 64,
      MAX_ROSTER_MESSAGE_BYTES: 32_768,
      MAX_ENDPOINT_ADDRESSES: 4,
      MAX_ENDPOINT_ADDRESS_LENGTH: 64,
      MAX_INTRODUCTION_BYTES: 4_096,
      MAX_PARTICIPANTS: 32,
      MAX_PARTICIPANT_NAME_LENGTH: 64,
      MAX_PROJECT_NAME_LENGTH: 100,
      MAX_READ_ONLY_MESSAGE_BYTES: 1_048_576,
      MAX_TXT_VALUE_BYTES: 200,
      SHARING_ID_BYTES: 16,
      DEFAULT_COLLABORATION_PORT: 47_313,
    });
  });
});
