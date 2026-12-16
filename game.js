"use strict";

const canvas = document.querySelector("#game");
const ui = Object.fromEntries([
  "stage", "sound", "sound-label", "restart", "pause", "pause-icon", "timer",
  "zone-name", "checkpoint-toast", "overlay", "overlay-kicker",
  "overlay-title", "overlay-caption", "hero-briefing", "primary", "new-game", "distance",
  "track-fill", "speed", "speed-meter", "speed-limit", "speed-limit-output", "best-time",
  "fullscreen", "fullscreen-label", "camera", "camera-label", "camera-help",
  "sky-view", "sky-credit", "level-music", "choose-music", "music-file", "reset-music", "music-status",
  "respawn", "coin-count", "strength-count", "strength-meter", "render-error",
  "route-map", "route-map-toggle", "route-map-label", "map-legend", "map-canvas",
  "mouse-steering", "mouse-label", "boost-status", "level-badge",
  "levels-button", "choose-level", "level-board", "level-grid", "level-card",
  "shop", "shop-dialog", "shop-items", "shop-status", "shop-balance", "shop-points",
  "stations", "stations-list", "pad-status", "inventory"
].map(id => [id, document.getElementById(id)]));
let stations = [];
let milestones = [];
const controls = [...document.querySelectorAll("[data-control]")];
const meterSegments = Array.from({ length: 18 }, () => ui["speed-meter"].appendChild(document.createElement("span")));

const PRACTICE_SPEED = 210;
const CAMPAIGN_SPEED = 365;
const BOOST_EXTRA_SPEED = 50;
const BOOST_DURATION = 3.5;
const GRAVITY = 970;
const MAX_STRENGTH = 5;
const CITY_SURGE_LEAD = 1480;
const EFFECTS_VOLUME = .22;
const strengthSegments = Array.from({ length: MAX_STRENGTH }, () => ui["strength-meter"].appendChild(document.createElement("span")));
const TUNNEL_LANE_LIMIT = 99;
const BEST_TIME_KEY = "lava-launch-level-best-";
const levels = buildLevels();

const heldKeys = new Map();
const heldPointers = new Map();
const heldActivations = new Map();
let game;
let scene;
const driveView = { yaw: .24, pitch: .52 };
const view = { inspect: false, sky: false, ...driveView, distance: 180, skyYaw: 0, skyPitch: .34 };
let lookPointer;
let lastMouse;
let mouseTurn = 0;
let mouseTurnTime = 0;
let lastSteeringX = null;
let mouseSteering = readSetting("lava-launch-mouse") !== "off";
let mapExpanded = false;
let routeMap;
let course;
let levelIndex = 0;
const gamepadButtons = new Set();
let padSteer = 0;
let padGas = 0;
let padBrake = 0;
let gamepadIndex = null;
let padJump = false;
let padMenu = false;
let sceneTime = 0;
let rumble = 0;
let audio;
let effectsMix;
let sound = readSetting("lava-launch-sound") !== "off";
const levelMusic = ui["level-music"];
const gameTrack = levelMusic.getAttribute("src");
levelMusic.volume = .38;
let customMusicURL;
let musicBlocked = false;
let best = Infinity;
let speedSetting = Number(ui["speed-limit"].value) / 100;
const garage = createGarage({
  dialog: ui["shop-dialog"], balanceLabel: ui["shop-balance"], shopLabel: ui["shop-points"],
  list: ui["shop-items"], status: ui["shop-status"], applyPaint: color => scene?.setPaint(color),
  load: readSetting, save: saveSetting
});

const range = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (from, to, t) => from + (to - from) * t;
function readSetting(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function saveSetting(key, value) {
  try { localStorage.setItem(key, value); } catch { /* The game still works with storage disabled. */ }
}

function formatTime(seconds) {
  const deciseconds = Math.floor(seconds * 10);
  const minutes = String(Math.floor(deciseconds / 600)).padStart(2, "0");
  const secs = String(Math.floor(deciseconds / 10) % 60).padStart(2, "0");
  return minutes + ":" + secs + "." + deciseconds % 10;
}

function resize() {
  const { width, height } = ui.stage.getBoundingClientRect();
  if (width && height) scene?.resize(width, height);
}

function bootAudio() {
  if (!sound) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    audio ??= new Audio();
    if (!effectsMix) {
      effectsMix = audio.createGain();
      effectsMix.gain.value = EFFECTS_VOLUME;
      effectsMix.connect(audio.destination);
    }
    if (audio.state === "suspended") audio.resume().catch(() => {});
  } catch { /* Sound is optional. */ }
}

function tone(from, to, duration, volume, wave = "triangle") {
  if (!sound || !effectsMix || audio.state !== "running") return;
  const start = audio.currentTime;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = wave;
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
  oscillator.connect(gain).connect(effectsMix);
  oscillator.start(start);
  oscillator.stop(start + duration);
}

function updateSound() {
  const label = !sound ? "Sound off" : musicBlocked ? "Play music" : "Sound on";
  ui.sound.setAttribute("aria-pressed", String(sound && !musicBlocked));
  ui.sound.setAttribute("aria-label", label);
  ui.sound.title = label;
  ui["sound-label"].textContent = label;
  effectsMix?.gain.setTargetAtTime(sound ? EFFECTS_VOLUME : 0, audio.currentTime, .018);
}

function syncMusic() {
  if (!sound) {
    levelMusic.pause();
  } else if (levelMusic.paused) {
    levelMusic.play().catch(error => {
      if (sound && levelMusic.paused && error.name === "NotAllowedError") {
        musicBlocked = true;
        updateSound();
      }
    });
  }
}

function tryMusicFromInput(event) {
  if (!event.composedPath().includes(ui.sound)) syncMusic();
}

function chooseMusic(file) {
  const previous = customMusicURL;
  customMusicURL = file ? URL.createObjectURL(file) : undefined;
  levelMusic.src = customMusicURL ?? gameTrack;
  if (previous) URL.revokeObjectURL(previous);
  ui["reset-music"].hidden = !file;
  ui["music-status"].hidden = !file;
  ui["music-status"].textContent = file?.name ?? "";
  syncMusic();
}

function updateBest() {
  ui["best-time"].textContent = Number.isFinite(best) ? "Best time " + formatTime(best) : "Best time —";
}

