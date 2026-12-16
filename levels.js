"use strict";

const START = 135;
const METERS_PER_UNIT = .264;
const ROAD_HALF_WIDTH = 114;
const GUARDRAIL_FACE = ROAD_HALF_WIDTH - 4;
const LAVA_LEVEL = -147;

function buildPracticeLevel(checkpoints) {
  const finish = 2650;
  const turns = [[420, 960, 29], [1120, 1730, -31], [1870, 2440, 23]];
  return {
    level: 1, practice: true, name: "First Drive", finish,
    note: "Hold ↑ or W to accelerate, and release it to coast. Steer through three bends.",
    meters: Math.round((finish - START) * METERS_PER_UNIT),
    route: createTrackRoute(turns, START, finish), turns,
    checkpoints: checkpoints.filter(x => x < finish - 180),
    zones: [{ x: 0, name: "Practice road" }, { x: 420, name: "Practice bends" }],
    guardrails: [[280, 1000], [1110, 1310], [1380, 1500], [1580, 1655], [1880, 1980]],
    gaps: [], ramps: [], seesaws: [], tunnels: [],
    movingHazards: [], coins: [], boosts: [], signs: []
  };
}

function buildLevels() {
  const checkpoints = [START, 510, 1190, 1950, 3295, 4190, 5480, 6315, 7960, 9050, 10760, 11910, 12710, 14785, 15650];
  const zones = [
    { x: 0, name: "The Drop" },
    { x: 1270, name: "Canyon Ridge" },
    { x: 2440, name: "Basalt Road" },
    { x: 3295, name: "Caldera Approach", introduced: 3 },
    { x: 4190, name: "Ember Chicane", introduced: 4 },
    { x: 5480, name: "Magma Ridge" },
    { x: 6315, name: "Switchbacks" },
    { x: 8140, name: "Caldera Jump" },
    { x: 9050, name: "Basalt Bends" },
    { x: 10030, name: "Long Ridge" },
    { x: 10950, name: "Ember Run" },
    { x: 11910, name: "Ember Ridge" },
    { x: 12710, name: "Summit Turns" },
    { x: 14110, name: "Final Launch" },
    { x: 14785, name: "Finish Sprint" }
  ];
  const gaps = [
    { start: 740, end: 975, type: "lava" },
    { start: 5940, end: 6200, type: "lava" },
    { start: 8520, end: 8815, type: "lava" },
    { start: 14340, end: 14680, type: "lava" }
  ];
  const ramps = [
    { start: 570, end: 740, height: 68 },
    { start: 5745, end: 5940, height: 81 },
    { start: 8320, end: 8520, height: 82 },
    { start: 14110, end: 14340, height: 89 }
  ];
  const turns = [
    [1820, 2440, 47], [3325, 4025, -44], [4540, 5250, 36], [5480, 5680, 24],
    [6500, 7350, -63], [7540, 8150, 44], [9100, 9880, -47],
    [10910, 11730, 53], [12830, 13620, -52], [13730, 14000, -34],
    [14900, 15620, 56], [15800, 16400, 5]
  ];
  const guardrails = [
    [1800, 1900], [3380, 3610], [4750, 4950], [6570, 6780], [7680, 7870],
    [11000, 11200], [12835, 13035], [15220, 15430]
  ];
  const boosts = [
    [2080, 0], [3700, -60], [5420, 55], [6380, 0], [8000, 57],
    [9150, -58], [10860, 0], [12115, 55], [12835, 0], [13990, -60], [14830, 0], [15780, 55]
  ].map(([x, lane]) => ({ x, lane }));
  const coins = [
    [253, 0], [365, 0], [469, 0], [649, 0],
    [818, 0, 115], [901, 0, 125], [1040, 0],
    [1280, -53], [1510, 0], [1675, 0], [1875, 52],
    [2070, 0], [2270, 49], [2470, -49], [2710, 0],
    [2890, 0], [3070, 0], [3360, -58], [3550, -58],
    [3750, -58], [3975, 55], [4150, 54], [4340, 0],
    [4535, -55], [4720, 55], [4920, 0], [5105, -55],
    [5320, 50], [5525, 54], [5710, 0], [5870, 0],
    [6015, 0, 125], [6110, 0, 137], [6240, 0],
    [6425, 0], [6640, 56], [6915, -59], [7205, 0],
    [7430, -46], [7660, 0], [7850, 53], [8210, -55], [8440, 0],
    [8640, 0, 135], [8730, 0, 148], [9030, 0], [9280, 0], [9560, 52],
    [9835, -50], [10000, 0], [10310, 0], [10495, 0], [10710, 0],
    [11010, -53], [11320, 0], [11535, 58], [11895, -54], [12100, 0],
    [12320, 0], [12515, 0], [12690, 0], [13070, 55], [13280, 0],
    [13560, 56], [13825, -54], [14090, 0], [14247, 0], [14470, 0, 140],
    [14610, 0, 148], [14830, 0], [15190, 55], [15470, -56], [15710, 0], [16000, 0], [16370, 0]
  ].map(([x, lane, height]) => ({ x, lane, height }));
  const signs = [
    { x: 495, label: "LAVA AHEAD", color: "#ffa073" },
    { x: 5680, label: "MAGMA RIDGE", color: "#f9b47f" },
    { x: 6420, label: "SWITCHBACKS", color: "#ffaf71" },
    { x: 8290, label: "CALDERA JUMP", color: "#f9b47f" },
    { x: 9920, label: "LONG RIDGE", color: "#65ebda" },
    { x: 12145, label: "EMBER RIDGE", color: "#f8ba7d" },
    { x: 12765, label: "SUMMIT TURNS", color: "#ffb179" },
    { x: 14015, label: "FINAL RAMP", color: "#ffa073" }
  ];
  const tunnels = [
    { start: 1960, end: 2390 },
    { start: 3870, end: 4255 },
    { start: 7110, end: 7540 },
    { start: 9180, end: 9730 },
    { start: 11835, end: 12135 },
    { start: 13615, end: 14010 }
  ];

  const movingHazards = [
    { x: 2395, type: "boulder", phase: .4, period: 2.9 },
    { x: 4650, type: "boulder", phase: 1.4, period: 2.65 },
    { x: 7080, type: "sweeper", phase: .8, period: 2.75 },
    { x: 9550, type: "boulder", phase: 2, period: 2.4 },
    { x: 11430, type: "sweeper", phase: 1.8, period: 2.6 },
    { x: 13170, type: "boulder", phase: .3, period: 2.45 },
    { x: 15120, type: "sweeper", phase: 2.1, period: 2.5 }
  ];

  const regions = [
    [16650, "Ash Slalom", true],
    [20720, "Crater Shelf", false],
    [24850, "Obsidian Run", false],
    [28920, "Ember Gauntlet", true],
    [32970, "Basalt Viaduct", false],
    [37020, "Furnace Pass", false],
    [41070, "Inferno Ridge", true]
  ];
  for (const [i, [start, name, hasJump]] of regions.entries()) {
    const side = i % 2 ? -1 : 1;
    const bend = 60 + i * 1.7;
    const gapStart = start + 1540;
    const gapEnd = start + 1880;
    tunnels.push({ start: start + 3690, end: start + 4020 });
    zones.push({ x: start, name });
    signs.push({ x: start + 16, label: name.toUpperCase(), color: "#ffac77" });
    turns.push(
      [start + 90, start + 525, side * bend], [start + 615, start + 1175, -side * (bend - 4)],
      [start + 2080, start + 2580, side * (bend + 2)], [start + 2670, start + 3210, -side * bend],
      [start + 3290, start + 3770, side * (38 + i * 2)]
    );
    guardrails.push([start + 120, start + 335], [start + 2725, start + 2940]);
    if (hasJump) {
      gaps.push({ start: gapStart, end: gapEnd, type: "lava" });
      ramps.push({ start: start + 1310, end: gapStart, height: 78 + i * 2 });
      coins.push({ x: gapStart + 120, lane: 0, height: 136 });
    }
    checkpoints.push(start + 15, start + 1215, gapEnd + 125, start + 3190);
    boosts.push({ x: start + 680, lane: side * 54 }, { x: gapEnd + 220, lane: 0 }, { x: start + 3460, lane: -side * 52 });
    for (const [offset, lane] of [[225, 0], [505, -side * 46], [820, 0], [1100, -side * 55], [1260, 0],
      [2070, 0], [2250, side * 56], [2600, 0], [2910, side * 55], [3140, -side * 55], [3390, 0], [3610, -side * 61], [3900, 0]]) {
      coins.push({ x: start + offset, lane });
    }
    for (const [offset, type, phase] of [[810, "boulder", .3], [2470, "sweeper", 1.3], [3700, "boulder", 2.1]]) {
      movingHazards.push({ x: start + offset, type, phase: phase + i, period: 2.7 - i * .105 });
    }
  }
  turns.push([45060, 45660, -57], [45725, 46000, 18]);
  signs.push({ x: 45000, label: "LAST SWITCHBACK", color: "#ffab73" });
  checkpoints.push(44900);
  coins.push({ x: 45170, lane: 0 }, { x: 45450, lane: 48 }, { x: 45870, lane: 0 });
  movingHazards.push({ x: 45440, type: "sweeper", phase: 1.3, period: 2.15 });

  const definitions = [
    { name: "Lava Crossing", finish: 5660, note: "New obstacle · Lava gaps. Build speed before the ramp." },
    { name: "Caldera Run", finish: 10900, note: "Wind through the caldera and build speed for the lava jumps." },
    { name: "Summit Switchbacks", finish: 16500, note: "A longer run with tighter bends and another lava crossing." },
    { name: "Obsidian Marathon", finish: 28500, note: "New obstacle · Rolling boulders. Time your crossing." },
    { name: "Inferno Endurance", finish: 46200, note: "New obstacle · Swinging hammers. Watch their sweep before passing." }
  ];

  const byDistance = (a, b) => a.x - b.x;
  const campaign = definitions.map(({ name, finish, note }, index) => {
    const level = index + 2;
    const levelGaps = gaps.filter(gap => gap.end < finish - 130);
    const levelBoosts = boosts.filter(boost => boost.x < finish - 100).sort(byDistance);
    const levelTurns = turns.filter(([start]) => start < finish);
    return {
      name, finish, note, level, practice: false, meters: Math.round((finish - START) * METERS_PER_UNIT),
      turns: levelTurns, gaps: levelGaps, boosts: levelBoosts,
      tunnels: tunnels.filter(tunnel => tunnel.end < finish - 150),
      guardrails: guardrails.filter(([, end]) => end < finish - 180),
      route: createTrackRoute(levelTurns, START, finish),
      checkpoints: checkpoints.filter(x => x < finish - 180).sort((a, b) => a - b),
      zones: zones.filter(zone => zone.x < finish - 90 && (zone.introduced ?? 2) <= level).sort(byDistance),
      ramps: ramps.filter(ramp => levelGaps.some(gap => gap.start === ramp.end)),
      seesaws: levelGaps.filter(gap => gap.type === "seesaw"),
      coins: coins.filter(coin => coin.x < finish - 55).sort(byDistance),
      signs: signs.filter(sign => sign.x < finish - 85 && (sign.introduced ?? 2) <= level),
      movingHazards: movingHazards.filter(hazard => level >= (hazard.type === "boulder" ? 5 : 6) &&
        hazard.x < finish - 100).sort(byDistance)
    };
  });
  return [buildPracticeLevel(checkpoints), ...campaign, ...buildLavaCityLevels()];
}

