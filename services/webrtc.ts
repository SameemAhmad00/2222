
import type { MutableRefObject } from 'react';
// FIX: Use firebase v9 compat imports to resolve module errors.
import firebase from 'firebase/compat/app';
import { rtcConfig } from '../constants';
// FIX: Use User and Database types from firebase compat library.
import type { UserProfile, Contact, Call } from '../types';
import type { ActiveCall } from '../App';

type PeerConnectionRef = MutableRefObject<RTCPeerConnection | null>;
type User = firebase.User;
type Database = firebase.database.Database;

export const startOutgoingCall = async (
  user: User,
  profile: UserProfile,
  partner: Contact,
  type: 'video' | 'voice',
  db: Database,
  pcRef: PeerConnectionRef,
  setLocalStream: (stream: MediaStream | null) => void,
  setRemoteStream: (stream: MediaStream | null) => void,
  cleanup: () => void
): Promise<{ activeCall: ActiveCall | null; unsubscribers: (() => void)[] }> => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia(
      type === 'video' ? { video: true, audio: true } : { audio: true }
    );
    setLocalStream(stream);

    const callId = db.ref(`calls/${partner.uid}`).push().key;
    if (!callId) throw new Error("Failed to create call ID");
    
    // Log the outgoing call for the current user ONLY.
    const callTimestamp = firebase.database.ServerValue.TIMESTAMP;
    const callerLogRef = db.ref(`callLogs/${user.uid}`).push();
    callerLogRef.set({
        partner: {
          uid: partner.uid,
          username: partner.username,
          ...(partner.photoURL ? { photoURL: partner.photoURL } : {}),
        },
        type,
        direction: 'outgoing',
        ts: callTimestamp,
    });

    const newActiveCall: ActiveCall = { id: callId, partner, type, role: 'caller', status: 'connecting' };

    pcRef.current = new RTCPeerConnection(rtcConfig);
    stream.getTracks().forEach(track => pcRef.current?.addTrack(track, stream));

    pcRef.current.ontrack = (event) => {
      setRemoteStream(event.streams[0] || new MediaStream([event.track]));
    };

    const unsubscribers = setupCallListeners(callId, newActiveCall, db, pcRef, cleanup);

    const offer = await pcRef.current.createOffer();
    await pcRef.current.setLocalDescription(offer);

    const callPayload: Omit<Call, 'id'> = {
      type,
      from: user.uid,
      fromUsername: profile.username,
      ...(profile.photoURL ? { fromPhotoURL: profile.photoURL } : {}),
      offer: { type: offer.type, sdp: offer.sdp },
      ts: firebase.database.ServerValue.TIMESTAMP as any,
    };
    await db.ref(`calls/${partner.uid}/${callId}`).set(callPayload);
    
    return { activeCall: newActiveCall, unsubscribers };

  } catch (error) {
    console.error("Error starting call:", error);
    cleanup();
    return { activeCall: null, unsubscribers: [] };
  }
};

export const acceptIncomingCall = async (
  user: User,
  profile: UserProfile,
  incomingCall: Call,
  db: Database,
  pcRef: PeerConnectionRef,
  setLocalStream: (stream: MediaStream | null) => void,
  setRemoteStream: (stream: MediaStream | null) => void,
  cleanup: () => void
): Promise<{ activeCall: ActiveCall | null; unsubscribers: (() => void)[] }> => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia(
      incomingCall.type === 'video' ? { video: true, audio: true } : { audio: true }
    );
    setLocalStream(stream);

    const newActiveCall: ActiveCall = { 
      id: incomingCall.id, 
      partner: {
        uid: incomingCall.from,
        username: incomingCall.fromUsername,
        ...(incomingCall.fromPhotoURL ? { photoURL: incomingCall.fromPhotoURL } : {}),
      },
      type: incomingCall.type, 
      role: 'callee', 
      status: 'connecting' 
    };

    // Log the incoming call for the current user upon accepting.
    const callTimestamp = firebase.database.ServerValue.TIMESTAMP;
    db.ref(`callLogs/${user.uid}`).push().set({
        partner: {
          uid: incomingCall.from,
          username: incomingCall.fromUsername,
          ...(incomingCall.fromPhotoURL ? { photoURL: incomingCall.fromPhotoURL } : {}),
        },
        type: incomingCall.type,
        direction: 'incoming',
        ts: callTimestamp,
    });

    pcRef.current = new RTCPeerConnection(rtcConfig);
    stream.getTracks().forEach(track => pcRef.current?.addTrack(track, stream));

    pcRef.current.ontrack = (event) => {
      setRemoteStream(event.streams[0] || new MediaStream([event.track]));
    };
    
    const unsubscribers = setupCallListeners(incomingCall.id, newActiveCall, db, pcRef, cleanup);

    await pcRef.current.setRemoteDescription(new RTCSessionDescription(incomingCall.offer));
    const answer = await pcRef.current.createAnswer();
    await pcRef.current.setLocalDescription(answer);

    await db.ref(`calls/${user.uid}/${incomingCall.id}/answer`).set({
      type: answer.type,
      sdp: answer.sdp,
    });

    return { activeCall: newActiveCall, unsubscribers };
    
  } catch (error) {
    console.error("Error accepting call:", error);
    cleanup();
    return { activeCall: null, unsubscribers: [] };
  }
};