function speedLimit(boosted = false) {
  const base = course.practice ? PRACTICE_SPEED : CAMPAIGN_SPEED + (Math.min(course.level, 6) - 2) * 14;
  return (base + (boosted ? BOOST_EXTRA_SPEED : 0)) * speedSetting;
}

function bestTimeKey(level) {
  return BEST_TIME_KEY + level.level + "-manual";
}

function readBestTime(level) {
  const seconds = Number(readSetting(bestTimeKey(level)));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : Infinity;
}

function levelLabel(level) {
  return level.meters >= 1000 ? (level.meters / 1000).toFixed(1) + " km" : level.meters + " m";
}

function setupStationMarkers() {
  const last = course.checkpoints.length - 1;
  const count = Math.min(7, course.checkpoints.length);
  const indices = Array.from({ length: count }, (_, i) => Math.round(i * last / Math.max(1, count - 1)));
  milestones = [...indices.map(index => course.checkpoints[index]), course.finish];
  stations = [...indices.map(index => index ? "CP " + index : "Start"), "Finish"].map(label => {
    const station = document.createElement("li");
    const dot = document.createElement("span");
    dot.className = "station-dot";
    dot.setAttribute("aria-hidden", "true");
    station.append(dot, label);
    return station;
  });
  ui.stations.style.setProperty("--station-count", String(stations.length));
  ui["stations-list"].replaceChildren(...stations);
}

function loadLevel(index) {
  if (!Number.isInteger(index) || index < 0 || index >= levels.length) return false;
  if (mapExpanded) toggleRouteMap();
  if (view.inspect) toggleInspection();
  if (view.sky) setSkyView(false);
  scene?.dispose();
  scene = null;
  course = levels[index];
  levelIndex = index;
  best = readBestTime(course);
  game = makeGame("ready");
  routeMap = createRouteMap(ui["map-canvas"], course.route, course.checkpoints, course.boosts, START, course.finish, course.movingHazards);
  Object.assign(view, driveView);
  sceneTime = 0;
  rumble = 0;
  setupStationMarkers();
  setMode("ready");
  ui["hero-briefing"].textContent = course.mission ?? "";
  ui["sky-view"].hidden = !course.solar;
  setText(ui["level-badge"], "L" + course.level);
  ui.inventory.hidden = course.practice;
  for (const button of controls) {
    if (button.dataset.control === "jump") button.hidden = button.disabled = course.practice;
  }
  overlay("LEVEL " + course.level + " · " + levelLabel(course).toUpperCase(), course.name, course.note, "Start run");
  try {
    scene = createRaceScene(canvas, { ...course, START, groundAt, movingHazardPose });
    scene.setPaint(garage.paint());
    resize();
  } catch (error) {
    console.error(error);
  }
  ui["render-error"].hidden = Boolean(scene);
  ui.primary.disabled = ui.camera.disabled = ui["sky-view"].disabled = !scene;
  updateBest();
  updateHud();
  return Boolean(scene);
}

function enterFullscreen() {
  if (!document.fullscreenElement && document.fullscreenEnabled) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else enterFullscreen();
  if (game.mode === "running") ui.stage.focus({ preventScroll: true });
}

function updateFullscreen() {
  const active = Boolean(document.fullscreenElement);
  const label = active ? "Exit fullscreen" : "Fullscreen";
  ui.fullscreen.hidden = !document.fullscreenEnabled;
  ui.fullscreen.setAttribute("aria-pressed", String(active));
  ui.fullscreen.setAttribute("aria-label", label);
  ui.fullscreen.title = label + " (F)";
  ui["fullscreen-label"].textContent = label;
}

function makeGame(mode, saved = null, elapsed = 0, shatters = 0, cityFloods = new Map()) {
  const checkpoint = saved ?? { index: 0, strength: 0, coins: new Set(), boosts: new Set() };
  const x = course.checkpoints[checkpoint.index];
  return {
    mode, x, z: 0, lane: 0, lateral: 0, steer: 0, spin: 0,
    velocity: 0, heading: course.route.sample(x).heading,
    vertical: 0, angle: 0, grounded: true, seesaw: 0, tiltDeck: null, elapsed,
    checkpoint, zoneIndex: course.zones.findLastIndex(zone => x >= zone.x), shatters,
    toast: 0, message: "", particles: [],
    collectedCoins: new Set(checkpoint.coins),
    strength: checkpoint.strength, invulnerable: 0, recovery: null, respawnIn: 0,
    collectedBoosts: new Set(checkpoint.boosts), boost: 0, boosting: false, hazardContacts: new Set(),
    edgeFall: null, crashNotice: null, cityFloods
  };
}

function announce(message, duration = 1.55) {
  game.message = message;
  game.toast = duration;
}

function overlay(kicker, title, caption, primary) {
  ui["overlay-kicker"].textContent = kicker;
  ui["overlay-title"].textContent = title;
  ui["overlay-caption"].textContent = caption;
  ui.primary.innerHTML = primary + ' <span aria-hidden="true">→</span>';
  ui.overlay.hidden = false;
}

function setMode(mode) {
  game.mode = mode;
  ui.overlay.hidden = view.inspect || mode === "running";
  ui["hero-briefing"].hidden = mode !== "ready" || !course.mission;
  ui.pause.disabled = !["running", "paused"].includes(mode);
  ui.restart.disabled = mode === "ready";
  ui["new-game"].hidden = !(mode === "paused" || levelIndex > 0 &&
    (mode === "ready" || mode === "finished"));
  ui.respawn.disabled = !["running", "paused", "crashed"].includes(mode);
  ui.pause.setAttribute("aria-label", mode === "paused" ? "Resume" : "Pause");
  ui["pause-icon"].textContent = mode === "paused" ? "▶" : "Ⅱ";
  if (mode !== "running") clearControls();
}