function buildLavaCityLevels() {
  const chapters = [
    { name: "Lava Ocean City", note: "Cross the lava ocean and weave around fallen concrete.",
      mission: "You’re Nova Reyes, a rescue driver on the Sun. Find a safe route out of the city." },
    { name: "Last Road to the Cave", note: "Dodge the sweepers and cross the tilting bridges to reach the cave.",
      mission: "Nova, the roads are giving way. The last escape route leads into the cave." },
    { name: "Deep Rockfall", note: "An amber ring marks where a rock is about to fall.",
      mission: "Follow the rescue beacons through the Sun’s caves, Nova. Earth is waiting for your signal." },
    { name: "Furnace Escape", note: "Dodge the rockfalls and vents to reach the final gate and claim the 5,000-point bonus.",
      mission: "Get the evacuation route to the last gate, Nova. The city is counting on you." }
  ];
  return chapters.map(({ name, note, mission }, index) => {
    const level = index + 7;
    const sections = index + 12;
    const length = 4200;
    const finish = sections * length - 160;
    const turns = [], checkpoints = [START], zones = [], guardrails = [];
    const gaps = [], ramps = [], seesaws = [], tunnels = [], movingHazards = [], coins = [], boosts = [], signs = [], city = [];
    if (level === 8) tunnels.push({ start: finish - 188, end: finish + 510, cave: true });
    if (level === 9) tunnels.push({ start: 710, end: 8060, cave: true });
    if (level === 10) tunnels.push({ start: 710, end: 3880, cave: true }, { start: finish - 3400, end: finish - 380, cave: true });

    for (let i = 0; i < sections; i += 1) {
      const s = i * length;
      const side = (i + index) % 2 ? -1 : 1;
      const bend = 32 + index * 4 + (i % 3) * 3;
      const underground = level >= 9 && (i === 0 || level === 9 && i === 1 || level === 10 && i === sections - 1);
      zones.push({ x: s, name: underground ? (i ? "Deep Cavern" : "Cave Passage") :
        (i === 0 ? "Lava Ocean" : ["City Causeway", "Flooded District", "Ash Harbor"][i % 3]) });
      turns.push([s + 550, s + 1190, side * bend], [s + 1440, s + 2160, -side * (bend + 3)],
        [s + 3040, s + 3820, side * 30]);
      if (i) checkpoints.push(s + 160);
      checkpoints.push(s + 1980);
      if (!underground) {
        guardrails.push([s + 600, s + 835], [s + 1600, s + 1790], [s + 3190, s + 3400]);
        const firstBlock = level === 7 && i === 0 ? 900 : 465;
        for (const x of [s + firstBlock, s + 1700, s + 3270]) city.push({ x });
      }
      const hasGap = !underground && i % 3 === 1;
      if (hasGap) {
        const gap = { start: s + 2440, end: s + 2685, type: level === 8 ? "seesaw" : "lava" };
        gaps.push(gap);
        if (gap.type === "seesaw") seesaws.push(gap);
        else ramps.push({ start: s + 2220, end: gap.start, height: 82 });
        signs.push({ x: s + 2155, label: gap.type === "seesaw" ? "TILT BRIDGE" : "LAVA JUMP", color: "#ffbf7c" });
      }
      for (const offset of [315, 965, 1530, 1960, 2780, 3470, 3855]) {
        coins.push({ x: s + offset, lane: offset === 965 ? -side * 61 : 0 });
      }
      if (!underground) boosts.push({ x: s + 2740, lane: side * 56 });
      const hazard = (offset, type, lane, phase = 0) => {
        movingHazards.push({ x: s + offset, type, lane, phase, period: type === "vent" ? 3 : 3.3 });
      };
      hazard(1230, "wreck", side * 54);
      hazard(3710, "wreck", i % 3 === 0 ? 0 : -side * 54);
      if (level === 8) hazard(2820, "sweeper", 0, i * .72);
      if (level >= 9) {
        hazard(880, "rockfall", i % 3 === 0 ? 0 : -side * 60, i * .24);
        hazard(2860, "rockfall", i % 3 === 1 ? 0 : side * 60, i * .17);
      }
      if (level === 10) {
        const phase = .53 + i * .19;
        hazard(1740, "vent", side * 58, phase);
        hazard(1740, "vent", 0, phase);
        hazard(3250, "vent", -side * 57, phase + .52);
      }
    }
    if (level === 8) zones.push({ x: finish - 430, name: "Cave Entrance" });
    if (level === 10) zones.push({ x: finish - 380, name: "Final Causeway" });
    return {
      name, note, mission, solar: true, level, finish, city, turns, checkpoints, zones, guardrails,
      practice: false, meters: Math.round((finish - START) * METERS_PER_UNIT),
      route: createTrackRoute(turns, START, finish), gaps, ramps, seesaws, tunnels,
      movingHazards: movingHazards.sort((a, b) => a.x - b.x), boosts, coins, signs
    };
  });
}