export const setupCallListeners = (
  callId: string,
  activeCall: ActiveCall,
  db: Database,
  pcRef: PeerConnectionRef,
  onCallEnded?: () => void
): (() => void)[] => {
  const pc = pcRef.current;
  if (!pc) return [];

  const unsubscribers: (() => void)[] = [];

  const iceCandidateRef = db.ref(`iceCandidates/${callId}/${activeCall.role}`);
  pc.onicecandidate = event => {
    if (event.candidate) {
      iceCandidateRef.push(event.candidate.toJSON());
    }
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') {
      activeCall.status = 'connected';
    } else if (
      pc.connectionState === 'disconnected' ||
      pc.connectionState === 'failed' ||
      pc.connectionState === 'closed'
    ) {
      if (onCallEnded) {
        onCallEnded();
      }
    }
  };
  
  const remoteRole = activeCall.role === 'caller' ? 'callee' : 'caller';
  const remoteIceCandidateRef = db.ref(`iceCandidates/${callId}/${remoteRole}`);
  const iceCandidatesQueue: RTCIceCandidateInit[] = [];
  
  const processIceQueue = () => {
    if (pc.remoteDescription) {
      while (iceCandidatesQueue.length > 0) {
        const candidate = iceCandidatesQueue.shift();
        if (candidate) {
          pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(e => console.error("Error adding ICE candidate:", e));
        }
      }
    }
  };

  pc.onsignalingstatechange = () => {
    processIceQueue();
  };

  const iceCallback = (snapshot: firebase.database.DataSnapshot) => {
    if (snapshot.exists()) {
      const candidate = snapshot.val();
      if (pc.remoteDescription) {
        pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(e => console.error("Error adding ICE candidate:", e));
      } else {
        iceCandidatesQueue.push(candidate);
      }
    }
  };
  remoteIceCandidateRef.on('child_added', iceCallback);
  unsubscribers.push(() => remoteIceCandidateRef.off('child_added', iceCallback));

  if (activeCall.role === 'caller') {
    const answerRef = db.ref(`calls/${activeCall.partner.uid}/${callId}/answer`);
    const answerCallback = async (snapshot: firebase.database.DataSnapshot) => {
      if (snapshot.exists()) {
        const answer = snapshot.val();
        if (pc.signalingState !== 'stable' && pc.remoteDescription === null) {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(answer));
            activeCall.status = 'connected';
            processIceQueue();
          } catch (e) {
            console.error("Failed to set remote description from answer:", e);
          }
        }
      }
    };
    answerRef.on('value', answerCallback);
    unsubscribers.push(() => answerRef.off('value', answerCallback));

    // Listen if callee rejects or deletes the call document
    const callDocRef = db.ref(`calls/${activeCall.partner.uid}/${callId}`);
    let initialLoaded = false;
    const callDocCallback = (snapshot: firebase.database.DataSnapshot) => {
      if (!initialLoaded) {
        initialLoaded = true;
        return;
      }
      if (!snapshot.exists()) {
        if (onCallEnded) {
          onCallEnded();
        }
      }
    };
    callDocRef.on('value', callDocCallback);
    unsubscribers.push(() => callDocRef.off('value', callDocCallback));
  } else {
    activeCall.status = 'connected';
  }

  return unsubscribers;
};

export const endCall = (
  pcRef: PeerConnectionRef,
  localStream: MediaStream | null,
  activeCall: ActiveCall | null,
  user: User | null,
  db: Database,
) => {
  const pc = pcRef.current;
  if (pc) {
    pc.onconnectionstatechange = null;
    pc.onicecandidate = null;
    pc.ontrack = null;
    pc.onsignalingstatechange = null;
    pc.close();
  }
  pcRef.current = null;
  localStream?.getTracks().forEach(track => track.stop());
  
  if (activeCall && user) {
    const callRefPath = activeCall.role === 'caller' 
      ? `calls/${activeCall.partner.uid}/${activeCall.id}`
      : `calls/${user.uid}/${activeCall.id}`;
      
    db.ref(callRefPath).remove();
    db.ref(`iceCandidates/${activeCall.id}`).remove();
  }
};