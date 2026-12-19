import { bytesToHex } from '@noble/hashes/utils.js';
import { encodeMessage } from '../../src/core/collaboration/messages';
import { requireParticipantId } from '../../src/core/collaboration/participants';
import {
  createRelayAssembler,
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
  signedCloseBytes,
  signedCreateBytes,
} from '../../src/core/collaboration/relay/relay-wire';
import { openSecureChannel } from '../../src/core/collaboration/secure/channel';
import {
  answerHostLink,
  encodeIntroduction,
  startHostLink,
  type HostSecrets,
  type JoinSecret,
} from '../../src/core/collaboration/secure/link';
import { requireTokenDigest } from '../../src/core/collaboration/secure/token-digest';
import { testId } from '../../src/core/testing/project-builder';
import { testJoinCode, testPlanKey, testToken } from '../../src/core/testing/secrets';
import { plainCompression, seededRandom } from '../../src/core/testing/test-crypto';
import { encodeRoomEntry, encodeRoomHeader } from '../../relay/src/room-file.ts';
import { aesGcm } from '../../src/main/collaboration/aes-gcm';

export type Exchanges = Readonly<Record<string, string>>;

export const JOIN_CODE = testJoinCode('K7PQ2M');
export const PLAN_KEY = testPlanKey(new Uint8Array(32).fill(0x5a));
const TOKEN = testToken('ab'.repeat(32));
const HOST_ID = requireParticipantId('host-1');
const GUEST_ID = requireParticipantId('guest-2');
const TASK_ID = testId('write');
const MESSAGE_ID = new Uint8Array(16).fill(0x11);
const SNAPSHOT_ID = new Uint8Array(16).fill(0x22);
const UPDATE_BYTES = Uint8Array.of(1, 1, 7, 0, 40, 1, 0, 3, 3, 0);
const RELAY_ADDRESS = { host: 'relay.example.org', port: 8443, path: '/plans' };
export const SEED_HOST = 11;
export const SEED_GUEST = 12;
export const SEED_KEY_GUEST = 13;
const SEED_RELAY_ACCESS = 21;
const SEED_RELAY_MESSAGES = 22;

