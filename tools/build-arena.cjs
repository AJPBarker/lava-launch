"use strict";

const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8");
const write = (name, data) => fs.writeFileSync(path.join(root, "arena", name), data);

function replace(source, from, to) {
  const at = source.indexOf(from);
  if (at < 0 || source.indexOf(from, at + from.length) >= 0) throw Error("Unexpected source marker: " + from);
  return source.slice(0, at) + to + source.slice(at + from.length);
}

function splice(source, from, until, to = "") {
  const start = source.indexOf(from);
  const end = source.indexOf(until, start + from.length);
  if (start < 0 || end < 0) throw Error("Missing source markers: " + from + " / " + until);
  return source.slice(0, start) + to + source.slice(end);
}

fs.mkdirSync(path.join(root, "arena/assets"), { recursive: true });
for (const asset of ["afterburn-guitar.wav", "solar-run.wav", "u9-xtreme.png", "volcanic-canyon.jpg"]) {
  fs.copyFileSync(path.join(root, "assets", asset), path.join(root, "arena/assets", asset));
}
const encodedEarth = [...read("assets/earth-daymap.js").matchAll(/^  "([A-Za-z0-9+/=]+)",?$/gm)]
  .map(match => match[1]).join("");
if (!encodedEarth.startsWith("/9j/")) throw Error("Earth asset missing");
write("assets/earth.jpg", Buffer.from(encodedEarth, "base64"));
write("THREE-LICENSE.txt", read("vendor/THREE-LICENSE"));
write("ASSET-CREDITS.txt", `Earth Day Map: Solar System Scope (INOVE), resized for Lava Launch.
Source: https://www.solarsystemscope.com/textures/
License: Creative Commons Attribution 4.0 International, https://creativecommons.org/licenses/by/4.0/
Three.js r160: Three.js Authors, MIT. See THREE-LICENSE.txt.
`);

let html = read("index.html").replace(/^  <script[^>]+><\/script>\n/gm, "");
html = replace(html, 'href="style.css?v=music-resume"', 'href="style.css"');
html = html.replace(/^.*id="fullscreen".*\n/m, "");
html = html.replace(/<a href="https:[^>]+>(.*?)<\/a>/g, "$1").replace(
  /^\s*<a target="_blank"[^>]+>503\.17 km\/h record.*?<\/a>\n/m, "");
html = replace(html, "Drive the record-setting YANGWANG U9 Xtreme through a volcanic stunt course.",
  "Drive a stunt car through a fictional volcanic course.");
html = replace(html, '            <div class="car-label">PRODUCTION SPEED RECORD</div>\n            <h2>YANGWANG<br>U9 Xtreme</h2>',
  "            <h2>Your car</h2>");
html = replace(html, 'id="primary" type="button"', 'id="primary" type="button" data-iu-start');
html = replace(html, 'alt="Illustration of a red YANGWANG U9 Xtreme"', 'alt="Illustration of a red stunt car"');
html = splice(html, '          <div class="music-options">', "        </div>\n      </div>\n    </section>", `          <div class="music-options">
            <label for="music-choice">Soundtrack</label>
            <select id="music-choice">
              <option value="level-music">Afterburn</option>
              <option value="solar-music">Solar Run</option>
            </select>
          </div>
`);
html = replace(html, '  <audio id="level-music" src="assets/afterburn-guitar.wav" preload="none" loop></audio>',
  `  <img id="earth-texture" hidden src="assets/earth.jpg" alt="">
  <audio id="level-music" src="assets/afterburn-guitar.wav" preload="none" loop></audio>
  <audio id="solar-music" src="assets/solar-run.wav" preload="none" loop></audio>`);
const closeForm = '<form method="dialog"><button type="submit" class="quiet-button" autofocus>Close</button></form>';
if (html.split(closeForm).length !== 3) throw Error("Expected two dialog forms");
html = html.replaceAll(closeForm, '<button type="button" class="quiet-button dialog-close" autofocus>Close</button>');
html = replace(html, "</body>", '  <script src="game.js"></script>\n</body>');
write("index.html", html);
write("style.css", read("style.css") + `
/* Arena: keep the full game inside the host frame. */
.music-options { color: #eddfce; font: 650 11px var(--mono); }
.music-options select { color: #f1ebe8; background: #1b1d29; border: 1px solid #575569; border-radius: 5px; padding: 4px 7px; font: inherit; }
.overlay-content { max-width: min(580px, 100%); }
`);

