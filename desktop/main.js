"use strict";

const { app, BrowserWindow, Tray, Menu, globalShortcut, clipboard, ipcMain, screen, nativeImage, shell } = require("electron");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { translateText, TranslateError, MAX_CHARS, label } = require("./lib/translate");

const execFileAsync = promisify(execFile);
const APP_URL = process.env.MYSOCIAL_DESKTOP_URL || "https://themysocialkorea.com/app/";
const HOME_URL = "https://themysocialkorea.com/";
const HOTKEY = "CommandOrControl+Alt+T";
const OVERLAY_WIDTH = 440;
const OVERLAY_HEIGHT = 330;
const ICON_PATH = path.join(__dirname, "assets", "icon.png");
const OVERLAY_PAGE = path.join(__dirname, "overlay", "index.html");

let mainWindow = null;
let overlayWindow = null;
let tray = null;
let quitting = false;
let translating = false;
let overlayReady = false;
let embeddedReady = false;
let warmingEmbedded = false;
let pendingPayload = null;
let hideTimer = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 780,
    minWidth: 380,
    minHeight: 600,
    title: "MySocial",
    backgroundColor: "#0b1020",
    icon: ICON_PATH,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  mainWindow.loadURL(APP_URL);
  mainWindow.on("close", (event) => {
    if (!quitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    try {
      if (new URL(url).origin !== new URL(APP_URL).origin) {
        event.preventDefault();
        shell.openExternal(url);
      }
    } catch {
      event.preventDefault();
    }
  });
  mainWindow.webContents.on("did-finish-load", () => {
    setTimeout(warmUpEmbedded, 1200);
  });
}

async function warmUpEmbedded() {
  if (warmingEmbedded || embeddedReady || !mainWindow || mainWindow.isDestroyed()) return;
  const contents = mainWindow.webContents;
  if (contents.isDestroyed()) return;
  warmingEmbedded = true;
  try {
    const ok = await contents.executeJavaScript(
      `(async () => {
        if (!window.MS || !window.MS.webTranslate || !window.MS.webTranslate.isSupported()) return false;
        let ready = false;
        for (const sample of [
          { text: "Hello", target: "ko" },
          { text: "안녕하세요", target: "en" }
        ]) {
          try {
            await window.MS.webTranslate.translate({ text: sample.text, source: "auto", target: sample.target });
            ready = true;
          } catch {
            // Try the other direction before giving up.
          }
        }
        return ready;
      })()`,
      true
    );
    embeddedReady = !!ok;
  } catch {
    embeddedReady = false;
  } finally {
    warmingEmbedded = false;
  }
}

function createOverlay() {
  overlayWindow = new BrowserWindow({
    width: OVERLAY_WIDTH,
    height: OVERLAY_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.loadFile(OVERLAY_PAGE);
  overlayWindow.on("close", (event) => {
    if (!quitting) {
      event.preventDefault();
      overlayWindow.hide();
    }
  });
  overlayWindow.on("closed", () => {
    overlayWindow = null;
    overlayReady = false;
  });
  overlayWindow.webContents.on("did-finish-load", () => {
    overlayReady = true;
    if (pendingPayload) {
      const payload = pendingPayload;
      pendingPayload = null;
      displayPayload(payload);
    }
  });
}

function showMain() {
  if (!mainWindow) createMainWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function positionOverlay() {
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const x = Math.min(Math.max(cursor.x - Math.round(OVERLAY_WIDTH / 2), area.x + 8), area.x + area.width - OVERLAY_WIDTH - 8);
  let y = cursor.y + 18;
  if (y + OVERLAY_HEIGHT > area.y + area.height - 8) y = cursor.y - OVERLAY_HEIGHT - 18;
  y = Math.min(Math.max(y, area.y + 8), area.y + area.height - OVERLAY_HEIGHT - 8);
  overlayWindow.setPosition(Math.round(x), Math.round(y), false);
}

function displayPayload(payload) {
  if (!overlayWindow) return;
  if (!overlayReady) {
    pendingPayload = payload;
    return;
  }
  clearTimeout(hideTimer);
  overlayWindow.webContents.send("overlay:result", payload);
  positionOverlay();
  overlayWindow.showInactive();
  overlayWindow.moveTop();
  if (payload.status !== "loading") {
    hideTimer = setTimeout(() => {
      if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.hide();
    }, 60000);
  }
}

async function sendCopyShortcut() {
  if (process.platform === "win32") {
    await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        "$wshell = New-Object -ComObject WScript.Shell; $wshell.SendKeys('^c')"
      ],
      { timeout: 3500, windowsHide: true }
    );
    return;
  }
  if (process.platform === "darwin") {
    await execFileAsync(
      "osascript",
      ["-e", 'tell application "System Events" to keystroke "c" using command down'],
      { timeout: 3500 }
    );
    return;
  }
  await execFileAsync("xdotool", ["key", "--clearmodifiers", "ctrl+c"], { timeout: 2000 });
}

async function readSelectedText() {
  const before = (await clipboard.readText()) || "";
  try {
    await sendCopyShortcut();
  } catch {
    // Some apps block synthetic copy; fall back to the current clipboard below.
  }
  await sleep(180);
  const copied = (await clipboard.readText()) || "";
  return (copied || before || "").replace(/\u0000/g, "").trim();
}

function pickTarget(text) {
  return /[\uAC00-\uD7A3]/.test(text) ? "en" : "ko";
}

async function tryEmbeddedTranslate(text, target) {
  if (!embeddedReady || !mainWindow || mainWindow.isDestroyed()) return null;
  const contents = mainWindow.webContents;
  if (contents.isDestroyed() || contents.isLoadingMainFrame()) return null;
  const script = `(async () => {
    try {
      if (!window.MS || !window.MS.webTranslate || !window.MS.webTranslate.isSupported()) return null;
      return await window.MS.webTranslate.translate({ text: ${JSON.stringify(text)}, source: "auto", target: ${JSON.stringify(target)} });
    } catch (error) {
      return { error: (error && error.message) || "embedded_translate_failed" };
    }
  })()`;
  try {
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 6000));
    const result = await Promise.race([contents.executeJavaScript(script, true), timeout]);
    if (result && typeof result.text === "string" && !result.error) {
      return {
        source: text,
        translated: result.text,
        detected: result.sourceLang || "auto",
        target: result.targetLang || target,
        detectedLabel: label(result.sourceLang),
        targetLabel: label(result.targetLang || target),
        engine: "device"
      };
    }
  } catch {
    // Fall back to the network translator below.
  }
  embeddedReady = false;
  warmUpEmbedded();
  return null;
}

