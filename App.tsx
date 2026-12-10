
import React, { useState, useEffect, useCallback, useRef } from 'react';
// FIX: Use firebase v9 compat imports to resolve module errors.
import firebase from 'firebase/compat/app';
import { auth, db } from './services/firebase';
import type { UserProfile, Contact, Call, CallRecord } from './types';
import AuthScreen from './components/AuthScreen';
import MainScreen from './components/MainScreen';
import ChatScreen from './components/ChatScreen';
import CallScreen from './components/CallScreen';
import SettingsScreen from './components/SettingsScreen';
import AdminScreen from './components/AdminScreen';
import AdminChatViewer from './components/AdminChatViewer';
import AdminUserDetail from './components/AdminUserDetail';


import { endCall, startOutgoingCall, acceptIncomingCall } from './services/webrtc';
import { setupNotifications } from './services/notifications';
import { App as CapacitorApp } from '@capacitor/app';

export type NavigationState =
  | { view: 'auth' }
  | { view: 'main' }
  | { view: 'chat'; partner: Contact }
  | { view: 'call'; activeCall: ActiveCall }
  | { view: 'settings' }
  | { view: 'admin' }

  | { view: 'adminChatViewer'; viewedUser: UserProfile; targetUser?: Contact }
  | { view: 'adminUserDetail'; viewedUser: UserProfile }
  ;

export type ActiveCall = {
  id: string;
  type: 'video' | 'voice';
  partner: Contact;
  role: 'caller' | 'callee';
  status: 'connecting' | 'connected' | 'ended';
};