function start(continueRun = false) {
  if (!scene) return;
  bootAudio();
  if (mapExpanded) toggleRouteMap();
  if (view.inspect) toggleInspection();
  if (view.sky) setSkyView(false);
  clearControls();
  game = makeGame("running", continueRun ? game.checkpoint : null,
    continueRun ? game.elapsed : 0, continueRun ? game.shatters : 0,
    continueRun ? game.cityFloods : undefined);
  if (!continueRun && course.mission) announce(course.mission, 5.8);
  else announce(game.checkpoint.index === 0 ? "Hold accelerate to drive" : "Checkpoint · hold accelerate");
  rumble = 0;
  setMode("running");
  ui.stage.focus({ preventScroll: true });
  tone(180, 430, .24, .09);
  updateHud();
}

function togglePause() {
  if (mapExpanded) { toggleRouteMap(); return; }
  if (view.inspect) { toggleInspection(); return; }
  if (view.sky) setSkyView(false);
  if (game.mode === "running") {
    setMode("paused");
    overlay("STUNT RUN", "Paused", "Your run is on hold.", "Resume");
    ui.primary.focus({ preventScroll: true });
  } else if (game.mode === "paused") {
    setMode("running");
    ui.stage.focus({ preventScroll: true });
  }
  updateHud();
}

function crash(title, caption) {
  const fall = game.edgeFall;
  game.shatters += 1;
  burst(game.x, game.z + 15, game.lane, fall ? 55 : 35, "#ff9b5e", fall ? 320 : 240, fall);
  game.velocity = 0;
  game.respawnIn = fall ? 2.05 : 1.45;
  rumble = fall ? .52 : .28;
  setMode("crashed");
  tone(122, 32, .44, .16, "sawtooth");
  if (fall) {
    game.crashNotice = { title, caption };
    ui.overlay.hidden = true;
  } else showCrash(title, caption);
}

function showCrash(title, caption) {
  overlay("RESPAWNING", title, caption, "Respawn now");
  if (ui.stage.contains(document.activeElement) || document.activeElement === document.body) {
    ui.primary.focus({ preventScroll: true });
  }
}

function takeHit(title, caption) {
  if (game.invulnerable > 0) return true;
  if (!game.strength) { crash(title, caption); return false; }
  game.strength -= 1;
  game.invulnerable = 1.05;
  game.velocity *= .64;
  rumble = .19;
  announce("Armor absorbed the hit");
  burst(game.x, game.z + 15, game.lane, 19, "#58defd", 170);
  tone(370, 130, .22, .09, "triangle");
  return true;
}

function complete() {
  if (game.mode !== "running") return;
  game.x = course.finish;
  const isBest = game.elapsed < best;
  if (isBest) {
    best = game.elapsed;
    saveSetting(bestTimeKey(course), String(best));
    updateBest();
  }
  game.velocity = 0;
  setMode("finished");
  tone(330, 620, .24, .10);
  setTimeout(() => { if (game.mode === "finished") tone(620, 880, .32, .09); }, 150);
  const finalLevel = levelIndex === levels.length - 1;
  const earned = garage.reward(course.level);
  const campaignCleared = finalLevel && levels.every(level =>
    garage.hasCleared(level.level) || Number.isFinite(readBestTime(level)));
  const summary = formatTime(game.elapsed) + (game.shatters ? " · Respawns: " + game.shatters : " · Clean run") +
    (earned ? " · +" + number.format(earned) + " points" : "");
  overlay(isBest ? "NEW BEST TIME" : "LEVEL COMPLETE", campaignCleared ? "Campaign cleared!" : course.name + " cleared",
    summary, finalLevel ? "Open shop" : course.level === 8 ? "Enter cave" : "Next level");
  if (finalLevel) {
    ui["hero-briefing"].textContent = "Nova sends the evacuation route to Earth. The city has a way home.";
    ui["hero-briefing"].hidden = false;
  }
  ui.primary.focus({ preventScroll: true });
}

function isHeld(control, includeGamepad = true) {
  return (includeGamepad && gamepadButtons.has(control)) || heldActivations.has(control) ||
    [...heldKeys.values(), ...heldPointers.values()].includes(control);
}

function updateControls() {
  for (const button of controls) button.classList.toggle("held", isHeld(button.dataset.control));
}

function clearControls() {
  heldKeys.clear();
  heldPointers.clear();
  for (const timeout of heldActivations.values()) clearTimeout(timeout);
  heldActivations.clear();
  gamepadButtons.clear();
  padSteer = padGas = padBrake = 0;
  clearMouseSteering();
  updateControls();
}

function clearMouseSteering() {
  mouseTurn = 0;
  mouseTurnTime = 0;
  lastSteeringX = null;
}

function action() {
  if (mapExpanded) { toggleRouteMap(); return; }
  if (view.inspect) { toggleInspection(); return; }
  if (game.mode === "ready") enterFullscreen();
  if (game.mode === "paused") togglePause();
  else if (game.mode === "finished") {
    if (levelIndex === levels.length - 1) openShop();
    else if (loadLevel(levelIndex + 1)) start();
  }
  else if (game.mode !== "running") start(game.mode === "crashed");
}

function openShop() {
  if (mapExpanded) toggleRouteMap();
  if (game.mode === "running" && !view.inspect) togglePause();
  clearControls();
  garage.open();
}

function openLevelBoard() {
  const board = ui["level-board"];
  if (board.open) return;
  if (mapExpanded) toggleRouteMap();
  if (game.mode === "running" && !view.inspect) togglePause();
  clearControls();
  ui["level-grid"].replaceChildren(...levels.map((level, index) => {
    const card = ui["level-card"].content.cloneNode(true);
    const button = card.querySelector("button");
    const accent = level.level >= 9 ? "#d5a8f6" : level.level >= 7 ? "#ffad76" : "#82dedb";
    button.style.setProperty("--course-accent", accent);
    if (index === levelIndex) button.setAttribute("aria-current", "true");
    card.querySelector(".level-card-number").textContent = "Level " + level.level;
    card.querySelector(".level-card-name").textContent = level.name;
    card.querySelector(".level-card-distance").textContent = levelLabel(level);
    const record = readBestTime(level);
    if (Number.isFinite(record)) card.querySelector(".level-card-best").textContent = "Best " + formatTime(record);
    drawRoutePreview(card.querySelector("canvas"), level.route, accent);
    button.addEventListener("click", () => {
      board.close();
      if (!loadLevel(index)) return;
      enterFullscreen();
      start();
    });
    return card;
  }));
  board.showModal();
  board.scrollTop = 0;
}

