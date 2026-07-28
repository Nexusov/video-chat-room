import { SOCKET_EVENTS } from '../../api/socketEvents';
import { MEDIA_KIND, RTC_CONFIGURATION } from '../../config/constants';
import { serializeDescription } from './utils/serializeDescription';
import { serializeIceCandidate } from './utils/serializeIceCandidate';

const REMOTE_TRACK_STATE_EVENTS = ['mute', 'unmute', 'ended'];
const MEDIA_KINDS = [MEDIA_KIND.AUDIO, MEDIA_KIND.VIDEO];

/** Creates and owns all WebRTC objects for one mesh room session */
export const createPeerManager = ({
  getLocalTrack,
  sendSignal,
  onRemoteStream = () => {},
  onRemoteStreamRemoved = () => {},
  onPeerError = () => {},
  onPeerRecovered = () => {},
  onIceCandidateError = ({ error }) =>
    console.warn('WebRTC ICE candidate was ignored', error),
  PeerConnectionConstructor = globalThis.RTCPeerConnection,
  MediaStreamConstructor = globalThis.MediaStream,
  rtcConfiguration = RTC_CONFIGURATION,
}) => {
  const peerConnections = new Map();
  const remoteStreams = new Map();
  const pendingIceCandidates = new Map();
  const audioSenders = new Map();
  const videoSenders = new Map();
  const peerSetupPromises = new Map();
  const senderReplacementPromises = new WeakMap();
  const remoteTrackListenerCleanups = new Map();
  let disposed = false;

  /** Returns whether a peer still belongs to the active manager lifecycle */
  const isCurrentPeer = ({ participantId, peerConnection }) => {
    return !disposed && peerConnections.get(participantId) === peerConnection;
  };

  /** Reports an isolated peer error without interrupting other room connections */
  const reportPeerError = ({ participantId, error }) => {
    onPeerError({
      participantId,
      error,
      message: 'Не удалось установить медиасоединение с участником.',
    });
  };

  /** Reports one rejected ICE candidate without marking the whole peer as failed */
  const reportIceCandidateError = ({ participantId, error }) => {
    onIceCandidateError({ participantId, error });
  };

  /** Returns the sender map that owns one stable media kind */
  const getSenderMap = (kind) =>
    kind === MEDIA_KIND.AUDIO ? audioSenders : videoSenders;

  /** Replaces one sender track in request order while keeping failures peer-local */
  const replacePeerTrack = async ({ participantId, kind, track }) => {
    const sender = getSenderMap(kind).get(participantId);

    if (!sender) {
      throw new Error(
        `${kind} sender for participant ${participantId} was not found`,
      );
    }

    const previousReplacement =
      senderReplacementPromises.get(sender) ?? Promise.resolve();
    const replacementPromise = previousReplacement
      .catch(() => {
        // The previous failure was already reported by its own operation.
      })
      .then(async () => {
        const isCurrentSender =
          !disposed && getSenderMap(kind).get(participantId) === sender;

        if (!isCurrentSender) {
          return;
        }

        await sender.replaceTrack(track);
      });
    senderReplacementPromises.set(sender, replacementPromise);

    try {
      await replacementPromise;
    } finally {
      if (senderReplacementPromises.get(sender) === replacementPromise) {
        senderReplacementPromises.delete(sender);
      }
    }
  };

  /** Publishes the current remote stream after a receiver-track state change */
  const publishRemoteStream = (participantId) => {
    const remoteStream = remoteStreams.get(participantId);

    if (!remoteStream) {
      return;
    }

    onRemoteStream({ participantId, stream: remoteStream });
  };

  /** Observes mute, unmute, and ended transitions for one remote track */
  const observeRemoteTrack = ({ participantId, track }) => {
    if (typeof track.addEventListener !== 'function') {
      return;
    }

    const participantTrackCleanups =
      remoteTrackListenerCleanups.get(participantId) ?? new Map();

    if (participantTrackCleanups.has(track)) {
      return;
    }

    const handleTrackStateChange = () => publishRemoteStream(participantId);
    REMOTE_TRACK_STATE_EVENTS.forEach((eventName) => {
      track.addEventListener(eventName, handleTrackStateChange);
    });
    participantTrackCleanups.set(track, () => {
      REMOTE_TRACK_STATE_EVENTS.forEach((eventName) => {
        track.removeEventListener(eventName, handleTrackStateChange);
      });
    });
    remoteTrackListenerCleanups.set(participantId, participantTrackCleanups);
  };

  /** Publishes a remote stream whenever a peer supplies a new media track */
  const handleRemoteTrack = ({ participantId, event }) => {
    let remoteStream = remoteStreams.get(participantId);

    if (!remoteStream) {
      const [eventStream] = event.streams ?? [];
      remoteStream = eventStream ?? new MediaStreamConstructor();
      remoteStreams.set(participantId, remoteStream);
    }

    const alreadyContainsTrack = remoteStream
      .getTracks()
      .some(({ id }) => id === event.track.id);

    if (!alreadyContainsTrack) {
      remoteStream.addTrack(event.track);
    }

    observeRemoteTrack({ participantId, track: event.track });
    publishRemoteStream(participantId);
  };

  /** Binds signaling, media, and connection-state handlers to one peer */
  const bindPeerConnectionEvents = ({ participantId, peerConnection }) => {
    peerConnection.onicecandidate = ({ candidate }) => {
      if (!candidate || disposed) {
        return;
      }

      Promise.resolve(
        sendSignal({
          event: SOCKET_EVENTS.WEBRTC_ICE_CANDIDATE,
          payload: {
            targetParticipantId: participantId,
            candidate: serializeIceCandidate(candidate),
          },
        }),
      ).catch((error) => reportPeerError({ participantId, error }));
    };
    peerConnection.ontrack = (event) =>
      handleRemoteTrack({ participantId, event });
    peerConnection.onconnectionstatechange = () => {
      const isActivePeer = isCurrentPeer({ participantId, peerConnection });

      if (!isActivePeer) {
        return;
      }

      if (peerConnection.connectionState === 'connected') {
        onPeerRecovered({ participantId });

        return;
      }

      if (peerConnection.connectionState === 'failed') {
        reportPeerError({
          participantId,
          error: new Error('Peer connection failed'),
        });
      }
    };
  };

  /** Creates and registers a peer without choosing its negotiation role */
  const createBasePeer = (participantId) => {
    const peerConnection = new PeerConnectionConstructor(rtcConfiguration);

    peerConnections.set(participantId, peerConnection);
    pendingIceCandidates.set(
      participantId,
      pendingIceCandidates.get(participantId) ?? [],
    );
    bindPeerConnectionEvents({ participantId, peerConnection });

    return peerConnection;
  };

  /** Places the latest local media tracks in registered peer senders */
  const initializePeerSenders = async (participantId) => {
    await Promise.all(
      MEDIA_KINDS.map((kind) =>
        replacePeerTrack({
          participantId,
          kind,
          track: getLocalTrack(kind),
        }),
      ),
    );
  };

  /** Creates an offerer peer with application-owned media transceivers */
  const createOffererPeer = (participantId) => {
    const peerConnection = createBasePeer(participantId);

    MEDIA_KINDS.forEach((kind) => {
      const { sender } = peerConnection.addTransceiver(kind, {
        direction: 'sendrecv',
      });
      getSenderMap(kind).set(participantId, sender);
    });

    const setupPromise = initializePeerSenders(participantId).finally(() => {
      const isCurrentSetup =
        peerSetupPromises.get(participantId) === setupPromise;

      if (isCurrentSetup) {
        peerSetupPromises.delete(participantId);
      }
    });
    peerSetupPromises.set(participantId, setupPromise);

    return peerConnection;
  };

  /** Returns the unique offerer peer for one remote participant */
  const getOrCreateOffererPeer = (participantId) => {
    if (disposed) {
      throw new Error('Peer manager is disposed');
    }

    return (
      peerConnections.get(participantId) ?? createOffererPeer(participantId)
    );
  };

  /** Returns an answerer peer without creating application transceivers */
  const getOrCreateAnswererPeer = (participantId) => {
    if (disposed) {
      return null;
    }

    return peerConnections.get(participantId) ?? createBasePeer(participantId);
  };

  /** Registers browser-created answerer transceivers for bidirectional media */
  const initializeAnswererPeer = async ({ participantId, peerConnection }) => {
    const transceivers = peerConnection.getTransceivers();

    MEDIA_KINDS.forEach((kind) => {
      const transceiver = transceivers.find(
        ({ receiver }) => receiver?.track?.kind === kind,
      );

      if (!transceiver) {
        throw new Error(`Remote offer is missing a ${kind} transceiver`);
      }

      transceiver.direction = 'sendrecv';
      getSenderMap(kind).set(participantId, transceiver.sender);
    });

    await initializePeerSenders(participantId);
  };

  /** Flushes queued ICE candidates after a remote description becomes available */
  const flushPendingIceCandidates = async (participantId) => {
    const peerConnection = peerConnections.get(participantId);
    const candidates = pendingIceCandidates.get(participantId) ?? [];

    if (!peerConnection?.remoteDescription || !candidates.length) {
      return;
    }

    pendingIceCandidates.set(participantId, []);

    for (const candidate of candidates) {
      try {
        await peerConnection.addIceCandidate(candidate);
      } catch (error) {
        reportIceCandidateError({ participantId, error });
      }
    }
  };

  /** Creates and sends the newcomer-owned initial offer to one existing participant */
  const createOffer = async (participantId) => {
    const peerConnection = getOrCreateOffererPeer(participantId);
    const setupPromise = peerSetupPromises.get(participantId);

    try {
      if (setupPromise) {
        await setupPromise;
      }
    } catch (error) {
      if (!isCurrentPeer({ participantId, peerConnection })) {
        return null;
      }

      removePeer(participantId);
      reportPeerError({ participantId, error });
      throw error;
    }

    if (!isCurrentPeer({ participantId, peerConnection })) {
      return null;
    }

    try {
      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);

      if (!isCurrentPeer({ participantId, peerConnection })) {
        return null;
      }

      return await sendSignal({
        event: SOCKET_EVENTS.WEBRTC_OFFER,
        payload: {
          targetParticipantId: participantId,
          description: serializeDescription(peerConnection.localDescription),
        },
      });
    } catch (error) {
      if (!isCurrentPeer({ participantId, peerConnection })) {
        return null;
      }

      removePeer(participantId);
      reportPeerError({ participantId, error });
      throw error;
    }
  };

  /** Accepts an offer, flushes early ICE, and sends the answering description */
  const handleOffer = async ({ sourceParticipantId, description }) => {
    const peerConnection = getOrCreateAnswererPeer(sourceParticipantId);

    if (!peerConnection) {
      return null;
    }

    try {
      await peerConnection.setRemoteDescription(description);

      if (
        !isCurrentPeer({
          participantId: sourceParticipantId,
          peerConnection,
        })
      ) {
        return null;
      }

      await initializeAnswererPeer({
        participantId: sourceParticipantId,
        peerConnection,
      });

      if (
        !isCurrentPeer({
          participantId: sourceParticipantId,
          peerConnection,
        })
      ) {
        return null;
      }

      await flushPendingIceCandidates(sourceParticipantId);

      if (
        !isCurrentPeer({
          participantId: sourceParticipantId,
          peerConnection,
        })
      ) {
        return null;
      }

      const answer = await peerConnection.createAnswer();

      if (
        !isCurrentPeer({
          participantId: sourceParticipantId,
          peerConnection,
        })
      ) {
        return null;
      }

      await peerConnection.setLocalDescription(answer);

      if (
        !isCurrentPeer({
          participantId: sourceParticipantId,
          peerConnection,
        })
      ) {
        return null;
      }

      return await sendSignal({
        event: SOCKET_EVENTS.WEBRTC_ANSWER,
        payload: {
          targetParticipantId: sourceParticipantId,
          description: serializeDescription(peerConnection.localDescription),
        },
      });
    } catch (error) {
      if (
        !isCurrentPeer({
          participantId: sourceParticipantId,
          peerConnection,
        })
      ) {
        return null;
      }

      removePeer(sourceParticipantId);
      reportPeerError({ participantId: sourceParticipantId, error });
      throw error;
    }
  };

  /** Applies an answer and then processes candidates that arrived before it */
  const handleAnswer = async ({ sourceParticipantId, description }) => {
    const peerConnection = peerConnections.get(sourceParticipantId);

    if (!peerConnection) {
      return;
    }

    const setupPromise = peerSetupPromises.get(sourceParticipantId);

    if (setupPromise) {
      await setupPromise;
    }

    if (
      !isCurrentPeer({
        participantId: sourceParticipantId,
        peerConnection,
      })
    ) {
      return;
    }

    try {
      await peerConnection.setRemoteDescription(description);
      await flushPendingIceCandidates(sourceParticipantId);
    } catch (error) {
      if (
        !isCurrentPeer({
          participantId: sourceParticipantId,
          peerConnection,
        })
      ) {
        return;
      }

      removePeer(sourceParticipantId);
      reportPeerError({ participantId: sourceParticipantId, error });
      throw error;
    }
  };

  /** Adds an ICE candidate immediately or queues it until remote SDP exists */
  const handleIceCandidate = async ({ sourceParticipantId, candidate }) => {
    const peerConnection = peerConnections.get(sourceParticipantId);
    const canAddCandidate = peerConnection?.remoteDescription;

    if (!canAddCandidate) {
      const candidates = pendingIceCandidates.get(sourceParticipantId) ?? [];
      candidates.push(candidate);
      pendingIceCandidates.set(sourceParticipantId, candidates);

      return;
    }

    try {
      await peerConnection.addIceCandidate(candidate);
    } catch (error) {
      reportIceCandidateError({ participantId: sourceParticipantId, error });
    }
  };

  /** Replaces one media kind across all stable peer senders */
  const replaceTrack = async ({ kind, track }) => {
    const senderMap = getSenderMap(kind);
    const participantIds = [...senderMap.keys()];

    const results = await Promise.allSettled(
      participantIds.map((participantId) =>
        replacePeerTrack({
          participantId,
          kind,
          track,
        }),
      ),
    );
    const failures = [];

    results.forEach((result, resultIndex) => {
      const participantId = participantIds[resultIndex];

      if (result.status === 'fulfilled') {
        return;
      }

      failures.push(result.reason);
      reportPeerError({ participantId, error: result.reason });
    });

    if (failures.length) {
      throw new AggregateError(
        failures,
        `Failed to replace ${kind} track for some peers`,
      );
    }
  };

  /** Closes and forgets every object associated with one remote participant */
  const removePeer = (participantId) => {
    const peerConnection = peerConnections.get(participantId);
    const hadRemoteStream = remoteStreams.has(participantId);

    if (peerConnection) {
      peerConnection.onicecandidate = null;
      peerConnection.ontrack = null;
      peerConnection.onconnectionstatechange = null;
      peerConnection.close();
    }

    peerConnections.delete(participantId);
    remoteStreams.delete(participantId);
    pendingIceCandidates.delete(participantId);
    audioSenders.delete(participantId);
    videoSenders.delete(participantId);
    peerSetupPromises.delete(participantId);
    remoteTrackListenerCleanups
      .get(participantId)
      ?.forEach((cleanupTrackListener) => cleanupTrackListener());
    remoteTrackListenerCleanups.delete(participantId);

    if (hadRemoteStream) {
      onRemoteStreamRemoved({ participantId });
    }
  };

  /** Idempotently closes every peer and clears all mutable WebRTC maps */
  const close = () => {
    if (disposed) {
      return;
    }

    disposed = true;
    [...peerConnections.keys()].forEach(removePeer);
    remoteStreams.clear();
    pendingIceCandidates.clear();
    audioSenders.clear();
    videoSenders.clear();
    peerSetupPromises.clear();
    remoteTrackListenerCleanups.clear();
  };

  return {
    close,
    createOffer,
    getPeer: (participantId) => peerConnections.get(participantId) ?? null,
    getPeerCount: () => peerConnections.size,
    getPendingIceCandidateCount: (participantId) =>
      pendingIceCandidates.get(participantId)?.length ?? 0,
    getRemoteStream: (participantId) =>
      remoteStreams.get(participantId) ?? null,
    handleAnswer,
    handleIceCandidate,
    handleOffer,
    removePeer,
    replaceTrack,
  };
};