const App: React.FC = () => {
  const [isLoading, setIsLoading] = useState(true);
  // FIX: Use User type from firebase compat library.
  const [user, setUser] = useState<firebase.User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [navigationStack, setNavigationStack] = useState<NavigationState[]>([{ view: 'auth' }]);

  // WebRTC State
  const [incomingCall, setIncomingCall] = useState<Call | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const callListenersRef = useRef<(() => void)[]>([]);
  const localStreamRef = useRef<MediaStream | null>(null);
  const activeCallRef = useRef<ActiveCall | null>(null);
  const currentViewRef = useRef<NavigationState['view']>('auth');
  const prevStackLengthRef = useRef<number>(1);

  // PWA Install Prompt State
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  // App Exit Status
  const [showExitToast, setShowExitToast] = useState(false);
  const lastBackPressRef = useRef<number>(0);

  const pushView = (state: NavigationState) => {
    setNavigationStack(stack => [...stack, state]);
  };

  const popView = () => {
    setNavigationStack(stack => (stack.length > 1 ? stack.slice(0, -1) : stack));
  };

  const resetToView = (state: NavigationState) => {
    setNavigationStack([state]);
  };

  const currentNavigationState = navigationStack[navigationStack.length - 1];
  const activeCall = currentNavigationState.view === 'call' ? currentNavigationState.activeCall : null;

  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  useEffect(() => {
    activeCallRef.current = activeCall;
    currentViewRef.current = currentNavigationState.view;
  }, [activeCall, currentNavigationState.view]);

  const cleanupWebRTC = useCallback(() => {
    endCall(peerConnectionRef, localStreamRef.current, activeCallRef.current, user, db);

    callListenersRef.current.forEach(unsubscribe => unsubscribe());
    callListenersRef.current = [];
    localStreamRef.current = null;
    activeCallRef.current = null;

    setLocalStream(null);
    setRemoteStream(null);
  }, [user]);

  const handleRemoteCallEnded = useCallback(() => {
    cleanupWebRTC();
    if (currentViewRef.current === 'call') {
      resetToView({ view: 'main' });
    }
  }, [cleanupWebRTC]);

  // Handle browser back button and hardware back button
  useEffect(() => {
    const handlePopState = () => {
      if (navigationStack.length > 1) {
        popView();
      }
    };

    const handleHardwareBack = () => {
      if (navigationStack.length > 1) {
        popView();
      } else {
        const currentTime = new Date().getTime();
        if (currentTime - lastBackPressRef.current < 2000) {
          CapacitorApp.exitApp();
        } else {
          setShowExitToast(true);
          lastBackPressRef.current = currentTime;
          setTimeout(() => setShowExitToast(false), 2000);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    const backListener = CapacitorApp.addListener('backButton', handleHardwareBack);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      backListener.then(listener => listener.remove()).catch(() => {});
    };
  }, [navigationStack.length]);

  // Push browser history entry only when navigation depth increases
  useEffect(() => {
    if (navigationStack.length > prevStackLengthRef.current) {
      window.history.pushState({ stackLength: navigationStack.length }, '');
    }
    prevStackLengthRef.current = navigationStack.length;
  }, [navigationStack.length]);


  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;

    // FIX: Use compat version of onAuthStateChanged.
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      if (user) {
        // FIX: Use compat version of ref.
        const profileRef = db.ref(`users/${user.uid}`);
        const profileListener = (snapshot: firebase.database.DataSnapshot) => {
          if (snapshot.exists()) {
            const userProfile = snapshot.val() as UserProfile;

            if (userProfile.isBlockedByAdmin) {
              auth.signOut();
              return;
            }

            setUser(user);
            setProfile(userProfile);

            setNavigationStack(stack => {
              if (stack[stack.length - 1].view === 'auth') {
                return [{ view: 'main' }];
              }
              return stack;
            });

          } else {
            setUser(user);
            setProfile(null);
            setNavigationStack([{ view: 'auth' }]);
          }
          setIsLoading(false);
        };
        // FIX: Use compat version of onValue.
        profileRef.on('value', profileListener);
        unsubscribeProfile = () => profileRef.off('value', profileListener);
      } else {
        setUser(null);
        setProfile(null);
        setNavigationStack([{ view: 'auth' }]);
        setIsLoading(false);
      }
    });
    return () => {
      if (unsubscribeProfile) {
        unsubscribeProfile();
      }
      unsubscribe();
    };
  }, []);

  // Manage user presence
  useEffect(() => {
    if (!user) return;

    // FIX: Use compat version of ref.
    const userPresenceRef = db.ref(`presence/${user.uid}`);
    // FIX: Use compat version of ref for .info/connected.
    const connectedRef = db.ref('.info/connected');

    // FIX: Use compat version of onValue.
    const listener = connectedRef.on('value', (snap) => {
      if (snap.val() === true) {
        // FIX: Use compat version of set and onDisconnect.
        userPresenceRef.set('online');
        // onDisconnect will set the value at userPresenceRef when the client disconnects
        userPresenceRef.onDisconnect().set(firebase.database.ServerValue.TIMESTAMP);
      }
    });

    return () => {
      // Mark user as offline when they log out or the component unmounts
      // FIX: Use compat version of set and serverTimestamp.
      userPresenceRef.set(firebase.database.ServerValue.TIMESTAMP).catch(() => {});
      db.ref(`users/${user.uid}`).update({ lastActive: firebase.database.ServerValue.TIMESTAMP }).catch(() => {});
      // FIX: Use compat version of off.
      connectedRef.off('value', listener);
    };
  }, [user]);

  // Setup push notifications
  useEffect(() => {
    // Check if the user is logged in and notifications are supported by the browser
    if (profile?.uid && 'Notification' in window) {
      setupNotifications(profile.uid);
    }
  }, [profile?.uid]);

  // Listen for PWA install prompt
  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      // Prevent the mini-infobar from appearing on mobile
      e.preventDefault();
      // Stash the event so it can be triggered later.
      setInstallPrompt(e);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);


  // Listen for incoming calls
  useEffect(() => {
    if (!user || !profile) return;
    // FIX: Use compat version of ref.
    const callsRef = db.ref(`calls/${user.uid}`);

    // FIX: Use compat version of onValue.
    const listener = callsRef.on('value', (snapshot) => {
      const calls = snapshot.val();
      if (calls) {
        const [callId, callData] = Object.entries(calls)[0] as [string, Call];
        const isBlocked = profile.blocked && profile.blocked[callData.from];
        if (currentNavigationState.view !== 'call' && !isBlocked) {
          setIncomingCall({ ...callData, id: callId });
        } else if (isBlocked) {
          // Auto-reject
          // FIX: Use compat version of ref and remove.
          db.ref(`calls/${user.uid}/${callId}`).remove();
        }
      } else {
        setIncomingCall(null);
      }
    });

    // FIX: Use compat version of off.
    return () => callsRef.off('value', listener);
  }, [user, profile, currentNavigationState.view]);

  const handleStartCall = async (partner: Contact, type: 'video' | 'voice') => {
    if (!user || !profile) return;

    try {
      const { activeCall: newActiveCall, unsubscribers } = await startOutgoingCall(user, profile, partner, type, db, peerConnectionRef, setLocalStream, setRemoteStream, handleRemoteCallEnded);
      if (newActiveCall && unsubscribers) {
        activeCallRef.current = newActiveCall;
        pushView({ view: 'call', activeCall: newActiveCall });
        callListenersRef.current = unsubscribers;
      } else {
        alert("Unable to start call. Please check your camera and microphone permissions.");
      }
    } catch (err: any) {
      alert("Error starting call: " + (err.message || 'Permission denied'));
    }
  };

  const handleAcceptCall = async () => {
    if (!incomingCall || !user || !profile) return;
    const currentIncoming = incomingCall;
    setIncomingCall(null);
    try {
      const { activeCall: newActiveCall, unsubscribers } = await acceptIncomingCall(user, profile, currentIncoming, db, peerConnectionRef, setLocalStream, setRemoteStream, handleRemoteCallEnded);
      if (newActiveCall && unsubscribers) {
        activeCallRef.current = newActiveCall;
        pushView({ view: 'call', activeCall: newActiveCall });
        callListenersRef.current = unsubscribers;
      } else {
        alert("Unable to connect call. Please check your camera and microphone permissions.");
      }
    } catch (err: any) {
      alert("Error accepting call: " + (err.message || 'Permission denied'));
    }
  };

  const handleRejectCall = () => {
    if (incomingCall && user) {
      // FIX: Use compat version of ref and remove.
      db.ref(`calls/${user.uid}/${incomingCall.id}`).remove();
      setIncomingCall(null);
    }
  };

  const handleEndCall = (duration: number) => {
    if (user && activeCall && duration > 0) {
      // Find the call log and update it with the duration
      const callLogsRef = db.ref(`callLogs/${user.uid}`);
      callLogsRef.orderByChild('ts').limitToLast(5).once('value', (snapshot) => {
        const logs = snapshot.val();
        if (logs) {
          // Find the most recent log with this partner that has no duration yet.
          const logEntries = Object.entries(logs) as [string, CallRecord][];
          const callLogToUpdate = logEntries
            .sort(([, a], [, b]) => b.ts - a.ts)
            .find(([, log]) => log.partner.uid === activeCall.partner.uid && log.duration === undefined);

          if (callLogToUpdate) {
            const [logId] = callLogToUpdate;
            db.ref(`callLogs/${user.uid}/${logId}`).update({ duration });
          }
        }
      });
    }
    cleanupWebRTC();
    resetToView({ view: 'main' });
  };

  const handleProfileSetupComplete = (newProfile: UserProfile) => {
    setProfile(newProfile);
    resetToView({ view: 'main' });
  }

  const handleInstallClick = () => {
    if (!installPrompt) {
      return;
    }
    // Show the browser's installation prompt
    installPrompt.prompt();
    // Wait for the user to respond and then clear the prompt
    installPrompt.userChoice.then(() => {
      setInstallPrompt(null);
    });
  };

  const renderContent = () => {
    if (isLoading) {
      return (
        <div className="flex items-center justify-center h-full liquid-screen-bg text-gray-800 dark:text-gray-200">
          <div className="liquid-glass-pill px-6 py-3 rounded-full text-sm font-semibold tracking-wide">
            Loading...
          </div>
        </div>
      );
    }

    switch (currentNavigationState.view) {
      case 'auth':
        return <AuthScreen onProfileSetupComplete={handleProfileSetupComplete} user={user} />;

      case 'main':
        if (user && profile) {
          return (
            <MainScreen
              user={user}
              profile={profile}
              onNavigate={(state) => pushView(state)}
              onStartCall={handleStartCall}
              incomingCall={incomingCall}
              onAcceptCall={handleAcceptCall}
              onRejectCall={handleRejectCall}
              installPrompt={installPrompt}
              onInstallClick={handleInstallClick}
            />
          );
        }
        return null; // Or a loading/error state

      case 'chat':
        if (user && profile) {
          return (
            <ChatScreen
              user={user}
              profile={profile}
              partner={currentNavigationState.partner}
              onBack={popView}
              onStartCall={handleStartCall}
            />
          );
        }
        return null;

      case 'call':
        if (profile) {
          return (
            <CallScreen
              profile={profile}
              activeCall={currentNavigationState.activeCall}
              localStream={localStream}
              remoteStream={remoteStream}
              onEndCall={handleEndCall}
            />
          );
        }
        return null;

      case 'settings':
        if (user && profile) {
          return <SettingsScreen user={user} profile={profile} onBack={popView} />;
        }
        return null;

      case 'admin':
        if (profile) {
          return <AdminScreen currentUserProfile={profile} onBack={popView} onNavigate={(state) => pushView(state)} />;
        }
        return null;

      case 'adminChatViewer':
        if (user && profile) {
          return <AdminChatViewer adminUser={profile} viewedUser={currentNavigationState.viewedUser} targetUser={currentNavigationState.targetUser} onBack={popView} />;
        }
        return null;

      case 'adminUserDetail':
        if (profile) {
          return <AdminUserDetail currentUserProfile={profile} viewedUser={currentNavigationState.viewedUser} onBack={popView} onNavigate={pushView} />;
        }
        return null;





      default:
        return <AuthScreen onProfileSetupComplete={handleProfileSetupComplete} user={user} />;
    }
  };

  const shellRef = useRef<HTMLDivElement>(null);
  const pointerTargetRef = useRef({ x: 32, y: 18 });
  const pointerCurrentRef = useRef({ x: 32, y: 18 });
  const pointerRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pointerRafRef.current !== null) {
        cancelAnimationFrame(pointerRafRef.current);
      }
    };
  }, []);

  const handleShellPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = shellRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    pointerTargetRef.current.x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    pointerTargetRef.current.y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));

    if (pointerRafRef.current !== null) return;
    const step = () => {
      const node = shellRef.current;
      if (!node) {
        pointerRafRef.current = null;
        return;
      }
      const cur = pointerCurrentRef.current;
      const tgt = pointerTargetRef.current;
      cur.x += (tgt.x - cur.x) * 0.14;
      cur.y += (tgt.y - cur.y) * 0.14;
      node.style.setProperty('--lg-mx', `${cur.x.toFixed(2)}%`);
      node.style.setProperty('--lg-my', `${cur.y.toFixed(2)}%`);

      if (Math.abs(tgt.x - cur.x) > 0.08 || Math.abs(tgt.y - cur.y) > 0.08) {
        pointerRafRef.current = requestAnimationFrame(step);
      } else {
        pointerRafRef.current = null;
      }
    };
    pointerRafRef.current = requestAnimationFrame(step);
  }, []);

  const viewTransitionKey = currentNavigationState.view === 'chat'
    ? `chat-${currentNavigationState.partner.uid}`
    : currentNavigationState.view;

  return (
    <div className="liquid-viewport-bg flex items-center justify-center w-screen h-screen sm:p-4">
      <div
        ref={shellRef}
        onPointerMove={handleShellPointerMove}
        className="liquid-screen-bg w-full h-full max-w-md max-h-[950px] shadow-2xl sm:rounded-[2.25rem] sm:border sm:border-white/80 dark:sm:border-white/25 overflow-hidden flex flex-col relative"
      >
        <div className="pointer-events-none liquid-orb-a absolute -top-20 -left-16 w-72 h-72 bg-sky-400/40 dark:bg-teal-400/30 blur-3xl" />
        <div className="pointer-events-none liquid-orb-b absolute top-1/4 -right-24 w-80 h-80 bg-emerald-400/35 dark:bg-indigo-500/32 blur-3xl" />
        <div className="pointer-events-none liquid-orb-c absolute -bottom-24 left-1/5 w-72 h-72 bg-rose-300/30 dark:bg-fuchsia-500/24 blur-3xl" />
        <div className="pointer-events-none absolute top-1/2 -left-12 w-56 h-56 rounded-full bg-amber-300/25 dark:bg-cyan-400/20 blur-3xl" />
        <div key={viewTransitionKey} className="relative z-10 flex-1 flex flex-col min-h-0 animation-screen-enter">
          {renderContent()}
        </div>
      </div>
      {showExitToast && (
        <div className="fixed bottom-12 left-1/2 -translate-x-1/2 z-50 liquid-glass-pill text-gray-900 dark:text-white px-5 py-2.5 rounded-full text-sm font-medium pointer-events-none transition-opacity duration-300">
          Press back again to exit
        </div>
      )}
    </div>
  );
};

export default App;
