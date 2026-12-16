"use strict";

const arenaProgress = (() => {
  const key = "progress.v1";
  const iu = globalThis.IUArena;
  const storage = iu?.storage;
  const paintPrices = { red: 0, blue: 650, gold: 1450, purple: 2500, obsidian: 4200 };
  const maxSeconds = 86400;
  const inBounds = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const time = value => Number.isFinite(value) && value >= 0 && value <= maxSeconds;
  const indices = (array, min, max) => Array.isArray(array)
    ? [...new Set(array.slice(0, max - min + 1).filter(value => inBounds(value, min, max)))] : [];

  function cleanGarage(value) {
    const cleared = indices(value?.cleared, 1, levels.length);
    const earned = cleared.reduce((sum, level) => sum + level * 100 + (level === 10 ? 5000 : 0), 0);
    let points = earned;
    const owned = ["red"];
    for (const [id, price] of Object.entries(paintPrices)) {
      if (id !== "red" && Array.isArray(value?.owned) && value.owned.includes(id) && points >= price) {
        owned.push(id);
        points -= price;
      }
    }
    return { points, owned, cleared, equipped: owned.includes(value?.equipped) ? value.equipped : "red" };
  }

  function cleanRun(run) {
    if (!run || !inBounds(run.level, 1, levels.length)) return null;
    const level = levels[run.level - 1];
    if (!inBounds(run.index, 0, level.checkpoints.length - 1)) return null;
    const coins = indices(run.coins, 0, level.coins.length - 1)
      .filter(i => level.coins[i].x <= level.checkpoints[run.index] + 46);
    const boosts = indices(run.boosts, 0, level.boosts.length - 1)
      .filter(i => level.boosts[i].x <= level.checkpoints[run.index] + 50);
    return {
      level: run.level, index: run.index,
      strength: inBounds(run.strength, 0, Math.min(MAX_STRENGTH, coins.length)) ? run.strength : 0,
      coins, boosts, elapsed: time(run.elapsed) ? run.elapsed : 0,
      shatters: inBounds(run.shatters, 0, 100000) ? run.shatters : 0
    };
  }

  let saved;
  try {
    const raw = storage?.getItem(key);
    if (typeof raw === "string" && raw.length < 65536) saved = JSON.parse(raw);
  } catch { /* A missing or unreadable save starts a fresh game. */ }
  if (saved?.version !== 1) saved = {};
  const data = {
    version: 1,
    sound: saved.sound === "off" ? "off" : "on",
    mouse: saved.mouse === "off" ? "off" : "on",
    times: levels.map((_, i) => time(saved.times?.[i]) && saved.times[i] > 0 ? saved.times[i] : null),
    garage: cleanGarage(saved.garage),
    run: cleanRun(saved.run)
  };
  let pending = false;
  let queued;
  let revision;
  const waiters = [];

  function settle(result) {
    for (const resolve of waiters.splice(0)) resolve(result);
  }

  function flush() {
    if (pending || queued === undefined) return;
    const snapshot = queued;
    queued = undefined;
    pending = true;
    try {
      storage.setItem(key, snapshot);
    } catch {
      pending = false;
      queued = undefined;
      settle("unavailable");
    }
  }

  if (storage && typeof iu?.on === "function") {
    iu.on("saved", ({ rev } = {}) => {
      if (!pending) return;
      revision = rev;
      pending = false;
      if (queued !== undefined) flush();
      else settle("saved " + (revision ?? ""));
    });
  }

  function persist() {
    if (typeof storage?.setItem !== "function" || typeof iu?.on !== "function") return;
    queued = JSON.stringify(data);
    flush();
  }

  function timeIndex(setting) {
    const match = /^lava-launch-level-best-(\d+)-manual$/.exec(setting);
    const level = Number(match?.[1]);
    return inBounds(level, 1, levels.length) ? level - 1 : -1;
  }

  return {
    read(setting) {
      if (setting === "lava-launch-sound") return data.sound;
      if (setting === "lava-launch-mouse") return data.mouse;
      if (setting === "lava-launch-garage") return JSON.stringify(data.garage);
      const index = timeIndex(setting);
      return index >= 0 && data.times[index] !== null ? String(data.times[index]) : null;
    },
    write(setting, value) {
      if (setting === "lava-launch-sound") data.sound = value === "off" ? "off" : "on";
      else if (setting === "lava-launch-mouse") data.mouse = value === "off" ? "off" : "on";
      else if (setting === "lava-launch-garage") data.garage = cleanGarage(JSON.parse(value));
      else {
        const index = timeIndex(setting);
        const record = Number(value);
        if (index < 0 || !time(record) || record === 0) return;
        data.times[index] = record;
      }
      persist();
    },
    get run() { return data.run; },
    checkpoint(run) {
      data.run = cleanRun(run);
      persist();
    },
    confirmation() {
      if (!storage) return Promise.resolve("temporary");
      if (!pending && queued === undefined) return Promise.resolve(
        revision === undefined ? "unavailable" : "saved " + revision);
      return new Promise(resolve => waiters.push(resolve));
    }
  };
})();
