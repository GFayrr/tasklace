import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { encodeRoomEntry, encodeRoomHeader } from '../../relay/src/room-file.ts';
import { encodeMessage, type CollaborationMessage } from '../../src/core/collaboration/messages';
import { requireParticipantId, type Participant } from '../../src/core/collaboration/participants';
import {
  sealRelayMessage,
  sealRelayPresence,
  type RelayCrypto,
} from '../../src/core/collaboration/relay/relay-envelope';
import {
  drawRelayAccess,
  relayKeysOf,
  viewAccessOf,
  type EditRelayAccess,
  type EditRelayKeys,
} from '../../src/core/collaboration/relay/relay-keys';
import { encodeRelayLink } from '../../src/core/collaboration/relay/relay-link';
import {
  encodeClientFrame,
  encodeRelayFrame,
  RELAY_CHUNK_BYTES,
  RELAY_REFUSALS,
  signedCloseBytes,
  signedCreateBytes,
} from '../../src/core/collaboration/relay/relay-wire';
import {
  openSecureChannel,
  type ChannelKind,
  type SecureChannel,
} from '../../src/core/collaboration/secure/channel';
import {
  answerHostLink,
  encodeIntroduction,
  startHostLink,
  tokenDigestOf,
  type HostSecrets,
  type Introduction,
  type JoinSecret,
} from '../../src/core/collaboration/secure/link';
import { sharingIdOf } from '../../src/core/collaboration/succession';
import type { Compressor } from '../../src/core/file/tasklace-file';
import { CHANNEL_CHUNK_BYTES } from '../../src/core/limits';
import { testId } from '../../src/core/testing/project-builder';
import { testJoinCode, testPlanKey, testToken } from '../../src/core/testing/secrets';
import { plainCompression, seededRandom } from '../../src/core/testing/test-crypto';
import { aesGcm } from '../../src/main/collaboration/aes-gcm';
import { announcePlan, type Mdns } from '../../src/main/collaboration/discovery';
import { zlibCompressor } from '../../src/main/zlib-compressor';

export type Exchanges = Readonly<Record<string, string>>;

export const JOIN_CODE = testJoinCode('K7PQ2M');
export const PLAN_KEY = testPlanKey(new Uint8Array(32).fill(0x5a));
export const SEED_HOST = 11;
export const SEED_GUEST = 12;
export const SEED_KEY_GUEST = 13;
export const SEED_LARGE_MESSAGE = 23;
export const SEED_COMPRESSED_MESSAGES = 24;
export const PRESENCE_MEMBER = 3;
export const HELLO_SINCE = 41;
export const RECORD_SEQUENCE = 42;
export const RELAY_ADDRESS = { host: 'relay.example.org', port: 8443, path: '/plans' };
const HOST_ID = requireParticipantId('host-1');
const GUEST_ID = requireParticipantId('guest-2');
const TASK_ID = testId('write');
const UPDATE_BYTES = Uint8Array.of(1, 1, 7, 0, 40, 1, 0, 3, 3, 0);
export const MESSAGE_ID = new Uint8Array(16).fill(0x11);
export const SNAPSHOT_ID = new Uint8Array(16).fill(0x22);
const SEED_RELAY_ACCESS = 21;
const SEED_RELAY_MESSAGES = 22;
const HOST_PORT = 47_313;
const GUEST_PORT = 47_314;
const ANNOUNCED_RANK = 2;

export const GUEST_INTRODUCTION: Introduction = {
  participantId: GUEST_ID,
  name: 'Guest',
  token: testToken('ab'.repeat(32)),
  endpoint: { addresses: ['192.168.1.21'], port: GUEST_PORT },
};

export const HOST_INTRODUCTION: Introduction = {
  participantId: HOST_ID,
  name: 'Host',
  token: testToken('ef'.repeat(32)),
  endpoint: { addresses: ['192.168.1.20', 'fd00::20'], port: HOST_PORT },
};

const PARTICIPANTS: readonly Participant[] = [
  {
    id: HOST_ID,
    name: 'Host',
    color: 0,
    canEdit: true,
    isHost: true,
    rank: 0,
    selectedTaskId: null,
    endpoint: HOST_INTRODUCTION.endpoint,
    tokenDigest: tokenDigestOf(HOST_INTRODUCTION.token),
  },
  {
    id: GUEST_ID,
    name: 'Guest',
    color: 1,
    canEdit: false,
    isHost: false,
    rank: 1,
    selectedTaskId: TASK_ID,
    endpoint: null,
    tokenDigest: null,
  },
];

