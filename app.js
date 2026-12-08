(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const cores = JSON.parse(byId("core-catalog").textContent);
  const bindings = {
    ArrowUp: 4, ArrowDown: 5, ArrowLeft: 6, ArrowRight: 7,
    KeyZ: 0, KeyX: 8, KeyC: 10, KeyA: 1, KeyS: 9, KeyD: 11,
    Digit5: 2, Numpad5: 2, Digit1: 3, Numpad1: 3
  };
  const keys = [...Object.keys(bindings), "KeyP"];
  const padButtons = [...document.querySelectorAll("[data-input]")];
  const extras = new Map();
  const playerInputs = [new Map(), new Map()];
  const gamepadLabels = [byId("gamepad-status"), byId("gamepad-status-2")];
  const romPicker = byId("rom-file");
  const extraPicker = byId("extra-files");
  const drop = byId("choose-rom");
  const screen = byId("screen");
  const dialog = byId("info-dialog");
  let game = null;
  let frame = null;
  let bootTimer = 0;
  let state = "idle";
  let muted = false;
  let core = "";
  let pulses = 0;
  const inSession = () => state === "playing" || state === "paused";
  const post = (type, data = {}) => frame?.contentWindow?.postMessage({ arcade: true, type, ...data }, "*");

  function notice(text = "") {
    byId("notice").textContent = text;
    byId("notice").hidden = !text;
  }
  function status(next, label) {
    state = next;
    byId("status").dataset.state = next;
    byId("status-text").textContent = label;
  }
  function showOverlay(title, detail = "", resume = false) {
    byId("overlay").hidden = !title;
    byId("overlay-title").textContent = title;
    byId("overlay-text").textContent = detail;
    byId("resume").hidden = !resume;
  }
  function enableControls() {
    for (const button of [...padButtons, byId("coin"), byId("start-one")]) button.disabled = state !== "playing";
    for (const id of ["mute", "fullscreen", "pause", "pause-key"]) byId(id).disabled = !inSession();
    byId("pause").firstChild.textContent = state === "paused" ? "继续游戏 " : "暂停游戏 ";
    byId("sound-text").textContent = muted ? "开启声音" : "静音";
    byId("mute").setAttribute("aria-pressed", String(muted));
  }
  function setInput(source, index, down, player = 0) {
    if (state !== "playing") return;
    const inputs = playerInputs[player];
    const wasHeld = [...inputs.values()].includes(index);
    if (down) inputs.set(source, index);
    else inputs.delete(source);
    const isHeld = [...inputs.values()].includes(index);
    if (wasHeld === isHeld) return;
    post("input", { player, index, down: isHeld });
    if (player !== 0) return; // The on-screen buttons also serve as the 1P keyboard legend.
    for (const button of padButtons) {
      if (Number(button.dataset.input) === index) button.classList.toggle("held", isHeld);
    }
  }
  function clearInputs() {
    for (const inputs of playerInputs) inputs.clear();
    for (const button of padButtons) button.classList.remove("held");
    post("release");
  }
  function clearGamepad(player) {
    for (const [source, index] of playerInputs[player]) {
      if (source.startsWith("pad-")) setInput(source, index, false, player);
    }
    post("releaseAxes", { player });
  }
  function showGamepad(player, status, name) {
    const messages = {
      connected: name || "已连接",
      waiting: "按手柄按钮连接",
      unmapped: "此手柄未报告标准布局",
      blocked: "浏览器未开放手柄 · 参见使用指南"
    };
    const label = gamepadLabels[player];
    label.textContent = (player + 1) + "P 手柄 · " + messages[status];
    label.title = label.textContent;
    label.dataset.state = status;
  }
  if (typeof navigator.getGamepads === "function" || typeof navigator.webkitGetGamepads === "function") {
    const acceptsPad = () => state === "playing" && !dialog.open && !document.hidden && document.hasFocus();
    const gamepad = new PlayerGamepad({
      button(player, source, index, down) {
        if (down && state !== "playing") {
          gamepadLabels[player].animate([{ backgroundColor: "#496255" }, { backgroundColor: "transparent" }], 450);
        }
        if (!down || acceptsPad()) setInput("pad-" + source, index, down, player);
      },
      axis(player, index, value) {
        if (acceptsPad()) post("axis", { player, index, value });
      },
      disconnect: clearGamepad,
      status: showGamepad
    });
    const resume = () => gamepad.resume();
    window.addEventListener("pageshow", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("gamepadconnected", resume);
    window.addEventListener("gamepaddisconnected", event => gamepad.deviceDisconnected(event.gamepad));
    document.addEventListener("pointerdown", resume, true);
    document.addEventListener("keydown", resume, true);
    window.addEventListener("pagehide", () => {
      gamepad.terminate();
      clearInputs();
    });
  } else {
    gamepadLabels.forEach((label, player) => showGamepad(player, "blocked"));
  }
  function pulse(index) {
    const source = "pulse" + (++pulses);
    const owner = frame;
    setInput(source, index, true);
    setTimeout(() => { if (owner === frame) setInput(source, index, false); }, 110);
  }
  function togglePause() {
    if (!inSession()) return;
    const pause = state === "playing";
    clearInputs();
    post("pause", { value: pause });
    status(pause ? "paused" : "playing", pause ? "已暂停" : "运行中");
    showOverlay(pause ? "游戏已暂停" : "", "", pause);
    enableControls();
    if (!pause) screen.focus({ preventScroll: true });
  }
  function dispatchKey(code, down, repeat) {
    if (!inSession() || dialog.open) return;
    if (code === "KeyP") {
      if (down && !repeat) togglePause();
    } else if (Object.hasOwn(bindings, code)) {
      setInput("key-" + code, bindings[code], down);
    }
  }
  function keyboard(event) {
    if (!inSession() || dialog.open || event.metaKey || event.ctrlKey || event.altKey || !keys.includes(event.code)) return;
    event.preventDefault();
    dispatchKey(event.code, event.type === "keydown", event.repeat);
  }
  window.addEventListener("keydown", keyboard);
  window.addEventListener("keyup", keyboard);
  window.addEventListener("blur", clearInputs);
  document.addEventListener("visibilitychange", () => { if (document.hidden && state === "playing") togglePause(); });
  for (const button of padButtons) {
    const index = Number(button.dataset.input);
    button.addEventListener("pointerdown", event => {
      if (event.button !== 0 || state !== "playing") return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      setInput("pointer-" + event.pointerId, index, true);
    });
    button.addEventListener("lostpointercapture", event => setInput("pointer-" + event.pointerId, index, false));
    button.addEventListener("click", event => { if (event.detail === 0) pulse(index); });
  }
  byId("coin").onclick = () => pulse(2);
  byId("start-one").onclick = () => pulse(3);
  for (const id of ["pause", "resume", "pause-key"]) byId(id).onclick = togglePause;
  byId("mute").onclick = () => {
    muted = !muted;
    post("mute", { value: muted });
    enableControls();
  };
  byId("fullscreen").onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await byId("monitor").requestFullscreen();
    } catch {
      byId("full-text").textContent = "全屏不可用";
    }
  };
  document.addEventListener("fullscreenchange", () => {
    byId("full-text").textContent = document.fullscreenElement ? "退出全屏" : "全屏";
  });

  function renderFiles() {
    const ext = extension(game);
    const arcade = !game || ext === "zip";
    document.querySelector(".core-choice").hidden = !arcade;
    byId("arcade-extras").hidden = !arcade;
    byId("console-info").hidden = arcade;
    byId("active-extras-row").hidden = !arcade;
    if (!arcade) {
      const selected = cores[coreFor(ext)];
      byId("console-system").textContent = selected.formats[ext];
      byId("console-core").textContent = selected.name;
    }
    for (const id of ["select-label", "select-action"]) byId(id).textContent = arcade ? "投币" : "Select";
    for (const id of ["start-label", "start-action"]) byId(id).textContent = arcade ? "1P 开始" : "Start";
    byId("rom-name").textContent = game?.name || "选择游戏 ROM";
    byId("rom-detail").textContent = game ? formatSize(game.size) + " · 点此更换" : "拖入街机 ZIP 或主机卡带文件";
    byId("launch").disabled = !game;
    const list = byId("extras-list");
    list.replaceChildren();
    for (const [key, file] of extras) {
      const item = document.createElement("li");
      item.append(document.createTextNode(file.name));
      const remove = document.createElement("button");
      remove.textContent = "×";
      remove.setAttribute("aria-label", "移除 " + file.name);
      remove.onclick = () => { extras.delete(key); notice(); renderFiles(); };
      item.append(remove);
      list.append(item);
    }
  }
  function formatSize(size) {
    return size >= 1048576 ? (size / 1048576).toFixed(1) + " MiB" : Math.ceil(size / 1024) + " KiB";
  }
  function extension(file) {
    return file?.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() || "";
  }
  function coreFor(ext) {
    if (ext === "zip") return document.querySelector("input[name=core]:checked").value;
    return Object.keys(cores).find(id => Object.hasOwn(cores[id].formats, ext));
  }
  function validFile(file) {
    return file && file.size > 0 && !/[/\\\0]/.test(file.name);
  }
  function selectGame(files) {
    if (!files.length) return;
    if (files.length !== 1) { notice("请一次选择一个游戏。街机母版与 BIOS 通过依赖文件添加。"); return; }
    const file = files[0];
    if (!validFile(file) || !coreFor(extension(file))) {
      notice("请选择街机 ZIP，或 NES、SFC、SMC、GB、GBC、GBA 卡带文件。");
      return;
    }
    game = file;
    extras.delete(file.name.toLowerCase());
    notice();
    status("idle", "准备就绪");
    renderFiles();
  }
  drop.onclick = () => romPicker.click();
  romPicker.onchange = () => { selectGame(romPicker.files); romPicker.value = ""; };
  byId("add-extras").onclick = () => extraPicker.click();
  extraPicker.onchange = () => {
    const files = [...extraPicker.files];
    extraPicker.value = "";
    if (!files.length) return;
    if (files.some(file => !validFile(file) || extension(file) !== "zip")) { notice("依赖文件也需要使用原始 ZIP 压缩包。"); return; }
    if (files.some(file => file.name.toLowerCase() === game?.name.toLowerCase())) { notice("游戏本体已经选好，请在这里选择 BIOS 或母版。"); return; }
    for (const file of files) extras.set(file.name.toLowerCase(), file);
    notice();
    renderFiles();
  };
  for (const type of ["dragover", "drop"]) {
    window.addEventListener(type, event => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); });
  }
  drop.ondragover = event => { event.preventDefault(); drop.classList.add("drag"); };
  drop.ondragleave = () => drop.classList.remove("drag");
  drop.ondrop = event => {
    event.preventDefault();
    drop.classList.remove("drag");
    selectGame(event.dataTransfer.files);
  };
  document.querySelector(".core-choice").onchange = () => { notice(); status("idle", game ? "准备就绪" : "待机"); };

  function leaveSession(error = "") {
    clearTimeout(bootTimer);
    clearInputs();
    post("dispose");
    frame?.remove();
    frame = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    byId("standby").hidden = false;
    byId("setup-form").hidden = false;
    byId("session").hidden = true;
    byId("setup-title").textContent = "载入游戏";
    status(error ? "error" : "idle", error ? "载入失败" : (game ? "准备就绪" : "待机"));
    showOverlay("");
    enableControls();
    notice(error);
    if (game) byId("launch").focus({ preventScroll: true });
  }
  byId("end").onclick = () => leaveSession();

  function launch() {
    if (!game || frame) return;
    core = coreFor(extension(game));
    byId("active-core").textContent = cores[core].name;
    byId("active-extras").textContent = extras.size + " 个";
    byId("game-title").textContent = game.name.slice(0, game.name.lastIndexOf("."));
    byId("game-set").textContent = game.name;
    byId("setup-title").textContent = "当前游戏";
    byId("setup-form").hidden = true;
    byId("session").hidden = false;
    byId("end").textContent = "取消启动";
    status("loading", "启动中");
    notice();
    showOverlay("正在启动游戏", "正在准备本地模拟核心…");
    enableControls();
    frame = document.createElement("iframe");
    frame.title = "游戏画面";
    frame.allow = "autoplay";
    const childStyle = "html,body{margin:0;width:100%;height:100%;background:#050606;overflow:hidden}canvas{display:block;width:100%;height:100%;outline:0}button{position:absolute;bottom:9px;right:9px;font:13px system-ui;padding:6px 10px;border:1px solid #a7c7ae;border-radius:5px;background:#243c32;color:#e8f9e9}";
    const engine = byId(core + "-glue").textContent + "\n" + byId("engine-source").textContent;
    frame.srcdoc = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>' + childStyle +
      '</style><body><canvas width="640" height="480" tabindex="0"></canvas><button hidden id="enable-audio">点击开启声音</button><script>' +
      engine + '<\/script></body></html>';
    screen.insertBefore(frame, byId("overlay"));
    bootTimer = setTimeout(() => leaveSession("启动超时。可重试，并核对核心、ROM 集版本和依赖文件。"), 90000);
  }
  byId("launch").onclick = launch;
  window.addEventListener("message", event => {
    if (!frame || event.source !== frame.contentWindow || !event.data?.arcade) return;
    const message = event.data;
    switch (message.type) {
      case "ready": {
        const format = extension(game);
        post("boot", {
          game, format, extras: format === "zip" ? [...extras.values()] : [],
          keys, muted, wasm: byId(core + "-wasm").textContent
        });
        break;
      }
      case "progress": byId("overlay-text").textContent = message.text; break;
      case "started":
        clearTimeout(bootTimer);
        if (message.title) byId("game-title").textContent = message.title;
        byId("end").textContent = "结束本局";
        byId("standby").hidden = true;
        showOverlay("");
        status("playing", "运行中");
        enableControls();
        screen.focus({ preventScroll: true });
        break;
      case "error": leaveSession(message.text); break;
      case "key": dispatchKey(message.code, message.down, message.repeat); break;
      case "release": clearInputs(); break;
    }
  });
  function openDialog(guide) {
    if (state === "playing") togglePause();
    byId("dialog-title").textContent = guide ? "使用指南" : "核心与许可";
    byId("guide-content").hidden = !guide;
    byId("about-content").hidden = guide;
    dialog.showModal();
  }
  byId("guide").onclick = () => openDialog(true);
  byId("about").onclick = () => openDialog(false);
  byId("close-dialog").onclick = () => dialog.close();
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
})();
