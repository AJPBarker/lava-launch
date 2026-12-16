"use strict";

function createRaceScene(canvas, course) {
  const T = THREE;
  const renderer = new T.WebGLRenderer({ canvas, alpha: false, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(50, 1, 2, 6500);
  const world = new T.Group();
  const gallery = new T.Group();
  scene.add(world, gallery);
  scene.fog = new T.FogExp2(0x55374a, .00036);
  const skyLight = new T.HemisphereLight(0xdbe2ff, 0xa95c4e, 1.6);
  scene.add(skyLight);
  const sunlight = new T.DirectionalLight(0xffcc9b, 2.45);
  sunlight.position.set(3, 5, -4);
  const fill = new T.DirectionalLight(0x8fc2ff, 1.3);
  fill.position.set(-5, 2, 4);
  const underbodyLight = new T.DirectionalLight(0xc9dfff, 3.1);
  underbodyLight.position.set(2, -5, 2);
  const showroomAmbient = new T.AmbientLight(0xd8e2ff, .68);
  scene.add(sunlight, fill, underbodyLight, showroomAmbient);

  const seed = n => {
    const value = Math.sin(n * 71.49 + 39.71) * 43758.5453;
    return value - Math.floor(value);
  };
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const mat = (color, options = {}) => new T.MeshStandardMaterial({ color, roughness: .78, ...options });
  const unit = new T.BoxGeometry(1, 1, 1);
  const sphere = new T.SphereGeometry(1, 17, 12);
  const cylinder = new T.CylinderGeometry(1, 1, 1, 16);
  const yAxis = new T.Vector3(0, 1, 0);
  const scratch = new T.Vector3();
  const point = new T.Vector3();

  function place(parent, geometry, material, x = 0, y = 0, z = 0) {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function box(parent, material, x, y, z, sx, sy, sz) {
    const mesh = place(parent, unit, material, x, y, z);
    mesh.scale.set(sx, sy, sz);
    return mesh;
  }

  function rod(parent, material, from, to, radius) {
    const mesh = place(parent, cylinder, material);
    point.set(...from);
    scratch.set(...to).sub(point);
    mesh.position.copy(point).addScaledVector(scratch, .5);
    mesh.quaternion.setFromUnitVectors(yAxis, scratch.clone().normalize());
    mesh.scale.set(radius, scratch.length(), radius);
    return mesh;
  }

  function tube(parent, material, points, radius, segments = 16) {
    const path = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)));
    const mesh = place(parent, new T.TubeGeometry(path, segments, radius, 6, false), material);
    mesh.userData.bendWithTrack = parent === world;
    return mesh;
  }

  function routePosition(object, s, height, lane = 0) {
    const location = course.route.sample(s, lane);
    object.position.set(location.x, height, location.z);
    return location;
  }

  function alignWithTrack(mesh) {
    const location = routePosition(mesh, mesh.position.x, mesh.position.y, mesh.position.z);
    mesh.rotateOnWorldAxis(yAxis, -location.heading);
  }

  function bendWithTrack(mesh) {
    mesh.updateMatrix();
    const vertices = mesh.geometry.attributes.position;
    const location = new T.Vector3();
    for (let i = 0; i < vertices.count; i += 1) {
      location.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrix);
      const p = course.route.sample(location.x, location.z);
      vertices.setXYZ(i, p.x, location.y, p.z);
    }
    mesh.geometry.computeVertexNormals();
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.setScalar(1);
  }

  function texture(width, height, paint) {
    const source = document.createElement("canvas");
    source.width = width;
    source.height = height;
    paint(source.getContext("2d"), width, height);
    const map = new T.CanvasTexture(source);
    map.colorSpace = T.SRGBColorSpace;
    return map;
  }

  const environmentMap = texture(384, 192, (pen, w, h) => {
    const sky = pen.createLinearGradient(0, 0, 0, h);
    for (const [at, color] of [[0, "#365279"], [.29, "#95b1d8"], [.47, "#e8bca6"], [.53, "#4a353a"], [.68, "#2d242d"], [1, "#2c313d"]]) sky.addColorStop(at, color);
    pen.fillStyle = sky;
    pen.fillRect(0, 0, w, h);
    const glow = pen.createRadialGradient(220, 66, 1, 220, 66, 52);
    glow.addColorStop(0, "#fff6d4");
    glow.addColorStop(1, "#ffce8800");
    pen.fillStyle = glow;
    pen.fillRect(165, 12, 110, 108);
    pen.fillStyle = "#e5f1ff";
    pen.fillRect(34, 37, 112, 13);
    pen.fillStyle = "#fcd7b3";
    pen.fillRect(282, 69, 59, 11);
  });
  environmentMap.mapping = T.EquirectangularReflectionMapping;
  const pmrem = new T.PMREMGenerator(renderer);
  const reflections = pmrem.fromEquirectangular(environmentMap);
  scene.environment = reflections.texture;
  pmrem.dispose();
  environmentMap.dispose();

  const skyMaterial = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { garage: { value: 0 }, solar: { value: course.solar ? 1 : 0 } },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 direction;
      uniform float garage;
      uniform float solar;
      float rand(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7))) * 43758.5453); }
      float cloud(vec2 p) {
        vec2 f=fract(p), i=floor(p);
        vec2 u=f*f*(3.-2.*f);
        return mix(mix(rand(i),rand(i+vec2(1,0)),u.x), mix(rand(i+vec2(0,1)),rand(i+vec2(1,1)),u.x),u.y);
      }
      void main() {
        vec3 d = normalize(direction);
        if (solar > .5 && garage < .5) {
          float horizon = exp(-max(0.,d.y+.035)*8.2);
          vec2 p = vec2(atan(d.z,d.x)*4.6,d.y*5.4);
          float dust = cloud(p*1.3)*cloud(p*3.4+.54);
          vec3 dark = vec3(.016,.017,.037) + vec3(.08,.058,.13)*dust;
          vec3 glow = vec3(.69,.175,.067) * horizon * (.82 + .26*sin(p.x*2.1));
          gl_FragColor = vec4(dark + glow*horizon, 1.);
          return;
        }
        vec3 sun = normalize(vec3(.82,.21,-.38));
        float angle = max(0.,dot(d,sun));
        float horizon = exp(-abs(d.y-.08)*4.4);
        vec3 color = mix(vec3(.026,.034,.075), vec3(.31,.15,.17), horizon);
        color += vec3(.75,.29,.095) * pow(angle,11.) * (horizon*.78+.17);
        color += vec3(1.,.71,.39) * smoothstep(.9981,.9994,angle);
        vec2 p = vec2(atan(d.z,d.x)*8.,d.y*34.);
        float vapor = cloud(p)+.49*cloud(p*2.2)+.21*cloud(p*4.1);
        float streak = smoothstep(.69,1.1,vapor) * smoothstep(-.06,.18,d.y) * (1.-smoothstep(.29,.68,d.y));
        color = mix(color, vec3(.105,.077,.133)+vec3(.39,.14,.079)*pow(angle,4.), streak*.78);
        float showroom = pow(max(0.,dot(d,normalize(vec3(-.6,.27,.72)))),9.);
        vec3 studio = mix(vec3(.045,.06,.09),vec3(.14,.205,.27),showroom + .26*horizon);
        gl_FragColor = vec4(mix(color,studio,garage),1.);
      }`
  });
  const sky = place(scene, new T.SphereGeometry(4300, 32, 18), skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -20;
  const solarSky = course.solar ? createSolarSky(T, texture, seed) : null;
  if (solarSky) scene.add(solarSky);

  const asphaltTexture = texture(192, 192, (pen, w, h) => {
    const image = pen.createImageData(w, h);
    for (let i = 0; i < w * h; i += 1) {
      const grain = 13 * seed(i + 15) + (seed(i + 270) > .981 ? 26 : 0);
      image.data.set([47 + grain, 48 + grain, 58 + grain, 255], i * 4);
    }
    pen.putImageData(image, 0, 0);
    for (let i = 0; i < 58; i += 1) {
      const x = seed(i * 3) * w;
      const y = seed(i * 3 + 1) * h;
      pen.fillStyle = i % 3 ? "#342f3a" : "#57505a";
      pen.fillRect(x, y, 1 + seed(i * 3 + 2) * 6, 1);
    }
  });
  asphaltTexture.wrapS = asphaltTexture.wrapT = T.RepeatWrapping;
  asphaltTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const asphalt = mat(0xffffff, { map: asphaltTexture, roughness: .94, side: T.DoubleSide });
  const trim = mat(0x221e29, { roughness: .62 });
  const concrete = mat(0x555260, { roughness: .92 });
  const stripe = mat(0xb5937a, { emissive: 0x3c261e });
  const edge = course.practice ? mat(0xffb67e, { emissive: 0x6e3016 }) : mat(0x79554b);
  const hotPaint = mat(0xffa450, { emissive: 0x9b3517, emissiveIntensity: .65, metalness: .15 });
  const bridgePaint = mat(0x577f84, { metalness: .56, roughness: .36 });
  const bridgeLine = mat(0xb2dae0, { emissive: 0x24616f, emissiveIntensity: .35 });
  const cyan = new T.MeshBasicMaterial({ color: 0x5edbe2 });
  const darkCyan = mat(0x203e4b, { metalness: .35 });
  const signPost = mat(0x302f3b, { metalness: .42 });
  const halfRoad = ROAD_HALF_WIDTH;

  function surface(parent, profile, material, halfWidth = halfRoad) {
    const positions = [];
    const uv = [];
    const indices = [];
    profile.forEach(([x, y], i) => {
      positions.push(x, y, -halfWidth, x, y, halfWidth);
      uv.push(x / 110, 0, x / 110, halfWidth / 49);
      if (i > 0) {
        const a = (i - 1) * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const mesh = place(parent, geometry, material);
    mesh.userData.bendWithTrack = parent === world;
    return mesh;
  }

  function roadside(parent, profile, material = trim) {
    for (let i = 1; i < profile.length; i += 1) {
      const [a, ya] = profile[i - 1];
      const [b, yb] = profile[i];
      const width = Math.hypot(b - a, yb - ya);
      const angle = Math.atan2(yb - ya, b - a);
      for (const side of [-1, 1]) {
        box(parent, material, (a + b) / 2, (ya + yb) / 2 - 4, side * (halfRoad - 2), width + .35, 8, 8).rotation.z = angle;
      }
    }
  }

  function roadSection(start, end) {
    const length = end - start;
    const samples = Math.ceil(length / 27);
    const profile = Array.from({ length: samples + 1 }, (_, i) => [start + length * i / samples, 0]);
    surface(world, profile, asphalt);
    function span(material, height, lane, deep, wide) {
      const geometry = new T.BoxGeometry(length, deep, wide, samples, 1, 1);
      const mesh = place(world, geometry, material, (start + end) / 2, height, lane);
      mesh.userData.bendWithTrack = true;
    }
    span(trim, -12, 0, 22, halfRoad * 2);
    for (const side of [-1, 1]) {
      span(concrete, .6, side * (halfRoad - 1), 2.6, 6);
      span(edge, .84, side * (halfRoad - 11), .65, 1.25);
    }
    for (let x = Math.ceil((start + 13) / 61) * 61; x < end - 13; x += 61) {
      box(world, stripe, x, .44, 0, 24, .65, 1.65);
    }
  }

  function ramp({ start, end, height }) {
    const profile = Array.from({ length: 15 }, (_, i) => {
      const t = i / 14;
      return [start + (end - start) * t, height * (.35 * t + .65 * t * t)];
    });
    surface(world, profile, asphalt);
    roadside(world, profile, edge);
    for (const side of [-1, 1]) {
      const points = profile.map(([x, yl]) => [x, yl + 2, side * (halfRoad - 10)]);
      tube(world, hotPaint, points, 1.75, 27);
      for (let i = 3; i < profile.length; i += 2) {
        const [x, y] = profile[i];
        rod(world, concrete, [x - 16, -3, side * 100], [x, y, side * 100], 1.5);
      }
    }
    for (let i = 5; i < profile.length; i += 3) {
      const [x, y] = profile[i];
      for (const side of [-1, 1]) {
        box(world, hotPaint, x, y + .8, side * 44, 2.5, 1.4, 46).rotation.y = side * -.3;
      }
    }
  }

  const boundaries = course.gaps.map(gap => ({
    start: course.ramps.find(item => item.end === gap.start)?.start ?? gap.start, end: gap.end
  }));
  let cursor = -400;
  for (const cut of boundaries) {
    roadSection(cursor, cut.start);
    cursor = cut.end;
  }
  roadSection(cursor, course.finish + 450);
  course.ramps.forEach(ramp);

  function createSeesaw(gap) {
    const middle = (gap.start + gap.end) * .5;
    const width = gap.end - gap.start;
    for (const side of [-1, 1]) {
      rod(world, concrete, [middle - 33, -83, side * 99], [middle, -5, side * 100], 7);
      rod(world, concrete, [middle + 33, -83, side * 99], [middle, -5, side * 100], 7);
    }
    rod(world, trim, [middle, -7, -121], [middle, -7, 121], 6.5);
    const deck = new T.Group();
    const hinge = new T.Group();
    hinge.position.x = middle;
    world.add(hinge);
    hinge.add(deck);
    surface(deck, [[-width / 2, 0], [width / 2, 0]], asphalt);
    box(deck, trim, 0, -7, 0, width, 13, 226);
    for (const side of [-1, 1]) {
      box(deck, hotPaint, 0, 1.4, side * 108, width, 2.4, 5);
      for (let x = -width / 2 + 10; x < width / 2; x += 22) {
        box(deck, x % 3 ? edge : hotPaint, x, -4, side * 113, 10, 4, 3).rotation.z = -.53;
      }
    }
    return deck;
  }

  function createBridge({ start, end }) {
    const count = 27;
    const length = end - start;
    const deck = Array.from({ length: count }, (_, i) => [start + length * i / (count - 1), -19 * Math.sin(Math.PI * i / (count - 1))]);
    surface(world, deck, asphalt);
    roadside(world, deck, bridgePaint);
    for (const [x, y] of deck) box(world, iBeam, x, y - 4, 0, 13, 7, 232);
    for (const side of [-1, 1]) {
      const z = side * 112;
      const cable = deck.map(([x, y], i) => [x, y + 54 - 34 * Math.sin(Math.PI * i / (count - 1)), z]);
      tube(world, bridgeLine, cable, 2.2, 38);
      for (let i = 2; i < count - 1; i += 2) rod(world, bridgePaint, [deck[i][0], deck[i][1], z], cable[i], 1);
      for (const x of [start, end]) {
        box(world, signPost, x, 22, z, 8, 65, 9);
        box(world, cyan, x, 53, z, 9, 3, 10);
      }
    }
    for (const x of [start, end]) box(world, bridgePaint, x, 57, 0, 8, 6, 233);
  }

  const iBeam = mat(0x54414a, { metalness: .34 });
  const tiltDecks = course.gaps.filter(gap => gap.type === "seesaw").map(gap => ({ gap, deck: createSeesaw(gap) }));
  course.gaps.filter(gap => gap.type === "bridge").forEach(createBridge);
  for (const mesh of world.children) {
    if (mesh.userData.bendWithTrack) bendWithTrack(mesh);
    else alignWithTrack(mesh);
  }

  const lava = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { time: { value: 0 } },
    vertexShader: `
      varying vec3 worldPosition;
      void main() {
        worldPosition = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPosition,1.);
      }`,
    fragmentShader: `
      uniform float time;
      varying vec3 worldPosition;
      float rand(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 f=fract(p), i=floor(p);
        vec2 u=f*f*(3.-2.*f);
        return mix(mix(rand(i),rand(i+vec2(1,0)),u.x), mix(rand(i+vec2(0,1)),rand(i+vec2(1,1)),u.x),u.y);
      }
      void main() {
        vec2 p=worldPosition.xz*.028;
        vec2 flow = vec2(noise(p*.4 + time*.12),noise(p*.4 - time*.13));
        p += flow*3.;
        float wave = sin(p.x + p.y*.34 + time*.95)*cos(p.y*.87-time*.38);
        float ripple = .68*wave + .48*(noise(p*2.8+.12*time)-.5);
        float seam = 1.-smoothstep(.055,.32,abs(ripple));
        float dots = noise(p*7.);
        vec3 color = mix(vec3(.19,.036,.037), vec3(.75,.115,.032), smoothstep(.08,.92,dots));
        color = mix(color,vec3(1.0,.44,.071),seam*seam);
        color += vec3(.27,.16,.021)*pow(seam,8.);
        float dist = length(cameraPosition - worldPosition);
        float fog = 1.-exp(-dist*dist*.00000017);
        gl_FragColor = vec4(mix(color,vec3(.34,.17,.22),fog),1.);
      }`
  });

  function lavaPool(start, end, altitude, width) {
    const pool = place(world, new T.PlaneGeometry(end - start, width), lava, (start + end) * .5, altitude);
    pool.rotation.x = -Math.PI / 2;
    alignWithTrack(pool);
  }
  const lavaBed = place(world, new T.PlaneGeometry(course.finish * 1.7, 14500), lava, course.finish / 2, LAVA_LEVEL, 900);
  lavaBed.rotation.x = -Math.PI / 2;
  course.gaps.forEach(gap => lavaPool(gap.start - 13, gap.end + 13, -59, 550));

  const rocks = mat(0xffffff, { vertexColors: true, flatShading: true, roughness: 1 });
  rocks.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 cliffPosition;\n' + shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      cliffPosition = (modelMatrix * vec4(position, 1.)).xyz;
    `);
    shader.fragmentShader = 'varying vec3 cliffPosition;\n' + shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      vec3 p = cliffPosition;
      float beds = sin(p.y*.21 + sin(p.x*.018 + p.z*.012)*1.65 + sin(p.x*.071)*.53);
      float seam = smoothstep(.55,.97,beds) - smoothstep(.92,1.,beds)*.47;
      float grain = fract(sin(dot(floor(p*1.23),vec3(14.231,35.774,21.117)))*43758.5453);
      float speckle = mix(.83,1.19,grain);
      float vertical = .5 + .5*sin(p.z*.07+p.x*.085+sin(p.y*.083)*.8);
      diffuseColor.rgb *= speckle * (.89 + .25*seam + .17*vertical);
    `);
  };
  const rockColors = [0x443039, 0x71444b, 0x4f3848, 0x775564, 0x684751].map(color => new T.Color(color));
  const roadCentre = [course.route.sample(course.START - 230), ...course.route.line, course.route.sample(course.finish + 130)];
  const roadClearance = 302;

  function cliffFootprint(points, cx, cz, heading) {
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const outline = points.flat().map(([x, , z]) => {
      const dx = x - cx;
      const dz = z - cz;
      return [dx * cos - dz * sin, dx * sin + dz * cos];
    }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    function half(sequence) {
      const hull = [];
      for (const p of sequence) {
        while (hull.length >= 2) {
          const [ax, az] = hull[hull.length - 2];
          const [bx, bz] = hull[hull.length - 1];
          if ((bx - ax) * (p[1] - az) - (bz - az) * (p[0] - ax) > 0) break;
          hull.pop();
        }
        hull.push(p);
      }
      return hull.slice(0, -1);
    }
    return [...half(outline), ...half(outline.reverse())];
  }

  function clearCliffPosition(points, cx, cz) {
    const position = course.route.sample(cx, cz);
    const hull = cliffFootprint(points, cx, cz, position.heading);
    const radiusX = Math.max(...hull.map(p => Math.abs(p[0]))) + roadClearance;
    const radiusZ = Math.max(...hull.map(p => Math.abs(p[1]))) + roadClearance;
    const neighbours = roadCentre.filter(p => Math.abs(p.x - position.x) <= radiusX);
    const overlapsRoad = z => neighbours.some(p => {
      const x = p.x - position.x;
      const lateral = p.z - z;
      if (Math.abs(lateral) > radiusZ) return false;
      let inside = true;
      for (let i = 0; i < hull.length; i += 1) {
        const [ax, az] = hull[i];
        const [bx, bz] = hull[(i + 1) % hull.length];
        const dx = bx - ax;
        const dz = bz - az;
        if (dx * (lateral - az) - dz * (x - ax) < 0) inside = false;
        const t = clamp(((x - ax) * dx + (lateral - az) * dz) / (dx * dx + dz * dz), 0, 1);
        if ((x - (ax + t * dx)) ** 2 + (lateral - (az + t * dz)) ** 2 < roadClearance ** 2) return true;
      }
      return inside;
    });
    for (let shift = 0; shift <= 1600; shift += 85) {
      const z = position.z + Math.sign(cz) * shift;
      if (!overlapsRoad(z)) return { ...position, z };
    }
    return null;
  }

  function cliff(cx, cz, width, depth, peak, id, landBounds) {
    const shoulder = Boolean(landBounds);
    const segments = shoulder ? 14 : 10;
    const positions = [];
    const colors = [];
    const profiles = shoulder ? [[-145, .98], [-68, .93], [-35, 1.05], [-9, 1]] :
      [[-147, 1], [-68, 1.04], [peak * .31, .91], [peak * .63, .68], [peak, .48]];
    const points = profiles.map(([baseY, scale], j) => Array.from({ length: segments }, (_, i) => {
      const angle = i * 2 * Math.PI / segments;
      const kink = .79 + seed(id * 31 + 5 * i) * .35;
      const cross = i % 2 === 0 ? -3 : 5;
      const jitter = shoulder ? 3 : Math.min(peak * .18, 24);
      const x = cx + width * .5 * Math.cos(angle) * scale * kink + (shoulder ? 0 : cross * j);
      const z = cz + depth * .5 * Math.sin(angle) * scale * kink;
      return [shoulder ? clamp(x, landBounds[0], landBounds[1]) : x, baseY + (seed(id + 7 * i + 2 * j) - .5) * jitter, z];
    }));
    const location = shoulder ? null : clearCliffPosition(points, cx, cz);
    if (!shoulder && !location) return;
    function triangle(a, b, c, tint) {
      positions.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i += 1) colors.push(tint.r, tint.g, tint.b);
    }
    for (let j = 0; j < points.length - 1; j += 1) {
      for (let i = 0; i < segments; i += 1) {
        const next = (i + 1) % segments;
        const lower = points[j];
        const upper = points[j + 1];
        const tint = rockColors[(j + (i % 3)) % rockColors.length].clone().multiplyScalar(.64 + seed(id + i) * .55);
        triangle(lower[i], upper[i], lower[next], tint);
        triangle(lower[next], upper[i], upper[next], tint.clone().multiplyScalar(.93));
      }
    }
    const top = points[points.length - 1];
    for (let i = 0; i < segments; i += 1) {
      triangle([cx, profiles.at(-1)[0], cz], top[(i + 1) % segments], top[i], rockColors[i % rockColors.length]);
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    if (shoulder) bendWithTrack(place(world, geometry, rocks));
    else {
      geometry.translate(-cx, 0, -cz);
      const rock = place(world, geometry, rocks, location.x, 0, location.z);
      rock.name = "Canyon rock";
      rock.rotation.y = -location.heading;
    }
  }

  let landStart = -500;
  for (const gap of [...course.gaps, { start: course.finish + 620, end: course.finish + 620 }]) {
    const length = gap.start - landStart;
    const count = Math.ceil(length / 390);
    const size = length / count;
    for (let i = 0; i < count; i += 1) {
      const center = landStart + size * (i + .5);
      cliff(center, 0, size * (i === 0 || i === count - 1 ? 1.07 : 1.16), 179, 0, center, [landStart, gap.start]);
    }
    landStart = gap.end;
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < Math.ceil(course.finish / 324) + 7; i += 1) {
      const x = -910 + 324 * i + 156 * seed(i + side * 31);
      if (course.city && !course.tunnels.some(tunnel => x >= tunnel.start - 190 && x <= tunnel.end + 190)) continue;
      const z = side * (540 + 360 * seed(i + side * 39));
      cliff(x, z, 240 + 410 * seed(i + side * 9), 200 + 380 * seed(i + side * 70), 72 + 330 * seed(i + side * 60), i * 17 + side);
    }
    for (let i = 0; i < Math.ceil(course.finish / 820) + 4; i += 1) {
      const x = -1300 + 820 * i + 266 * seed(i + side * 53);
      if (course.city && !course.tunnels.some(tunnel => x >= tunnel.start - 500 && x <= tunnel.end + 500)) continue;
      const z = side * (920 + 430 * seed(i + side * 13));
      cliff(x, z, 570 + 680 * seed(i + side * 21), 580 + 370 * seed(i + side * 78), 300 + 550 * seed(i + side * 51), i * 23 + side);
    }
  }

  function board(parent, text, x, y, lane, width, height, color, gate = false) {
    const map = texture(512, 112, (pen, w, h) => {
      pen.fillStyle = gate ? "#181924" : "#23212b";
      pen.fillRect(0, 0, w, h);
      pen.lineWidth = 7;
      pen.strokeStyle = color;
      pen.strokeRect(5, 5, w - 10, h - 10);
      pen.fillStyle = color;
      pen.font = gate ? "bold 69px monospace" : "bold 54px monospace";
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      pen.fillText(text, w * .5, h * .53, w - 40);
    });
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const sign = place(parent, new T.PlaneGeometry(width, height), new T.MeshBasicMaterial({ map, side: T.DoubleSide }), x, y, lane);
    sign.rotation.y = -Math.PI / 2;
    return sign;
  }

  function gate(x, end) {
    const beam = mat(end ? 0x386864 : 0x583b37, { metalness: .41 });
    for (const side of [-1, 1]) {
      box(world, signPost, x, 41, side * 115, 13, 88, 13);
      box(world, beam, x - 7, 42, side * 115, 2, 80, 3.5);
      box(world, end ? cyan : hotPaint, x - 8, 76, side * 115, 4, 10, 8);
      box(world, concrete, x, 3, side * 113, 32, 6, 11);
    }
    box(world, signPost, x, 87, 0, 15, 13, 243);
    box(world, beam, x, 86, 0, 19, 29, 146);
    board(world, end ? "FINISH" : "START GATE", x - 10, 86, 0, 144, 27, end ? "#a4f4e0" : "#ffb47e", true);
    if (end) for (let row = 0; row < 2; row += 1) for (let i = 0; i < 18; i += 1) {
      box(world, (i + row) % 2 ? trim : bridgeLine, x - 6 + row * 12, .42, -102 + i * 12, 12, .65, 12);
    }
  }

  const beginningOfSigns = world.children.length;
  gate(course.START + 57, false);
  gate(course.finish, true);
  for (const sign of course.signs) {
    box(world, signPost, sign.x, 15, -101, 3.6, 30, 3.6);
    board(world, sign.label, sign.x - 3, 33, -101, 48, 12.5, sign.color);
  }
  let previousHeading = 0;
  for (const [start, end, heading] of course.turns) {
    const side = heading > previousHeading ? -1 : 1;
    previousHeading = heading;
    for (const [s, size] of [[start + 42, 44], [start + (end - start) * .55, 41]]) {
      box(world, signPost, s, 13, 109 * side, 3, 25, 4);
      board(world, side < 0 ? "› › ›" : "‹ ‹ ‹", s - 3, 29, 108 * side, size, 14, "#ffc386");
    }
  }

  const padSurface = mat(0x3c4859, { metalness: .54, roughness: .46 });
  const pads = course.checkpoints.map((x, index) => {
    const pad = new T.Group();
    pad.position.x = x;
    world.add(pad);
    const lines = [];
    if (course.practice) {
      box(pad, stripe, 0, .42, 0, 3, .42, 199);
    } else {
      box(pad, padSurface, 0, .12, 0, 77, .26, 197);
      for (const side of [-1, 1]) {
        lines.push(box(pad, cyan, 0, .6, side * 97, 75, .7, 3));
        for (const edge of [-1, 1]) {
          lines.push(box(pad, cyan, edge * 38, .51, side * 57, 2, .6, 79));
          box(pad, darkCyan, edge * 36, 1.8, side * 106, 10, 3.6, 8);
        }
      }
      const arrow = place(pad, new T.RingGeometry(22, 24.5, 4, 1, Math.PI / 4), cyan, 0, .7, 0);
      arrow.rotation.x = -Math.PI / 2;
      lines.push(arrow);
    }
    box(pad, signPost, 35, 17, 109, 3.8, 34, 3.8);
    board(pad, index === 0 ? "RESPAWN" : "CHECKPOINT " + index, 32, 39, 101, 54, 12.8, "#82e8ec");
    return lines;
  });
  world.children.slice(beginningOfSigns).forEach(alignWithTrack);

  if (course.guardrails.length) {
    const steel = mat(0x8997a7, { roughness: .45, metalness: .64 });
    const beamEdge = mat(0xc0cad3, { roughness: .4, metalness: .52 });
    const reflector = mat(0xf0af64, { emissive: 0x4e230b, emissiveIntensity: .56 });
    for (const [start, end] of course.guardrails) {
      const segment = new T.Group();
      segment.name = "Guardrail";
      world.add(segment);
      const length = end - start;
      const divisions = Math.ceil(length / 22);
      for (const side of [-1, 1]) {
        const railLane = side * (GUARDRAIL_FACE + 2.5);
        const beam = place(segment, new T.BoxGeometry(length, 12, 5, divisions, 1, 1),
          steel, (start + end) / 2, 20, railLane);
        bendWithTrack(beam);
        const lip = place(segment, new T.BoxGeometry(length, 2, 6, divisions, 1, 1),
          beamEdge, (start + end) / 2, 25.5, railLane);
        bendWithTrack(lip);
        for (let i = 0, count = Math.ceil(length / 63); i <= count; i += 1) {
          const s = start + length * i / count;
          const post = box(segment, signPost, s, 12, side * (GUARDRAIL_FACE + 7), 6, 24, 5);
          alignWithTrack(post);
        }
        for (const s of [start, end]) {
          alignWithTrack(box(segment, reflector, s, 20, railLane, 4.5, 12, 6));
        }
      }
      combineMeshesByMaterial(segment);
    }
  }

  const liningTexture = texture(128, 96, (pen, w, h) => {
    const surface = pen.createImageData(w, h);
    for (let i = 0; i < w * h; i += 1) {
      const grey = 135 + 43 * seed(i + 271) - (i % w < 2 ? 23 : 0);
      surface.data.set([grey, grey, grey + 4, 255], i * 4);
    }
    pen.putImageData(surface, 0, 0);
  });
  liningTexture.wrapS = liningTexture.wrapT = T.RepeatWrapping;
  const lining = mat(0x78818c, { map: liningTexture, roughness: .92 });
  const portalConcrete = mat(0x8d8080, { map: liningTexture, roughness: .84 });
  const wallLamp = new T.MeshBasicMaterial({ color: 0xf1c499 });
  const led = new T.MeshBasicMaterial({ color: 0xcde5ff });
  const caveStone = mat(0x805259, { flatShading: true, roughness: .94, emissive: 0x402026, emissiveIntensity: .28 });
  const archWidth = 139;
  const archSpring = 88;
  const archRise = 76;
  const opening = [[-archWidth, -12]];
  for (let i = 0; i <= 12; i += 1) {
    const angle = Math.PI * (1 - i / 12);
    opening.push([archWidth * Math.cos(angle), archSpring + archRise * Math.sin(angle)]);
  }
  opening.push([archWidth, -12]);
  const archRim = opening.map(([lane, y]) => [lane * 1.096, y < 0 ? -18 : y + 12]);

  function tunnelSurface(parent, sections, material, reverse = false, stone = false) {
    const points = [];
    const uv = [];
    const colors = [];
    const faces = [];
    const count = sections[0].profile.length;
    for (const [row, { s, profile }] of sections.entries()) {
      for (const [column, [lane, y]] of profile.entries()) {
        const location = course.route.sample(s, lane);
        points.push(location.x, y, location.z);
        uv.push((s - sections[0].s) / 108 + row * .055, column / 5);
        if (stone) {
          const color = rockColors[(Math.floor(column / 2) + row % 3) % rockColors.length].clone();
          color.multiplyScalar(.78 + seed(s * .7 + column * 5) * .36);
          colors.push(color.r, color.g, color.b);
        }
        if (!row || !column) continue;
        const a = (row - 1) * count + column - 1;
        const b = a + count;
        if (reverse) faces.push(a, b, a + 1, b, b + 1, a + 1);
        else faces.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    if (stone) geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    return place(parent, geometry, material);
  }

  function buildTunnel({ start, end, cave = false }) {
    const tunnel = new T.Group();
    tunnel.name = cave ? "Lava cave" : "Mountain tunnel";
    world.add(tunnel);
    const slices = Math.ceil((end - start) / 31);
    const stations = Array.from({ length: slices + 1 }, (_, i) => start + (end - start) * i / slices);
    const mantle = s => {
      const curve = Math.abs(course.route.sample(s).curvature);
      const widest = curve ? 0.88 / curve : Infinity;
      return opening.map(([lane, height], i) => {
        const width = Math.min(1.70 + .16 * seed(s + i * 7), widest / archWidth);
        const rise = (height - archSpring) / archRise;
        const y = height < 0 ? -39 : 132 + rise * (142 + seed(s - i * 12) * 82);
        const ragged = (seed(s + 17 * i) - .5) * (1 - Math.abs(lane) / archWidth) * 25;
        return [lane * Math.max(1.14, width) + ragged, y];
      });
    };
    const innerProfile = s => cave ? opening.map(([lane, height], i) => [
      lane * (1.04 + .028 * Math.sin(s * .019 + i)),
      height < 0 ? height : height + (lane === 0 ? 15 : 8) * Math.sin(s * .041 + i * 2.3)
    ]) : opening;
    const inner = stations.map(s => ({ s, profile: innerProfile(s) }));
    const outer = stations.map(s => ({ s, profile: mantle(s) }));
    tunnelSurface(tunnel, inner, cave ? rocks : lining, true, cave).name = cave ? "Cave interior" : "Tunnel liner";
    tunnelSurface(tunnel, outer, rocks, false, true).name = "Tunnel rock shell";
    for (const [s, entrance] of [[start, true], [end, false]]) {
      const profile = [{ s, profile: archRim }, { s, profile: mantle(s) }];
      tunnelSurface(tunnel, profile, rocks, !entrance, true).name = "Tunnel rock portal";
      const bezel = [{ s, profile: innerProfile(s) }, { s, profile: archRim }];
      tunnelSurface(tunnel, bezel, cave ? rocks : portalConcrete, !entrance, cave).name = "Tunnel open entrance";
      const fixture = new T.Group();
      fixture.position.x = s;
      tunnel.add(fixture);
      alignWithTrack(fixture);
      if (entrance) board(fixture, cave ? "LAVA CAVE" : "TUNNEL", -1.4, 184, 0, 94, 17, "#d8d1c9");
      for (const side of [-1, 1]) {
        box(fixture, trim, entrance ? -3 : 3, 33, side * 144, 7, 30, 5);
        box(fixture, wallLamp, entrance ? -7 : 7, 33, side * 144, 2.5, 21, 3);
      }
    }
    for (let s = start + 48; s < end; s += cave ? 172 : 80) {
      const fixture = new T.Group();
      fixture.position.x = s;
      tunnel.add(fixture);
      alignWithTrack(fixture);
      for (const side of [-1, 1]) {
        box(fixture, trim, 0, 27, side * 137.5, 20, 9, 4);
        box(fixture, wallLamp, 0, 27, side * 135.1, 13, 3, 2);
        if (cave) {
          const shard = place(fixture, new T.ConeGeometry(14, 42 + 20 * seed(s + side), 5), caveStone, 0, 15, side * 128);
          shard.rotation.x = side * .25;
          continue;
        }
        box(fixture, trim, 0, 157, side * 24, 23, 4, 7);
        box(fixture, led, 0, 154.6, side * 24, 17, 1.5, 5);
      }
    }
  }
  course.tunnels.forEach(buildTunnel);

  // Cull whole stretches of scenery on the longer courses before traversing their meshes.
  const scenery = new Map();
  const bounds = new T.Box3();
  for (const object of world.children.slice()) {
    if (object === lavaBed) continue;
    bounds.setFromObject(object);
    if (bounds.isEmpty()) continue;
    const key = Math.floor((bounds.min.x + bounds.max.x) / 2900);
    if (!scenery.has(key)) {
      const group = new T.Group();
      world.add(group);
      scenery.set(key, { group, min: Infinity, max: -Infinity });
    }
    const section = scenery.get(key);
    section.min = Math.min(section.min, bounds.min.x);
    section.max = Math.max(section.max, bounds.max.x);
    section.group.add(object);
  }

  const body = new T.MeshPhysicalMaterial({ color: 0xb80f13, roughness: .33, metalness: .42, clearcoat: 1, clearcoatRoughness: .23, envMapIntensity: 1.16 });
  const glass = mat(0x131c27, { roughness: .21, metalness: .52, envMapIntensity: 1.52 });
  const carbon = mat(0x17181d, { roughness: .43, metalness: .42 });
  const intake = mat(0x09090c, { roughness: .92 });
  const tire = mat(0x12131a, { roughness: .91 });
  const rim = mat(0x3d424c, { roughness: .31, metalness: .68 });
  const brightMetal = mat(0xb8bec9, { roughness: .36, metalness: .84 });
  const darkRotor = mat(0x373c45, { roughness: .63, metalness: .65 });
  const wovenTexture = texture(96, 64, (pen, w, h) => {
    pen.fillStyle = "#535c68";
    pen.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      pen.fillStyle = ((x + y) / 4) % 2 ? "#3b434f" : "#697482";
      pen.fillRect(x, y, 4, 2);
    }
  });
  const batteryGuard = mat(0x878d9a, { map: wovenTexture, roughness: .65, metalness: .23 });
  const headlightOff = new T.Color(0xc1d7e4);
  const headlightOn = new T.Color(0xf1faff);
  const headlight = new T.MeshBasicMaterial({ color: headlightOff });
  const taillight = new T.MeshBasicMaterial({ color: 0xff312d });

  const shellHalf = [
    [.60, 0, 0], [.87, .05, .75], [.98, .26, 1], [1, .63, .66],
    [.96, .82, .2], [.83, .97, 0], [.55, 1, 0], [0, .96, 0]
  ];
  const shellRing = shellHalf.concat(shellHalf.slice(0, -1).reverse().map(([z, y, arch]) => [-z, y, arch]));

  function loft(parent, sections, material, wheelArches = false) {
    const vertices = [];
    const indices = [];
    const count = shellRing.length;
    for (const [x, width, top, bottom] of sections) {
      const archOffset = Math.abs(x) - 34;
      const arch = wheelArches && Math.abs(archOffset) < 11.8
        ? 9.8 + Math.sqrt(11.8 ** 2 - archOffset ** 2) : bottom;
      for (const [z, y, archWeight] of shellRing) {
        const height = T.MathUtils.lerp(bottom, top, y);
        vertices.push(x, height + Math.max(0, arch - height) * archWeight, z * width);
      }
    }
    for (let i = 0; i < sections.length - 1; i += 1) for (let j = 0; j < count; j += 1) {
      const a = i * count + j;
      const b = (i + 1) * count + j;
      const c = i * count + (j + 1) % count;
      const d = (i + 1) * count + (j + 1) % count;
      indices.push(a, b, c, c, b, d);
    }
    const last = (sections.length - 1) * count;
    for (let i = 1; i < count - 1; i += 1) indices.push(0, i, i + 1, last, last + i + 1, last + i);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return place(parent, geometry, material);
  }

  // Bake rigid parts into their parent space, leaving animated groups independent.
  function combineMeshesByMaterial(parent) {
    const byMaterial = new Map();
    for (const mesh of parent.children) {
      if (!mesh.isMesh || mesh.material.map) continue;
      if (!byMaterial.has(mesh.material)) byMaterial.set(mesh.material, []);
      byMaterial.get(mesh.material).push(mesh);
    }
    const normalMatrix = new T.Matrix3();
    const vertex = new T.Vector3();
    for (const [material, meshes] of byMaterial) {
      if (meshes.length === 1) continue;
      const positions = [];
      const normals = [];
      const indices = [];
      for (const mesh of meshes) {
        mesh.updateMatrix();
        normalMatrix.getNormalMatrix(mesh.matrix);
        const { position, normal } = mesh.geometry.attributes;
        const offset = positions.length / 3;
        for (let i = 0; i < position.count; i += 1) {
          vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix);
          positions.push(vertex.x, vertex.y, vertex.z);
          vertex.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix);
          normals.push(vertex.x, vertex.y, vertex.z);
        }
        const source = mesh.geometry.index;
        const count = source ? source.count : position.count;
        for (let i = 0; i < count; i += 1) indices.push(offset + (source ? source.getX(i) : i));
        parent.remove(mesh);
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
      geometry.setIndex(indices);
      place(parent, geometry, material);
    }
  }

  function disc(parent, radius, width, material, x, y, z) {
    const part = place(parent, cylinder, material, x, y, z);
    part.rotation.x = Math.PI / 2;
    part.scale.set(radius, width, radius);
    return part;
  }

  function createCar() {
    const root = new T.Group();
    root.name = "Yangwang U9 Xtreme";
    scene.add(root);
    const headlights = [];
    const shell = loft(root, [
      [-57.5, 19, 17.6, 6], [-55.5, 24.3, 20.4, 4.7], [-50, 27, 22.3, 4.1],
      [-45.5, 28.9, 24.3, 4.2], [-41, 29.7, 25.5, 4.4], [-34, 29.7, 25.7, 4.4],
      [-28, 28.8, 24.6, 4.1], [-23, 26.5, 23.3, 3.8], [-16, 24.3, 22, 3.8],
      [-6, 24, 21.5, 3.8], [9, 24.9, 21.5, 3.7], [18, 26.1, 22.6, 3.8],
      [23, 27.4, 23.7, 4.1], [28, 28.8, 24.6, 4.1], [34, 29.1, 24.7, 4.2],
      [40, 28.8, 24.1, 4], [45.5, 27.6, 21.8, 3.5], [50, 25.7, 18.2, 3.4],
      [54, 23.4, 15.6, 3.7], [57.4, 18.3, 12.3, 4.1]
    ], body, true);
    const panelRay = new T.Raycaster();
    function tracePanel(points, radius, side = 0) {
      const path = new T.CatmullRomCurve3(points.map(([x, at]) =>
        side ? new T.Vector3(x, at, side * 45) : new T.Vector3(x, 55, at)));
      const inset = new T.Vector3(0, side ? 0 : -1, -side);
      const offset = new T.Vector3();
      const vertices = [];
      const indices = [];
      const divisions = 36;
      let previous = -1;
      for (let i = 0; i <= divisions; i += 1) {
        const at = i / divisions;
        const origin = path.getPointAt(at);
        offset.crossVectors(inset, path.getTangentAt(at)).setLength(radius);
        panelRay.set(origin.clone().add(offset), inset);
        const left = panelRay.intersectObject(shell, false)[0];
        panelRay.set(origin.sub(offset), inset);
        const right = panelRay.intersectObject(shell, false)[0];
        if (!left || !right) {
          previous = -1;
          continue;
        }
        const next = vertices.length / 3;
        vertices.push(...left.point.addScaledVector(inset, -.08), ...right.point.addScaledVector(inset, -.08));
        if (previous >= 0) indices.push(previous, next, previous + 1, previous + 1, next, next + 1);
        previous = next;
      }
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      place(root, geometry, intake);
    }

    tracePanel([[30, -12.8], [40, -14.8], [51.7, -13.2], [54.3, -8.8],
      [54.5, 0], [54.3, 8.8], [51.7, 13.2], [40, 14.8], [30, 12.8]], .18);
    tracePanel([[-36, -13], [-42.5, -14.3], [-51, -12.2], [-52.8, 0],
      [-51, 12.2], [-42.5, 14.3], [-36, 13]], .17);
    panelRay.set(new T.Vector3(50.5, 55, 0), new T.Vector3(0, -1, 0));
    const emblemMount = panelRay.intersectObject(shell, false)[0]?.point;
    if (emblemMount) {
      const emblem = box(root, brightMetal, emblemMount.x, emblemMount.y, 0, 1.8, .33, 1.15);
      emblem.rotation.z = -.49;
    }
    loft(root, [[-58.4, 19, 9.3, 2.9], [-53, 25.8, 8.5, 1.9], [-40, 20.9, 6, 1.5],
      [-20, 24.4, 6, 1.7], [10, 25, 6, 1.8], [35, 21, 5.6, 1.8],
      [51, 25.5, 7, 1.8], [58.8, 19.6, 5.9, 1.8]], carbon);
    loft(root, [[-41, 12, 25, 22.9], [-33, 14.5, 27.2, 22], [-26, 15.5, 30.5, 20.9],
      [-17, 17.5, 34.5, 20.8], [-9, 18, 36.7, 20.5], [0, 18.2, 37.2, 20.4],
      [8, 18, 35.9, 20.1], [15, 17.7, 33.1, 20.5], [22, 16.9, 29.3, 21],
      [28, 15, 25.2, 21.9], [32, 12.3, 23.5, 22.2]], glass);
    loft(root, [[-22, 8.8, 32.7, 31.3], [-15, 12, 35.9, 33.7], [-7, 13.2, 37.2, 34.5],
      [1, 13.3, 37.6, 35.2], [7, 12.8, 36.8, 34.4], [12, 11.9, 35.4, 33.1]], carbon);
    loft(root, [[-58, 18.3, 16, 7], [-56.8, 24.1, 18, 5.5], [-53, 25, 17.7, 6]], intake);
    loft(root, [[52, 19.8, 10.4, 5.1], [55.5, 21.4, 9.5, 4.5], [58, 16.6, 9.1, 4.6]], intake);
    tube(root, taillight, [[-57.9, 17.1, -14.5], [-58.2, 16.8, -8], [-58.35, 16.65, 0],
      [-58.2, 16.8, 8], [-57.9, 17.1, 14.5]], .46, 10);
    for (const side of [-1, 1]) {
      const mirrored = points => points.map(([x, y, z]) => [x, y, z * side]);
      tracePanel([[-15.4, 21.2], [-14, 17.3], [-10.5, 9.8], [-8, 6.9],
        [3, 6.8], [16.2, 7.3], [18.6, 13.2], [18.4, 19], [16.4, 21.6]], .18, side);
      tracePanel([[7, 17.8], [10, 17.5], [12, 17.4]], .39, side);
      const lampSweep = mirrored([[53, 15.55, 16.9], [50, 17.3, 21.1], [46, 18.6, 24.35],
        [44.8, 16.6, 26.25], [48.8, 11.1, 25.1], [53.45, 10.8, 22.2]]);
      tube(root, carbon, lampSweep, 1.31, 16);
      tube(root, headlight, lampSweep.map(([x, y, z]) => [x + .43, y + .56, z + .51 * side]), .45, 16);
      const lamp = new T.SpotLight(0xd5e8ff, 0, 410, .34, .62, 1.85);
      lamp.name = side < 0 ? "Left headlamp" : "Right headlamp";
      lamp.position.set(56.8, 15.5, 18 * side);
      lamp.target.position.set(240, -18, 28 * side);
      root.add(lamp, lamp.target);
      headlights.push(lamp);
      tube(root, taillight, mirrored([[-57.95, 17.15, 13.8], [-57.7, 17.75, 19.7],
        [-55.85, 18.8, 23.7], [-51.2, 20.45, 25.7]]), .72, 12);
      for (const [x, y, z] of [[-57.5, 16.2, 18.25], [-56.9, 16.6, 20.6], [-55.9, 17, 22.55]]) {
        box(root, taillight, x, y, z * side, 1.5, .72, 1.15).rotation.y = .4 * side;
      }
      tube(root, carbon, mirrored([[30, 24, 9.7], [23, 27.9, 14], [15, 32.25, 13.55], [8, 35.1, 10.5]]), .49, 12);
      tube(root, carbon, mirrored([[-34, 26.5, 8], [-26, 29.9, 10.6], [-21, 32.65, 10.5], [-16, 34.7, 8.8]]), .45, 10);
      tube(root, intake, mirrored([[-24, 15.8, 26.2], [-21, 11.6, 25.5], [-16, 8.6, 24.3]]), 1.85, 9);
      tube(root, carbon, mirrored([[-20, 6.05, 23.1], [-9, 5.5, 24], [6, 5.3, 24.8], [15, 5.7, 25.1]]), .73, 9);
      rod(root, carbon, ...mirrored([[15, 23.5, 18.35], [13.5, 25, 24.7]]), .62);
      const mirror = place(root, sphere, body, 13.5, 25.35, side * 24.7);
      mirror.scale.set(3.1, 1.45, 2.1);
      rod(root, carbon, ...mirrored([[-44, 24, 17.5], [-51.7, 34.4, 17]]), 1.43);
      box(root, carbon, -52.6, 35.3, 29.65 * side, 13.3, 4.4, 1).rotation.z = .16;
    }
    const wing = box(root, carbon, -52.9, 35.35, 0, 12.8, 1.34, 59);
    wing.rotation.z = -.13;
    box(root, brightMetal, -59.2, 36.3, 0, .3, .26, 58.8);
    for (const z of [-18, -10, -3.3, 3.3, 10, 18]) {
      box(root, carbon, -55.3, 5.6, z, 7.5, 4.3, .95).rotation.z = -.19;
    }
    const badgeMap = texture(256, 44, (pen, w, h) => {
      pen.fillStyle = "#dfe6ee";
      pen.font = "bold 28px Arial";
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      pen.fillText("U9 XTREME", w / 2, h / 2);
    });
    const badge = place(root, new T.PlaneGeometry(21, 3.6),
      new T.MeshBasicMaterial({ map: badgeMap, transparent: true, depthWrite: false }), -58.2, 14.1, 0);
    badge.rotation.y = -Math.PI / 2;

    // The lower frame is modeled separately so the suspension and battery cover remain visible during inspection.
    box(root, darkRotor, -1, 2.35, 0, 63, 2.8, 39);
    box(root, batteryGuard, -1, .91, 0, 58, .7, 35);
    for (const z of [-16.6, 16.6]) box(root, rim, -1, 1.2, z, 61, .68, .85);
    const bolt = new T.CylinderGeometry(.48, .48, .44, 6);
    for (const x of [-28, -15, -2, 11, 24]) {
      box(root, darkRotor, x, .51, 0, .9, .7, 32);
      for (const z of [-15.8, 15.8]) place(root, bolt, brightMetal, x + 1.2, .44, z);
    }
    for (const x of [-34, 34]) {
      rod(root, brightMetal, [x, 6.8, -23], [x, 6.8, 23], 1.35);
      box(root, darkRotor, x, 4.5, 0, 11, 7.3, 12);
      for (const z of [-3.8, -1.2, 1.2, 3.8]) box(root, rim, x, .93, z, 10, .48, .8);
      for (const side of [-1, 1]) {
        rod(root, rim, [x - 7, 1.55, 10 * side], [x, 4.6, 25 * side], 1.05);
        rod(root, rim, [x + 7, 1.55, 10 * side], [x, 4.6, 25 * side], 1.05);
      }
    }

    const wheels = [];
    const tireBarrel = new T.CylinderGeometry(10.75, 10.75, 7.9, 28);
    for (const x of [-34, 34]) for (const side of [-1, 1]) {
      const mount = new T.Group();
      mount.position.set(x, 10.8, side * 25.5);
      root.add(mount);
      const wheel = new T.Group();
      mount.add(wheel);
      place(wheel, tireBarrel, tire).rotation.x = Math.PI / 2;
      const shoulder = place(wheel, new T.TorusGeometry(9.1, 1.52, 6, 26), tire, 0, 0, side * 3.4);
      shoulder.scale.z = .72;
      disc(mount, 7.2, .78, darkRotor, 0, 0, side * 4.03);
      box(mount, body, -4.3, 3.1, side * 4.57, 3, 4.4, 1.16).rotation.z = -.48;
      place(wheel, new T.TorusGeometry(7.94, .47, 6, 28), rim, 0, 0, side * 4.3);
      disc(wheel, 2.24, .9, brightMetal, 0, 0, side * 4.37);
      for (let i = 0; i < 10; i += 1) {
        const angle = Math.floor(i / 2) * Math.PI * .4 + (i % 2 ? .16 : -.16);
        const spoke = box(wheel, rim, 4.84 * Math.cos(angle), 4.84 * Math.sin(angle), 4.64 * side, 5.83, .88, .73);
        spoke.rotation.z = angle + (i % 2 ? .13 : -.13);
      }
      combineMeshesByMaterial(wheel);
      wheels.push({ mount, wheel, front: x > 0 });
    }
    combineMeshesByMaterial(root);
    return { root, wheels, headlights };
  }

  const car = createCar();
  const shadowTexture = texture(128, 128, (pen, w, h) => {
    const mark = pen.createRadialGradient(w / 2, h / 2, 3, w / 2, h / 2, w / 2);
    mark.addColorStop(0, "#110e1bf0");
    mark.addColorStop(.57, "#110e1b9d");
    mark.addColorStop(1, "#110e1b00");
    pen.fillStyle = mark;
    pen.fillRect(0, 0, w, h);
  });
  const shadow = place(world, new T.PlaneGeometry(138, 80),
    new T.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false }), 0, .6);
  shadow.rotation.x = -Math.PI / 2;

  const showroomFloor = place(gallery, new T.CircleGeometry(480, 56), mat(0x252f40, { side: T.DoubleSide, metalness: .58 }), 0, -158);
  showroomFloor.rotation.x = -Math.PI / 2;
  for (const radius of [116, 162, 171, 232, 279]) {
    const ring = place(gallery, new T.RingGeometry(radius, radius + (radius === 162 ? 2 : .8), 54), darkCyan, 0, -157.7);
    ring.rotation.x = -Math.PI / 2;
  }

  const gold = mat(0xf4a626, { metalness: .69, roughness: .29, emissive: 0xd58220, emissiveIntensity: .36 });
  const gilded = mat(0xffe392, { metalness: .51, roughness: .31, emissive: 0xe8a03c, emissiveIntensity: .77 });
  const coinMeshes = course.coins.map(coin => {
    const token = new T.Group();
    world.add(token);
    disc(token, 10.4, 4.6, gold, 0, 0, 0);
    const outline = new T.TorusGeometry(8.45, .76, 7, 23);
    const stamp = new T.RingGeometry(3.3, 4.6, 4);
    for (const side of [-1, 1]) {
      place(token, outline, gilded, 0, 0, side * 2.3);
      const mark = place(token, stamp, gilded, 0, 0, side * 2.42);
      if (side < 0) mark.rotation.y = Math.PI;
    }
    routePosition(token, coin.x, 25, coin.lane);
    return token;
  });

  const boostCore = new T.MeshBasicMaterial({ color: 0x84f4ff });
  const boostRim = mat(0x277fba, { metalness: .63, roughness: .29, emissive: 0x0a4868, emissiveIntensity: .76 });
  const boostMeshes = course.boosts.map(boost => {
    const group = new T.Group();
    world.add(group);
    group.position.set(boost.x, 0, boost.lane);
    alignWithTrack(group);
    box(group, boostRim, 0, .46, 0, 65, .85, 67);
    for (const side of [-1, 1]) {
      box(group, boostCore, 0, 1.12, side * 30, 61, .55, 2.5);
      box(group, boostCore, -12, 1, side * 10, 31, .55, 1.7).rotation.y = side * .58;
    }
    const crystal = place(group, new T.OctahedronGeometry(12, 0), boostCore, 0, 26);
    crystal.scale.set(.76, 1.33, .76);
    const halo = place(group, new T.TorusGeometry(15, .95, 6, 26), boostRim, 0, 26);
    return { group, crystal, halo };
  });
  const exhaust = new T.Group();
  car.root.add(exhaust);
  for (const side of [-1, 1]) {
    const beam = place(exhaust, new T.ConeGeometry(5, 50, 12), new T.MeshBasicMaterial({
      color: 0x44bdf9, transparent: true, opacity: .71, depthWrite: false
    }), -75, 8, side * 16);
    beam.rotation.z = Math.PI / 2;
    const core = place(exhaust, new T.ConeGeometry(3, 32, 9), boostCore, -67, 8, side * 16);
    core.rotation.z = Math.PI / 2;
  }

  const movingStone = mat(0x5d4d55, { flatShading: true, roughness: .96 });
  const stoneFace = mat(0x786063, { flatShading: true });
  const dangerStripe = mat(0xffa647, { emissive: 0x733a17, emissiveIntensity: .48 });
  const hotVapor = new T.MeshBasicMaterial({ color: 0xff7629, transparent: true, opacity: .66, depthWrite: false });
  const hazardMeshes = course.movingHazards.map(hazard => {
    const group = new T.Group();
    group.name = "Hazard " + hazard.type;
    group.position.x = hazard.x;
    world.add(group);
    alignWithTrack(group);
    const mover = new T.Group();
    group.add(mover);
    let warning;
    if (hazard.type === "wreck") {
      const slab = box(mover, stoneFace, 0, 6, 5, 39, 14, 44);
      slab.rotation.set(.27, -.24, -.36);
      box(mover, movingStone, 7, 2, -12, 27, 21, 21).rotation.set(.39, .35, .26);
      box(mover, dangerStripe, -23, 3.8, -3, 5, 5, 38).rotation.y = .07;
    } else if (hazard.type === "rockfall" || hazard.type === "vent") {
      const rim = place(group, new T.RingGeometry(26, 30, 24), trim, 0, .6, hazard.lane);
      rim.rotation.x = -Math.PI / 2;
      warning = place(group, rim.geometry, dangerStripe, 0, .8, hazard.lane);
      warning.rotation.copy(rim.rotation);
      if (hazard.type === "rockfall") {
        place(mover, new T.DodecahedronGeometry(20, 1), movingStone);
      } else {
        const grate = place(group, new T.CircleGeometry(26, 24), movingStone, 0, .48, hazard.lane);
        grate.rotation.x = -Math.PI / 2;
        for (const offset of [-13, 0, 13]) box(group, trim, 0, .75, hazard.lane + offset, 37, .8, 4);
        const column = place(mover, new T.CylinderGeometry(15, 22, 81, 9), hotVapor);
        column.rotation.z = .12;
        place(mover, new T.ConeGeometry(13, 57, 7), lava, 1, -5, 0).rotation.z = -.15;
      }
      return { group, mover, warning };
    } else {
      for (let i = -3; i <= 3; i += 1) {
        box(group, dangerStripe, 0, .56, i * 31, 8, .65, 16).rotation.y = -.42;
      }
    }
    if (hazard.type === "boulder") {
      const stone = place(mover, new T.DodecahedronGeometry(19, 1), movingStone);
      stone.scale.set(.99, .91, 1.04);
      for (let i = 0; i < 6; i += 1) {
        const a = i * Math.PI / 3;
        const outcrop = place(mover, new T.DodecahedronGeometry(5, 0), i % 2 ? movingStone : stoneFace,
          Math.cos(a) * 15, Math.sin(a) * 14, i % 2 ? 7 : -8);
        outcrop.rotation.set(a, -.64, i);
      }
    } else if (hazard.type === "sweeper") {
      for (const side of [-1, 1]) {
        box(group, signPost, 0, 52, side * 113, 12, 104, 11.5);
        box(group, concrete, 0, 3, side * 111, 24, 6, 17);
        box(group, dangerStripe, -7, 90, side * 113, 2.1, 16, 8.8);
      }
      box(group, trim, 0, 108, 0, 16, 12, 237);
      box(group, dangerStripe, -8, 104, 0, 1.5, 3.1, 229);
      mover.position.y = 108;
      box(mover, bridgePaint, 0, -47, 0, 5, 94, 6);
      const head = place(mover, cylinder, trim, 0, -99, 0);
      head.rotation.z = Math.PI / 2;
      head.scale.set(15.7, 26, 15.7);
      for (const end of [-1, 1]) {
        const cap = place(mover, cylinder, dangerStripe, end * 14, -99, 0);
        cap.rotation.z = Math.PI / 2;
        cap.scale.set(12.6, 3.2, 12.6);
      }
    }
    return { group, mover, warning };
  });

  const particleCount = 180;
  const sparks = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.MeshBasicMaterial(), particleCount);
  sparks.frustumCulled = false;
  world.add(sparks);
  const particleMatrix = new T.Matrix4();
  const particleColor = new T.Color();
  const armor = place(world, new T.SphereGeometry(1, 22, 16),
    new T.MeshBasicMaterial({ color: 0x64deed, transparent: true, opacity: .16, depthWrite: false, wireframe: true }));
  armor.scale.set(64, 29, 40);

  const flameMap = texture(64, 64, (pen, w, h) => {
    const heat = pen.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
    for (const [at, color] of [[0, "#fff5c4"], [.2, "#ffc05a"], [.47, "#ff621dba"], [.75, "#eb2d134f"], [1, "#a52b1400"]]) {
      heat.addColorStop(at, color);
    }
    pen.fillStyle = heat;
    pen.fillRect(0, 0, w, h);
  });
  const smokeMap = texture(64, 64, (pen, w, h) => {
    const plume = pen.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
    plume.addColorStop(0, "#302429b2");
    plume.addColorStop(.55, "#291d25a0");
    plume.addColorStop(1, "#1c142000");
    pen.fillStyle = plume;
    pen.fillRect(0, 0, w, h);
  });
  const drawCity = course.city?.length ? createLavaCity({ T, world, course, lava, smokeMap, mat, texture, seed }) : null;
  const crashEffects = new T.Group();
  crashEffects.name = "Lava crash effects";
  world.add(crashEffects);
  function makeCrashSprites(count, map, blending) {
    return Array.from({ length: count }, () => {
      const sprite = new T.Sprite(new T.SpriteMaterial({ map, blending, transparent: true, depthWrite: false }));
      crashEffects.add(sprite);
      return sprite;
    });
  }
  const flames = makeCrashSprites(10, flameMap, T.AdditiveBlending);
  const smoke = makeCrashSprites(9, smokeMap, T.NormalBlending);
  const flare = makeCrashSprites(1, flameMap, T.AdditiveBlending)[0];
  const shockwave = place(crashEffects, new T.RingGeometry(20, 25, 45), new T.MeshBasicMaterial({
    color: 0xff8b42, side: T.DoubleSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending
  }));
  shockwave.rotation.x = -Math.PI / 2;

  function drawLavaCrash(fall, game) {
    crashEffects.visible = Boolean(fall && fall.burnTime !== null);
    if (!crashEffects.visible) return;
    crashEffects.position.set(fall.x, LAVA_LEVEL + 4, fall.z);
    const blastAge = game.mode === "crashed" ? 2.05 - game.respawnIn : 0;
    const exploded = game.mode === "crashed";
    const heat = fall.burnTime + blastAge;
    for (const [i, sprite] of flames.entries()) {
      const phase = (heat * 5 + seed(i + 89)) % 1;
      const spread = exploded ? 1 + blastAge * 3.4 : 1;
      const x = (seed(i * 2 + 140) - .5) * 67 * spread;
      const z = (seed(i * 3 + 166) - .5) * 46 * spread;
      const size = (19 + seed(i + 212) * 32) * (1 - phase * .31);
      sprite.position.set(x + Math.sin(i + heat * 23) * 7, 12 + phase * 54, z);
      sprite.scale.set(size, size * 1.62, 1);
      sprite.material.opacity = (1 - phase * .75) * (exploded ? Math.max(0, .9 - blastAge * .98) : .78);
    }
    for (const [i, sprite] of smoke.entries()) {
      const phase = (heat * 1.2 + i / smoke.length) % 1;
      const size = 26 + phase * 73;
      sprite.position.set((seed(i + 13) - .5) * (44 + phase * 91), 29 + phase * 117, (seed(i + 143) - .5) * 58);
      sprite.scale.set(size, size, 1);
      sprite.material.opacity = (1 - phase) * (exploded ? Math.max(0, .88 - blastAge * .32) : .55);
    }
    flare.visible = shockwave.visible = exploded && blastAge < .65;
    if (flare.visible) {
      flare.position.y = 25;
      flare.scale.setScalar(112 + blastAge * 168);
      flare.material.opacity = Math.max(0, .91 - blastAge * 2.7);
      shockwave.position.y = 1.5;
      shockwave.scale.setScalar(1.2 + blastAge * 6.4);
      shockwave.material.opacity = Math.max(0, .87 - blastAge * 1.4);
    }
  }

  const center = new T.Vector3();
  const tunnelEye = new T.Vector3();
  let baseFov = 52;
  function resize(width, height) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    baseFov = Math.min(96, 2 * Math.atan(Math.tan(T.MathUtils.degToRad(26)) / Math.min(1, camera.aspect)) * 180 / Math.PI);
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
  }

  function draw(game, view, time, shake) {
    const inspection = view.inspect;
    const lookingUp = course.solar && view.sky && !inspection;
    const fall = !inspection && game.edgeFall;
    const near = !inspection && !fall && course.tunnels.find(({ start, end }) => game.x >= start - 285 && game.x <= end + 270);
    const inside = near ? T.MathUtils.smoothstep(game.x, near.start - 8, near.start + 110) *
      (1 - T.MathUtils.smoothstep(game.x, near.end - 65, near.end + 35)) : 0;
    const beam = near ? T.MathUtils.smoothstep(game.x, near.start - 60, near.start + 18) *
      (1 - T.MathUtils.smoothstep(game.x, near.end, near.end + 60)) : 0;
    world.visible = !inspection;
    gallery.visible = inspection;
    underbodyLight.visible = showroomAmbient.visible = inspection;
    skyMaterial.uniforms.garage.value = inspection ? 1 : 0;
    scene.fog.density = inspection ? 0 : .00036;
    sunlight.intensity = T.MathUtils.lerp(2.45, .22, inside);
    fill.intensity = T.MathUtils.lerp(1.3, .44, inside);
    skyLight.intensity = T.MathUtils.lerp(1.6, .55, inside);
    headlight.color.copy(headlightOff).lerp(headlightOn, beam);
    for (const lamp of car.headlights) lamp.intensity = 25000 * beam;
    const onTrack = course.route.sample(game.x, game.lane);
    const pose = fall || onTrack;
    car.root.position.set(inspection ? 0 : pose.x, inspection ? 0 : game.z, inspection ? 0 : pose.z);
    car.root.rotation.set(inspection ? 0 : fall ? fall.roll : -game.steer * .18,
      inspection ? 0 : fall ? -fall.heading : -game.heading,
      inspection ? 0 : -game.angle, "YZX");
    car.root.visible = inspection || game.mode !== "crashed" || game.z > -40;
    exhaust.visible = !inspection && game.boosting && game.mode === "running" && game.velocity > 180;
    if (exhaust.visible) {
      exhaust.scale.x = 1 + .09 * Math.sin(time * 46);
    }
    for (const { mount, wheel, front } of car.wheels) {
      mount.rotation.y = front && !inspection ? -game.steer * 1.4 : 0;
      wheel.rotation.z = inspection ? 0 : -game.spin;
    }

    if (!inspection) {
      lava.uniforms.time.value = time;
      drawLavaCrash(fall, game);
      for (const { group, min, max } of scenery.values()) {
        group.visible = onTrack.x + 3800 >= min && onTrack.x - 3800 <= max;
      }
      for (const { gap, deck } of tiltDecks) deck.rotation.z = game.tiltDeck === gap ? -Math.atan(game.seesaw) : 0;
      const ground = course.groundAt(game.x);
      shadow.visible = !fall && ground !== null && game.z >= ground - 2;
      if (shadow.visible) {
        shadow.position.set(onTrack.x, ground + .7, onTrack.z);
        shadow.rotation.set(-Math.PI / 2, -onTrack.heading, 0, "YXZ");
        shadow.material.opacity = 1 - clamp((game.z - ground) / 166, 0, .93);
        shadow.scale.setScalar(1 + clamp((game.z - ground) / 280, 0, .42));
      }
      pads.forEach((lines, i) => {
        for (const line of lines) line.visible = i === game.checkpoint.index || i > game.checkpoint.index && Math.sin(time * 3.3 + i) > -.78;
      });
      coinMeshes.forEach((token, i) => {
        const coin = course.coins[i];
        token.visible = !game.collectedCoins.has(i) && Math.abs(coin.x - game.x) < 1500;
        if (!token.visible) return;
        token.rotation.y = time * 2.1 + i * .74;
        token.position.y = (coin.height ?? ((course.groundAt(coin.x) ?? 0) + 25)) + 2.6 * Math.sin(time * 3.5 + i);
      });
      boostMeshes.forEach(({ group, crystal, halo }, i) => {
        group.visible = !game.collectedBoosts.has(i) && Math.abs(course.boosts[i].x - game.x) < 1650;
        if (!group.visible) return;
        crystal.position.y = halo.position.y = 26 + 3.4 * Math.sin(time * 4.5 + i);
        crystal.rotation.y = time * 2.7;
        halo.rotation.set(.48 + time * 1.6, time * 2, .13);
      });
      hazardMeshes.forEach(({ group, mover, warning }, i) => {
        const hazard = course.movingHazards[i];
        group.visible = Math.abs(hazard.x - game.x) < 1700;
        if (!group.visible) return;
        const pose = course.movingHazardPose(hazard, game.elapsed);
        if (warning) {
          warning.visible = pose.warning || pose.active;
          warning.scale.setScalar(1 + (pose.warning ? .12 * Math.sin(time * 22) : 0));
        }
        if (hazard.type === "sweeper") {
          mover.rotation.x = -pose.rotation;
        } else {
          mover.visible = pose.visible ?? (pose.active !== false);
          mover.position.set(0, hazard.type === "wreck" ? 0 : pose.height, pose.lane);
          if (hazard.type === "boulder") mover.rotation.x = -pose.lane / pose.radius;
          if (hazard.type === "rockfall" || hazard.type === "boulder") mover.rotation.z = pose.rotation * .22;
          if (hazard.type === "vent" && mover.visible) mover.scale.set(1 + .14 * Math.sin(time * 29), 1, 1);
        }
      });
      armor.visible = game.invulnerable > .03 || game.recovery !== null;
      if (armor.visible) {
        armor.position.set(onTrack.x, game.z + 16, onTrack.z);
        armor.rotation.y = -onTrack.heading;
        armor.material.opacity = .1 + .13 * Math.abs(Math.sin(time * 24));
      }
      sparks.count = Math.min(game.particles.length, particleCount);
      for (let i = 0; i < sparks.count; i += 1) {
        const p = game.particles[i];
        const size = Math.max(.25, p.size * (p.left / p.lifespan));
        particleMatrix.makeScale(size, size, size);
        const location = p.world ? { x: p.x, z: p.lane } : course.route.sample(p.x, p.lane);
        particleMatrix.setPosition(location.x, p.y, location.z);
        sparks.setMatrixAt(i, particleMatrix);
        particleColor.set(p.color);
        sparks.setColorAt(i, particleColor);
      }
      if (sparks.count) {
        sparks.instanceMatrix.needsUpdate = true;
        sparks.instanceColor.needsUpdate = true;
      }
    }

    const baseYaw = view.yaw + (game.mode === "ready" && !inspection ? .21 : 0);
    const pitch = view.pitch;
    const distance = inspection ? view.distance : 243 + game.velocity * .102;
    const horizontal = distance * Math.cos(pitch);
    if (inspection) {
      center.set(0, 14, 0);
      camera.position.set(-Math.cos(baseYaw) * horizontal,
        14 + Math.sin(pitch) * distance, Math.sin(baseYaw) * horizontal);
    } else if (lookingUp) {
      camera.position.set(onTrack.x, game.z + 111, onTrack.z);
      const gaze = Math.cos(view.skyPitch);
      center.copy(camera.position).add(point.set(Math.cos(view.skyYaw) * gaze,
        Math.sin(view.skyPitch), Math.sin(view.skyYaw) * gaze));
    } else {
      const lift = Math.max(-20, game.z * .62);
      const lead = (35 + game.velocity * .115) * Math.max(.1, Math.cos(baseYaw));
      const next = course.route.sample(game.x + lead, game.lane * .85);
      const yaw = baseYaw - onTrack.heading;
      center.set(next.x, lift + 20, next.z);
      camera.position.set(onTrack.x - Math.cos(yaw) * horizontal,
        lift + 21 + Math.sin(pitch) * distance, onTrack.z + Math.sin(yaw) * horizontal);
      if (near) {
        const blend = T.MathUtils.smoothstep(game.x, near.start - 280, near.start - 100) *
          (1 - T.MathUtils.smoothstep(game.x, near.end + 163, near.end + 264));
        const behind = course.route.sample(game.x - 159 - game.velocity * .029,
          clamp(game.lane * .42 + Math.sin(baseYaw) * 24, -56, 56));
        tunnelEye.set(behind.x, 51 + clamp(game.z * .19 + (pitch - .28) * 16, -5, 24), behind.z);
        camera.position.lerp(tunnelEye, blend);
      }
      if (fall) {
        const look = T.MathUtils.smoothstep(fall.age, 0, .29);
        const direction = fall.heading - fall.side * .72;
        tunnelEye.set(fall.x - Math.cos(direction) * 194, Math.max(LAVA_LEVEL + 89, game.z + 92),
          fall.z - Math.sin(direction) * 194);
        camera.position.lerp(tunnelEye, look);
        point.set(fall.x, Math.max(LAVA_LEVEL + 19, game.z + 19), fall.z);
        center.lerp(point, look);
      }
      camera.position.y += shake * 9 * Math.cos(time * 110);
      camera.position.z += shake * 17 * Math.sin(time * 87);
    }
    camera.lookAt(center);
    if (!inspection) drawCity?.(game, camera);
    const targetFov = baseFov + (exhaust.visible ? 5.5 : 0);
    if (Math.abs(camera.fov - targetFov) > .03) {
      camera.fov += (targetFov - camera.fov) * .11;
      camera.updateProjectionMatrix();
    }
    sky.position.copy(camera.position);
    if (solarSky) {
      solarSky.visible = !inspection;
      solarSky.position.copy(camera.position);
    }
    renderer.render(scene, camera);
  }

  function dispose() {
    const geometries = new Set();
    const materials = new Set();
    const maps = new Set();
    scene.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) {
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          materials.add(material);
          if (material.map) maps.add(material.map);
        }
      }
      if (object.isInstancedMesh) object.dispose();
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const map of maps) map.dispose();
    reflections.dispose();
    renderer.dispose();
  }

  return { resize, draw, dispose, setPaint: color => body.color.set(color) };
}
