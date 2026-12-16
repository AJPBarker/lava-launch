"use strict";

function createLavaCity({ T, world, course, lava, smokeMap, mat, texture, seed }) {
  const base = LAVA_LEVEL + 24;
  const seaDepth = 1080;
  const shore = 880;
  const surgeSpeed = 155;
  const crestWidth = 54;
  const facade = texture(128, 128, (pen, w, h) => {
    pen.fillStyle = "#7b8390";
    pen.fillRect(0, 0, w, h);
    for (let row = 0; row < 12; row += 1) {
      for (let column = 0; column < 8; column += 1) {
        const light = seed(row * 21 + column * 4.7);
        const tint = light < .40 ? "#293746" : light < .68 ? "#637989" : light < .84 ? "#aac5ce" : "#ffce94";
        pen.fillStyle = "#545f6a";
        pen.fillRect(column * 16 + 2, row * 10 + 5, 12, 8);
        pen.fillStyle = tint;
        pen.fillRect(column * 16 + 3, row * 10 + 5, 10, 6);
      }
    }
  });
  const concrete = mat(0x31313a, { roughness: .94 });
  const steel = mat(0xffffff, { map: facade, roughness: .61, metalness: .28,
    emissive: 0x505766, emissiveIntensity: .38 });
  const flameMap = texture(64, 96, (pen, w, h) => {
    const pixels = pen.createImageData(w, h);
    for (let y = 0; y < h; y += 1) {
      const rise = 1 - y / h;
      const bend = .12 * Math.sin(rise * 11) + .08 * Math.sin(rise * 18);
      for (let x = 0; x < w; x += 1) {
        const across = x / w * 2 - 1;
        const tongues = Math.sin(across * 12 - rise * 8) * .13 + Math.sin(across * 26 + rise * 16) * .06;
        const edge = (1 - rise) ** .65 * .87 + tongues;
        const heat = Math.max(0, 1 - rise * .88 - Math.abs(across - bend) * .48);
        const opacity = Math.max(0, Math.min(1, (edge - Math.abs(across - bend)) * 7)) *
          Math.min(1, rise * 8) * (1 - rise * .64);
        pixels.data.set([255, 45 + heat * 177, 7 + heat * 98, opacity * 236], (y * w + x) * 4);
      }
    }
    pen.putImageData(pixels, 0, 0);
  });
  const fire = new T.MeshBasicMaterial({ map: flameMap, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
  const smoke = new T.MeshBasicMaterial({ map: smokeMap, transparent: true, depthWrite: false });
  const cube = new T.BoxGeometry(1, 1, 1);
  const particle = new T.PlaneGeometry(1, 1);
  const dummy = new T.Object3D();
  const billboard = new T.Quaternion();
  const groupTurn = new T.Quaternion();
  const color = new T.Color();
  const hot = new T.Color(0xff5c29);
  const charred = new T.Color(0x352725);
  const clamp = T.MathUtils.clamp;
  const smooth = T.MathUtils.smoothstep;

  function instances(parent, geometry, material, count, name) {
    const mesh = new T.InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  }

  function surge(parent, side) {
    const geometry = new T.PlaneGeometry(1, 1, 4, 18);
    geometry.rotateX(-Math.PI / 2);
    const mesh = new T.Mesh(geometry, lava);
    mesh.name = "Lava ocean surge";
    mesh.frustumCulled = false;
    parent.add(mesh);
    return { mesh, side };
  }

  function drawSurge({ mesh, side }, age) {
    mesh.visible = age >= 0 && age < 6.4;
    if (!mesh.visible) return;
    const front = shore - Math.min(age, 4) * surgeSpeed;
    const depth = seaDepth - front;
    const height = 48 * (1 - smooth(age, 4, 6.4));
    const vertices = mesh.geometry.attributes.position;
    for (let i = 0; i < vertices.count; i += 1) {
      const distance = (.5 + side * vertices.getZ(i)) * depth;
      const crest = smooth(distance, 0, crestWidth) * (1 - smooth(distance, 115, 225));
      vertices.setY(i, -1 + height * crest * (.92 + .08 * Math.cos(vertices.getX(i) * 15)));
    }
    vertices.needsUpdate = true;
    mesh.position.set(0, LAVA_LEVEL, side * (front + depth * .5));
    mesh.scale.set(560, 1, depth);
  }

  function makeDistrict({ x }, index) {
    const group = new T.Group();
    const at = course.route.sample(x);
    group.name = "Lava ocean district";
    group.position.set(at.x, 0, at.z);
    group.rotation.y = -at.heading;
    world.add(group);
    const towers = [];
    const colorOptions = [0xc8c3b7, 0xb0bdca, 0x9eb1b4, 0xc1a79b, 0xa9a6bd];
    const cosine = Math.cos(at.heading);
    const sine = Math.sin(at.heading);
    for (const side of [-1, 1]) {
      for (const [i, [offset, lane]] of [[-165, 316], [69, 359], [187, 480], [-117, 528], [38, 696]].entries()) {
        const key = index * 53 + i * 13 + side * 7;
        const width = 66 + 55 * seed(key + 2);
        const depth = 69 + 42 * seed(key + 3);
        const height = 190 + 355 * seed(key + 4);
        const localX = offset + 37 * (seed(key) - .5);
        const worldX = at.x + cosine * localX - sine * lane * side;
        const worldZ = at.z + sine * localX + cosine * lane * side;
        const clearance = ROAD_HALF_WIDTH + Math.hypot(width * 1.3, depth * 1.4) / 2 + 35;
        if (course.route.line.some(road => (road.x - worldX) ** 2 + (road.z - worldZ) ** 2 < clearance ** 2)) continue;
        towers.push({ x: localX, lane, side, width, depth, height,
          shade: new T.Color(colorOptions[Math.floor(seed(key + 5) * colorOptions.length)]),
          contact: Math.max(0, (shore + crestWidth * .53 - lane - depth / 2) / surgeSpeed),
          lean: seed(key + 8) < .5 ? -1 : 1 });
      }
    }

    const foundations = instances(group, cube, concrete, towers.length, "Tower foundations");
    for (const [i, tower] of towers.entries()) {
      dummy.position.set(tower.x, base - 16, tower.lane * tower.side);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(tower.width * 1.3, 32, tower.depth * 1.4);
      dummy.updateMatrix();
      foundations.setMatrixAt(i, dummy.matrix);
    }
    foundations.instanceMatrix.needsUpdate = true;
    const sections = instances(group, cube, steel, towers.length * 4, "Skyscrapers and rubble");
    const flames = instances(group, particle, fire, towers.length * 2, "Tower flames");
    const plumes = instances(group, particle, smoke, towers.length * 2, "Tower smoke");
    flames.count = plumes.count = 0;
    return { x, group, towers, sections, flames, plumes, waves: [surge(group, -1), surge(group, 1)], lastAge: -2 };
  }

  function drawTowers(district, age, camera) {
    const { towers, sections, flames, plumes, group } = district;
    groupTurn.setFromAxisAngle(T.Object3D.DEFAULT_UP, -group.rotation.y);
    billboard.copy(camera.quaternion).premultiply(groupTurn);
    let burning = 0;
    for (const [i, tower] of towers.entries()) {
      const contact = age - tower.contact;
      const collapse = smooth(contact, 1, 2.65);
      const tremor = Math.sin(contact * 38 + i) * smooth(contact, .25, 1) * (1 - collapse);
      let bottom = 0;
      for (const [j, ratio] of [.36, .26, .23, .15].entries()) {
        const height = tower.height * ratio;
        const width = tower.width * (1 - .14 * j);
        const depth = tower.depth * (1 - .13 * j);
        const fallen = smooth(contact, 1 + (3 - j) * .10, 2.55 + j * .22);
        const swing = Math.sin(Math.PI * fallen);
        const y = T.MathUtils.lerp(bottom + height / 2, j === 0 ? 20 : 8 + j * 3, fallen) + j * swing * 10;
        dummy.position.set(tower.x + tower.lean * (j * 32 * fallen + j * 14 * swing) + 5 * tremor, base + y,
          tower.lane * tower.side + j * tower.side * 13 * fallen);
        dummy.rotation.set(tower.side * fallen * .16 * j, fallen * .37 * j,
          tower.lean * j * (fallen * .28 + swing * .16) + tremor * .023);
        dummy.scale.set(width * (1 + fallen * .15), T.MathUtils.lerp(height, j === 0 ? 40 : 13 + j * 2, fallen), depth);
        dummy.updateMatrix();
        sections.setMatrixAt(i * 4 + j, dummy.matrix);
        color.copy(tower.shade).lerp(hot, .74 * smooth(contact, 0, .65)).lerp(charred, collapse);
        sections.setColorAt(i * 4 + j, color);
        bottom += height;
      }
      if (contact < 0 || contact > 4.8) continue;
      const scale = smooth(contact, 0, .4) * (1 - smooth(contact, 2.3, 4.8));
      for (let j = 0; j < 2; j += 1) {
        const flicker = .9 + .17 * Math.sin(contact * 21 + j * 3 + i);
        dummy.quaternion.copy(billboard);
        dummy.position.set(tower.x - (j ? .55 : .18) * tower.width,
          base + (55 + tower.height * .08 * j) * scale,
          (tower.lane - tower.depth * (j ? .33 : .62) - 8) * tower.side);
        dummy.scale.set(112 * scale * flicker, 184 * scale * flicker, 1);
        dummy.updateMatrix();
        flames.setMatrixAt(burning, dummy.matrix);
        dummy.position.x += (18 + j * 15) * contact;
        dummy.position.y += 60 + (74 + j * 11) * contact;
        dummy.scale.set(181 * scale + 23, 228 * scale + 29, 1);
        dummy.updateMatrix();
        plumes.setMatrixAt(burning, dummy.matrix);
        burning += 1;
      }
    }
    flames.count = plumes.count = burning;
    flames.instanceMatrix.needsUpdate = plumes.instanceMatrix.needsUpdate = true;
    sections.instanceMatrix.needsUpdate = sections.instanceColor.needsUpdate = true;
  }

  const districts = course.city.map(makeDistrict);
  return function drawCity(game, camera) {
    for (const district of districts) {
      district.group.visible = Math.abs(game.x - district.x) < 3700;
      if (!district.group.visible) continue;
      const arrival = game.cityFloods.get(district.x);
      const age = arrival === undefined ? -1 : Math.min(9, Math.max(0, game.elapsed - arrival));
      if (age === district.lastAge) continue;
      district.lastAge = age;
      for (const wave of district.waves) drawSurge(wave, age);
      drawTowers(district, age, camera);
    }
  };
}
