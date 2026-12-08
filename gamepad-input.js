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
    this.player = null;
    this.directions = [0, 0];
    this.axisValues = [0, 0, 0, 0];
    this.access = "";
    this.on("buttondown", event => this.sendButton(event.index, true));
    this.on("buttonup", event => this.sendButton(event.index, false));
    this.on("axischanged", event => this.moveStick(stickAxes.indexOf(event.axis), event.value));
  }

  // The upstream constructor starts its loop immediately. Scheduling the first
  // sample on a frame also lets us attach listeners before detecting existing pads.
  loop() {
    this.timeout = requestAnimationFrame(() => {
      this.timeout = null;
      this.updateGamepadState();
      if (this.access !== "blocked") this.loop();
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
    if (this.player?.index === pad.index && this.player.id === pad.id) this.select(null, "waiting");
  }

  getGamepads() {
    let connected;
    try {
      connected = Array.from(super.getGamepads()).filter(pad => pad && pad.connected !== false);
    } catch {
      this.select(null, "blocked");
      return [];
    }
    const standard = connected.filter(pad => pad.mapping === "standard");
    const pad = standard.find(pad => pad.index === this.player?.index && pad.id === this.player?.id) || standard[0];
    if (!pad) {
      this.select(null, connected.length ? "unmapped" : "waiting");
      return [];
    }
    if (!this.select(pad, "connected")) return [pad];
    // Some browsers update a Gamepad object in place. The upstream reader keeps
    // its first sample by reference, so give it an independent initial snapshot.
    return [{
      index: pad.index, id: pad.id, axes: Array.from(pad.axes),
      buttons: Array.from(pad.buttons, button => ({ pressed: button.pressed ?? (button === 1) }))
    }];
  }

  select(pad, access) {
    const changed = this.player?.index !== pad?.index || this.player?.id !== pad?.id;
    if (changed) {
      if (this.player) this.disconnect();
      this.gamepads.length = 0; // Browser slots can be reused by a different device.
      this.directions.fill(0);
      this.axisValues.fill(0);
      this.player = pad ? { index: pad.index, id: pad.id } : null;
    }
    if (changed || this.access !== access) this.status(access, pad?.id);
    this.access = access;
    return changed;
  }

  sendButton(index, down) {
    if (index < retroPadButtons.length) this.button("button-" + index, retroPadButtons[index], down);
  }

  moveStick(axis, value) {
    if (axis < 0 || !Number.isFinite(value)) return;
    const magnitude = Math.min(1, Math.abs(value));
    const analog = Math.sign(value) * Math.round(Math.max(0, (magnitude - 0.2) / 0.8) * 32767);
    if (analog !== this.axisValues[axis]) {
      this.axisValues[axis] = analog;
      this.axis(axis, analog);
    }
    if (axis > 1) return;
    // Also drive the D-pad for digital-only games. Separate engage/release
    // thresholds keep a slightly drifting stick from repeatedly tapping a direction.
    const previous = this.directions[axis];
    let direction = 0;
    if (magnitude >= 0.55) direction = Math.sign(value);
    else if (previous * value > 0.35) direction = previous;
    if (direction === previous) return;
    const negative = axis === 0 ? 6 : 4;
    const positive = axis === 0 ? 7 : 5;
    const source = "stick-" + axis;
    if (previous) this.button(source, previous < 0 ? negative : positive, false);
    if (direction) this.button(source, direction < 0 ? negative : positive, true);
    this.directions[axis] = direction;
  }
}
