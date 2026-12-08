// Runs in a fresh iframe for each game. Removing it releases the complete machine.
(() => {
  "use strict";
  const canvas = document.querySelector("canvas");
  const soundButton = document.getElementById("enable-audio");
  let machine;
  let initialized = false;
  let live = false;
  let paused = false;
  let muted = false;
  let keys = [];
  const playerButtons = [new Map(), new Map()];
  const activeAxes = [new Set(), new Set()];
  const report = (type, data = {}) => parent.postMessage({ arcade: true, type, ...data }, "*");

  function releaseInputs() {
    playerButtons.forEach((held, player) => {
      for (const index of held.keys()) machine._simulate_input(player, index, 0);
      held.clear();
      releaseAxes(player);
    });
  }

  function moveAxis(player, index, value) {
    // EmulatorJS exposes a positive and a negative RetroPad input for each axis.
    const positive = 16 + 2 * index;
    const negative = positive + 1;
    machine._simulate_input(player, value < 0 ? negative : positive, Math.abs(value));
    machine._simulate_input(player, value < 0 ? positive : negative, 0);
    if (value === 0) activeAxes[player].delete(index);
    else activeAxes[player].add(index);
  }

  function releaseAxes(player) {
    for (const index of activeAxes[player]) moveAxis(player, index, 0);
  }

  function input(player, index, down) {
    const held = playerButtons[player];
    if (down) {
      held.set(index, { frame: machine._get_current_frame_count() });
      machine._simulate_input(player, index, 1);
      return;
    }
    const press = held.get(index);
    if (!press) return;
    // A quick tap can reach the iframe entirely between two emulated frames.
    // Let the machine sample it before releasing the switch.
    const minimumFrames = index === 2 || index === 3 ? 2 : 1;
    function releaseAfterSample() {
      if (held.get(index) !== press) return;
      if (machine._get_current_frame_count() - press.frame < minimumFrames) {
        requestAnimationFrame(releaseAfterSample);
        return;
      }
      machine._simulate_input(player, index, 0);
      held.delete(index);
    }
    releaseAfterSample();
  }

  function audioContext() {
    return machine?.AL?.currentCtx?.audioCtx;
  }

  function applySound() {
    machine?.AL?.currentCtx?.sources?.forEach(source => {
      source.gain.gain.value = paused || muted ? 0 : 1;
    });
    soundButton.hidden = !live || muted || paused || audioContext()?.state !== "suspended";
  }

  function unlockAudio() {
    const ctx = audioContext();
    if (!muted && ctx?.state === "suspended") ctx.resume().then(applySound).catch(applySound);
  }

  function stop() {
    live = false;
    releaseInputs();
    if (machine) {
      machine.pauseMainLoop();
      const ctx = audioContext();
      if (ctx && ctx.state !== "closed") ctx.close().catch(() => {});
    }
  }

  function decodeBase64(value) {
    if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(value);
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function readArchive(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer);
    // A ZIP comment can occupy the last 65,535 bytes of an ordinary single-volume set.
    for (let end = bytes.length - 22; end >= Math.max(0, bytes.length - 65557); end--) {
      if (view.getUint32(end, true) !== 0x06054b50 || end + 22 + view.getUint16(end + 20, true) !== bytes.length) continue;
      const directory = view.getUint32(end + 16, true);
      if (view.getUint16(end + 4, true) === 0 && view.getUint16(end + 6, true) === 0 &&
          view.getUint16(end + 10, true) > 0 && directory + 4 <= end &&
          view.getUint32(directory, true) === 0x02014b50) return bytes;
      break;
    }
    throw new Error(file.name + " 不是完整的单卷 ROM ZIP。请重新选择原始压缩包。");
  }

  async function readCartridge(file, format) {
    const data = new Uint8Array(await file.arrayBuffer());
    let valid;
    switch (format) {
      case "nes":
        valid = data.length >= 16 && data[0] === 0x4e && data[1] === 0x45 && data[2] === 0x53 && data[3] === 0x1a;
        break;
      case "sfc":
      case "smc":
        // SNES images have several memory mappings and can carry a 512-byte copier header.
        valid = data.length >= 0x2000 && !(data[0] === 0x50 && data[1] === 0x4b && data[2] === 3 && data[3] === 4);
        break;
      case "gb":
      case "gbc": {
        let checksum = 0;
        for (let i = 0x134; i <= 0x14c && i < data.length; i++) checksum = (checksum - data[i] - 1) & 255;
        valid = data.length >= 0x150 && (data[0x14d] === checksum || (data[0x104] === 0xce && data[0x105] === 0xed));
        break;
      }
      case "gba":
        valid = data.length >= 0xc0 && (data[0xb2] === 0x96 || data[3] === 0xea);
        break;
    }
    if (!valid) throw new Error(file.name + " 的内容与卡带格式不符。请选择解压后的完整 ROM 文件。");
    return data;
  }

  async function boot(message) {
    if (!window.WebAssembly || !window.DecompressionStream) {
      throw new Error("请使用较新版本的桌面 Chrome、Edge 或 Firefox 打开。此版本需要 WebAssembly 和 gzip 解压支持。");
    }
    const probe = document.createElement("canvas").getContext("webgl");
    if (!probe) throw new Error("浏览器未能创建 WebGL 画面。请启用浏览器的图形加速，再重新打开。");
    probe.getExtension("WEBGL_lose_context")?.loseContext();
    keys = message.keys;
    muted = message.muted;
    report("progress", { text: "正在解压本地模拟核心…" });
    const packed = new Blob([decodeBase64(message.wasm)]);
    const raw = packed.stream().pipeThrough(new DecompressionStream("gzip"));
    const wasm = new Uint8Array(await new Response(raw).arrayBuffer());
    const missing = new Set();
    const searched = new Set();
    let driverStarted = false;
    let matched = false;
    let rejected = false;
    let title = "";
    function readCoreMessage(rawMessage) {
      for (const line of String(rawMessage).split("\n")) {
        const success = line.match(/\[FBNeo\] Driver \S+ was successfully started\s*:\s*game's full name is (.+)/i);
        if (success) { driverStarted = true; title = success[1].trim(); }
        if (line.includes("Matched game driver:")) matched = true;
        if (line.includes("loaded ROMs.")) driverStarted = true;
        if (/Failed to load content|Required files are missing/i.test(line)) rejected = true;
        const absent = line.match(/with name (\S+) and CRC .* is required/i) || line.match(/\[libretro ERROR\] \[MAME 2003\+\]\s+(\S+) NOT FOUND\s*$/i);
        if (absent) missing.add(absent[1]);
        const setName = line.match(/Searching all possible locations for romset ([\w.-]+)/i);
        if (setName) searched.add(setName[1].toLowerCase() + ".zip");
      }
    }
    machine = await EJS_Runtime({
      wasmBinary: wasm,
      noInitialRun: true,
      canvas,
      parent: document.body,
      callbacks: {},
      print: readCoreMessage,
      printErr: readCoreMessage,
      onAbort: () => {
        if (live) {
          stop();
          report("error", { text: "模拟核心已停止。可重新载入游戏，或检查 ROM 集与核心版本是否匹配。" });
        }
      }
    });
    const fs = machine.FS;
    fs.mkdirTree("/roms");
    fs.mkdirTree("/saves");
    fs.mkdirTree("/home/web_user/.config/retroarch");
    fs.writeFile("/home/web_user/.config/retroarch/retroarch.cfg", [
      'system_directory = "/roms"', 'savefile_directory = "/saves"',
      'video_smooth = false', 'video_force_aspect = true', 'video_vsync = true',
      'audio_latency = 64', 'history_list_enable = false', ''
    ].join("\n"));
    const arcade = message.format === "zip";
    const files = [message.game, ...message.extras];
    const fileNames = new Set();
    for (const file of files) {
      const name = file.name.toLowerCase();
      if (!name.endsWith("." + message.format) || /[/\\\0]/.test(name) || fileNames.has(name)) {
        throw new Error("游戏文件名或依赖文件名有误，请重新选择。");
      }
      fileNames.add(name);
      report("progress", { text: "正在读取 " + file.name + "…" });
      const bytes = arcade ? await readArchive(file) : await readCartridge(file, message.format);
      fs.writeFile("/roms/" + name, bytes);
    }
    const rom = message.game.name.toLowerCase();
    report("progress", { text: "正在启动游戏…" });
    const result = machine.callMain(["-v", "/roms/" + rom]);
    if (rejected || (arcade && !driverStarted) || result) {
      if (!arcade) throw new Error("核心无法读取 " + message.game.name + "。请检查卡带文件是否完整、后缀是否正确。");
      if (missing.size) {
        const examples = [...missing].slice(0, 3).join("、");
        const sets = [...searched].filter(name => !fileNames.has(name)).slice(0, 3);
        let explanation = "核心需要匹配的 " + examples + (missing.size > 3 ? " 等文件。" : "。");
        explanation += sets.length ? "可在依赖文件中补选 " + sets.join("、") + "，并核对 ROM 集版本。" : "请核对 ROM 集版本，并补选游戏所需的 BIOS 或母版 ZIP。";
        throw new Error(explanation);
      }
      if (matched || searched.size) throw new Error("核心识别了游戏，但无法载入。请检查 ROM 集版本、母版和 BIOS 是否齐全。");
      throw new Error("这个核心无法识别 " + message.game.name + "。街机 ZIP 请保留原始短文件名并匹配核心。主机卡带请解压后载入。");
    }
    machine.resumeMainLoop();
    live = true;
    audioContext()?.addEventListener("statechange", applySound);
    applySound();
    unlockAudio();
    report("started", { title });
  }

  window.addEventListener("message", event => {
    if (event.source !== parent || !event.data?.arcade) return;
    const message = event.data;
    if (message.type === "boot" && !initialized) {
      initialized = true;
      boot(message).catch(error => {
        stop();
        report("error", { text: error instanceof Error ? error.message : "模拟核心未能启动。" });
      });
      return;
    }
    if (!live) return;
    const player = message.player ?? 0;
    if (player !== 0 && player !== 1) return;
    switch (message.type) {
      case "input":
        if (paused || !Number.isInteger(message.index) || message.index < 0 || message.index > 15) return;
        input(player, message.index, message.down);
        if (message.down) unlockAudio();
        break;
      case "axis":
        if (paused || !Number.isInteger(message.index) || message.index < 0 || message.index > 3 ||
            !Number.isInteger(message.value) || Math.abs(message.value) > 32767) return;
        moveAxis(player, message.index, message.value);
        break;
      case "releaseAxes": releaseAxes(player); break;
      case "release": releaseInputs(); break;
      case "pause":
        releaseInputs();
        paused = message.value;
        machine._toggleMainLoop(paused ? 0 : 1);
        applySound();
        if (!paused) unlockAudio();
        break;
      case "mute": muted = message.value; applySound(); unlockAudio(); break;
      case "dispose": stop(); break;
    }
  });
  function forwardKey(event) {
    if (!live || event.altKey || event.ctrlKey || event.metaKey || !keys.includes(event.code)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "keydown") unlockAudio();
    report("key", { code: event.code, down: event.type === "keydown", repeat: event.repeat });
  }
  window.addEventListener("keydown", forwardKey, true);
  window.addEventListener("keyup", forwardKey, true);
  window.addEventListener("blur", () => { releaseInputs(); report("release"); });
  window.addEventListener("pagehide", stop);
  window.addEventListener("pointerdown", unlockAudio, true);
  soundButton.addEventListener("click", unlockAudio);
  report("ready");
})();