function movingHazardPose(hazard, elapsed) {
  if (hazard.type === "wreck") return { lane: hazard.lane, height: 13, radius: 23 };
  if (hazard.type === "rockfall" || hazard.type === "vent") {
    const clock = elapsed / hazard.period + hazard.phase;
    const cycle = clock - Math.floor(clock);
    if (hazard.type === "vent") {
      return { lane: hazard.lane, height: 41, radius: 29,
        warning: cycle >= .38 && cycle < .62, active: cycle >= .62 && cycle < .91 };
    }
    const fall = Math.max(0, Math.min(1, (cycle - .49) / .23));
    return { lane: hazard.lane, height: 145 - 126 * fall ** 2, radius: 20, rotation: fall * 1.4,
      warning: cycle >= .19 && cycle < .64, visible: cycle >= .49 && cycle < .94,
      active: cycle >= .49 && cycle < .94 };
  }
  const phase = elapsed * Math.PI * 2 / hazard.period + hazard.phase;
  if (hazard.type === "boulder") {
    return { lane: 81 * Math.sin(phase), height: 18, rotation: phase * 1.6, radius: 19 };
  }
  const rotation = .97 * Math.sin(phase);
  return { lane: 99 * Math.sin(rotation), height: 108 - 99 * Math.cos(rotation), rotation, radius: 16 };
}