function newGame() {
  if (loadLevel(0)) ui.primary.focus({ preventScroll: true });
}

function hop() {
  if (course.practice || view.inspect || game.mode !== "running" || !game.grounded) return;
  game.grounded = false;
  game.vertical = 325;
  burst(game.x - 42, game.z, game.lane, 8, "#ffb18a", 110);
  tone(200, 430, .16, .065);
}

function driveInput(control) {
  if (view.inspect || view.sky || mapExpanded) return;
  if (control === "left" || control === "right") clearMouseSteering();
  if (control === "gas" && game.mode === "ready") start();
  if (control === "jump") hop();
}

const keyControls = {
  ArrowUp: "gas", KeyW: "gas", ArrowDown: "brake", KeyS: "brake",
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", Space: "jump"
};

function toggleInspection() {
  if (!scene) return;
  if (mapExpanded) toggleRouteMap();
  if (view.sky) setSkyView(false);
  view.inspect = !view.inspect;
  Object.assign(view, view.inspect ? { yaw: 1.12, pitch: .22, distance: 160 } : driveView);
  lastMouse = null;
  clearControls();
  ui.camera.setAttribute("aria-pressed", String(view.inspect));
  const label = view.inspect ? "Return to track" : "Inspect car";
  ui.camera.setAttribute("aria-label", label);
  ui["camera-label"].textContent = label;
  ui["camera-help"].hidden = !view.inspect;
  ui.stage.classList.toggle("inspecting", view.inspect);
  ui.overlay.hidden = view.inspect || game.mode === "running" || Boolean(game.crashNotice);
  if (!view.inspect && !ui.overlay.hidden) ui.primary.focus({ preventScroll: true });
  else ui.stage.focus({ preventScroll: true });
}

function setSkyView(active) {
  view.sky = active;
  if (active) {
    view.skyYaw = 0;
    view.skyPitch = .34;
  }
  lastMouse = null;
  clearControls();
  ui.stage.classList.toggle("looking-sky", active);
  ui["sky-view"].setAttribute("aria-pressed", String(active));
  ui["sky-view"].textContent = active ? "Back to road" : "Look up";
  ui["sky-credit"].hidden = !active;
}

function toggleSkyView() {
  if (!scene || !course.solar || view.inspect || mapExpanded) return;
  setSkyView(!view.sky);
  ui.stage.focus({ preventScroll: true });
}

function toggleRouteMap() {
  if (view.inspect) return;
  if (view.sky) setSkyView(false);
  mapExpanded = !mapExpanded;
  clearControls();
  ui.stage.classList.toggle("map-open", mapExpanded);
  ui["route-map"].classList.toggle("expanded", mapExpanded);
  ui["route-map-toggle"].setAttribute("aria-expanded", String(mapExpanded));
  ui["route-map-label"].textContent = mapExpanded ? "Full route · Close map" : "Route map";
  ui["map-legend"].hidden = !mapExpanded;
  if (mapExpanded) ui["route-map-toggle"].focus({ preventScroll: true });
  else (game.mode === "running" ? ui.stage : ui.primary).focus({ preventScroll: true });
}

function updateMouseToggle() {
  ui["mouse-steering"].setAttribute("aria-pressed", String(mouseSteering));
  ui["mouse-label"].textContent = mouseSteering ? "Mouse on" : "Mouse off";
}

function readGamepad() {
  let controller;
  try {
    controller = Array.from(navigator.getGamepads?.() ?? []).find(pad => pad?.connected);
  } catch { /* Embedded browsers can disable hardware gamepads. */ }
  const index = controller?.index ?? null;
  if (index !== gamepadIndex) {
    gamepadIndex = index;
    ui["pad-status"].textContent = controller ? "PAD LINKED" : "GAMEPAD";
    ui["pad-status"].classList.toggle("connected", Boolean(controller));
  }
  if (!controller) {
    if (gamepadButtons.size || padSteer) {
      gamepadButtons.clear();
      padSteer = padGas = padBrake = 0;
      updateControls();
    }
    padJump = padMenu = false;
    return;
  }
  const pressed = i => Boolean(controller.buttons[i]?.pressed || controller.buttons[i]?.value > .42);
  const pedal = (trigger, direction) => {
    const value = controller.buttons[trigger]?.value ?? 0;
    return pressed(direction) ? 1 : range((value - .06) / .94, 0, 1);
  };
  const jump = pressed(0);
  const gas = pedal(7, 12);
  const brake = pedal(6, 13);
  const menu = pressed(9);
  const startMenu = menu && !padMenu;
  const startJump = jump && !padJump;
  padMenu = menu;
  padJump = jump;
  if (ui["shop-dialog"].open || ui["level-board"].open) return;
  if (startMenu) {
    if (view.inspect || mapExpanded || ["running", "paused"].includes(game.mode)) togglePause();
    else action();
  }
  gamepadButtons.clear();
  padSteer = padGas = padBrake = 0;
  if (!view.inspect && !view.sky && !mapExpanded && game.mode === "ready" && gas) start();
  if (!view.inspect && !view.sky && !mapExpanded && game.mode === "running") {
    const axis = controller.axes[0] ?? 0;
    padSteer = (pressed(15) ? 1 : 0) - (pressed(14) ? 1 : 0) || (Math.abs(axis) > .17 ? axis : 0);
    if (padSteer) {
      gamepadButtons.add(padSteer < 0 ? "left" : "right");
      clearMouseSteering();
    }
    padGas = gas;
    padBrake = brake;
    if (gas) gamepadButtons.add("gas");
    if (brake) gamepadButtons.add("brake");
    if (jump && !course.practice) gamepadButtons.add("jump");
    if (startJump) hop();
  }
  updateControls();
}

function rotateView(dx, dy) {
  if (view.sky) {
    view.skyYaw = (view.skyYaw + dx * .008) % (Math.PI * 2);
    view.skyPitch = range(view.skyPitch + dy * .008, -.56, 1.44);
    return;
  }
  view.yaw = (view.yaw + dx * .008) % (Math.PI * 2);
  view.pitch = range(view.pitch + dy * .008, view.inspect ? -1.46 : .09, 1.32);
}

