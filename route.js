"use strict";

function createTrackRoute(turns, start, finish) {
  const spacing = 8;
  const first = -2200;
  const samples = [];
  let x = first;
  let z = 0;
  let next = 0;
  let prior = 0;

  function headingAt(s) {
    while (next < turns.length && s >= turns[next][1]) {
      prior = turns[next][2] * Math.PI / 180;
      next += 1;
    }
    const turn = turns[next];
    if (!turn || s <= turn[0]) return { heading: prior, curvature: 0 };
    const length = turn[1] - turn[0];
    const phase = (s - turn[0]) * Math.PI / length;
    const delta = turn[2] * Math.PI / 180 - prior;
    return { heading: prior + delta * (1 - Math.cos(phase)) / 2, curvature: delta * Math.sin(phase) * Math.PI / (2 * length) };
  }

  for (let s = first; s <= finish + 2500; s += spacing) {
    const { heading, curvature } = headingAt(s);
    samples.push({ x, z, heading, curvature });
    const middle = headingAt(s + spacing / 2).heading;
    x += Math.cos(middle) * spacing;
    z += Math.sin(middle) * spacing;
  }

  function sample(s, lane = 0) {
    const position = (s - first) / spacing;
    const index = Math.max(0, Math.min(samples.length - 2, Math.floor(position)));
    const a = samples[index];
    const b = samples[index + 1];
    const t = position - index;
    const heading = a.heading + (b.heading - a.heading) * t;
    return {
      x: a.x + (b.x - a.x) * t - Math.sin(heading) * lane,
      z: a.z + (b.z - a.z) * t + Math.cos(heading) * lane,
      heading,
      curvature: a.curvature + (b.curvature - a.curvature) * t
    };
  }

  const line = [];
  for (let s = start; s < finish; s += 35) line.push({ s, ...sample(s) });
  line.push({ s: finish, ...sample(finish) });
  return { sample, line };
}

function drawRoutePreview(canvas, route, color) {
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const points = route.line;
  const minZ = Math.min(...points.map(point => point.z));
  const maxZ = Math.max(...points.map(point => point.z));
  const first = points[0];
  const last = points.at(-1);
  const horizontal = (canvas.width - 32) / Math.max(1, last.x - first.x);
  const vertical = Math.min(horizontal * 2.4, (canvas.height - 22) / Math.max(1, maxZ - minZ));
  const project = point => [16 + (point.x - first.x) * horizontal,
    canvas.height / 2 + (point.z - (minZ + maxZ) / 2) * vertical];
  pen.beginPath();
  pen.moveTo(...project(first));
  for (const point of points.slice(1)) pen.lineTo(...project(point));
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.lineWidth = 8;
  pen.strokeStyle = color + "38";
  pen.stroke();
  pen.lineWidth = 3;
  pen.strokeStyle = color;
  pen.stroke();
  for (const point of [first, last]) {
    pen.beginPath();
    pen.arc(...project(point), 3.5, 0, Math.PI * 2);
    pen.fillStyle = point === first ? color : "#fff4e9";
    pen.fill();
  }
}

