import {
  AddEquation,
  AdditiveBlending,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  Group,
  HalfFloatType,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Matrix4,
  Material,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  NormalBlending,
  OneFactor,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Ray,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  ZeroFactor,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { createCrystalCore, CUBE_HALF, MARK_RADIUS } from "./crystal-core";

// 3D version of the Tools & Technologies orbit. The blutech crystal, depth-faded orbit lines,
// grounding shadow/caustic, hover connector beam and pulse waves are drawn with WebGL; the tool
// logos stay real <img> elements (crisp, hoverable, no CORS issues with WebGL textures) that this
// module projects onto the subtly tilted 3D orbits every frame.

export interface OrbitSceneOptions {
  /** Element the canvas fills */
  host: HTMLElement;
  /** Logo elements per orbit, inner → outer */
  rings: HTMLElement[][];
  /** "high" renders a sharper canvas */
  quality: "high" | "medium";
  /** OS "reduce motion": a still view with no idle spin */
  reduceMotion: boolean;
  dark: boolean;
  /** 0..1 progress of the section through the viewport; turns the orbits while scrolling */
  getScroll: () => number;
}

export interface OrbitScene {
  /** Runs the render loop only while the section is on screen and the tab is visible */
  setActive(active: boolean): void;
  setDark(dark: boolean): void;
  /** Swaps in a new set of logo elements (tools added or removed) without rebuilding the scene */
  setLogos(rings: HTMLElement[][]): void;
  /** Pointer position over the scene, -1..1 on both axes; (0, 0) when it leaves */
  setPointer(x: number, y: number): void;
  /** The logo under the pointer, or null: the orbit slows and its beam + ring light up */
  setHover(logo: HTMLElement | null): void;
  /** Whether a point (px, relative to the host) is over the crystal core */
  isOverCore(x: number, y: number): boolean;
  /** Shockwave from the core that ripples across each ring's logos with a brief speed burst */
  pulse(): void;
  dispose(): void;
}

/** Concentric orbits around the crystal (the cube is 3 units wide); squeezed inward on narrow screens */
const RADII = [4.8, 8.0, 11.2];
/** Subtle per-ring 3D inclination (~1.5°–3.2°) so far-side logos separate cleanly without altering the silhouette */
const RING_TILT_X = [0.025, -0.055, 0.045];
const RING_TILT_Z = [-0.03, 0.048, -0.035];
/** Where the squeeze pivots: clear of the crystal, so the inner orbit keeps its room even on phones */
const SQUEEZE_FROM = 4.4;
/** Idle spin per orbit (rad/s at speed 1); inner orbits move faster */
const RING_SPEED = [0.16, 0.11, 0.075];
/** Extra turn per orbit across one pass of the section through the viewport */
const RING_SCROLL = [Math.PI / 2, Math.PI / 3, Math.PI / 4];
const RING_PHASE = [0, 0.7, 1.4];

const FOV = 32;
const MIN_DISTANCE = 18.5;
const CORE_RADIUS = MARK_RADIUS;
const PULSE_SECONDS = 1.6;

const THEMES = {
  dark: {
    accent: "#2fc8ff",
    line: "#2fc8ff",
    ringOpacity: 0.48,
    bloom: 0.6,
    bloomThreshold: 0.5,
    poolColor: "#2fc8ff",
    poolOpacity: 0.2,
  },
  // on a light page the glass itself is bright, so only real highlights should bloom
  light: {
    accent: "#0284c7",
    line: "#0284c7",
    ringOpacity: 0.52,
    bloom: 0.3,
    bloomThreshold: 0.82,
    poolColor: "#1e3a5f",
    poolOpacity: 0.14,
  },
};

/**
 * Drops a NaN or infinite pixel and caps very bright ones. A single bad pixel (an undefined maths result
 * on some phone GPUs) is otherwise spread by the bloom's blur over the whole canvas, which flashes as a
 * bright cyan or white rectangle for a few frames.
 */
const SAFE_TEXEL = /* glsl */ `
  vec4 safeTexel(vec4 c) {
    uvec4 exponent = floatBitsToUint(c) & uvec4(0x7f800000u);
    if (any(equal(exponent, uvec4(0x7f800000u)))) return vec4(0.0);
    return clamp(c, 0.0, 8.0);
  }`;

const FinalShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; varying vec2 vUv;
    ${SAFE_TEXEL}
    void main() {
      vec4 c = safeTexel(texture2D(tDiffuse, vUv));
      float coverage = clamp(c.a, 0.0, 1.0);
      gl_FragColor = vec4(c.rgb, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      float glow = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
      float keep = max(coverage, smoothstep(0.04, 0.16, glow));
      gl_FragColor = vec4(gl_FragColor.rgb * keep, clamp(max(coverage, glow * keep), 0.0, 1.0));
    }`,
};

/** Depth-faded orbit ring shader: crisper on the near arc, softly fading on the far arc, with a gentle gliding shimmer */
const RING_VERTEX = /* glsl */ `
  attribute float aAngle;
  uniform float uCenterDist;
  uniform float uMaxRadius;
  varying float vNear;
  varying float vAngle;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    float depth = clamp((uCenterDist - distance(cameraPosition, worldPos.xyz)) / max(uMaxRadius, 0.001), -1.0, 1.0);
    vNear = (depth + 1.0) * 0.5;
    vAngle = aAngle;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }`;

const RING_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uHighlight;
  uniform float uShimmerPhase;
  varying float vNear;
  varying float vAngle;
  void main() {
    float depthFade = mix(0.24, 1.0, vNear);
    float g = clamp(0.5 + 0.5 * cos(vAngle - uShimmerPhase), 0.0, 1.0);
    float g2 = g * g;
    float g4 = g2 * g2;
    float glint = g4 * g4 * g4 * 0.34;
    float alpha = clamp(uOpacity * uHighlight * (depthFade + glint * vNear), 0.0, 0.92);
    gl_FragColor = vec4(uColor, alpha);
  }`;

/** Soft radial shadow (Light mode) / caustic light pool (Dark mode) grounding the floating crystal core */
const POOL_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const POOL_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float r = length(vUv * 2.0 - 1.0);
    float f = clamp(1.0 - r, 0.0, 1.0);
    float falloff = f * f * sqrt(f);
    gl_FragColor = vec4(uColor, clamp(falloff * uOpacity, 0.0, 1.0));
  }`;

/** Hold to 60 fps on high-refresh screens; the motion is slow enough that more frames add nothing */
const MIN_FRAME_SECONDS = 1 / 62;

const damp = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt));

function circleGeometry(radius: number, segments = 256) {
  const positions = new Float32Array(segments * 3);
  const angles = new Float32Array(segments);
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    positions[i * 3] = Math.cos(a) * radius;
    positions[i * 3 + 2] = Math.sin(a) * radius;
    angles[i] = a;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setAttribute("aAngle", new BufferAttribute(angles, 1));
  return geo;
}

interface Planet {
  el: HTMLElement;
  ring: number;
  angle: number;
  half: number;
  world: Vector3;
  /** Smoothly damped 0..1 hover state for silky lift, beam fade, and neighbor dimming */
  hover: number;
  /** Outward buoyancy ripple (0..1) triggered when a crystal shockwave crosses this logo's orbit */
  ripple: number;
  /** Last written styles, so unchanged ones aren't written again every frame */
  opacity: string;
  z: string;
}

export function createOrbitScene({ host, rings, quality, reduceMotion, dark, getScroll }: OrbitSceneOptions): OrbitScene {
  const renderer = new WebGLRenderer({ alpha: true, antialias: false, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === "high" ? 1.5 : 1));
  renderer.toneMapping = NeutralToneMapping;
  const canvas = renderer.domElement;
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  host.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);

  // ── post-processing: bloom on a transparent canvas ─────────────────────────
  const composer = new EffectComposer(
    renderer,
    new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: quality === "high" ? 4 : 2 }),
  );
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new Vector2(1, 1), THEMES.dark.bloom, 0.25, 0.5);
  const bloomBlend = bloom.blendMaterial;
  bloomBlend.blending = CustomBlending;
  bloomBlend.blendEquation = AddEquation;
  bloomBlend.blendSrc = SrcAlphaFactor;
  bloomBlend.blendDst = OneFactor;
  bloomBlend.blendSrcAlpha = ZeroFactor;
  bloomBlend.blendDstAlpha = OneFactor;
  const highPass = bloom.materialHighPassFilter;
  highPass.fragmentShader = highPass.fragmentShader
    .replace("void main()", `${SAFE_TEXEL}\nvoid main()`)
    .replace("texture2D( tDiffuse, vUv )", "safeTexel( texture2D( tDiffuse, vUv ) )");
  highPass.needsUpdate = true;
  composer.addPass(bloom);
  composer.addPass(new ShaderPass(FinalShader));

  // ── orbit system ─────────────────────────────────────────────────────────
  const system = new Group();
  scene.add(system);

  // Each ring lives in its own subtly tilted group so both the line and logos share the exact 3D plane
  const ringLineMaterials: ShaderMaterial[] = [];
  const ringHighlights = RADII.map(() => 1);
  const unitCircle = circleGeometry(1);
  const ringLines: LineLoop[] = [];
  const spinners = RADII.map((_, i) => {
    const ringGroup = new Group();
    ringGroup.rotation.set(RING_TILT_X[i], 0, RING_TILT_Z[i]);
    system.add(ringGroup);

    const material = new ShaderMaterial({
      vertexShader: RING_VERTEX,
      fragmentShader: RING_FRAGMENT,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uColor: { value: new Color(THEMES.dark.line) },
        uOpacity: { value: THEMES.dark.ringOpacity },
        uHighlight: { value: 1 },
        uShimmerPhase: { value: RING_PHASE[i] },
        uCenterDist: { value: MIN_DISTANCE },
        uMaxRadius: { value: RADII[2] },
      },
    });
    ringLineMaterials.push(material);
    const line = new LineLoop(unitCircle, material);
    ringLines.push(line);
    ringGroup.add(line);

    const spinner = new Group();
    ringGroup.add(spinner);
    return spinner;
  });

  // Beams from each logo into the crystal (RGBA vertex colors allow clean tapered hover beam in Light & Dark modes)
  const beamGeometry = new BufferGeometry();
  const beamMaterial = new LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  scene.add(new LineSegments(beamGeometry, beamMaterial));

  let planets: Planet[] = [];
  let hovered: HTMLElement | null = null;
  const placeLogos = (logos: HTMLElement[][]) => {
    planets = logos.flatMap((ring, r) =>
      ring.map((el, i) => ({
        el,
        ring: r,
        angle: (i / Math.max(1, ring.length)) * Math.PI * 2,
        half: el.offsetWidth / 2,
        world: new Vector3(),
        hover: 0,
        ripple: 0,
        opacity: "",
        z: "",
      })),
    );
    beamGeometry.setAttribute("position", new BufferAttribute(new Float32Array(planets.length * 6), 3));
    beamGeometry.setAttribute("color", new BufferAttribute(new Float32Array(planets.length * 8), 4));
    if (hovered && !planets.some((p) => p.el === hovered)) hovered = null;
  };
  placeLogos(rings);

  // ── core: the blutech crystal + subtle grounding shadow / caustic pool ────
  const core = new Group();
  scene.add(core);
  const mark = createCrystalCore({ pixelRatio: renderer.getPixelRatio() });
  const toCamera = new Vector3();
  core.add(mark.group);

  const poolGeometry = new PlaneGeometry(6.6, 6.6);
  const poolMaterial = new ShaderMaterial({
    vertexShader: POOL_VERTEX,
    fragmentShader: POOL_FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: new Color(THEMES.dark.poolColor) },
      uOpacity: { value: THEMES.dark.poolOpacity },
    },
  });
  const poolMesh = new Mesh(poolGeometry, poolMaterial);
  poolMesh.rotation.x = -Math.PI / 2;
  poolMesh.position.y = -CUBE_HALF - 0.55;
  system.add(poolMesh);

  // Shockwaves for pulse(): a small pool of flat rings in the orbit plane
  const pulseGeometry = new RingGeometry(0.96, 1, 128);
  const pulses = Array.from({ length: 4 }, () => {
    const material = new MeshBasicMaterial({ transparent: true, opacity: 0, side: DoubleSide, depthWrite: false });
    const mesh = new Mesh(pulseGeometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    system.add(mesh);
    return { mesh, material, age: Infinity, radius: 0 };
  });

  // ── theme ────────────────────────────────────────────────────────────────
  let isDark = dark;
  let themeDirty = false;
  const accent = new Color();
  const applyTheme = () => {
    themeDirty = false;
    const t = isDark ? THEMES.dark : THEMES.light;
    const blending = isDark ? AdditiveBlending : NormalBlending;
    for (const m of ringLineMaterials) {
      m.uniforms.uColor.value.set(t.line);
      m.uniforms.uOpacity.value = t.ringOpacity;
      m.blending = blending;
      m.needsUpdate = true;
    }
    accent.set(t.accent);
    mark.setDark(isDark);
    bloom.strength = t.bloom;
    bloom.threshold = t.bloomThreshold;
    poolMaterial.uniforms.uColor.value.set(t.poolColor);
    poolMaterial.uniforms.uOpacity.value = t.poolOpacity;
    poolMaterial.blending = blending;
    poolMaterial.needsUpdate = true;

    beamMaterial.blending = blending;
    beamMaterial.needsUpdate = true;
    for (const { material } of pulses) {
      material.color.set(t.accent);
      material.blending = blending;
      material.needsUpdate = true;
    }
  };
  applyTheme();

  // ── layout ───────────────────────────────────────────────────────────────
  const projected = new Vector3();
  let width = 1;
  let height = 1;
  let distance = MIN_DISTANCE;
  let radii = RADII.slice();
  let elevation = 0;
  const tanHalfFov = Math.tan(((FOV / 2) * Math.PI) / 180);
  const fitPoint = new Vector3();
  /** Whether a point projects inside the canvas, the given number of px clear of its edges */
  const onScreen = (x: number, y: number, z: number, marginX: number, marginTop: number, marginBottom: number) => {
    projected.copy(fitPoint.set(x, y, z)).project(camera);
    return (
      Math.abs(projected.x) < 1 - (2 * marginX) / width &&
      projected.y < 1 - (2 * marginTop) / height &&
      projected.y > -1 + (2 * marginBottom) / height
    );
  };

  const measure = () => {
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    const aspect = width / height;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    for (const p of planets) p.half = p.el.offsetWidth / 2;
    const iconHalf = planets[0]?.half ?? 28;

    const squeeze = Math.min(1, Math.max(0.45, (aspect - 0.5) / 1.1));
    radii = RADII.map((r) => SQUEEZE_FROM + (r - SQUEEZE_FROM) * squeeze);
    ringLines.forEach((line, i) => line.scale.setScalar(radii[i]));
    elevation = ((aspect < 0.8 ? 55 : aspect < 1 ? 42 : aspect < 1.4 ? 33 : 27) * Math.PI) / 180;

    const outer = radii[2];
    const margin = iconHalf * 1.15 + 8;
    distance = MIN_DISTANCE;
    for (let i = 0; i < 120; i++) {
      camera.position.set(0, Math.sin(elevation) * distance, Math.cos(elevation) * distance);
      camera.lookAt(0, -1.2, 0);
      camera.updateMatrixWorld();
      const fits =
        onScreen(outer, 0, 0, margin, 8, 8) &&
        onScreen(-outer, 0, 0, margin, 8, 8) &&
        onScreen(0, 0, outer, 0, 8, margin + 26) &&
        onScreen(0, 0, -outer, 0, margin + 8, 0) &&
        onScreen(0, MARK_RADIUS + 0.4, 0, 0, 10, 0);
      if (fits) break;
      distance += 0.3;
    }
  };

  // ── animation state ──────────────────────────────────────────────────────
  let elapsed = 0;
  let base = 0; // accumulated idle spin
  let speed = 1; // burst from pulse(), decays back to 1
  let hoverSpeed = 1;
  let hoverMix = 0; // 0..1 smooth global focus dim factor when any logo is hovered
  let scroll = getScroll();
  let pointerX = 0;
  let pointerY = 0;
  let targetX = 0;
  let targetY = 0;
  let intro = reduceMotion ? 1 : 0;

  const local = new Vector3();
  const beamEnd = new Vector3();

  // Occlusion by the crystal: a ray from the camera to each logo, tested against the turning cube
  const cubeBox = new Box3(new Vector3(-CUBE_HALF, -CUBE_HALF, -CUBE_HALF), new Vector3(CUBE_HALF, CUBE_HALF, CUBE_HALF));
  const grownBox = new Box3();
  const toCube = new Matrix4();
  const ray = new Ray();
  const hit = new Vector3();
  const behindCrystal = (logo: Vector3, halfWorld: number) => {
    grownBox.copy(cubeBox).expandByScalar(halfWorld * 0.8);
    ray.origin.copy(camera.position).applyMatrix4(toCube);
    ray.direction.copy(logo).applyMatrix4(toCube).sub(ray.origin);
    const toLogo = ray.direction.length();
    ray.direction.divideScalar(toLogo);
    return ray.intersectBox(grownBox, hit) !== null && hit.distanceTo(ray.origin) < toLogo;
  };

  const update = (dt: number) => {
    elapsed += dt;
    if (!reduceMotion) {
      speed = 1 + (speed - 1) * Math.exp(-3 * dt);
      hoverSpeed = damp(hoverSpeed, hovered ? 0 : 1, 4.5, dt);
      hoverMix = damp(hoverMix, hovered ? 1 : 0, 6.5, dt);
      base += dt * speed * hoverSpeed;
      scroll = damp(scroll, getScroll(), 6, dt);
      pointerX = damp(pointerX, targetX, 3, dt);
      pointerY = damp(pointerY, targetY, 3, dt);
      intro = Math.min(1, intro + dt * 1.4);
    } else {
      hoverMix = hovered ? 1 : 0;
    }

    const sway = reduceMotion ? 0 : Math.sin(elapsed * 0.3) * 0.02;
    system.rotation.set(pointerY * 0.1, 0, -pointerX * 0.06 + sway);

    const hoveredPlanet = hovered ? planets.find((p) => p.el === hovered) : undefined;
    const hoveredRing = hoveredPlanet ? hoveredPlanet.ring : -1;

    spinners.forEach((spinner, i) => {
      spinner.rotation.y = RING_PHASE[i] - base * RING_SPEED[i] - scroll * RING_SCROLL[i];
    });

    // Core: rests on the logo pose, then turns a full 360°; grounding shadow/pool breathes in sync
    const yaw = reduceMotion ? 0 : (scroll - 0.5) * 0.12;
    toCamera.copy(camera.position).sub(core.position).normalize();
    mark.update(reduceMotion ? 0 : dt, reduceMotion ? 0 : elapsed, yaw, toCamera);
    const coreBob = reduceMotion ? 0 : Math.sin(elapsed * 0.8) * 0.08;
    core.position.y = coreBob;

    const themeCfg = isDark ? THEMES.dark : THEMES.light;
    const poolScale = 1 - coreBob * 0.7;
    poolMesh.scale.setScalar(poolScale);
    poolMaterial.uniforms.uOpacity.value = themeCfg.poolOpacity * (1 - coreBob * 1.4);

    // Expanding shockwaves from pulse()
    for (const p of pulses) {
      if (p.age === Infinity) {
        p.radius = 0;
        continue;
      }
      p.age += dt;
      const t = p.age / PULSE_SECONDS;
      if (t >= 1) {
        p.age = Infinity;
        p.radius = 0;
        p.mesh.visible = false;
        continue;
      }
      p.radius = CORE_RADIUS + (1 - (1 - t) * (1 - t)) * (radii[2] + 0.5 - CORE_RADIUS);
      p.mesh.scale.setScalar(p.radius);
      p.material.opacity = Math.pow(1 - t, 1.5) * 0.8;
    }

    scene.updateMatrixWorld();
    camera.updateMatrixWorld();

    // Update depth-faded ring shaders + highlight the hovered logo's ring
    const centerDistance = camera.position.distanceTo(core.position);
    ringLineMaterials.forEach((m, i) => {
      const targetHighlight = hoveredRing === -1 ? 1 : hoveredRing === i ? 1.65 : 0.42;
      ringHighlights[i] = reduceMotion ? targetHighlight : damp(ringHighlights[i], targetHighlight, 6.5, dt);
      m.uniforms.uHighlight.value = ringHighlights[i];
      m.uniforms.uCenterDist.value = centerDistance;
      m.uniforms.uMaxRadius.value = radii[2];
      m.uniforms.uShimmerPhase.value = RING_PHASE[i] + elapsed * (0.45 - i * 0.1);
    });

    // Project each logo onto its tilted 3D orbit
    const beamPositions = beamGeometry.attributes.position as BufferAttribute;
    const beamColors = beamGeometry.attributes.color as BufferAttribute;
    toCube.copy(mark.cube.matrixWorld).invert();
    const pxPerUnit = height / 2 / (centerDistance * tanHalfFov);

    for (let i = 0; i < planets.length; i++) {
      const p = planets[i];
      const isHovered = p.el === hovered;
      p.hover = reduceMotion ? (isHovered ? 1 : 0) : damp(p.hover, isHovered ? 1 : 0, 7.5, dt);

      // Check whether any active shockwave ring is currently passing this logo's orbit
      const radius = radii[p.ring];
      let waveHit = 0;
      if (!reduceMotion) {
        for (const wave of pulses) {
          if (wave.radius <= 0) continue;
          const distToRing = Math.abs(wave.radius - radius);
          if (distToRing < 0.9) {
            waveHit = Math.max(waveHit, 1 - distToRing / 0.9);
          }
        }
        p.ripple = Math.max(p.ripple * Math.exp(-5.5 * dt), waveHit);
        if (p.ripple < 0.005) p.ripple = 0;
      }

      local.set(Math.cos(p.angle) * radius, p.ripple * 0.42, Math.sin(p.angle) * radius);
      p.world.copy(local).applyMatrix4(spinners[p.ring].matrixWorld);

      projected.copy(p.world).project(camera);
      const x = (projected.x + 1) * 0.5 * width;
      const y = (1 - projected.y) * 0.5 * height;

      // depth: +1 nearest the viewer, -1 furthest behind the crystal
      const depth = Math.max(-1, Math.min(1, (centerDistance - camera.position.distanceTo(p.world)) / radii[2]));
      const near = (depth + 1) / 2;

      // Stronger atmospheric scale & opacity gradient + silky damped hover lift + shockwave swell
      const depthScale = 0.72 + 0.38 * near;
      const scale = depthScale * (1 + 0.22 * p.hover) * (1 + 0.14 * p.ripple);
      const depthOpacity = (0.4 + 0.6 * near) * intro;
      const focusDim = 1 - hoverMix * (1 - p.hover) * 0.52;
      const opacity = Math.min(1, depthOpacity * focusDim + p.hover * (1 - depthOpacity * focusDim));

      p.el.style.transform = `translate3d(${(x - p.half).toFixed(2)}px, ${(y - p.half).toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
      const nextOpacity = opacity.toFixed(2);
      if (nextOpacity !== p.opacity) p.el.style.opacity = p.opacity = nextOpacity;

      const rank = Math.round(near * 899);
      const under = depth < 0 || behindCrystal(p.world, p.half / pxPerUnit);
      const nextZ = p.hover > 0.5 ? "2000" : String(under ? 1 + rank : 1001 + rank);
      if (nextZ !== p.z) p.el.style.zIndex = p.z = nextZ;

      // Tapered connector beam from logo to crystal surface (active on hover in Light mode, ambient + hover in Dark mode)
      beamEnd.copy(p.world).sub(core.position).setLength(CORE_RADIUS * 0.92).add(core.position);
      beamPositions.setXYZ(i * 2, p.world.x, p.world.y, p.world.z);
      beamPositions.setXYZ(i * 2 + 1, beamEnd.x, beamEnd.y, beamEnd.z);

      if (isDark) {
        const tip = (0.16 * (1 - hoverMix * 0.55) + 0.78 * p.hover) * opacity;
        const root = 0.02 + 0.34 * p.hover;
        beamColors.setXYZW(i * 2, accent.r * tip, accent.g * tip, accent.b * tip, tip);
        beamColors.setXYZW(i * 2 + 1, accent.r * root, accent.g * root, accent.b * root, root);
      } else {
        const tipAlpha = p.hover * 0.85;
        const rootAlpha = p.hover * 0.08;
        beamColors.setXYZW(i * 2, accent.r, accent.g, accent.b, tipAlpha);
        beamColors.setXYZW(i * 2 + 1, accent.r, accent.g, accent.b, rootAlpha);
      }
    }
    beamPositions.needsUpdate = true;
    beamColors.needsUpdate = true;
  };

  const render = () => composer.render();
  const renderOnce = () => {
    update(0);
    render();
  };

  // ── loop ─────────────────────────────────────────────────────────────────
  let raf = 0;
  let last = 0;
  let active = false;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const since = last ? (now - last) / 1000 : 1 / 60;
    if (last && since < MIN_FRAME_SECONDS) return;
    const dt = Math.min(since, 0.05);
    last = now;
    update(dt);
    render();
  };

  const start = () => {
    if (raf || reduceMotion) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };

  const observer = new ResizeObserver(() => {
    measure();
    if (!raf) renderOnce();
  });
  observer.observe(host);
  measure();
  renderOnce();

  const onContextLost = (event: Event) => {
    event.preventDefault();
    stop();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);

  return {
    setActive(next) {
      active = next;
      if (active) {
        if (themeDirty) {
          applyTheme();
          if (reduceMotion) renderOnce();
        }
        start();
      } else {
        stop();
      }
    },
    setDark(next) {
      if (next === isDark) return;
      isDark = next;
      // Defer WebGL shader & bloom updates when scrolled off-screen so header theme toggles cost 0ms
      if (!active) {
        themeDirty = true;
        return;
      }
      applyTheme();
      if (!raf) renderOnce();
    },
    setLogos(next) {
      placeLogos(next);
      if (!raf) renderOnce();
    },
    setPointer(x, y) {
      targetX = x;
      targetY = y;
    },
    setHover(logo) {
      hovered = logo;
      if (!raf) renderOnce();
    },
    isOverCore(x, y) {
      projected.set(0, core.position.y, 0).project(camera);
      const cx = (projected.x + 1) * 0.5 * width;
      const cy = (1 - projected.y) * 0.5 * height;
      const radiusPx = (CORE_RADIUS / distance / tanHalfFov) * (height / 2);
      return Math.hypot(x - cx, y - cy) <= radiusPx;
    },
    pulse() {
      if (reduceMotion) return;
      const free = pulses.find((p) => p.age === Infinity) ?? pulses[0];
      free.age = 0;
      free.radius = CORE_RADIUS;
      free.mesh.visible = true;
      speed = Math.min(20, speed + 4);
      mark.spin();
      if (!active) renderOnce();
    },
    dispose() {
      stop();
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      scene.traverse((object: Object3D) => {
        const { geometry, material } = object as Mesh;
        geometry?.dispose();
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else (material as Material | undefined)?.dispose();
      });
      mark.dispose();
      composer.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