canvas.addEventListener("pointerdown", event => {
  if (event.button !== 0 || mapExpanded) return;
  clearMouseSteering();
  lookPointer = event.pointerId;
  lastMouse = [event.clientX, event.clientY];
  canvas.setPointerCapture(event.pointerId);
  ui.stage.classList.add("looking");
  ui.stage.focus({ preventScroll: true });
});
canvas.addEventListener("pointermove", event => {
  if (mapExpanded) return;
  const dragging = lookPointer === event.pointerId;
  if (!dragging && !view.inspect) {
    if (!view.sky && mouseSteering && event.pointerType === "mouse" && game.mode === "running") {
      const moved = lastSteeringX === null ? event.movementX : event.clientX - lastSteeringX;
      lastSteeringX = event.clientX;
      if (Math.abs(moved) > 1) {
        mouseTurn = range(moved / 18, -1, 1);
        mouseTurnTime = .17;
      }
    }
    return;
  }
  if (!dragging && event.pointerType !== "mouse") return;
  if (lastMouse) rotateView(event.clientX - lastMouse[0], lastMouse[1] - event.clientY);
  lastMouse = [event.clientX, event.clientY];
});
canvas.addEventListener("pointerleave", () => {
  clearMouseSteering();
  if (lookPointer === undefined) lastMouse = null;
});
canvas.addEventListener("lostpointercapture", event => {
  if (lookPointer !== event.pointerId) return;
  lookPointer = undefined;
  lastMouse = null;
  ui.stage.classList.remove("looking");
});
canvas.addEventListener("wheel", event => {
  if (!view.inspect) return;
  event.preventDefault();
  view.distance = range(view.distance * Math.exp(event.deltaY * .001), 95, 325);
}, { passive: false });

window.addEventListener("keydown", event => {
  tryMusicFromInput(event);
  if (ui["shop-dialog"].open || ui["level-board"].open || event.altKey || event.ctrlKey || event.metaKey) return;
  const interactive = event.target.closest?.("input, select, button, a");
  if (event.code === "KeyC") {
    if (!event.repeat) toggleInspection();
    return;
  }
  if (event.code === "KeyU") {
    if (!event.repeat) toggleSkyView();
    return;
  }
  if (event.code === "KeyM" || (mapExpanded && event.code === "Escape")) {
    if (!event.repeat) toggleRouteMap();
    return;
  }
  if (event.code === "KeyR") {
    if (!event.repeat && !ui.respawn.disabled) start(true);
    return;
  }
  if (event.code === "KeyF" && document.fullscreenEnabled) {
    if (!event.repeat) toggleFullscreen();
    return;
  }
  if (event.code === "KeyP" || (event.code === "Escape" && !document.fullscreenElement)) {
    if (!event.repeat) togglePause();
    return;
  }
  if (event.code === "Enter" && !interactive && game.mode !== "running") {
    event.preventDefault();
    if (!event.repeat) action();
    return;
  }
  const control = keyControls[event.code];
  if (!control || view.sky || mapExpanded || (interactive && (interactive.matches("input, select") || event.code === "Space"))) return;
  event.preventDefault();
  if (view.inspect) {
    rotateView(control === "left" ? -18 : control === "right" ? 18 : 0,
      control === "gas" ? 18 : control === "brake" ? -18 : 0);
    return;
  }
  if (event.repeat) return;
  driveInput(control);
  if (game.mode !== "running") return;
  heldKeys.set(event.code, control);
  updateControls();
});

window.addEventListener("keyup", event => {
  heldKeys.delete(event.code);
  updateControls();
});
window.addEventListener("blur", () => {
  clearControls();
  if (mapExpanded) toggleRouteMap();
  if (!view.inspect && game.mode === "running") togglePause();
});
window.addEventListener("pointerup", tryMusicFromInput, { passive: true, capture: true });
window.addEventListener("focus", syncMusic);
window.addEventListener("pageshow", syncMusic);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { syncMusic(); return; }
  if (mapExpanded) toggleRouteMap();
  if (!view.inspect && game.mode === "running") togglePause();
});

for (const button of controls) {
  const control = button.dataset.control;
  button.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    driveInput(control);
    if (view.inspect || view.sky || mapExpanded || game.mode !== "running") return;
    heldPointers.set(event.pointerId, control);
    updateControls();
  });
  const release = event => {
    heldPointers.delete(event.pointerId);
    updateControls();
  };
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("lostpointercapture", release);
  button.addEventListener("click", event => {
    if (event.detail) return;
    driveInput(control);
    if (view.inspect || view.sky || mapExpanded || game.mode !== "running" || control === "jump") return;
    clearTimeout(heldActivations.get(control));
    heldActivations.set(control, setTimeout(() => {
      heldActivations.delete(control);
      updateControls();
    }, 160));
    updateControls();
  });
}

ui.primary.addEventListener("click", action);
ui["new-game"].addEventListener("click", newGame);
ui.restart.addEventListener("click", () => start());
ui.respawn.addEventListener("click", () => start(true));
ui.camera.addEventListener("click", toggleInspection);
ui["sky-view"].addEventListener("click", toggleSkyView);
ui.shop.addEventListener("click", openShop);
ui["levels-button"].addEventListener("click", openLevelBoard);
ui["choose-level"].addEventListener("click", openLevelBoard);
ui["choose-music"].addEventListener("click", () => ui["music-file"].click());
ui["music-file"].addEventListener("change", () => {
  const file = ui["music-file"].files[0];
  if (file) chooseMusic(file);
  ui["music-file"].value = "";
});
ui["reset-music"].addEventListener("click", () => chooseMusic());
levelMusic.addEventListener("playing", () => {
  if (musicBlocked) {
    musicBlocked = false;
    updateSound();
  }
});
levelMusic.addEventListener("pause", () => {
  if (sound && !document.hidden && !levelMusic.error) syncMusic();
});
levelMusic.addEventListener("error", () => {
  if (!customMusicURL) return;
  chooseMusic();
  ui["music-status"].hidden = false;
  ui["music-status"].textContent = "That file couldn’t play. The game track is selected.";
});
ui["route-map-toggle"].addEventListener("click", toggleRouteMap);
ui["mouse-steering"].addEventListener("click", () => {
  mouseSteering = !mouseSteering;
  clearMouseSteering();
  saveSetting("lava-launch-mouse", mouseSteering ? "on" : "off");
  updateMouseToggle();
  if (game.mode === "running") ui.stage.focus({ preventScroll: true });
});
ui.pause.addEventListener("click", togglePause);
ui.fullscreen.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", updateFullscreen);
ui["speed-limit"].addEventListener("input", () => {
  const slider = ui["speed-limit"];
  const value = Number(slider.value);
  const min = Number(slider.min);
  const max = Number(slider.max);
  speedSetting = value / 100;
  slider.style.setProperty("--limit-fill", (value - min) / (max - min) * 100 + "%");
  updateHud();
});
ui["speed-limit"].addEventListener("pointerup", () => {
  if (game.mode === "running") ui.stage.focus({ preventScroll: true });
});
ui.sound.addEventListener("click", () => {
  if (!sound || !musicBlocked) {
    sound = !sound;
    saveSetting("lava-launch-sound", sound ? "on" : "off");
  }
  updateSound();
  syncMusic();
  bootAudio();
  tone(260, 440, .11, .065);
});