/** Writes every kind of message that people sharing a plan send each other, inside a channel or through a relay. */
function messages(): Exchanges {
  return {
    messageStateVector: bytesToHex(
      encodeMessage({ kind: 'stateVector', vector: Uint8Array.of(1, 7, 3) }),
    ),
    messageUpdate: bytesToHex(encodeMessage({ kind: 'update', update: UPDATE_BYTES })),
    messagePresence: bytesToHex(
      encodeMessage({ kind: 'presence', name: 'Léa — 設計', selectedTaskId: TASK_ID }),
    ),
    messageParticipants: bytesToHex(
      encodeMessage({
        kind: 'participants',
        you: GUEST_ID,
        participants: [
          {
            id: HOST_ID,
            name: 'Host',
            color: 0,
            canEdit: true,
            isHost: true,
            rank: 0,
            selectedTaskId: null,
            endpoint: { addresses: ['192.168.1.20', 'fd00::20'], port: 47313 },
            tokenDigest: requireTokenDigest('cd'.repeat(32)),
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
        ],
      }),
    ),
    messageRefused: bytesToHex(encodeMessage({ kind: 'refused' })),
  };
}

/** Plays the opening of a connection on the local network with one secret, then a message each way in the channel it opens. */
function localOpening(prefix: string, secret: JoinSecret, guestSeed: number): Exchanges {
  const secrets: HostSecrets = { code: JOIN_CODE, planKey: PLAN_KEY };
  const host = startHostLink(secrets, seededRandom(SEED_HOST));
  const guest = answerHostLink(host.hello, secret, seededRandom(guestSeed));
  if (!guest.ok) {
    throw new Error(`The guest refused the hello: ${guest.error}`);
  }
  const hostAnswer = host.answer(guest.value.reply);
  if (!hostAnswer.ok) {
    throw new Error(`The host refused the reply: ${hostAnswer.error}`);
  }
  const guestKeys = guest.value.finish(hostAnswer.value.confirm);
  if (!guestKeys.ok) {
    throw new Error(`The guest refused the confirmation: ${guestKeys.error}`);
  }
  const hostChannel = openSecureChannel(hostAnswer.value.keys, aesGcm, plainCompression);
  const guestChannel = openSecureChannel(guestKeys.value, aesGcm, plainCompression);
  const introduction = guestChannel.seal(
    encodeIntroduction({
      participantId: GUEST_ID,
      name: 'Guest',
      token: TOKEN,
      endpoint: { addresses: ['192.168.1.21'], port: 47314 },
    }),
    'plan',
  );
  const planKey = hostChannel.seal(PLAN_KEY, 'planKey');
  const plan = hostChannel.seal(encodeMessage({ kind: 'update', update: UPDATE_BYTES }), 'plan');
  if (!introduction.ok || !planKey.ok || !plan.ok) {
    throw new Error('A channel refused to seal a message.');
  }
  return {
    [`${prefix}Hello`]: bytesToHex(host.hello),
    [`${prefix}Reply`]: bytesToHex(guest.value.reply),
    [`${prefix}Confirm`]: bytesToHex(hostAnswer.value.confirm),
    [`${prefix}GuestIntroduction`]: introduction.value.map(bytesToHex).join(','),
    [`${prefix}HostPlanKey`]: planKey.value.map(bytesToHex).join(','),
    [`${prefix}HostPlan`]: plan.value.map(bytesToHex).join(','),
  };
}

/** Writes the frames a member sends a relay and the frames a relay sends back, around one sealed change and one snapshot. */
function relayFrames(keys: EditRelayKeys, crypto: RelayCrypto): Exchanges {
  const update = sealRelayMessage(
    keys,
    {
      kind: 'update',
      covers: 0,
      seen: 0,
      messageId: MESSAGE_ID,
      bytes: encodeMessage({ kind: 'update', update: UPDATE_BYTES }),
    },
    crypto,
  );
  const snapshot = sealRelayMessage(
    keys,
    {
      kind: 'snapshot',
      covers: 1,
      seen: 1,
      messageId: SNAPSHOT_ID,
      bytes: encodeMessage({ kind: 'update', update: UPDATE_BYTES }),
    },
    crypto,
  );
  const presence = sealRelayPresence(
    keys,
    3,
    encodeMessage({ kind: 'presence', name: 'Léa', selectedTaskId: null }),
    crypto,
  );
  if (!update.ok || !snapshot.ok || !presence.ok) {
    throw new Error('The relay envelope refused to seal a message.');
  }
  const [updateRecord] = update.value;
  const [snapshotRecord] = snapshot.value;
  if (updateRecord === undefined || snapshotRecord === undefined) {
    throw new Error('A sealed message gave no record.');
  }
  const assembler = createRelayAssembler(keys, crypto);
  const opened = assembler.take(1, updateRecord);
  if (!opened.ok || opened.value === null) {
    throw new Error('The relay envelope could not open its own record.');
  }
  return {
    relayUpdateRecord: bytesToHex(updateRecord),
    relaySnapshotRecord: bytesToHex(snapshotRecord),
    relayPresence: bytesToHex(presence.value),
    clientCreate: bytesToHex(
      encodeClientFrame({
        type: 'create',
        roomId: keys.roomId,
        verifyKey: keys.verifyKey,
        signature: keys.sign(signedCreateBytes(keys.roomId, keys.verifyKey)),
      }),
    ),
    clientHello: bytesToHex(encodeClientFrame({ type: 'hello', roomId: keys.roomId, since: 41 })),
    clientAppend: bytesToHex(encodeClientFrame({ type: 'append', record: updateRecord })),
    clientPresence: bytesToHex(encodeClientFrame({ type: 'presence', bytes: presence.value })),
    clientClose: bytesToHex(
      encodeClientFrame({ type: 'close', signature: keys.sign(signedCloseBytes(keys.roomId)) }),
    ),
    serverWelcome: bytesToHex(
      encodeRelayFrame({ type: 'welcome', member: 3, verifyKey: keys.verifyKey, members: [1, 2] }),
    ),
    serverRecord: bytesToHex(encodeRelayFrame({ type: 'record', seq: 42, record: updateRecord })),
    serverCaughtUp: bytesToHex(encodeRelayFrame({ type: 'caughtUp' })),
    serverPresence: bytesToHex(
      encodeRelayFrame({ type: 'presence', member: 2, bytes: presence.value }),
    ),
    serverJoined: bytesToHex(encodeRelayFrame({ type: 'joined', member: 4 })),
    serverLeft: bytesToHex(encodeRelayFrame({ type: 'left', member: 4 })),
    serverRefused: bytesToHex(encodeRelayFrame({ type: 'refused', reason: 'ROOM_FULL' })),
    serverClosed: bytesToHex(encodeRelayFrame({ type: 'closed' })),
    roomFile: bytesToHex(
      Uint8Array.from([
        ...encodeRoomHeader(keys.verifyKey),
        ...encodeRoomEntry({ seq: 1, record: updateRecord }),
        ...encodeRoomEntry({ seq: 2, record: snapshotRecord }),
      ]),
    ),
  };
}

/** Gives the access and keys of the plan shared through a relay in the recorded exchanges, and the encryption, compression and fixed randomness its members use. */
export function recordedRelay(): {
  readonly access: EditRelayAccess;
  readonly keys: EditRelayKeys;
  readonly crypto: RelayCrypto;
} {
  const access = drawRelayAccess(seededRandom(SEED_RELAY_ACCESS));
  return {
    access,
    keys: relayKeysOf(access),
    crypto: {
      aead: aesGcm,
      compression: plainCompression,
      randomBytes: seededRandom(SEED_RELAY_MESSAGES),
    },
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
  };
}