export const PLAN_MESSAGE: CollaborationMessage = { kind: 'update', update: UPDATE_BYTES };

export const PRESENCE_MESSAGE: CollaborationMessage = {
  kind: 'presence',
  name: 'Léa',
  selectedTaskId: null,
};

export const MESSAGES: Readonly<Record<string, CollaborationMessage>> = {
  messageStateVector: { kind: 'stateVector', vector: Uint8Array.of(1, 7, 3) },
  messageUpdate: PLAN_MESSAGE,
  messagePresence: { kind: 'presence', name: 'Léa — 設計', selectedTaskId: TASK_ID },
  messageParticipants: { kind: 'participants', you: GUEST_ID, participants: PARTICIPANTS },
  messageRefused: { kind: 'refused' },
};

export const ANNOUNCED_PLAN = {
  instance: 'host-1',
  port: HOST_PORT,
  planName: 'Thesis — 設計',
  hostName: 'Léa',
  sharingId: sharingIdOf(PLAN_KEY),
  rank: ANNOUNCED_RANK,
};

/** Writes every kind of message that people sharing a plan send each other, inside a channel or through a relay. */
function messages(): Exchanges {
  return Object.fromEntries(
    Object.entries(MESSAGES).map(([name, message]) => [name, bytesToHex(encodeMessage(message))]),
  );
}

/** Seals a message in a channel and writes its frames, joined by commas. */
function sealedFrames(channel: SecureChannel, message: Uint8Array, kind: ChannelKind): string {
  const sealed = channel.seal(message, kind);
  if (!sealed.ok) {
    throw new Error(`A channel refused to seal a message: ${sealed.error}`);
  }
  return sealed.value.map((frame) => bytesToHex(frame)).join(',');
}

/** Opens a connection on the local network with one secret, giving what both sides sent during the opening and the channel each side opened. */
export function openLocally(
  secret: JoinSecret,
  guestSeed: number,
  compression: Compressor,
): {
  readonly opening: readonly [Uint8Array, Uint8Array, Uint8Array];
  readonly host: SecureChannel;
  readonly guest: SecureChannel;
} {
  const secrets: HostSecrets = { code: JOIN_CODE, planKey: PLAN_KEY };
  const host = startHostLink(secrets, seededRandom(SEED_HOST));
  const guest = answerHostLink(host.hello, secret, seededRandom(guestSeed));
  if (!guest.ok) {
    throw new Error(`The guest refused the hello: ${guest.error}`);
  }
  const answer = host.answer(guest.value.reply);
  if (!answer.ok) {
    throw new Error(`The host refused the reply: ${answer.error}`);
  }
  const guestKeys = guest.value.finish(answer.value.confirm);
  if (!guestKeys.ok) {
    throw new Error(`The guest refused the confirmation: ${guestKeys.error}`);
  }
  return {
    opening: [host.hello, guest.value.reply, answer.value.confirm],
    host: openSecureChannel(answer.value.keys, aesGcm, compression),
    guest: openSecureChannel(guestKeys.value, aesGcm, compression),
  };
}

/** Plays the opening of a connection on the local network with one secret, then the messages each side seals in the channel it opens, in the order they go. */
function localOpening(prefix: string, secret: JoinSecret, guestSeed: number): Exchanges {
  const { opening, host, guest } = openLocally(secret, guestSeed, plainCompression);
  const [hello, reply, confirm] = opening;
  return {
    [`${prefix}Hello`]: bytesToHex(hello),
    [`${prefix}Reply`]: bytesToHex(reply),
    [`${prefix}Confirm`]: bytesToHex(confirm),
    [`${prefix}GuestIntroduction`]: sealedFrames(
      guest,
      encodeIntroduction(GUEST_INTRODUCTION),
      'plan',
    ),
    [`${prefix}HostPlanKey`]: sealedFrames(host, PLAN_KEY, 'planKey'),
    [`${prefix}HostPlan`]: sealedFrames(host, encodeMessage(PLAN_MESSAGE), 'plan'),
    [`${prefix}GuestAskIdentity`]: sealedFrames(guest, new Uint8Array(), 'identity'),
    [`${prefix}HostIdentity`]: sealedFrames(
      host,
      encodeIntroduction(HOST_INTRODUCTION),
      'identity',
    ),
  };
}