function groundAt(x) {
  for (const ramp of course.ramps) {
    if (x >= ramp.start && x < ramp.end) {
      const t = (x - ramp.start) / (ramp.end - ramp.start);
      return ramp.height * (0.35 * t + 0.65 * t * t);
    }
  }
  for (const { start, end, type } of course.gaps) {
    if (x < start || x >= end) continue;
    if (type === "lava") return null;
    if (type === "seesaw") return ((start + end) / 2 - x) * (game.tiltDeck?.start === start ? game.seesaw : 0);
    return -19 * Math.sin(Math.PI * (x - start) / (end - start));
  }
  return 0;
}

function beginEdgeFall() {
  const position = course.route.sample(game.x, game.lane);
  const side = Math.sign(game.lane);
  const sideways = side * Math.max(58, 162 - Math.abs(game.lateral) * .60);
  const forward = game.velocity * .60;
  game.edgeFall = {
    x: position.x, z: position.z,
    vx: forward * Math.cos(game.heading) - sideways * Math.sin(position.heading),
    vz: forward * Math.sin(game.heading) + sideways * Math.cos(position.heading),
    heading: game.heading,
    side, age: 0, roll: side * .09, burnTime: null
  };
  game.vertical = Math.min(game.vertical, -12);
  game.grounded = false;
  game.boost = 0;
  game.boosting = false;
  game.recovery = null;
  announce("Off the road!", 1.10);
  rumble = .16;
  clearControls();
}

function updateEdgeFall(dt) {
  const fall = game.edgeFall;
  fall.age += dt;
  fall.x += fall.vx * dt;
  fall.z += fall.vz * dt;
  const drag = Math.exp(-dt * (fall.burnTime === null ? 1.12 : 6.8));
  fall.vx *= drag;
  fall.vz *= drag;
  game.velocity *= drag;
  if (fall.burnTime === null) {
    fall.heading += fall.side * dt * .47;
    fall.roll += fall.side * dt * 1.5;
    game.angle = lerp(game.angle, .54, dt * 3.4);
    game.z += game.vertical * dt;
    game.vertical -= GRAVITY * dt;
    if (game.z > LAVA_LEVEL + 4) return;
    game.z = LAVA_LEVEL + 4;
    fall.burnTime = 0;
    rumble = .26;
    burst(game.x, LAVA_LEVEL + 8, game.lane, 30, "#ff9f47", 155, fall);
    tone(115, 48, .26, .11, "triangle");
    return;
  }

  fall.burnTime += dt;
  game.z -= dt * 12;
  if (fall.burnTime < .49) return;
  burst(game.x, LAVA_LEVEL + 19, game.lane, 34, "#ffe0a0", 280, fall);
  crash("Lava crash!", "Returning to your last respawn point.");
}

function updateSteering(dt) {
  const keys = Number(isHeld("right")) - Number(isHeld("left"));
  const steer = padSteer || keys || (mouseTurnTime > 0 ? mouseTurn : 0);
  mouseTurnTime = Math.max(0, mouseTurnTime - dt);
  const speedFactor = course.practice ? range(game.velocity / 230, 0, 1) :
    range((game.velocity - 75) / 355, 0, 1);
  const wheelAngle = lerp(course.practice ? .4 : .56, .23, speedFactor);
  game.steer = lerp(game.steer, steer * wheelAngle, 1 - Math.exp(-dt * (steer ? 12 : 24)));
  const grip = game.grounded || game.recovery !== null ? 1 : .4;
  game.heading += Math.tan(game.steer) * game.velocity / 68 * grip * dt;

  // Track coordinates describe position independently of the driver's heading.
  const road = course.route.sample(game.x);
  const bearing = game.heading - road.heading;
  const along = Math.cos(bearing);
  const across = Math.sin(bearing);
  const forward = along * game.velocity;
  const spacing = Math.max(.25, 1 - road.curvature * game.lane);
  game.x = range(game.x + forward * dt / spacing, START, course.finish);
  game.lateral = across * game.velocity;
  const nextLane = game.lane + game.lateral * dt;
  const rail = course.guardrails.some(([start, end]) => game.x >= start && game.x < end);
  const bodyWidth = Math.abs(along) * 29 + Math.abs(across) * 54;
  const laneLimit = coveredByTunnel(game.x, 50) ? TUNNEL_LANE_LIMIT : rail ? GUARDRAIL_FACE - bodyWidth : Infinity;
  game.lane = range(nextLane, -laneLimit, laneLimit);
  if (game.lane !== nextLane) {
    if (Math.abs(game.lateral) > 48 && rumble < .065) {
      burst(game.x, game.z + 10, Math.sign(nextLane) * (rail ? GUARDRAIL_FACE : 131), 9, "#ffb772", 100);
      rumble = .14;
    }
    game.velocity *= Math.exp(-dt * (rail ? 2.25 : 3.4));
    game.lateral = 0;
  }
}