async function translateSmart(text) {
  const embedded = await tryEmbeddedTranslate(text, pickTarget(text));
  if (embedded) return embedded;
  return translateText(text);
}

async function translateSelection() {
  if (translating) return;
  translating = true;
  let source = "";
  try {
    if (overlayWindow && overlayWindow.isVisible()) {
      overlayWindow.hide();
      await sleep(120);
    }
    source = await readSelectedText();
    if (!source) {
      displayPayload({ status: "error", error: "번역할 문장을 찾지 못했어요. 문장을 선택하거나 복사한 뒤 다시 눌러 주세요." });
      return;
    }
    if (source.length > MAX_CHARS) {
      displayPayload({
        status: "error",
        source,
        error: `한 번에 ${MAX_CHARS.toLocaleString("ko-KR")}자까지 번역할 수 있어요. 문장을 나눠 선택해 주세요.`
      });
      return;
    }
    displayPayload({ status: "loading", source });
    const result = await translateSmart(source);
    displayPayload({ status: "ok", ...result });
  } catch (error) {
    const message = error instanceof TranslateError ? error.message : "번역에 실패했어요. 잠시 후 다시 시도해 주세요.";
    displayPayload({ status: "error", source, error: message });
  } finally {
    translating = false;
  }
}

function createTray() {
  const image = nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 });
  tray = new Tray(image);
  const shortcutLabel = process.platform === "darwin" ? "⌘+Alt+T" : "Ctrl+Alt+T";
  tray.setToolTip(`MySocial — 선택 번역 (${shortcutLabel})`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "MySocial 열기", click: showMain },
      { label: `선택 번역 (${shortcutLabel})`, click: translateSelection },
      { type: "separator" },
      { label: "PC 앱 안내", click: () => shell.openExternal(`${HOME_URL}#desktop`) },
      { label: "종료", click: () => { quitting = true; app.quit(); } }
    ])
  );
  tray.on("double-click", showMain);
}

function registerIpc() {
  const fromOverlay = (event) =>
    !!overlayWindow && !overlayWindow.isDestroyed() && event.sender === overlayWindow.webContents;

  ipcMain.handle("overlay:copy", async (event, text) => {
    if (!fromOverlay(event) || typeof text !== "string") return false;
    const value = text.slice(0, MAX_CHARS * 2);
    if (!value) return false;
    await clipboard.writeText(value);
    return true;
  });

  ipcMain.handle("overlay:close", (event) => {
    if (fromOverlay(event) && overlayWindow) overlayWindow.hide();
  });

  ipcMain.handle("overlay:open-app", (event) => {
    if (!fromOverlay(event)) return;
    if (overlayWindow) overlayWindow.hide();
    showMain();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.setAppUserModelId("com.seutengim8.mysocial.desktop");
  app.on("second-instance", showMain);

  app.whenReady().then(() => {
    createMainWindow();
    createOverlay();
    createTray();
    registerIpc();

    if (!globalShortcut.register(HOTKEY, translateSelection)) {
      console.warn(`Global shortcut ${HOTKEY} is unavailable.`);
      if (process.platform === "win32" && tray) {
        try {
          tray.displayBalloon({
            title: "MySocial",
            content: "Ctrl+Alt+T를 다른 앱이 사용 중이에요. 트레이 아이콘 메뉴에서 선택 번역을 실행할 수 있어요."
          });
        } catch {
          // Balloons are best-effort on Windows.
        }
      }
    }
  });

  app.on("activate", showMain);
  app.on("window-all-closed", () => {
    // Keep running in the tray so the global shortcut keeps working.
  });
  app.on("before-quit", () => {
    quitting = true;
    clearTimeout(hideTimer);
  });
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
  });
}