/** Seals a change, or a snapshot covering the first record, for a relay, giving its records. */
function sealedRecords(
  keys: EditRelayKeys,
  crypto: RelayCrypto,
  kind: 'update' | 'snapshot',
  bytes: Uint8Array,
): readonly Uint8Array[] {
  const sealed =
    kind === 'update'
      ? sealRelayMessage(keys, { kind, covers: 0, seen: 0, messageId: MESSAGE_ID, bytes }, crypto)
      : sealRelayMessage(keys, { kind, covers: 1, seen: 1, messageId: SNAPSHOT_ID, bytes }, crypto);
  if (!sealed.ok) {
    throw new Error(`The relay envelope refused to seal a message: ${sealed.error}`);
  }
  return sealed.value;
}

/** Gives the first record of a sealed message. */
function firstOf(records: readonly Uint8Array[]): Uint8Array {
  const [first] = records;
  if (first === undefined) {
    throw new Error('A sealed message gave no record.');
  }
  return first;
}

/** Writes one refusal of a relay per reason it can give. */
function refusals(): Exchanges {
  return Object.fromEntries(
    RELAY_REFUSALS.map((reason) => [
      `serverRefused${reason}`,
      bytesToHex(encodeRelayFrame({ type: 'refused', reason })),
    ]),
  );
}

/** Writes the frames a member sends a relay and the frames a relay sends back, around one sealed change and one snapshot, and the file of a room holding both. */
function relayFrames(keys: EditRelayKeys, crypto: RelayCrypto): Exchanges {
  const plan = encodeMessage(PLAN_MESSAGE);
  const update = firstOf(sealedRecords(keys, crypto, 'update', plan));
  const snapshot = firstOf(sealedRecords(keys, crypto, 'snapshot', plan));
  const presence = sealRelayPresence(
    keys,
    PRESENCE_MEMBER,
    encodeMessage(PRESENCE_MESSAGE),
    crypto,
  );
  if (!presence.ok) {
    throw new Error('The relay envelope refused to seal a presence.');
  }
  return {
    relayUpdateRecord: bytesToHex(update),
    relaySnapshotRecord: bytesToHex(snapshot),
    relayPresence: bytesToHex(presence.value),
    clientCreate: bytesToHex(
      encodeClientFrame({
        type: 'create',
        roomId: keys.roomId,
        verifyKey: keys.verifyKey,
        signature: keys.sign(signedCreateBytes(keys.roomId, keys.verifyKey)),
      }),
    ),
    clientHello: bytesToHex(
      encodeClientFrame({ type: 'hello', roomId: keys.roomId, since: HELLO_SINCE }),
    ),
    clientAppend: bytesToHex(encodeClientFrame({ type: 'append', record: update })),
    clientPresence: bytesToHex(encodeClientFrame({ type: 'presence', bytes: presence.value })),
    clientClose: bytesToHex(
      encodeClientFrame({ type: 'close', signature: keys.sign(signedCloseBytes(keys.roomId)) }),
    ),
    serverWelcome: bytesToHex(
      encodeRelayFrame({
        type: 'welcome',
        member: PRESENCE_MEMBER,
        verifyKey: keys.verifyKey,
        members: [1, 2],
      }),
    ),
    serverRecord: bytesToHex(
      encodeRelayFrame({ type: 'record', seq: RECORD_SEQUENCE, record: update }),
    ),
    serverCaughtUp: bytesToHex(encodeRelayFrame({ type: 'caughtUp' })),
    serverPresence: bytesToHex(
      encodeRelayFrame({ type: 'presence', member: 2, bytes: presence.value }),
    ),
    serverJoined: bytesToHex(encodeRelayFrame({ type: 'joined', member: 4 })),
    serverLeft: bytesToHex(encodeRelayFrame({ type: 'left', member: 4 })),
    serverClosed: bytesToHex(encodeRelayFrame({ type: 'closed' })),
    ...refusals(),
    roomFile: bytesToHex(
      Uint8Array.from([
        ...encodeRoomHeader(keys.verifyKey),
        ...encodeRoomEntry({ seq: 1, record: update }),
        ...encodeRoomEntry({ seq: 2, record: snapshot }),
      ]),
    ),
  };
}