function updateDriveSpeed(dt) {
  const gas = isHeld("gas", false) ? 1 : padGas;
  const brake = isHeld("brake", false) ? 1 : padBrake;
  const hasTraction = game.grounded || game.recovery !== null;
  game.boosting = hasTraction && !brake && gas > 0 && game.boost > 0;
  const speed = game.velocity;
  if (!hasTraction) {
    game.velocity = Math.max(0, speed - (4 + .07 * speed) * dt);
    return;
  }
  if (brake) {
    game.velocity = Math.max(0, speed - brake * (560 + .25 * speed) * dt);
    return;
  }
  const target = speedLimit(game.boosting) * gas;
  if (speed >= target) {
    game.velocity = Math.max(target, speed - (80 + .52 * speed) * dt);
    return;
  }
  const power = (course.practice ? 155 : 240) * (game.boosting ? 1.18 : 1);
  game.velocity = Math.min(target, speed + power * gas * (1 - .4 * speed / target) * dt);
}

function updateCar(dt) {
  if (game.edgeFall) {
    updateEdgeFall(dt);
    return;
  }
  const lastX = game.x;
  const lastZ = game.z;
  updateDriveSpeed(dt);
  game.spin += game.velocity * dt / 10.8;
  updateSteering(dt);
  if (Math.abs(game.lane) > ROAD_HALF_WIDTH) {
    beginEdgeFall();
    return;
  }
  const seesaw = course.seesaws.find(gap => game.x >= gap.start && game.x < gap.end);
  if (seesaw) game.tiltDeck = seesaw;
  const onSeesaw = game.grounded && Boolean(seesaw);
  const tilt = onSeesaw ? range((game.x - seesaw.start) / (seesaw.end - seesaw.start) * 2 - 1, -1, 1) * .138 : 0;
  game.seesaw = lerp(game.seesaw, tilt, Math.min(1, dt * (onSeesaw ? 5.2 : 2.4)));

  const support = groundAt(game.x);
  const launch = course.ramps.find(ramp => lastX < ramp.end && game.x >= ramp.end);
  if (game.recovery !== null) {
    game.z = lerp(game.z, game.x >= game.recovery - 58 ? 15 : -30, Math.min(1, dt * 8));
    if (game.x >= game.recovery) {
      game.recovery = null;
      game.z = Math.max(game.z, 0);
      game.vertical = -45;
    }
  } else if (game.grounded && launch) {
    game.grounded = false;
    game.z = launch.height;
    game.vertical = 225 + game.velocity * .61;
    burst(game.x - 26, game.z, game.lane, 17, "#ffc079", 173);
    tone(130, 530, .24, .085, "sawtooth");
  } else if (game.grounded && support !== null) {
    game.z = support;
  } else {
    game.grounded = false;
    game.z += game.vertical * dt;
    game.vertical -= GRAVITY * dt;
    if (support !== null && game.vertical <= 0 && game.z <= support && lastZ >= support - 26) {
      game.z = support;
      game.vertical = 0;
      game.grounded = true;
      if (lastZ > support + 2) burst(game.x, support, game.lane, 6, "#f3a382", 89);
    }
  }

  const slopeBefore = groundAt(game.x - 18);
  const slopeAfter = groundAt(game.x + 18);
  const groundAngle = slopeBefore === null || slopeAfter === null ? Math.atan(game.seesaw) : Math.atan2(slopeBefore - slopeAfter, 36);
  const airAngle = range(-game.vertical / 750, -.41, .42);
  game.angle = lerp(game.angle, game.grounded ? groundAngle : airAngle, Math.min(1, dt * 10));

  if (game.z < -55 && game.recovery === null) {
    if (!takeHit("Lava got you!", "Returning to your last respawn point.")) return;
    const nearbyPit = course.gaps.find(gap => gap.type === "lava" && game.x >= gap.start && game.x < gap.end + 60);
    game.recovery = Math.max(game.x + 58, (nearbyPit?.end ?? game.x) + 18);
    game.grounded = false;
    announce("Armor boost · climbing out of the lava");
    burst(game.x, game.z + 15, game.lane, 18, "#ffc25e", 185);
  }

  for (let i = 0; i < course.coins.length; i += 1) {
    const coin = course.coins[i];
    const height = coin.height ?? (groundAt(coin.x) ?? 0) + 25;
    if (game.collectedCoins.has(i) || Math.abs(game.x - coin.x) >= 46 ||
      Math.abs(game.lane - coin.lane) >= 34 || Math.abs(game.z + 14 - height) >= 39) continue;
    game.collectedCoins.add(i);
    const addedStrength = game.strength < MAX_STRENGTH;
    if (addedStrength) game.strength += 1;
    announce(addedStrength ? "+1 strength" : "Coin collected · armor full", 1.05);
    tone(460, 945, .14, .07, "sine");
    burst(coin.x, height, coin.lane, 9, "#ffd065", 86);
  }
  for (let i = 0; i < course.boosts.length; i += 1) {
    const boost = course.boosts[i];
    if (game.collectedBoosts.has(i) || Math.abs(game.x - boost.x) >= 50 ||
      Math.abs(game.lane - boost.lane) >= 46 || game.z > 48) continue;
    game.collectedBoosts.add(i);
    game.boost = BOOST_DURATION;
    announce("Speed boost");
    tone(200, 830, .27, .08, "triangle");
    burst(boost.x, 24, boost.lane, 21, "#63eaff", 155);
  }
  for (const hazard of course.movingHazards) {
    if (Math.abs(game.x - hazard.x) >= 45 || game.hazardContacts.has(hazard)) continue;
    const pose = movingHazardPose(hazard, game.elapsed);
    if (pose.active === false || Math.abs(game.lane - pose.lane) >= pose.radius + 18 ||
      Math.abs(game.z + 15 - pose.height) >= pose.radius + 12) continue;
    game.hazardContacts.add(hazard);
    burst(hazard.x, pose.height, pose.lane, 23, "#ffb182", 183);
    const title = {
      boulder: "Boulder strike!", sweeper: "Hit by the sweeper!", wreck: "Hit the rubble!",
      rockfall: "Rockfall!", vent: "Lava vent!"
    }[hazard.type];
    if (!takeHit(title, "Returning to your last respawn point.")) return;
  }

  const nextCheckpoint = course.checkpoints.findLastIndex(x => lastX < x && game.x >= x);
  if (nextCheckpoint > game.checkpoint.index) {
    game.checkpoint = {
      index: nextCheckpoint, strength: game.strength,
      coins: new Set(game.collectedCoins), boosts: new Set(game.collectedBoosts)
    };
    announce("Checkpoint " + nextCheckpoint + " saved");
    tone(370, 540, .18, .058);
  }
  game.zoneIndex = course.zones.findLastIndex(zone => game.x >= zone.x);
  if (game.x >= course.finish) complete();
}

