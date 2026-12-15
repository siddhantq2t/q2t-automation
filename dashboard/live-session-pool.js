/**
 * Per-run headed live-view sessions.
 * Each concurrent test gets its own Xvfb DISPLAY + x11vnc + noVNC port
 * so multiple users don't share one Chromium stream.
 */

const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const POOL_SIZE = Math.max(1, parseInt(process.env.LIVE_VIEW_POOL_SIZE || '5', 10));
const DISPLAY_BASE = parseInt(process.env.LIVE_VIEW_DISPLAY_BASE || '99', 10);
const VNC_PORT_BASE = parseInt(process.env.VNC_PORT_BASE || '5900', 10);
const NOVNC_PORT_BASE = parseInt(process.env.LIVE_VIEW_PORT_BASE || '6080', 10);
const NOVNC_WEB = process.env.NOVNC_WEB || '/usr/share/novnc';

/** @type {Map<number, { testId: string|null, display: string, vncPort: number, novncPort: number, procs: import('child_process').ChildProcess[] }>} */
const slots = new Map();
/** @type {Map<string, number>} testId → slot index */
const testToSlot = new Map();

function commandExists(cmd) {
  try {
    execSync(`which ${cmd}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return true;
  } catch {
    return false;
  }
}

function isLinuxLiveViewHost() {
  return process.platform === 'linux' && commandExists('Xvfb') && commandExists('x11vnc') && commandExists('websockify');
}

function poolInfo() {
  const used = [...slots.values()].filter((s) => s.testId).length;
  return {
    enabled: isLinuxLiveViewHost(),
    poolSize: POOL_SIZE,
    used,
    available: Math.max(0, POOL_SIZE - used),
    novncPortBase: NOVNC_PORT_BASE,
    vncPortBase: VNC_PORT_BASE,
    displayBase: DISPLAY_BASE,
  };
}

function killProcTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    process.kill(-proc.pid, 'SIGTERM');
  } catch {
    try {
      proc.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Acquire a free slot and start Xvfb + x11vnc + websockify for this test run.
 * @returns {Promise<{ slotIndex: number, display: string, vncPort: number, novncPort: number, liveViewPath: string }|null>}
 */
async function acquireLiveSession(testId) {
  if (!isLinuxLiveViewHost()) {
    console.warn(`[LIVE_SESSION] Host cannot run multi-user live view (need Linux + Xvfb + x11vnc + websockify)`);
    return null;
  }

  if (testToSlot.has(testId)) {
    const idx = testToSlot.get(testId);
    const s = slots.get(idx);
    return {
      slotIndex: idx,
      display: s.display,
      vncPort: s.vncPort,
      novncPort: s.novncPort,
      liveViewPath: '/vnc.html?autoconnect=true&resize=scale&reconnect=true',
    };
  }

  let freeIdx = null;
  for (let i = 0; i < POOL_SIZE; i++) {
    if (!slots.has(i) || !slots.get(i).testId) {
      freeIdx = i;
      break;
    }
  }
  if (freeIdx === null) {
    console.warn(`[LIVE_SESSION] No free slots (${POOL_SIZE} concurrent headed live views max)`);
    return null;
  }

  const display = `:${DISPLAY_BASE + freeIdx}`;
  const vncPort = VNC_PORT_BASE + freeIdx;
  const novncPort = NOVNC_PORT_BASE + freeIdx;
  const procs = [];
  const logDir = path.join(__dirname, '..', 'logs', 'live-sessions');
  fs.mkdirSync(logDir, { recursive: true });

  // Clear stale processes on these ports/displays
  try {
    execSync(`pkill -f "Xvfb ${display}" >/dev/null 2>&1 || true`, { shell: true });
    execSync(`pkill -f "x11vnc.*rfbport ${vncPort}" >/dev/null 2>&1 || true`, { shell: true });
    execSync(`pkill -f "websockify.*${novncPort}" >/dev/null 2>&1 || true`, { shell: true });
  } catch {
    /* ignore */
  }

  const xvfbLog = fs.openSync(path.join(logDir, `${testId}-xvfb.log`), 'a');
  const xvfb = spawn(
    'Xvfb',
    [display, '-screen', '0', '1920x1080x24', '-ac', '+extension', 'RANDR', '-nolisten', 'tcp'],
    { stdio: ['ignore', xvfbLog, xvfbLog], detached: true }
  );
  procs.push(xvfb);
  await sleep(800);

  const vncLog = fs.openSync(path.join(logDir, `${testId}-vnc.log`), 'a');
  const x11vnc = spawn(
    'x11vnc',
    [
      '-display',
      display,
      '-forever',
      '-shared',
      '-rfbport',
      String(vncPort),
      '-localhost',
      '-nopw',
      '-quiet',
    ],
    { stdio: ['ignore', vncLog, vncLog], detached: true }
  );
  procs.push(x11vnc);
  await sleep(500);

  if (!fs.existsSync(NOVNC_WEB)) {
    console.warn(`[LIVE_SESSION] noVNC web root missing: ${NOVNC_WEB}`);
    procs.forEach(killProcTree);
    return null;
  }

  const novncLog = fs.openSync(path.join(logDir, `${testId}-novnc.log`), 'a');
  const websockify = spawn(
    'websockify',
    [`--web=${NOVNC_WEB}`, `0.0.0.0:${novncPort}`, `localhost:${vncPort}`],
    { stdio: ['ignore', novncLog, novncLog], detached: true }
  );
  procs.push(websockify);
  await sleep(400);

  slots.set(freeIdx, {
    testId,
    display,
    vncPort,
    novncPort,
    procs,
  });
  testToSlot.set(testId, freeIdx);

  console.log(
    `[LIVE_SESSION] Acquired slot ${freeIdx} for ${testId}: DISPLAY=${display} VNC=${vncPort} noVNC=${novncPort}`
  );

  return {
    slotIndex: freeIdx,
    display,
    vncPort,
    novncPort,
    liveViewPath: '/vnc.html?autoconnect=true&resize=scale&reconnect=true',
  };
}

/**
 * Stop Xvfb/VNC/noVNC for this test and free the slot.
 */
function releaseLiveSession(testId) {
  const idx = testToSlot.get(testId);
  if (idx === undefined) return;

  const slot = slots.get(idx);
  if (slot) {
    console.log(`[LIVE_SESSION] Releasing slot ${idx} for ${testId} (DISPLAY=${slot.display})`);
    (slot.procs || []).forEach(killProcTree);
    try {
      execSync(`pkill -f "Xvfb ${slot.display}" >/dev/null 2>&1 || true`, { shell: true });
      execSync(`pkill -f "x11vnc.*rfbport ${slot.vncPort}" >/dev/null 2>&1 || true`, { shell: true });
      execSync(`pkill -f "websockify.*${slot.novncPort}" >/dev/null 2>&1 || true`, { shell: true });
    } catch {
      /* ignore */
    }
    slots.set(idx, {
      testId: null,
      display: slot.display,
      vncPort: slot.vncPort,
      novncPort: slot.novncPort,
      procs: [],
    });
  }
  testToSlot.delete(testId);
}

function getLiveSessionForTest(testId) {
  const idx = testToSlot.get(testId);
  if (idx === undefined) return null;
  const s = slots.get(idx);
  if (!s || !s.testId) return null;
  return {
    slotIndex: idx,
    display: s.display,
    vncPort: s.vncPort,
    novncPort: s.novncPort,
    liveViewPath: '/vnc.html?autoconnect=true&resize=scale&reconnect=true',
  };
}

module.exports = {
  acquireLiveSession,
  releaseLiveSession,
  getLiveSessionForTest,
  poolInfo,
  isLinuxLiveViewHost,
  POOL_SIZE,
  NOVNC_PORT_BASE,
};