/** Gives a message of fixed random bytes one byte longer than a frame of a channel and a chunk of a relay, so that it needs two of each. */
export function largeMessage(): Uint8Array {
  return seededRandom(SEED_LARGE_MESSAGE)(Math.max(CHANNEL_CHUNK_BYTES, RELAY_CHUNK_BYTES) + 1);
}

/** Writes the fingerprints of the frames and records of a message too large for one, sealed in a channel and for a relay, so that the cut is kept without keeping a mebibyte. */
function largeMessages(): Exchanges {
  const { host } = openLocally({ kind: 'code', code: JOIN_CODE }, SEED_GUEST, plainCompression);
  const frames = host.seal(largeMessage(), 'plan');
  if (!frames.ok) {
    throw new Error('A channel refused to seal a large message.');
  }
  const { keys, crypto } = recordedRelay(plainCompression, SEED_LARGE_MESSAGE);
  const records = sealedRecords(keys, crypto, 'update', largeMessage());
  return {
    largeChannelFrames: frames.value.map((frame) => bytesToHex(sha256(frame))).join(','),
    largeRelayRecords: records.map((record) => bytesToHex(sha256(record))).join(','),
  };
}

/** Writes what a host announces on the local network for a shared plan, kept by a stand-in for mDNS, and the identifier of the sharing it announces. */
function announcement(): Exchanges {
  let published = '';
  const mdns: Mdns = {
    publish: (options) => {
      published = JSON.stringify(options);
      return { stop: (done) => done?.() };
    },
    find: () => ({ on: () => undefined, stop: () => undefined }),
  };
  void announcePlan(mdns, ANNOUNCED_PLAN);
  return { announcement: published, sharingId: ANNOUNCED_PLAN.sharingId };
}

/** Gives the access and keys of the plan shared through a relay in the recorded exchanges, and the encryption, compression and fixed randomness its members use. */
export function recordedRelay(
  compression: Compressor = plainCompression,
  seed = SEED_RELAY_MESSAGES,
): {
  readonly access: EditRelayAccess;
  readonly keys: EditRelayKeys;
  readonly crypto: RelayCrypto;
} {
  const access = drawRelayAccess(seededRandom(SEED_RELAY_ACCESS));
  return {
    access,
    keys: relayKeysOf(access),
    crypto: { aead: aesGcm, compression, randomBytes: seededRandom(seed) },
  };
}

/** Records, with fixed randomness, every exchange between computers sharing a plan, as hexadecimal text, so that the exchanges of one version can be kept and compared with another. */
export function recordExchanges(): Exchanges {
  const { access, keys, crypto } = recordedRelay();
  return {
    ...messages(),
    ...localOpening('code', { kind: 'code', code: JOIN_CODE }, SEED_GUEST),
    ...localOpening('key', { kind: 'key', key: PLAN_KEY }, SEED_KEY_GUEST),
    editLink: encodeRelayLink({ address: RELAY_ADDRESS, access }),
    viewLink: encodeRelayLink({ address: RELAY_ADDRESS, access: viewAccessOf(access) }),
    ...relayFrames(keys, crypto),
    ...largeMessages(),
    ...announcement(),
  };
}

/** Records messages compressed as Tasklace really compresses them, in a channel and for a relay, which are only read back since another release of zlib may write other bytes for the same message. */
export function recordCompressed(): Exchanges {
  const { host } = openLocally({ kind: 'code', code: JOIN_CODE }, SEED_GUEST, zlibCompressor);
  const { keys, crypto } = recordedRelay(zlibCompressor, SEED_COMPRESSED_MESSAGES);
  const plan = encodeMessage(MESSAGES['messageParticipants'] ?? PLAN_MESSAGE);
  return {
    compressedStream: bytesToHex(zlibCompressor.compress(plan)),
    compressedChannelFrames: sealedFrames(host, plan, 'plan'),
    compressedRelayRecord: bytesToHex(firstOf(sealedRecords(keys, crypto, 'update', plan))),
  };
}
