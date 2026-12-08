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
    disconnect: () => events.push(["disconnect"])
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

test("standard button positions reach RetroPad once per press and release", () => {
  const pad = controller(2, "1P");
  const { tick } = fixture(() => [null, null, pad]);
  assert.deepEqual(tick(), [["status", "connected", "1P"]]);
  const expected = [8, 0, 9, 1, 10, 11, 12, 13, 2, 3, 14, 15, 4, 5, 6, 7];
  pad.buttons.forEach((button, index) => {
    button.pressed = true;
    const press = expected[index] === undefined ? [] : [["button", "button-" + index, expected[index], true]];
    assert.deepEqual(tick(), press);
    assert.deepEqual(tick(), []);
    button.pressed = false;
    assert.deepEqual(tick(), press.map(([type, source, key]) => [type, source, key, false]));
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
    ["axis", 0, -32767], ["button", "stick-0", 6, true],
    ["axis", 1, 32767], ["button", "stick-1", 5, true],
    ["axis", 2, 32767], ["axis", 3, -32767]
  ]);
  pad.axes[0] = -0.45;
  assert.deepEqual(tick().map(event => event[0]), ["axis"]);
  pad.axes[0] = 1;
  assert.deepEqual(tick(), [["axis", 0, 32767], ["button", "stick-0", 6, false], ["button", "stick-0", 7, true]]);
  pad.axes[0] = 0;
  assert.deepEqual(tick(), [["axis", 0, 0], ["button", "stick-0", 7, false]]);
});

test("1P stays assigned until disconnect and recovers when browser access returns", () => {
  const generic = controller(0, "raw", "");
  const first = controller(2, "first");
  const next = controller(1, "next");
  let slots = [generic];
  let blocked = false;
  const { tick, reader } = fixture(() => {
    if (blocked) throw new Error("gamepad access denied");
    return slots;
  });
  assert.deepEqual(tick(), [["status", "unmapped", undefined]]);
  slots = [generic, null, first];
  assert.deepEqual(tick(), [["status", "connected", "first"]]);
  slots[1] = next;
  next.buttons[9].pressed = true;
  assert.deepEqual(tick(), []);
  slots[2] = null;
  assert.deepEqual(tick(), [["disconnect"], ["status", "connected", "next"]]);
  // A device may disconnect and reuse the same slot and ID between two polls.
  reader.deviceDisconnected(next);
  assert.deepEqual(tick(), [["disconnect"], ["status", "waiting", undefined], ["status", "connected", "next"]]);
  blocked = true;
  assert.deepEqual(tick(), [["disconnect"], ["status", "blocked", undefined]]);
  blocked = false;
  slots = [];
  reader.resume();
  assert.deepEqual(tick(), [["status", "waiting", undefined]]);
});
