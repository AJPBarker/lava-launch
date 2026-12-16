"use strict";

function createSolarSky(T, texture, seed) {
  const group = new T.Group();
  group.name = "Solar sky";
  const sphere = new T.SphereGeometry(1, 40, 24);

  function planetMaterial(map, haze) {
    const material = new T.MeshBasicMaterial({ map, fog: false, toneMapped: false });
    material.onBeforeCompile = shader => {
      shader.uniforms.globeHaze = { value: new T.Color(haze) };
      shader.vertexShader = "varying vec3 globePoint; varying vec3 globeNormal;\n" +
        shader.vertexShader.replace("#include <begin_vertex>", `
          #include <begin_vertex>
          globePoint = (modelMatrix * vec4(position, 1.)).xyz;
          globeNormal = normalize(mat3(modelMatrix) * normal);
        `);
      shader.fragmentShader = "varying vec3 globePoint; varying vec3 globeNormal; uniform vec3 globeHaze;\n" +
        shader.fragmentShader.replace("#include <map_fragment>", `
          #include <map_fragment>
          vec3 normalAtSurface = normalize(globeNormal);
          vec3 observer = normalize(cameraPosition - globePoint);
          float day = smoothstep(-.45,.8,dot(normalAtSurface,normalize(vec3(-.55,-.71,-.42))));
          float rim = pow(1.-max(0.,dot(normalAtSurface,observer)),3.);
          diffuseColor.rgb = diffuseColor.rgb*(.075+.995*day)+globeHaze*rim*(.18+.58*day);
        `);
    };
    return material;
  }

  function globe(name, map, haze, yaw, elevation, radius) {
    const planet = new T.Mesh(sphere, planetMaterial(map, haze));
    const range = 3520;
    planet.name = name;
    planet.position.set(range * Math.cos(elevation) * Math.cos(yaw),
      range * Math.sin(elevation), range * Math.cos(elevation) * Math.sin(yaw));
    planet.scale.setScalar(radius);
    planet.renderOrder = -16;
    group.add(planet);
    return planet;
  }

  const earthMap = new T.TextureLoader().load(SOLAR_EARTH_MAP);
  earthMap.colorSpace = T.SRGBColorSpace;
  const earth = globe("Earth", earthMap, 0x367fea, -.13, .404, 410);
  earth.rotation.set(.22, 2.46, -.18);

  const marsMap = texture(256, 128, (pen, width, height) => {
    const pixels = pen.createImageData(width, height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const band = .39 * Math.sin(x * .079 + Math.cos(y * .064) * 2.4) +
          .19 * Math.sin(x * .181 - y * .102) + .11 * Math.cos(x * .029 + y * .18);
        const drift = 25 * band + 19 * seed(x + y * width);
        const frost = Math.max(0, Math.abs(y / height - .5) - .446) * 980;
        pixels.data.set([190 + drift + frost * .55, 103 + drift + frost * 1.2, 65 + drift + frost * 1.5, 255],
          (y * width + x) * 4);
      }
    }
    pen.putImageData(pixels, 0, 0);
  });
  globe("Mars", marsMap, 0xf89e72, -.44, .63, 115);

  const saturnMap = texture(128, 128, (pen, width, height) => {
    const tones = [0, 2, -16, 10, -9, 9, 20, 9, -7, 4, -10, 13];
    for (let y = 0; y < height; y += 1) {
      const band = tones[Math.min(tones.length - 1, Math.floor(y * tones.length / height))] +
        Math.sin(y * .7) * 3 + seed(y + 37) * 7;
      pen.fillStyle = `rgb(${211 + band}, ${174 + band}, ${129 + band * .86})`;
      pen.fillRect(0, y, width, 1);
    }
  });
  const saturn = globe("Saturn", saturnMap, 0xb99470, .33, .31, 220);
  saturn.rotation.z = .27;
  const ringMaterial = new T.ShaderMaterial({
    side: T.DoubleSide, transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      varying float distanceFromCenter;
      void main() {
        distanceFromCenter = length(position.xy);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying float distanceFromCenter;
      void main() {
        float radius = distanceFromCenter;
        float gap = smoothstep(1.77,1.802,radius) - smoothstep(1.82,1.845,radius);
        float fade = smoothstep(1.30,1.44,radius)*(1.-smoothstep(2.12,2.29,radius));
        float bands = sin(radius*73.)*.07 + sin(radius*167.)*.045;
        vec3 color = mix(vec3(.82,.71,.57),vec3(.48,.42,.38),smoothstep(1.87,2.28,radius)) + bands;
        gl_FragColor = vec4(color,fade*(.84 - .74*gap + bands));
      }`
  });
  const rings = new T.Mesh(new T.RingGeometry(1.3, 2.29, 96), ringMaterial);
  rings.name = "Saturn rings";
  rings.rotation.set(-1.3, -.22, 0);
  saturn.add(rings);

  const starMap = texture(32, 32, pen => {
    const ink = pen.createRadialGradient(16, 16, 0, 16, 16, 16);
    ink.addColorStop(0, "#fff");
    ink.addColorStop(.25, "#ffffffdc");
    ink.addColorStop(1, "#ffffff00");
    pen.fillStyle = ink;
    pen.fillRect(0, 0, 32, 32);
  });
  const starPositions = [];
  const starColors = [];
  for (let i = 0; i < 2550; i += 1) {
    const azimuth = seed(i * 3 + 5) * Math.PI * 2;
    const y = -.04 + seed(i * 3 + 6) * 1.04;
    const ring = Math.sqrt(1 - y * y);
    const light = seed(i * 3 + 7);
    starPositions.push(Math.cos(azimuth) * ring * 3970, y * 3970, Math.sin(azimuth) * ring * 3970);
    starColors.push(.19 + .71 * light, .29 + .66 * light, .40 + .6 * light);
  }
  const starsGeometry = new T.BufferGeometry();
  starsGeometry.setAttribute("position", new T.Float32BufferAttribute(starPositions, 3));
  starsGeometry.setAttribute("color", new T.Float32BufferAttribute(starColors, 3));
  const stars = new T.Points(starsGeometry, new T.PointsMaterial({
    map: starMap, size: 3, sizeAttenuation: false, vertexColors: true, fog: false,
    transparent: true, alphaTest: .03, depthWrite: false, toneMapped: false
  }));
  stars.name = "Star field";
  group.add(stars);

  const prominenceMaterial = new T.MeshBasicMaterial({
    color: 0xff612d, blending: T.AdditiveBlending, transparent: true,
    opacity: .45, depthWrite: false, fog: false, toneMapped: false
  });
  for (const [yaw, width, height] of [[.57, .27, .13], [-.56, .24, .17]]) {
    const trail = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      const azimuth = yaw + (t - .5) * width;
      const pitch = -.018 + height * Math.sin(t * Math.PI) + .006 * Math.sin(t * Math.PI * 5);
      return new T.Vector3(4010 * Math.cos(pitch) * Math.cos(azimuth),
        4010 * Math.sin(pitch), 4010 * Math.cos(pitch) * Math.sin(azimuth));
    });
    const loop = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(trail), 24, 8, 5, false), prominenceMaterial);
    loop.name = "Solar prominence";
    group.add(loop);
  }
  return group;
}
