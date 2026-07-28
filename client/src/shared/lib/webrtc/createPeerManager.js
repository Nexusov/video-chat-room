import { SOCKET_EVENTS } from '../../api/socketEvents';
import { MEDIA_KIND, RTC_CONFIGURATION } from '../../config/constants';
import { serializeDescription } from './utils/serializeDescription';
import { serializeIceCandidate } from './utils/serializeIceCandidate';

const REMOTE_TRACK_STATE_EVENTS = ['mute', 'unmute', 'ended'];

/** Creates and owns all WebRTC objects for one mesh room session */
export const createPeerManager = ({
  getLocalTrack,
  sendSignal,
  onRemoteStream = () => {},
  onRemoteStreamRemoved = () => {},
  onPeerError = () => {},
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
    return (
      !disposed && peerConnections.get(participantId) === peerConnection
    );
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
      return;
    }

    const previousReplacement =
      senderReplacementPromises.get(sender) ?? Promise.resolve();
    const replacementPromise = previousReplacement.then(async () => {
      const isCurrentSender =
        !disposed && getSenderMap(kind).get(participantId) === sender;

      if (!isCurrentSender) {
        return;
      }

      try {
        await sender.replaceTrack(track);
      } catch (error) {
        const shouldReportError =
          !disposed && getSenderMap(kind).get(participantId) === sender;

        if (shouldReportError) {
          reportPeerError({ participantId, error });
        }
      }
    });
    senderReplacementPromises.set(sender, replacementPromise);
    await replacementPromise;

    if (senderReplacementPromises.get(sender) === replacementPromise) {
      senderReplacementPromises.delete(sender);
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
    remoteTrackListenerCleanups.set(
      participantId,
      participantTrackCleanups,
    );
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

  /** Creates exactly one peer with stable audio and video transceivers */
  const createPeer = (participantId) => {
    const peerConnection = new PeerConnectionConstructor(rtcConfiguration);
    const audioTransceiver = peerConnection.addTransceiver(MEDIA_KIND.AUDIO, {
      direction: 'sendrecv',
    });
    const videoTransceiver = peerConnection.addTransceiver(MEDIA_KIND.VIDEO, {
      direction: 'sendrecv',
    });

    peerConnections.set(participantId, peerConnection);
    audioSenders.set(participantId, audioTransceiver.sender);
    videoSenders.set(participantId, videoTransceiver.sender);
    pendingIceCandidates.set(
      participantId,
      pendingIceCandidates.get(participantId) ?? [],
    );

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
      if (peerConnection.connectionState === 'failed') {
        reportPeerError({
          participantId,
          error: new Error('Peer connection failed'),
        });
      }
    };

    const setupPromise = Promise.all([
      replacePeerTrack({
        participantId,
        kind: MEDIA_KIND.AUDIO,
        track: getLocalTrack(MEDIA_KIND.AUDIO),
      }),
      replacePeerTrack({
        participantId,
        kind: MEDIA_KIND.VIDEO,
        track: getLocalTrack(MEDIA_KIND.VIDEO),
      }),
    ]).finally(() => peerSetupPromises.delete(participantId));

    peerSetupPromises.set(participantId, setupPromise);

    return peerConnection;
  };

  /** Returns the unique peer for a participant after its senders are initialized */
  const getOrCreatePeer = async (participantId) => {
    if (disposed) {
      throw new Error('Peer manager is disposed');
    }

    const peerConnection =
      peerConnections.get(participantId) ?? createPeer(participantId);
    const setupPromise = peerSetupPromises.get(participantId);

    if (setupPromise) {
      await setupPromise;
    }

    return isCurrentPeer({ participantId, peerConnection })
      ? peerConnection
      : null;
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
    const peerConnection = await getOrCreatePeer(participantId);

    if (!peerConnection) {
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

      reportPeerError({ participantId, error });
      throw error;
    }
  };

  /** Accepts an offer, flushes early ICE, and sends the answering description */
  const handleOffer = async ({ sourceParticipantId, description }) => {
    const peerConnection = await getOrCreatePeer(sourceParticipantId);

    if (!peerConnection) {
      return null;
    }

    try {
      await peerConnection.setRemoteDescription(description);
      await flushPendingIceCandidates(sourceParticipantId);
      const answer = await peerConnection.createAnswer();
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

      reportPeerError({ participantId: sourceParticipantId, error });
      throw error;
    }
  };

  /** Applies an answer and then processes candidates that arrived before it */
  const handleAnswer = async ({ sourceParticipantId, description }) => {
    const peerConnection = await getOrCreatePeer(sourceParticipantId);

    if (!peerConnection) {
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

    await Promise.all(
      [...senderMap.keys()].map((participantId) =>
        replacePeerTrack({
          participantId,
          kind,
          track,
        }),
      ),
    );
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