function createRouteMap(canvas, route, checkpoints, boosts, start, finish, hazards = []) {
  const pen = canvas.getContext("2d");
  const positions = route.line;
  const minX = Math.min(...positions.map(p => p.x));
  const maxX = Math.max(...positions.map(p => p.x));
  const minZ = Math.min(...positions.map(p => p.z));
  const maxZ = Math.max(...positions.map(p => p.z));
  const pads = checkpoints.map(s => route.sample(s));
  const pickups = boosts.map(({ x, lane }) => route.sample(x, lane));
  const obstacles = hazards.map(({ x, lane = 0 }) => ({ distance: x, ...route.sample(x, lane) }));
  let width = 0;
  let height = 0;

  function draw(game, expanded) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h || !pen) return;
    if (width !== w || height !== h) {
      width = w;
      height = h;
      const density = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * density);
      canvas.height = Math.round(h * density);
      pen.setTransform(density, 0, 0, density, 0, 0);
    }
    const current = route.sample(game.x, game.lane);
    const ahead = route.sample(Math.min(finish, game.x + 780));
    const behind = route.sample(Math.max(start, game.x - 420));
    const pad = expanded ? 19 : 11;
    const scale = expanded ? Math.min((w - pad * 2) / (maxX - minX), (h - pad * 2) / Math.max(1, maxZ - minZ)) :
      Math.min((w - pad * 2) / 1850, (h - pad * 2) / 1350);
    const longOverview = expanded && finish - start > 22000;
    const verticalScale = longOverview ? Math.min(scale * 3, (h - pad * 2) / Math.max(1, maxZ - minZ)) : scale;
    const middleX = expanded ? (minX + maxX) / 2 : (ahead.x + behind.x) / 2;
    const middleZ = expanded ? (minZ + maxZ) / 2 : (ahead.z + behind.z) / 2;
    const project = p => [(p.x - middleX) * scale + w / 2, (p.z - middleZ) * verticalScale + h / 2];

    pen.clearRect(0, 0, w, h);
    pen.strokeStyle = "#77889e20";
    pen.lineWidth = 1;
    pen.beginPath();
    const interval = expanded ? 22 : 15;
    for (let x = (w / 2 - middleX * scale) % interval; x < w; x += interval) {
      pen.moveTo(x, 0); pen.lineTo(x, h);
    }
    for (let y = (h / 2 - middleZ * verticalScale) % interval; y < h; y += interval) {
      pen.moveTo(0, y); pen.lineTo(w, y);
    }
    pen.stroke();

    const path = expanded ? positions : positions.filter(p => p.s >= game.x - 1850 && p.s <= game.x + 2300);
    function drawPath(points, thickness, color) {
      if (points.length < 2) return;
      pen.beginPath();
      pen.moveTo(...project(points[0]));
      for (let i = 1; i < points.length; i += 1) pen.lineTo(...project(points[i]));
      pen.lineJoin = "round";
      pen.lineCap = "round";
      pen.lineWidth = thickness;
      pen.strokeStyle = color;
      pen.stroke();
    }
    drawPath(path, expanded ? 8 : 7, "#131724");
    drawPath(path, expanded ? 4 : 3.5, "#929db8");
    drawPath([...path.filter(p => p.s <= game.x), current], expanded ? 3.5 : 3, "#ff8155");

    function dot(p, radius, tint, outline = "#10141f") {
      const [x, y] = project(p);
      pen.beginPath();
      pen.arc(x, y, radius, 0, Math.PI * 2);
      pen.fillStyle = tint;
      pen.fill();
      pen.strokeStyle = outline;
      pen.lineWidth = 1.3;
      pen.stroke();
    }

    pads.forEach((p, i) => {
      dot(p, longOverview ? 3.1 : expanded ? 3.9 : 3.3, i === game.checkpoint.index ? "#aaffca" : "#a6a8bf");
    });
    pickups.forEach((p, i) => {
      if (game.collectedBoosts.has(i)) return;
      dot(p, longOverview ? 3.5 : expanded ? 4.2 : 3.6, "#68ebff");
    });
    for (const p of obstacles) {
      if (!expanded && Math.abs(p.distance - game.x) > 2000) continue;
      const [x, y] = project(p);
      const mark = longOverview ? 2.9 : 3.8;
      pen.beginPath();
      pen.moveTo(x, y - mark);
      pen.lineTo(x + mark, y + mark * .8);
      pen.lineTo(x - mark, y + mark * .8);
      pen.closePath();
      pen.fillStyle = "#ff9c62";
      pen.strokeStyle = "#241520";
      pen.lineWidth = 1;
      pen.fill();
      pen.stroke();
    }
    const [fx, fy] = project(positions.at(-1));
    const flag = expanded ? 4.2 : 3.6;
    for (let i = 0; i < 4; i += 1) {
      pen.fillStyle = i === 0 || i === 3 ? "#f2edf7" : "#34394c";
      pen.fillRect(fx - flag + (i % 2) * flag, fy - flag + Math.floor(i / 2) * flag, flag, flag);
    }

    const [cx, cy] = project(game.edgeFall ?? current);
    pen.save();
    pen.translate(cx, cy);
    const heading = game.edgeFall?.heading ?? game.heading;
    pen.rotate(Math.atan2(Math.sin(heading) * verticalScale, Math.cos(heading) * scale));
    pen.beginPath();
    pen.moveTo(expanded ? 9 : 7, 0);
    pen.lineTo(-5, 4.6);
    pen.lineTo(-3, 0);
    pen.lineTo(-5, -4.6);
    pen.closePath();
    pen.fillStyle = "#ff804f";
    pen.strokeStyle = "#ffe6d3";
    pen.lineWidth = 1.15;
    pen.fill();
    pen.stroke();
    pen.restore();
  }

  return { draw };
}