// Disable the unused loaders in the pinned Three.js r160 build. Rendering still
// uses the original MIT-licensed engine, with input limited to declared assets.
let three = read("vendor/three.min.js");
three = splice(three, 'console.warn(\'Scripts "build/three.js"', "/**");
three = splice(three, 'function(t,e){"object"==typeof exports', '(function(t){"use strict";',
  'const THREE = {};\n');
three = replace(three, "t.sRGBEncoding=Bt}));", "t.sRGBEncoding=Bt})(THREE);");
three = splice(three, "class zh extends Oh", "class Gh extends Oh",
  'class zh extends Oh{load(){throw Error("Use a declared Arena asset")}}');
three = splice(three, "class Gh extends Oh", "class Hh extends jn",
  'class Gh extends Oh{load(){throw Error("Use a declared Arena image")}}');
three = splice(three, "t.ImageBitmapLoader=class extends Oh", ",t.ImageLoader=Gh",
  't.ImageBitmapLoader=class extends Oh{load(){throw Error("Use a declared Arena image")}}');
three = replace(three, '"undefined"!=typeof self&&Yt.setContext(self)',
  'Yt.setContext({requestAnimationFrame:t=>requestAnimationFrame(t),cancelAnimationFrame:t=>cancelAnimationFrame(t)})');
three = replace(three, "window.AudioContext||window.webkitAudioContext", "AudioContext");
three = splice(three, '"undefined"!=typeof __THREE_DEVTOOLS__&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("register"',
  "t.ACESFilmicToneMapping");
three = three.replaceAll(',"undefined"!=typeof __THREE_DEVTOOLS__&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))', "");
three = replace(three, 'document.createElementNS("http://www.w3.org/1999/xhtml",t)', "document.createElement(t)");

let sky = replace(read("solar-sky.js"), "const earthMap = new T.TextureLoader().load(SOLAR_EARTH_MAP);", `const image = document.getElementById("earth-texture");
  const earthMap = new T.Texture(image);
  if (image.complete && image.naturalWidth) earthMap.needsUpdate = true;
  else {
    const onImageLoad = () => { earthMap.needsUpdate = true; };
    image.addEventListener("load", onImageLoad, { once: true });
    earthMap.addEventListener("dispose", () => image.removeEventListener("load", onImageLoad));
  }`);
let scene = replace(read("race-scene.js"), "window.devicePixelRatio", "devicePixelRatio");
scene = replace(scene, '"Yangwang U9 Xtreme"', '"Lava Launch stunt car"');
scene = replace(scene, '"U9 XTREME"', '"LAVA LAUNCH"');

let game = read("game.js");
game = replace(game, '  "fullscreen", "fullscreen-label", "camera",', '  "camera",');
game = replace(game, '"level-music", "choose-music", "music-file", "reset-music", "music-status",',
  '"level-music", "solar-music", "music-choice",');
game = replace(game, "const levels = buildLevels();", "const levels = buildLevels();\n" + read("tools/arena-progress.js"));
game = splice(game, 'const levelMusic = ui["level-music"];', "let musicBlocked", `let levelMusic = ui["level-music"];
const tracks = [levelMusic, ui["solar-music"]];
for (const track of tracks) track.volume = .38;
let resumeReady = false;
`);
game = splice(game, "function readSetting(key)", "function formatTime", `function readSetting(key) { return arenaProgress.read(key); }
function saveSetting(key, value) { arenaProgress.write(key, value); }

`);
game = replace(game, "const Audio = window.AudioContext || window.webkitAudioContext;", 'const Audio = globalThis.AudioContext;');
game = splice(game, "function chooseMusic(file)", "function updateBest", "");
game = replace(game, "function loadLevel(index) {", "function loadLevel(index, saved = null) {");
game = replace(game, '  game = makeGame("ready");', `  resumeReady = Boolean(saved);
  const checkpoint = saved ? { index: saved.index, strength: saved.strength,
    coins: new Set(saved.coins), boosts: new Set(saved.boosts) } : null;
  game = makeGame("ready", checkpoint, saved?.elapsed, saved?.shatters);`);
game = replace(game, 'course.name, course.note, "Start run");', 'course.name, course.note, saved ? "Continue run" : "Start run");');
game = splice(game, "function enterFullscreen()", "function makeGame", "");
game = replace(game, "function start(continueRun = false)", "function start(continueRun = resumeReady)");
game = replace(game, '    continueRun ? game.cityFloods : undefined);', `    continueRun ? game.cityFloods : undefined);
  resumeReady = false;
  saveArenaRun();`);
