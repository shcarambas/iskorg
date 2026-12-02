import { appState, escapeHtml, getCurrentUser } from '../../state.js';
import { sendSocketPayload } from '../chat/wsClient.js';

let jitsiApi = null;
let mountedRoomId = null;
let localCamStream = null;
let localScreenStream = null;
let jitsiScriptAttempted = false;
let jitsiScriptAvailable = false;

export function unmountMeetStage() {
  if (mountedRoomId) {
    sendSocketPayload({ type: 'room:leave', room: `meet:${mountedRoomId}` });
  }
  if (jitsiApi) {
    try {
      jitsiApi.dispose();
    } catch (_) {
      // ignore
    }
    jitsiApi = null;
  }
  stopMediaTracks(localCamStream);
  stopMediaTracks(localScreenStream);
  localCamStream = null;
  localScreenStream = null;
  mountedRoomId = null;
}

function stopMediaTracks(stream) {
  if (!stream) return;
  stream.getTracks().forEach((t) => {
    try {
      t.stop();
    } catch (_) {
      // ignore
    }
  });
}

function tryLoadJitsiScript(domain) {
  return new Promise((resolve) => {
    if (window.JitsiMeetExternalAPI) {
      jitsiScriptAvailable = true;
      resolve(true);
      return;
    }
    if (jitsiScriptAttempted) {
      resolve(jitsiScriptAvailable);
      return;
    }
    jitsiScriptAttempted = true;
    const script = document.createElement('script');
    script.src = `https://${domain}/external_api.js`;
    script.async = true;
    const timer = setTimeout(() => resolve(false), 2200);
    script.onload = () => {
      clearTimeout(timer);
      jitsiScriptAvailable = typeof window.JitsiMeetExternalAPI === 'function';
      resolve(jitsiScriptAvailable);
    };
    script.onerror = () => {
      clearTimeout(timer);
      jitsiScriptAvailable = false;
      resolve(false);
    };
    document.head.appendChild(script);
  });
}

export async function mountMeetStage(room) {
  const stageEl = document.getElementById('meet-jitsi-stage');
  if (!stageEl || !room) return;

  if (mountedRoomId !== room.id) {
    if (mountedRoomId) sendSocketPayload({ type: 'room:leave', room: `meet:${mountedRoomId}` });
    mountedRoomId = room.id;
    sendSocketPayload({ type: 'room:join', room: `meet:${room.id}` });
  }

  const user = getCurrentUser();
  const domain = room.jitsiDomain || 'meet.jit.si';

  if (appState.meetUseJitsiIframe) {
    const loaded = await tryLoadJitsiScript(domain);
    if (loaded && window.JitsiMeetExternalAPI && document.getElementById('meet-jitsi-stage')) {
      stageEl.innerHTML = '';
      try {
        jitsiApi = new window.JitsiMeetExternalAPI(domain, {
          roomName: room.jitsiRoomName,
          parentNode: stageEl,
          width: '100%',
          height: 360,
          userInfo: {
            displayName: user.name,
            email: user.email
          },
          configOverwrite: {
            prejoinPageEnabled: false,
            startWithAudioMuted: appState.meetMuted,
            startWithVideoMuted: !appState.meetCameraOn
          }
        });
        return;
      } catch (_) {
        // Fallback to built-in stage
      }
    }
  }

  // Built-in local/fallback stage (always clean with zero errors)
  const participants = room.participants || [];
  stageEl.innerHTML = `
    <div class="meet-fallback-stage">
      <div class="meet-stage-top">
        <span class="badge" style="background:rgba(255,255,255,0.14);color:#fff;border-color:rgba(255,255,255,0.2);">
          ${appState.meetScreenSharing ? 'Screen Sharing Active' : `Jitsi Room: ${escapeHtml(room.jitsiRoomName)}`}
        </span>
        <a class="btn btn-sm" href="https://${escapeHtml(domain)}/${encodeURIComponent(room.jitsiRoomName)}" target="_blank" rel="noopener noreferrer">
          Open External Jitsi
        </a>
      </div>

      ${localScreenStream ? `
        <video id="meet-screen-video" autoplay muted playsinline class="meet-video-preview"></video>
      ` : localCamStream ? `
        <video id="meet-cam-video" autoplay muted playsinline class="meet-video-preview"></video>
      ` : `
        <div class="meet-tiles-grid">
          ${participants.map((p) => `
            <div class="meet-tile">
              <div class="avatar avatar-lg" style="background:var(--accent);color:#fff;border-color:rgba(255,255,255,0.35);">
                ${escapeHtml(p.initials || '?')}
              </div>
              <div class="text-sm font-semibold mt-2" style="color:#fff;">${escapeHtml(p.name)}</div>
              <div class="text-xs" style="color:rgba(255,255,255,0.72);">
                ${p.id === user.id ? (appState.meetMuted ? 'Muted' : 'Mic Live') : 'Connected'}
                ${p.id === user.id ? (appState.meetCameraOn ? ' · Cam On' : ' · Cam Off') : ''}
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;

  if (localScreenStream) {
    const v = document.getElementById('meet-screen-video');
    if (v) v.srcObject = localScreenStream;
  } else if (localCamStream) {
    const v = document.getElementById('meet-cam-video');
    if (v) v.srcObject = localCamStream;
  }
}

export async function toggleMeetCamera() {
  appState.meetCameraOn = !appState.meetCameraOn;
  if (jitsiApi) {
    try { jitsiApi.executeCommand('toggleVideo'); } catch (_) {}
    return;
  }
  if (appState.meetCameraOn && navigator.mediaDevices?.getUserMedia) {
    try {
      localCamStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    } catch (_) {
      localCamStream = null;
    }
  } else {
    stopMediaTracks(localCamStream);
    localCamStream = null;
  }
}

export function toggleMeetMic() {
  appState.meetMuted = !appState.meetMuted;
  if (jitsiApi) {
    try { jitsiApi.executeCommand('toggleAudio'); } catch (_) {}
  }
}

export async function toggleMeetScreenShare() {
  appState.meetScreenSharing = !appState.meetScreenSharing;
  if (jitsiApi) {
    try { jitsiApi.executeCommand('toggleShareScreen'); } catch (_) {}
    return;
  }
  if (appState.meetScreenSharing && navigator.mediaDevices?.getDisplayMedia) {
    try {
      localScreenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      localScreenStream.getVideoTracks()[0]?.addEventListener('ended', () => {
        appState.meetScreenSharing = false;
        localScreenStream = null;
      });
    } catch (_) {
      localScreenStream = null;
    }
  } else {
    stopMediaTracks(localScreenStream);
    localScreenStream = null;
  }
}
