const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function controller(index, id, mapping = "standard") {
  return {
    index, id, mapping, connected: true, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false }))
  };
}

function fixture(getGamepads) {
  const events = [];
  let frame;
  const context = vm.createContext({
    window: {}, document: { hidden: false }, navigator: { getGamepads },
    requestAnimationFrame(callback) { frame = callback; return 1; },
    cancelAnimationFrame() { frame = null; }
  });
  for (const file of ["vendor/emulatorjs/gamepad.js", "gamepad-input.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context);
  }
  const Reader = vm.runInContext("PlayerGamepad", context);
  const reader = new Reader({
    button: (...args) => events.push(["button", ...args]),
    axis: (...args) => events.push(["axis", ...args]),
    status: (...args) => events.push(["status", ...args]),
    disconnect: player => events.push(["disconnect", player])
  });
  function tick() {
    assert.ok(frame, "reader scheduled the next frame");
    const callback = frame;
    frame = null;
    callback();
    return events.splice(0);
  }
  return { tick, reader };
}

test("two identical pads can press and release every RetroPad button independently", () => {
  const first = controller(2, "Standard Controller");
  const second = controller(4, "Standard Controller");
  const { tick } = fixture(() => [null, null, first, null, second]);
  assert.deepEqual(tick(), [["status", 0, "connected", first.id], ["status", 1, "connected", second.id]]);
  const expected = [8, 0, 9, 1, 10, 11, 12, 13, 2, 3, 14, 15, 4, 5, 6, 7];
  first.buttons.forEach((button, index) => {
    button.pressed = true;
    second.buttons[index].pressed = true;
    const change = (port, down) => expected[index] === undefined ? [] : [["button", port, "button-" + index, expected[index], down]];
    assert.deepEqual(tick(), [...change(0, true), ...change(1, true)]);
    assert.deepEqual(tick(), []);
    button.pressed = false;
    assert.deepEqual(tick(), change(0, false));
    second.buttons[index].pressed = false;
    assert.deepEqual(tick(), change(1, false));
  });
});

test("sticks report analog travel, suppress drift, and release digital directions on reversal", () => {
  const pad = controller(0, "1P");
  const { tick } = fixture(() => [pad]);
  tick();
  pad.axes = [0.15, -0.1, 0, 0];
  assert.deepEqual(tick(), []);
  pad.axes = [-1, 1, 1, -1];
  assert.deepEqual(tick(), [
    ["axis", 0, 0, -32767], ["button", 0, "stick-0", 6, true],
    ["axis", 0, 1, 32767], ["button", 0, "stick-1", 5, true],
    ["axis", 0, 2, 32767], ["axis", 0, 3, -32767]
  ]);
  pad.axes[0] = -0.45;
  assert.deepEqual(tick().map(event => event[0]), ["axis"]);
  pad.axes[0] = 1;
  assert.deepEqual(tick(), [["axis", 0, 0, 32767], ["button", 0, "stick-0", 6, false], ["button", 0, "stick-0", 7, true]]);
  pad.axes[0] = 0;
  assert.deepEqual(tick(), [["axis", 0, 0, 0], ["button", 0, "stick-0", 7, false]]);
});

test("unplugging 1P keeps 2P's buttons, stick and port even when a browser slot is reused", () => {
  const first = controller(3, "first");
  const second = controller(1, "second");
  const slots = [null, null, null, first];
  const { tick, reader } = fixture(() => slots);
  tick();
  slots[1] = second; // A newly connected pad can have a lower browser index than 1P.
  assert.deepEqual(tick(), [["status", 1, "connected", second.id]]);
  first.axes[0] = -1;
  second.axes[0] = 1;
  second.buttons[9].pressed = true;
  assert.deepEqual(tick(), [
    ["axis", 1, 0, 32767], ["button", 1, "stick-0", 7, true], ["button", 1, "button-9", 3, true],
    ["axis", 0, 0, -32767], ["button", 0, "stick-0", 6, true]
  ]);
  slots[3] = null;
  assert.deepEqual(tick(), [["disconnect", 0], ["status", 0, "waiting", undefined]]);
  slots[3] = first;
  assert.deepEqual(tick(), [["status", 0, "connected", first.id]]);
  second.axes[0] = 0;
  second.buttons[9].pressed = false;
  assert.deepEqual(tick(), [["axis", 1, 0, 0], ["button", 1, "stick-0", 7, false], ["button", 1, "button-9", 3, false]]);
  // A disconnect event can be followed by the same device before the next poll.
  reader.deviceDisconnected(second);
  assert.deepEqual(tick(), [["disconnect", 1], ["status", 1, "connected", second.id]]);
  slots[1] = controller(1, "replacement");
  assert.deepEqual(tick(), [["disconnect", 1], ["status", 1, "connected", "replacement"]]);
});

test("handles nonstandard pads, excess devices and loss of access without shifting a connected player", () => {
  const generic = controller(0, "raw", "");
  const first = controller(2, "first");
  const next = controller(1, "next");
  let slots = [generic];
  let blocked = false;
  const { tick, reader } = fixture(() => {
    if (blocked) throw new Error("gamepad access denied");
    return slots;
  });
  assert.deepEqual(tick(), [["status", 0, "unmapped", undefined], ["status", 1, "unmapped", undefined]]);
  slots = [generic, null, first];
  assert.deepEqual(tick(), [["status", 0, "connected", first.id]]);
  slots[1] = next;
  assert.deepEqual(tick(), [["status", 1, "connected", next.id]]);
  const extra = controller(3, "third");
  slots[3] = extra;
  extra.buttons[9].pressed = true;
  assert.deepEqual(tick(), []);
  slots[2] = null;
  assert.deepEqual(tick(), [["disconnect", 0], ["status", 0, "connected", extra.id]]);
  blocked = true;
  assert.deepEqual(tick(), [["disconnect", 0], ["disconnect", 1], ["status", 0, "blocked", undefined], ["status", 1, "blocked", undefined]]);
  blocked = false;
  slots = [];
  reader.resume();
  assert.deepEqual(tick(), [["status", 0, "waiting", undefined], ["status", 1, "waiting", undefined]]);
});