game = replace(game, '  if (game.mode === "ready") enterFullscreen();\n', "");
game = replace(game, '  else if (game.mode !== "running") start(game.mode === "crashed");',
  '  else if (game.mode !== "running") start(game.mode === "crashed" || resumeReady);');
game = replace(game, "      enterFullscreen();\n", "");
game = replace(game, "function newGame() {", "function newGame() {\n  arenaProgress.checkpoint(null);");
game = replace(game, '  const earned = garage.reward(course.level);',
  '  const earned = garage.reward(course.level);\n  arenaProgress.checkpoint(null);');
game = replace(game, '  let controller;\n  try', `  const permissions = document.permissionsPolicy ?? document.featurePolicy;
  if (permissions && !permissions.allowsFeature("gamepad")) return;
  let controller;
  try`);
game = splice(game, '  if (event.code === "KeyF"', '  if (event.code === "KeyP"');
game = replace(game, '(event.code === "Escape" && !document.fullscreenElement)', 'event.code === "Escape"');
game = splice(game, 'window.addEventListener("blur"', 'document.addEventListener("visibilitychange"', `document.addEventListener("focusout", event => {
  if (!event.relatedTarget) clearControls();
});
document.addEventListener("pointerup", tryMusicFromInput, { passive: true, capture: true });
`);
game = game.replaceAll("window.addEventListener", "document.addEventListener");
game = replace(game, 'ui.restart.addEventListener("click", () => start());', 'ui.restart.addEventListener("click", () => start(false));');
game = splice(game, 'ui["choose-music"].addEventListener', 'ui["route-map-toggle"].addEventListener', `for (const close of document.querySelectorAll(".dialog-close")) {
  close.addEventListener("click", () => close.closest("dialog").close());
}
ui["music-choice"].addEventListener("change", () => {
  const next = tracks.find(track => track.id === ui["music-choice"].value);
  if (!next || next === levelMusic) return;
  const previous = levelMusic;
  levelMusic = next;
  previous.pause();
  syncMusic();
});
for (const track of tracks) {
  track.addEventListener("playing", () => {
    if (track === levelMusic && musicBlocked) {
      musicBlocked = false;
      updateSound();
    }
  });
  track.addEventListener("pause", () => {
    if (track === levelMusic && sound && !document.hidden && !track.error) syncMusic();
  });
}
`);
game = splice(game, 'ui.fullscreen.addEventListener', 'ui["speed-limit"].addEventListener');
game = replace(game, '    announce("Checkpoint " + nextCheckpoint + " saved");', `    const currentRun = game;
    announce("Checkpoint " + nextCheckpoint);
    saveArenaRun();
    arenaProgress.confirmation().then(result => {
      if (result.startsWith("saved") && game === currentRun && game.checkpoint.index === nextCheckpoint) {
        announce("Checkpoint " + nextCheckpoint + " saved");
      }
    });`);
game = replace(game, "function coveredByTunnel", `function arenaCheckpoint() {
  const { index, strength, coins, boosts } = game.checkpoint;
  return { level: course.level, index, strength, coins: [...coins], boosts: [...boosts],
    elapsed: game.elapsed, shatters: game.shatters };
}

function saveArenaRun() {
  arenaProgress.checkpoint(game.mode === "finished" ? null : arenaCheckpoint());
}

function coveredByTunnel`);
game = replace(game, "const step = 1 / 120;", `globalThis.IUArenaTest = Object.freeze({
  state: () => Boolean(scene) ? "L" + course.level + " " + game.mode : "render error",
  save() { saveArenaRun(); return arenaProgress.confirmation(); },
  progress() {
    const { level, index, strength, coins, boosts } = arenaCheckpoint();
    return JSON.stringify({ level, index, strength, coins, boosts });
  }
});

const step = 1 / 120;`);
game = replace(game, "loadLevel(0);\nnew ResizeObserver", "loadLevel((arenaProgress.run?.level ?? 1) - 1, arenaProgress.run);\nnew ResizeObserver");
game = replace(game, "updateFullscreen();\n", "");
const bundle = ['"use strict";', three, sky, read("lava-city.js"), scene, read("route.js"),
  read("levels.js"), read("garage.js"), game].join("\n\n");
const forbidden = /\b(?:window|self|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|WebSocket|Worker|eval|requestFullscreen|postMessage)\b/;
if (forbidden.test(bundle)) throw Error("Forbidden API in bundle: " + bundle.match(forbidden)[0]);
write("game.js", bundle);
