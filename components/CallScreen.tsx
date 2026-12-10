
import React, { useRef, useEffect, useState } from 'react';
import { EndCallIcon, MicrophoneIcon, MicrophoneOffIcon, VideoIcon, VideoOffIcon } from './Icons';
import type { ActiveCall } from '../App';
import Avatar from './Avatar';
import type { UserProfile } from '../types';

interface CallScreenProps {
  profile: UserProfile;
  activeCall: ActiveCall;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  onEndCall: (duration: number) => void;
}

const formatDuration = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

const CallScreen: React.FC<CallScreenProps> = ({ profile, activeCall, localStream, remoteStream, onEndCall }) => {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [duration, setDuration] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    const isConnected = activeCall.status === 'connected' || (remoteStream && remoteStream.getTracks().length > 0);
    if (isConnected) {
      const timer = setInterval(() => {
        setDuration(d => d + 1);
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [activeCall.status, remoteStream]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  const handleToggleMute = () => {
    const newMutedState = !isMuted;
    localStream?.getAudioTracks().forEach(track => {
      track.enabled = !newMutedState;
    });
    setIsMuted(newMutedState);
    setStatusMessage(newMutedState ? 'Microphone muted' : 'Microphone unmuted');
  };

  const handleToggleCamera = () => {
    const newCameraState = !isCameraOff;
    localStream?.getVideoTracks().forEach(track => {
      track.enabled = !newCameraState;
    });
    setIsCameraOff(newCameraState);
    setStatusMessage(newCameraState ? 'Camera off' : 'Camera on');
  };

  const isVideoCall = activeCall.type === 'video';

  return (
    <div className="relative h-full w-full bg-black flex items-center justify-center">
      <div className="sr-only" aria-live="polite">{statusMessage}</div>
      {/* Remote Video/Audio */}
      {isVideoCall ? (
        <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-cover" />
      ) : (
        <audio ref={remoteVideoRef as any} autoPlay />
      )}
      
      {/* UI for Voice Call */}
      {!isVideoCall && (
        <div className="flex flex-col items-center text-white">
          <Avatar photoURL={activeCall.partner.photoURL} username={activeCall.partner.username} className="w-40 h-40 text-7xl" />
          <p className="mt-6 text-3xl font-semibold">@{activeCall.partner.username}</p>
          <p className="text-gray-300 mt-2 text-lg">
            {duration > 0 ? formatDuration(duration) : (activeCall.role === 'caller' ? 'Calling...' : 'Connecting...')}
          </p>
        </div>
      )}

      {/* Local Video Preview */}
      {isVideoCall && (
        <div className="absolute top-4 right-4 w-28 h-40 bg-black/70 rounded-2xl border border-white/60 shadow-2xl overflow-hidden flex items-center justify-center backdrop-blur-md">
          {isCameraOff ? (
             <Avatar photoURL={profile.photoURL} username={profile.username} className="w-full h-full text-4xl" />
          ) : (
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
          )}
        </div>
      )}

      {/* Call Overlay and Liquid Glass Control Dock */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent p-6 flex flex-col items-center">
        {isVideoCall && (
            <div className="liquid-glass-pill px-5 py-2 rounded-full text-white text-center mb-5">
                <p className="text-base font-bold">@{activeCall.partner.username}</p>
                <p className="text-xs opacity-85">
                  {duration > 0 ? formatDuration(duration) : (activeCall.role === 'caller' ? 'Calling...' : 'Connecting...')}
                </p>
            </div>
        )}
        <div className="liquid-glass-pill rounded-full px-5 py-3 flex justify-center items-center space-x-5">
          <button
            onClick={handleToggleMute}
            className={`w-12 h-12 ${isMuted ? 'bg-white text-black' : 'liquid-glass-icon-btn text-white'} rounded-full flex items-center justify-center transition-all hover:scale-105`}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? <MicrophoneOffIcon className="w-6 h-6 text-black" /> : <MicrophoneIcon className="w-6 h-6 text-white" />}
          </button>
          
          {isVideoCall && (
            <button
              onClick={handleToggleCamera}
              className={`w-12 h-12 ${isCameraOff ? 'bg-white text-black' : 'liquid-glass-icon-btn text-white'} rounded-full flex items-center justify-center transition-all hover:scale-105`}
              aria-label={isCameraOff ? 'Turn Camera On' : 'Turn Camera Off'}
            >
              {isCameraOff ? <VideoOffIcon className="w-6 h-6 text-black" /> : <VideoIcon className="w-6 h-6 text-white" />}
            </button>
          )}

          <button
            onClick={() => onEndCall(duration)}
            className="w-14 h-14 bg-rose-600/95 liquid-glass-btn rounded-full flex items-center justify-center transform transition hover:scale-110"
            aria-label="End Call"
          >
            <EndCallIcon className="w-7 h-7 text-white" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default CallScreen;
