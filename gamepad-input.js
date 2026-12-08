// EmulatorJS supplies GamepadHandler and its button/axis change events. Use its
// default controller layout to translate standard browser buttons to RetroPad IDs.
const retroPadButtons = [
  8, 0, 9, 1,       // bottom, right, left, top -> A, B, X, Y
  10, 11, 12, 13,   // L, R, L2, R2
  2, 3, 14, 15,     // Select, Start, L3, R3
  4, 5, 6, 7        // D-pad up, down, left, right
];
const stickAxes = ["LEFT_STICK_X", "LEFT_STICK_Y", "RIGHT_STICK_X", "RIGHT_STICK_Y"];

class PlayerGamepad extends GamepadHandler {
  constructor({ button, axis, disconnect, status }) {
    super();
    this.button = button;
    this.axis = axis;
    this.disconnect = disconnect;
    this.status = status;
    this.players = [0, 1].map(port => ({
      port, device: null, status: "", directions: [0, 0], axisValues: [0, 0, 0, 0]
    }));
    this.blocked = false;
    this.on("buttondown", event => this.sendButton(event, true));
    this.on("buttonup", event => this.sendButton(event, false));
    this.on("axischanged", event => this.moveStick(event));
  }

  // The upstream constructor starts its loop immediately. Scheduling the first
  // sample on a frame also lets us attach listeners before detecting existing pads.
  loop() {
    this.timeout = requestAnimationFrame(() => {
      this.timeout = null;
      this.updateGamepadState();
      if (!this.blocked) this.loop();
    });
  }

  terminate() {
    cancelAnimationFrame(this.timeout);
    this.timeout = null;
  }

  resume() {
    if (this.timeout === null && !document.hidden) this.loop();
  }

  deviceDisconnected(pad) {
    const player = this.playerFor(pad.index);
    if (player && player.device.id === pad.id) this.unbind(player);
  }

  playerFor(index) {
    return this.players.find(player => player.device?.index === index);
  }

  unbind(player) {
    this.disconnect(player.port);
    this.gamepads = this.gamepads.filter(old => old.index !== player.device.index);
    player.device = null;
    player.status = "";
    player.directions.fill(0);
    player.axisValues.fill(0);
  }

  getGamepads() {
    let connected = [];
    let vacant = "waiting";
    try {
      connected = Array.from(super.getGamepads()).filter(pad => pad && pad.connected !== false);
      this.blocked = false;
    } catch {
      this.blocked = true;
      vacant = "blocked";
    }
    const standard = connected.filter(pad => pad.mapping === "standard");
    if (standard.length < connected.length) vacant = "unmapped";
    // Keep the other player on their port when a browser slot disappears or is reused.
    for (const player of this.players) {
      const device = player.device;
      if (device && !standard.some(pad => pad.index === device.index && pad.id === device.id)) this.unbind(player);
    }
    const selected = [];
    for (const pad of standard) {
      if (this.playerFor(pad.index)) {
        selected.push(pad);
        continue;
      }
      const player = this.players.find(player => !player.device);
      if (!player) continue;
      player.device = { index: pad.index, id: pad.id };
      // The upstream reader keeps its first sample by reference. Some browsers
      // update that object in place, so give it an independent initial snapshot.
      selected.push({
        index: pad.index, id: pad.id, axes: Array.from(pad.axes),
        buttons: Array.from(pad.buttons, button => ({ pressed: button.pressed ?? (button === 1) }))
      });
    }
    for (const player of this.players) {
      const status = player.device ? "connected" : vacant;
      if (player.status !== status) this.status(player.port, status, player.device?.id);
      player.status = status;
    }
    return selected;
  }

  sendButton({ gamepadIndex, index }, down) {
    const player = this.playerFor(gamepadIndex);
    if (player && index < retroPadButtons.length) this.button(player.port, "button-" + index, retroPadButtons[index], down);
  }

  moveStick(event) {
    const player = this.playerFor(event.gamepadIndex);
    const axis = stickAxes.indexOf(event.axis);
    const value = event.value;
    if (!player || axis < 0 || !Number.isFinite(value)) return;
    const magnitude = Math.min(1, Math.abs(value));
    const analog = Math.sign(value) * Math.round(Math.max(0, (magnitude - 0.2) / 0.8) * 32767);
    if (analog !== player.axisValues[axis]) {
      player.axisValues[axis] = analog;
      this.axis(player.port, axis, analog);
    }
    if (axis > 1) return;
    // Also drive the D-pad for digital-only games. Separate engage/release
    // thresholds keep a slightly drifting stick from repeatedly tapping a direction.
    const previous = player.directions[axis];
    let direction = 0;
    if (magnitude >= 0.55) direction = Math.sign(value);
    else if (previous * value > 0.35) direction = previous;
    if (direction === previous) return;
    const negative = axis === 0 ? 6 : 4;
    const positive = axis === 0 ? 7 : 5;
    const source = "stick-" + axis;
    if (previous) this.button(player.port, source, previous < 0 ? negative : positive, false);
    if (direction) this.button(player.port, source, direction < 0 ? negative : positive, true);
    player.directions[axis] = direction;
  }
}
