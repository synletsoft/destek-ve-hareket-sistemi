import { Spherical, Vector3 } from "three";

// Mouse drags and wheel zoom stay with OrbitControls. Read touchscreen contacts
// directly, including when Windows also reports a mouse on a large display.
export function bindModelInput(canvas, controls, { pick, reset }) {
  const camera = controls.object;
  const contacts = new Map();
  const offset = new Vector3();
  const spherical = new Spherical();
  let tap = null;
  let lastTap = null;

  function pan(dx, dy) {
    const scale = 2 * camera.position.distanceTo(controls.target) *
      Math.tan(camera.fov * Math.PI / 360) / Math.max(1, canvas.clientHeight);
    offset.set(-dx * scale, dy * scale, 0).applyQuaternion(camera.quaternion);
    controls.target.add(offset);
    camera.position.add(offset);
  }

  function zoom(factor) {
    offset.subVectors(camera.position, controls.target).multiplyScalar(factor);
    offset.clampLength(controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset);
  }

  function rotate(dx, dy) {
    const speed = 2 * Math.PI * controls.rotateSpeed / Math.max(1, canvas.clientHeight);
    spherical.setFromVector3(offset.subVectors(camera.position, controls.target));
    spherical.theta -= dx * speed;
    spherical.phi -= dy * speed;
    spherical.makeSafe();
    camera.position.copy(controls.target).add(offset.setFromSpherical(spherical));
  }

  function ownTouch(event) {
    // Only handle touch here. Otherwise OrbitControls would apply the same move twice.
    if (event.pointerType !== "touch") return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  }

  canvas.addEventListener("pointerdown", event => {
    const touch = ownTouch(event);
    if (!controls.enabled) return;
    const { pointerId: id, clientX: x, clientY: y } = event;
    if (touch) {
      if (!contacts.size) controls.dispatchEvent({ type: "start" });
      canvas.setPointerCapture(id);
      contacts.set(id, { x, y });
    }
    const primary = event.button === 0 && !event.ctrlKey && !event.shiftKey && !event.metaKey;
    const singlePointer = touch ? contacts.size === 1 : contacts.size === 0;
    tap = primary && singlePointer
      ? { id, x, y, time: performance.now(), tolerance: touch ? 9 : 5 }
      : null;
    if (!tap) lastTap = null;
  }, true);

  canvas.addEventListener("pointermove", event => {
    const { pointerId: id, clientX: x, clientY: y } = event;
    if (tap?.id === id && Math.hypot(x - tap.x, y - tap.y) > tap.tolerance) {
      tap = lastTap = null;
    }
    if (!ownTouch(event) || !controls.enabled) return;
    const point = contacts.get(id);
    if (!point || tap) return;
    const dx = x - point.x, dy = y - point.y;
    if (contacts.size === 1) {
      rotate(dx, dy);
    } else if (contacts.size === 2) {
      const [first, second] = contacts.values();
      const other = point === first ? second : first;
      const before = Math.hypot(point.x - other.x, point.y - other.y);
      const after = Math.hypot(x - other.x, y - other.y);
      if (before > 6 && after > 6) zoom(before / after);
      pan(dx * .5, dy * .5);
    }
    point.x = x;
    point.y = y;
    controls.update();
  }, true);

  function finish(event) {
    const touch = ownTouch(event);
    const { pointerId: id, clientX: x, clientY: y, pointerType: type } = event;
    if (touch && contacts.delete(id) && !contacts.size) controls.dispatchEvent({ type: "end" });
    if (tap?.id !== id) return;
    const start = tap;
    tap = null;
    const now = performance.now();
    if (event.type !== "pointerup" || !controls.enabled || now - start.time > 650 ||
        Math.hypot(x - start.x, y - start.y) > start.tolerance) {
      lastTap = null;
      return;
    }
    if (lastTap?.type === type && now - lastTap.time < 400 &&
        Math.hypot(x - lastTap.x, y - lastTap.y) < (touch ? 26 : 9)) {
      lastTap = null;
      reset();
    } else {
      lastTap = { x, y, type, time: now };
      pick(event);
    }
  }

  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(name, finish, true);
  }
  canvas.addEventListener("dblclick", event => event.preventDefault());
  canvas.addEventListener("contextmenu", event => event.preventDefault());
  window.addEventListener("blur", () => {
    tap = lastTap = null;
    if (contacts.size) controls.dispatchEvent({ type: "end" });
    contacts.clear();
  });

  function step(action) {
    tap = lastTap = null;
    controls.dispatchEvent({ type: "start" });
    action();
    controls.update();
    controls.dispatchEvent({ type: "end" });
  }

  // Precision touchpads use Ctrl+wheel for pinch. Pass it and vertical scroll
  // to OrbitControls, while horizontal swipes and Shift+scroll move the model.
  canvas.addEventListener("wheel", event => {
    if (!controls.enabled) return;
    tap = lastTap = null;
    event.preventDefault();
    if (contacts.size) {
      event.stopImmediatePropagation();
      return;
    }
    if (event.ctrlKey || (!event.shiftKey && Math.abs(event.deltaX) <= Math.abs(event.deltaY))) return;
    event.stopImmediatePropagation();
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
    step(() => pan(-event.deltaX * scale, -event.deltaY * scale));
  }, { capture: true, passive: false });

  // A mirrored display may send just one mouse pointer and no pinch events.
  for (const button of document.querySelectorAll("[data-camera-step]")) {
    button.addEventListener("click", () => {
      const [dx, dy, factor] = button.dataset.cameraStep.split(",").map(Number);
      const pixels = .1 * Math.min(canvas.clientWidth, canvas.clientHeight);
      step(() => factor ? zoom(factor) : pan(dx * pixels, dy * pixels));
    });
  }
}