function coveredByTunnel(x, margin = 0) {
  return course.tunnels.some(tunnel => x >= tunnel.start - margin && x <= tunnel.end + margin);
}

function burst(x, y, lane, count, color, strength, worldPosition) {
  for (let i = 0; i < count; i += 1) {
    const lifespan = .18 + Math.random() * .47;
    const direction = Math.random() * Math.PI * 2;
    const momentum = strength * (.25 + Math.random() * .75);
    game.particles.push({
      x: worldPosition?.x ?? x, y, lane: worldPosition?.z ?? lane, world: Boolean(worldPosition),
      vx: Math.cos(direction) * momentum, vy: Math.sin(direction) * momentum + 28,
      lateral: (Math.random() - .5) * momentum,
      size: 1.1 + Math.random() * 4, lifespan, left: lifespan, color
    });
  }
}

function update(dt) {
  if (ui["level-board"].open) return;
  if (game.mode === "paused" && !view.inspect) return;
  sceneTime += dt;
  if (view.inspect || view.sky || mapExpanded) return;
  if (game.mode === "crashed") {
    game.respawnIn -= dt;
    if (game.respawnIn <= 0) { start(true); return; }
    if (game.crashNotice && game.respawnIn <= 1.46) {
      showCrash(game.crashNotice.title, game.crashNotice.caption);
      game.crashNotice = null;
    }
  }
  rumble = Math.max(0, rumble - dt);
  if (game.mode === "running") {
    game.elapsed += dt;
    game.toast = Math.max(0, game.toast - dt);
    game.invulnerable = Math.max(0, game.invulnerable - dt);
    game.boost = Math.max(0, game.boost - dt);
    updateCar(dt);
    for (const block of course.city ?? []) {
      if (game.x < block.x - CITY_SURGE_LEAD) break;
      if (!game.cityFloods.has(block.x)) game.cityFloods.set(block.x, game.elapsed);
    }
    if (game.velocity > 110 && game.grounded && Math.random() < (game.boosting ? 48 : 12) * dt) {
      burst(game.x - 53, game.z + 5, game.lane + (Math.random() - .5) * 18, 1, game.boosting ? "#5aeaff" : "#c9867c", game.boosting ? 110 : 45);
    }
  }
  for (const particle of game.particles) {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy -= 275 * dt;
    particle.lane += particle.lateral * dt;
    particle.left -= dt;
  }
  game.particles = game.particles.filter(particle => particle.left > 0);
}

const setText = (element, text) => {
  if (element.textContent !== text) element.textContent = text;
};
const number = new Intl.NumberFormat("en");


function updateHud() {
  const speed = Math.round(game.velocity * METERS_PER_UNIT * 3.6);
  setText(ui.speed, String(speed).padStart(3, "0"));
  setText(ui.timer, formatTime(game.elapsed));
  setText(ui["zone-name"], game.mode === "finished" ? "Finish" : course.zones[game.zoneIndex].name);
  setText(ui.distance, number.format(Math.round((game.x - START) * METERS_PER_UNIT)) + " / " + number.format(course.meters) + " m");
  setText(ui["coin-count"], String(game.collectedCoins.size));
  setText(ui["strength-count"], game.strength + " / " + MAX_STRENGTH);
  const boosting = game.mode === "running" && game.boost > 0;
  ui.stage.classList.toggle("boosting", game.mode === "running" && game.boosting);
  ui["boost-status"].hidden = !boosting;
  if (boosting) setText(ui["boost-status"], "BOOST " + game.boost.toFixed(1) + "s");
  strengthSegments.forEach((segment, i) => segment.classList.toggle("active", i < game.strength));
  const toastHidden = view.inspect || game.mode !== "running" || game.toast <= 0;
  setText(ui["checkpoint-toast"], toastHidden ? "" : game.message);
  if (ui["checkpoint-toast"].hidden !== toastHidden) ui["checkpoint-toast"].hidden = toastHidden;
  const limit = speedLimit(boosting);
  const limitKph = Math.round(limit * METERS_PER_UNIT * 3.6);
  const limitMessage = limitKph + " km/h";
  if (ui["speed-limit-output"].textContent !== limitMessage) {
    setText(ui["speed-limit-output"], limitMessage);
    ui["speed-limit"].setAttribute("aria-valuetext", limitKph + " kilometers per hour");
  }
  const lit = Math.round(game.velocity / limit * meterSegments.length);
  meterSegments.forEach((segment, i) => segment.classList.toggle("active", i < lit));

  const index = Math.min(milestones.length - 2, milestones.findLastIndex(x => x <= game.x));
  const current = game.mode === "finished" ? milestones.length - 1 : index;
  const startX = milestones[index];
  const nextX = milestones[index + 1];
  const section = range((game.x - startX) / (nextX - startX), 0, 1);
  ui["track-fill"].style.width = (index + section) / (milestones.length - 1) * 100 + "%";
  stations.forEach((station, i) => {
    station.classList.toggle("current", i === current);
    station.classList.toggle("cleared", i < current);
  });
}

const step = 1 / 120;
let lastFrame = 0;
let lastMapFrame = -Infinity;
let accumulator = 0;
function frame(now) {
  readGamepad();
  if (!lastFrame) lastFrame = now;
  accumulator += Math.min(.1, (now - lastFrame) / 1000);
  lastFrame = now;
  while (accumulator >= step) {
    update(step);
    accumulator -= step;
  }
  scene?.draw(game, view, sceneTime, rumble);
  if (!view.inspect && now - lastMapFrame >= 45) {
    routeMap.draw(game, mapExpanded);
    lastMapFrame = now;
  }
  updateHud();
  requestAnimationFrame(frame);
}

ui.stage.tabIndex = -1;
loadLevel(0);
new ResizeObserver(resize).observe(ui.stage);
updateSound();
syncMusic();
updateFullscreen();
updateMouseToggle();
requestAnimationFrame(frame);
