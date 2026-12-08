import * as THREE from "three";

export interface WorkstationOptions {
  container: HTMLElement;
  name: string;
  role: string;
  photoUrl: string;
  dark: boolean;
  animated: boolean;
  interactive: boolean;
}

export interface WorkstationController {
  setTheme(dark: boolean): void;
  setIdentity(name: string, role: string, photoUrl: string): void;
  setFlags(animated: boolean, interactive: boolean): void;
  setActive(active: boolean): void;
  dispose(): void;
}

const BASE_YAW = -0.56;
const BASE_PITCH = 0.0;
const BASE_CAM_Y = 2.62;
const BASE_CAM_Z = 7.75;
const CAM_TARGET_Y = 0.42;

/** Curated rig accent palettes cycled by clicking the PC tower */
interface AccentTheme {
  name: string;
  brightHex: number;
  lightModeHex: number;
  deepRgbDark: [number, number, number];
  brightRgbDark: [number, number, number];
  deepRgbLight: [number, number, number];
  brightRgbLight: [number, number, number];
  cssBright: string;
  cssLight: string;
}

const ACCENT_THEMES: AccentTheme[] = [
  {
    name: "Cyan",
    brightHex: 0x38bdf8,
    lightModeHex: 0x0284c7,
    deepRgbDark: [0.02, 0.3, 0.72],
    brightRgbDark: [0.1, 0.8, 0.98],
    deepRgbLight: [0.01, 0.24, 0.58],
    brightRgbLight: [0.02, 0.58, 0.9],
    cssBright: "#38bdf8",
    cssLight: "#0284c7",
  },
  {
    name: "Violet",
    brightHex: 0xa78bfa,
    lightModeHex: 0x7c3aed,
    deepRgbDark: [0.22, 0.1, 0.68],
    brightRgbDark: [0.65, 0.5, 0.98],
    deepRgbLight: [0.25, 0.1, 0.6],
    brightRgbLight: [0.48, 0.24, 0.92],
    cssBright: "#a78bfa",
    cssLight: "#7c3aed",
  },
  {
    name: "Emerald",
    brightHex: 0x34d399,
    lightModeHex: 0x059669,
    deepRgbDark: [0.02, 0.38, 0.28],
    brightRgbDark: [0.2, 0.84, 0.6],
    deepRgbLight: [0.02, 0.34, 0.24],
    brightRgbLight: [0.04, 0.62, 0.42],
    cssBright: "#34d399",
    cssLight: "#059669",
  },
  {
    name: "Amber",
    brightHex: 0xfbbf24,
    lightModeHex: 0xd97706,
    deepRgbDark: [0.55, 0.26, 0.02],
    brightRgbDark: [0.98, 0.74, 0.16],
    deepRgbLight: [0.5, 0.22, 0.02],
    brightRgbLight: [0.85, 0.48, 0.04],
    cssBright: "#fbbf24",
    cssLight: "#d97706",
  },
];

// ─── Canvas Textures ────────────────────────────────────────────────────────

function drawPlatformBaseCanvas(canvas: HTMLCanvasElement) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const cx = w / 2;
  const cy = h / 2;
  const maxR = w * 0.488;

  const bg = ctx.createRadialGradient(cx, cy, maxR * 0.04, cx, cy, maxR);
  bg.addColorStop(0, "#1c2c46");
  bg.addColorStop(0.58, "#152033");
  bg.addColorStop(1, "#0d1524");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  [0.24, 0.56, 0.78, 0.95].forEach((ratio, idx) => {
    ctx.strokeStyle = idx === 3 ? "rgba(56, 189, 248, 0.36)" : "rgba(148, 163, 184, 0.12)";
    ctx.lineWidth = idx === 3 ? 3 : 2;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * ratio, 0, Math.PI * 2);
    ctx.stroke();
  });
}

function drawOuterDialRingCanvas(canvas: HTMLCanvasElement) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const cx = w / 2;
  const cy = h / 2;
  const maxR = w * 0.485;
  ctx.clearRect(0, 0, w, h);

  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const r1 = maxR * (isMajor ? 0.875 : 0.915);
    const r2 = maxR * 0.968;
    ctx.strokeStyle = isMajor ? "rgba(186, 230, 253, 0.82)" : "rgba(56, 189, 248, 0.34)";
    ctx.lineWidth = isMajor ? 4.5 : 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const start = (i * Math.PI) / 2 + 0.16;
    const end = start + 0.56;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 0.84, start, end);
    ctx.stroke();
  }
}

function drawMidDialRingCanvas(canvas: HTMLCanvasElement) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const cx = w / 2;
  const cy = h / 2;
  const r = w * 0.455;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(125, 211, 252, 0.48)";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  for (let i = 0; i < 3; i++) {
    const start = (i * Math.PI * 2) / 3 + 0.18;
    const end = start + Math.PI * 0.44;
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(56, 189, 248, 0.28)";
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 18), cy + Math.sin(a) * (r - 18));
    ctx.lineTo(cx + Math.cos(a) * (r - 7), cy + Math.sin(a) * (r - 7));
    ctx.stroke();
  }
}

function drawInnerDialRingCanvas(canvas: HTMLCanvasElement) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const cx = w / 2;
  const cy = h / 2;
  const r = w * 0.43;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(56, 189, 248, 0.42)";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  for (let i = 0; i < 6; i++) {
    const start = (i * Math.PI) / 3 + 0.14;
    const end = start + 0.26;
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(186, 230, 253, 0.72)";
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + 0.02;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Real 3D vertex-displaced UFO energy wave shaders:
 * physically ripples the outward-flaring cone geometry in 3D space (undulating silhouette + analytical
 * displaced normals) and shades each 3D wave ridge with studio specular highlights & Fresnel glow.
 */
const HOVER_BEAM_VERT = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPos;
varying float vCrest;

float waveDisp(float t, float angle) {
  float env = smoothstep(0.0, 0.14, t) * smoothstep(1.0, 0.18, t);
  float warp = sin(angle * 3.0 - uTime * 1.05) * 0.026 + cos(angle * 5.0 + uTime * 0.75) * 0.012;
  float p1 = (t + warp) * 18.8495 - uTime * 3.5;
  float p2 = (t - warp * 0.5) * 31.4159 - uTime * 5.2;
  return (sin(p1) * 0.082 + sin(p2) * 0.024) * env;
}

void main() {
  vUv = uv;
  float t = 1.0 - uv.y;
  float angle = uv.x * 6.2831853;

  float disp = waveDisp(t, angle);
  float dispT1 = waveDisp(clamp(t + 0.012, 0.0, 1.0), angle);
  float dispT0 = waveDisp(clamp(t - 0.012, 0.0, 1.0), angle);
  float dispA1 = waveDisp(t, angle + 0.025);
  float dispA0 = waveDisp(t, angle - 0.025);

  float dhdt = (dispT1 - dispT0) / 0.024;
  float dhda = (dispA1 - dispA0) / 0.05;

  vCrest = clamp(disp * 7.5 + 0.45, 0.0, 1.0);
  vec3 displacedPos = position + normal * disp;

  vec3 tangent = normalize(vec3(-normal.z, 0.0, normal.x) + vec3(0.0001, 0.0, 0.0));
  vec3 bitangent = normalize(cross(normal, tangent));
  vec3 bentNormal = normalize(normal - bitangent * (dhdt * 0.95) - tangent * (dhda * 0.28));

  vNormal = normalize(normalMatrix * bentNormal);
  vec4 mvPos = modelViewMatrix * vec4(displacedPos, 1.0);
  vViewPos = -mvPos.xyz;
  gl_Position = projectionMatrix * mvPos;
}
`;

const HOVER_BEAM_FRAG = /* glsl */ `
uniform float uTime;
uniform float uDark;
uniform vec3 uDeepCol;
uniform vec3 uCrestCol;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPos;
varying float vCrest;

void main() {
  float topFade = smoothstep(1.0, 0.90, vUv.y);
  float bottomFade = smoothstep(0.0, 0.56, vUv.y) * pow(clamp(vUv.y, 0.0, 1.0), 0.78);
  float envelope = topFade * bottomFade;

  vec3 N = normalize(vNormal);
  vec3 V = normalize(vViewPos);
  vec3 L = normalize(vec3(0.55, 0.8, 0.55));
  vec3 H = normalize(L + V);

  float diffuse = clamp(dot(N, L) * 0.5 + 0.5, 0.0, 1.0);
  float spec = pow(max(dot(N, H), 0.0), 28.0);
  float ndv = abs(dot(N, V));
  float fresnel = pow(1.0 - ndv, 1.6);

  float angle = vUv.x * 6.2831853;
  float filaments = 0.78 + 0.22 * pow(0.5 + 0.5 * sin(angle * 14.0 - uTime * 0.8 + vCrest * 2.2), 2.0);

  vec3 specCol = mix(uCrestCol + vec3(0.32), vec3(0.84, 0.96, 1.0), uDark);
  vec3 col = mix(uDeepCol, uCrestCol, clamp(vCrest * 0.85 + diffuse * 0.25, 0.0, 1.0));
  col += specCol * spec * mix(0.55, 0.85, uDark);
  col += uCrestCol * fresnel * 0.4;

  float density = (0.14 + pow(vCrest, 1.65) * 0.66 + fresnel * 0.45 + spec * 0.45) * filaments * envelope;
  float alpha = clamp(density * mix(0.88, 0.94, uDark), 0.0, 0.92);

  gl_FragColor = vec4(col, alpha);
}
`;

function drawParticleCanvas(canvas: HTMLCanvasElement, dark: boolean, accent: AccentTheme) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const cx = w / 2;
  const cy = h / 2;
  const r = w / 2;
  ctx.clearRect(0, 0, w, h);

  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  const core = dark ? "#e0f2fe" : accent.cssBright;
  const mid = dark ? accent.cssBright : accent.cssLight;
  g.addColorStop(0.0, core);
  g.addColorStop(0.35, mid);
  g.addColorStop(0.72, `${mid}44`);
  g.addColorStop(1.0, `${mid}00`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

type PillIcon = "claude" | "codex" | "gemini" | "cursor";

// Official 24x24 vector brand paths (Claude, OpenAI/Codex, Google Gemini, Cursor)
const OFFICIAL_AI_PATHS: Record<PillIcon, string> = {
  claude:
    "M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z",
  codex:
    "M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z",
  gemini:
    "M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z",
  cursor:
    "M22.106 5.68L12.5.135a.998.998 0 00-.998 0L1.893 5.68a.84.84 0 00-.419.726v11.186c0 .3.16.577.42.727l9.607 5.547a.999.999 0 00.998 0l9.608-5.547a.84.84 0 00.42-.727V6.407a.84.84 0 00-.42-.726zm-.603 1.176L12.228 22.92c-.063.108-.228.064-.228-.061V12.34a.59.59 0 00-.295-.51l-9.11-5.26c-.107-.062-.063-.228.062-.228h18.55c.264 0 .428.286.296.514z",
};

function drawOfficialAIIcon(canvas: HTMLCanvasElement, icon: PillIcon, dark: boolean) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, w, h);

  const iconSize = Math.min(w, h) * 0.62;
  const scale = iconSize / 24;
  const path = new Path2D(OFFICIAL_AI_PATHS[icon]);

  ctx.save();
  ctx.translate((w - iconSize) / 2, (h - iconSize) / 2);
  ctx.scale(scale, scale);

  if (icon === "claude") {
    ctx.shadowColor = dark ? "rgba(217, 119, 87, 0.55)" : "rgba(217, 119, 87, 0.28)";
    ctx.shadowBlur = dark ? 18 : 10;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "#D97757";
    ctx.fill(path, "nonzero");
  } else if (icon === "codex") {
    ctx.shadowColor = dark ? "rgba(186, 230, 253, 0.38)" : "rgba(15, 23, 42, 0.2)";
    ctx.shadowBlur = dark ? 16 : 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = dark ? "#f8fafc" : "#0f172a";
    ctx.fill(path, "evenodd");
  } else if (icon === "gemini") {
    // Official Google Gemini 4-color gradient star
    ctx.shadowColor = dark ? "rgba(49, 134, 255, 0.5)" : "rgba(49, 134, 255, 0.25)";
    ctx.shadowBlur = dark ? 18 : 10;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "#3186FF";
    ctx.fill(path, "nonzero");

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    const gGreen = ctx.createLinearGradient(7, 15.5, 11, 12);
    gGreen.addColorStop(0, "#08B962");
    gGreen.addColorStop(1, "rgba(8, 185, 98, 0)");
    ctx.fillStyle = gGreen;
    ctx.fill(path, "nonzero");

    const gRed = ctx.createLinearGradient(8, 5.5, 11.5, 11);
    gRed.addColorStop(0, "#F94543");
    gRed.addColorStop(1, "rgba(249, 69, 67, 0)");
    ctx.fillStyle = gRed;
    ctx.fill(path, "nonzero");

    const gYellow = ctx.createLinearGradient(3.5, 13.5, 17.5, 12);
    gYellow.addColorStop(0, "#FABC12");
    gYellow.addColorStop(0.46, "rgba(250, 188, 18, 0)");
    ctx.fillStyle = gYellow;
    ctx.fill(path, "nonzero");
  } else if (icon === "cursor") {
    ctx.shadowColor = dark ? "rgba(186, 230, 253, 0.38)" : "rgba(15, 23, 42, 0.2)";
    ctx.shadowBlur = dark ? 16 : 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = dark ? "#f8fafc" : "#0f172a";
    ctx.fill(path, "evenodd");
  }

  ctx.restore();
}

function drawCodeTileCanvas(canvas: HTMLCanvasElement, _label: string, dark: boolean, aiIcon?: PillIcon) {
  if (aiIcon) {
    drawOfficialAIIcon(canvas, aiIcon, dark);
  }
}

const MONITOR_APP_COUNT = 4; // 0: VS Code IDE, 1: Browser, 2: YouTube, 3: Terminal

interface MonitorVisualState {
  tab: number;
  /** Characters typed on VS Code (tab 0) or Terminal (tab 3) */
  typedChars: number;
  /** Animated time/scroll phase for Browser scroll & YouTube equalizer */
  appProgress: number;
  /** True while the developer is holding Alt+Tab to switch apps */
  altTabActive: boolean;
  /** Highlighted app index inside the Alt+Tab switcher HUD */
  altTabTarget: number;
  caretOn: boolean;
}

/** Build the tokenized lines for the typing apps: VS Code (0) and Terminal (3) */
function getMonitorTabLines(
  tab: number,
  shortName: string,
  role: string,
  accent: AccentTheme,
): { num?: string; segs: [string, string][] }[] {
  const safeRole = role.length > 24 ? `${role.slice(0, 23)}…` : role;
  if (tab === 0) {
    return [
      { num: "1", segs: [["const ", "#c084fc"], ["developer = {", "#e2e8f0"]] },
      { num: "2", segs: [["  name: ", "#7dd3fc"], [`"${shortName}",`, "#6ee7b7"]] },
      { num: "3", segs: [["  role: ", "#7dd3fc"], [`"${safeRole}",`, "#6ee7b7"]] },
      { num: "4", segs: [["  stack: ", "#7dd3fc"], ['["React", "TS", "Laravel"],', "#6ee7b7"]] },
      { num: "5", segs: [["  status: ", "#7dd3fc"], ['"Available",', "#4ade80"]] },
      { num: "6", segs: [["};", "#e2e8f0"]] },
    ];
  }
  return [
    { segs: [["$ ", "#64748b"], ["npm run build && git push", "#e2e8f0"]] },
    { segs: [["  VITE v7.3.1  ", accent.cssBright], ["built in 284 ms", "#e2e8f0"]] },
    { segs: [["  ✓  ", "#4ade80"], ["TypeScript: 0 errors", "#cbd5e1"]] },
    { segs: [["  ✓  ", "#4ade80"], ["Pushed origin/main → deployed", "#cbd5e1"]] },
    { segs: [["  ➜  Local:   ", "#64748b"], ["http://localhost:8080/", "#94a3b8"]] },
    { segs: [["  ●  ", "#fbbf24"], [`Rig theme: ${accent.name} mode`, "#fbbf24"]] },
  ];
}

function countTabChars(lines: { segs: [string, string][] }[]): number {
  let total = 0;
  for (const line of lines) {
    for (const [text] of line.segs) total += text.length;
  }
  return total;
}

/** Draw the 4-app desktop main monitor (VS Code IDE, Browser, YouTube, Terminal) + Alt+Tab OS switcher HUD */
function drawMainMonitorCanvas(
  canvas: HTMLCanvasElement,
  state: MonitorVisualState,
  shortName: string,
  role: string,
  accent: AccentTheme,
) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  if (state.tab === 0) {
    // ── APP 0: VS Code IDE ───────────────────────────────────────────────────
    ctx.fillStyle = "#08101f";
    ctx.fillRect(0, 0, w, h);

    // Window top bar + file tabs
    ctx.fillStyle = "#0f1a30";
    ctx.fillRect(0, 0, w, 56);
    ["#ff5f57", "#febc2e", "#28c840"].forEach((color, idx) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(32 + idx * 28, 28, 8.5, 0, Math.PI * 2);
      ctx.fill();
    });
    // Active tab
    ctx.fillStyle = "#08101f";
    ctx.beginPath();
    ctx.roundRect(124, 10, 232, 46, [10, 10, 0, 0]);
    ctx.fill();
    ctx.fillStyle = accent.cssBright;
    ctx.fillRect(124, 10, 232, 4);
    ctx.font = "600 22px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "#f8fafc";
    ctx.fillText("about-me.tsx", 148, 39);
    ctx.fillStyle = "#64748b";
    ctx.fillText("skills.json", 386, 39);

    // Slim VS Code activity sidebar
    ctx.fillStyle = "#0b1426";
    ctx.fillRect(0, 56, 62, h - 108);
    ctx.fillStyle = accent.cssBright;
    ctx.fillRect(0, 78, 4, 42);
    [94, 162, 230, 298].forEach((iy, idx) => {
      ctx.strokeStyle = idx === 0 ? "#e2e8f0" : "#475569";
      ctx.lineWidth = 3;
      ctx.strokeRect(18, iy, 26, 26);
    });

    const lines = getMonitorTabLines(0, shortName, role, accent);
    ctx.font = "600 26px ui-monospace, SFMono-Regular, Menlo, monospace";

    let remaining = Math.max(0, Math.floor(state.typedChars));
    let caretLine = 0;
    let caretX = 122;
    let probe = remaining;
    for (let i = 0; i < lines.length; i++) {
      const len = lines[i].segs.reduce((a, [s]) => a + s.length, 0);
      caretLine = i;
      if (probe <= len) break;
      probe -= len;
    }

    // Active line band
    ctx.fillStyle = `${accent.cssBright}18`;
    ctx.fillRect(62, 134 + caretLine * 58 - 34, w - 62, 46);

    lines.forEach((line, i) => {
      const y = 134 + i * 58;
      if (line.num) {
        ctx.fillStyle = i === caretLine ? accent.cssBright : "#334155";
        ctx.fillText(line.num, 82, y);
      }
      let cx = 122;
      for (const [text, color] of line.segs) {
        if (remaining <= 0) break;
        const slice = remaining >= text.length ? text : text.slice(0, remaining);
        ctx.fillStyle = color;
        ctx.fillText(slice, cx, y);
        cx += ctx.measureText(slice).width;
        remaining -= slice.length;
      }
      if (i === caretLine) caretX = cx;
    });

    if (state.caretOn) {
      const cy = 134 + caretLine * 58;
      ctx.fillStyle = accent.cssBright;
      ctx.fillRect(caretX + 6, cy - 23, 12, 29);
    }

    // VS Code colored status bar
    ctx.fillStyle = accent.cssLight;
    ctx.fillRect(0, h - 52, w, 52);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(`⎇ main   VS Code · Ln ${caretLine + 1} · TypeScript JSX`, 26, h - 19);
  } else if (state.tab === 1) {
    // ── APP 1: Web Browser (Live Portfolio Preview) ──────────────────────────
    ctx.fillStyle = "#0b1324";
    ctx.fillRect(0, 0, w, h);

    // Chrome-style browser tab strip
    ctx.fillStyle = "#111c33";
    ctx.fillRect(0, 0, w, 54);
    ["#ff5f57", "#febc2e", "#28c840"].forEach((color, idx) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(32 + idx * 28, 27, 8.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = "#1b2945";
    ctx.beginPath();
    ctx.roundRect(122, 10, 290, 44, [10, 10, 0, 0]);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "600 20px system-ui, -apple-system, sans-serif";
    ctx.fillText(`${shortName} — Portfolio`, 144, 37);

    // Address bar
    ctx.fillStyle = "#16233d";
    ctx.fillRect(0, 54, w, 56);
    ctx.fillStyle = "#0a1120";
    ctx.beginPath();
    ctx.roundRect(96, 64, w - 160, 36, 18);
    ctx.fill();
    ctx.fillStyle = "#4ade80";
    ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("🔒", 114, 88);
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "500 19px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("localhost:5173/portfolio", 148, 88);

    // Scrollable web page preview viewport
    const scrollOffset = Math.sin(state.appProgress * 1.1) * 48 + 48;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 110, w, h - 110);
    ctx.clip();

    // Mini navbar inside webpage
    const baseY = 128 - scrollOffset;
    ctx.fillStyle = accent.cssBright;
    ctx.font = "700 24px system-ui, -apple-system, sans-serif";
    ctx.fillText("CJ.", 52, baseY + 26);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 18px system-ui, -apple-system, sans-serif";
    ctx.fillText("Home    About    Projects    Contact", w - 410, baseY + 24);

    // Hero headline + CTA buttons
    ctx.fillStyle = "#f8fafc";
    ctx.font = "700 44px system-ui, -apple-system, sans-serif";
    ctx.fillText(`Hi, I'm ${shortName}`, 52, baseY + 114);
    ctx.fillStyle = accent.cssBright;
    ctx.font = "600 24px system-ui, -apple-system, sans-serif";
    ctx.fillText(role.length > 34 ? `${role.slice(0, 33)}…` : role, 52, baseY + 154);

    ctx.fillStyle = accent.cssBright;
    ctx.beginPath();
    ctx.roundRect(52, baseY + 182, 184, 46, 12);
    ctx.fill();
    ctx.fillStyle = "#06101f";
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    ctx.fillText("View Projects", 78, baseY + 212);

    ctx.strokeStyle = "rgba(148,163,184,0.4)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(252, baseY + 182, 160, 46, 12);
    ctx.stroke();
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText("Contact Me", 278, baseY + 212);

    // Featured projects cards below hero (revealed as developer scrolls!)
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("FEATURED PROJECTS", 52, baseY + 292);
    [0, 1, 2].forEach((i) => {
      const cx = 52 + i * 304;
      const cy = baseY + 314;
      ctx.fillStyle = "#132038";
      ctx.strokeStyle = "rgba(56,189,248,0.28)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx, cy, 282, 176, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = `${accent.cssBright}30`;
      ctx.beginPath();
      ctx.roundRect(cx + 14, cy + 14, 254, 96, 10);
      ctx.fill();
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 19px system-ui, -apple-system, sans-serif";
      ctx.fillText(["Web Platform", "Mobile App", "AI Assistant"][i], cx + 16, cy + 144);
    });

    // Right scrollbar thumb
    ctx.fillStyle = "rgba(148, 163, 184, 0.35)";
    ctx.beginPath();
    ctx.roundRect(w - 18, 124 + scrollOffset * 1.4, 8, 140, 4);
    ctx.fill();
    ctx.restore();
  } else if (state.tab === 2) {
    // ── APP 2: YouTube (Lo-Fi Beats to Code To) ──────────────────────────────
    ctx.fillStyle = "#0f0f12";
    ctx.fillRect(0, 0, w, h);

    // YouTube top bar
    ctx.fillStyle = "#18181c";
    ctx.fillRect(0, 0, w, 66);
    // Red YouTube play badge
    ctx.fillStyle = "#ff0033";
    ctx.beginPath();
    ctx.roundRect(30, 16, 48, 34, 9);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(49, 25);
    ctx.lineTo(63, 33);
    ctx.lineTo(49, 41);
    ctx.closePath();
    ctx.fill();
    ctx.font = "700 24px system-ui, -apple-system, sans-serif";
    ctx.fillText("YouTube", 88, 41);

    // Search bar
    ctx.fillStyle = "#0c0c0f";
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(260, 14, 460, 38, 19);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 18px system-ui, -apple-system, sans-serif";
    ctx.fillText("lofi hip hop radio - beats to code to", 284, 39);

    // Main Video Player (left 66%)
    const px = 28;
    const py = 86;
    const pw = 668;
    const ph = 390;
    const vidGrad = ctx.createLinearGradient(px, py, px + pw, py + ph);
    vidGrad.addColorStop(0, "#1d1438");
    vidGrad.addColorStop(0.55, "#152347");
    vidGrad.addColorStop(1, "#0d1a33");
    ctx.fillStyle = vidGrad;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 16);
    ctx.fill();

    // Cozy window + moon inside video scene
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.arc(px + 130, py + 108, 34, 0, Math.PI * 2);
    ctx.fill();

    // Animated Lo-Fi audio equalizer bars right in the video!
    const barCount = 22;
    for (let i = 0; i < barCount; i++) {
      const amp = 0.25 + 0.75 * Math.abs(Math.sin(state.appProgress * 4.5 + i * 0.55) * Math.cos(state.appProgress * 2.1 - i * 0.3));
      const bh = 28 + amp * 135;
      const bx = px + 68 + i * 24;
      const by = py + ph - 78 - bh;
      ctx.fillStyle = i % 2 === 0 ? accent.cssBright : "#f472b6";
      ctx.beginPath();
      ctx.roundRect(bx, by, 14, bh, 6);
      ctx.fill();
    }

    // LIVE badge + red YouTube playback bar
    ctx.fillStyle = "#ff0033";
    ctx.beginPath();
    ctx.roundRect(px + 20, py + 20, 86, 32, 8);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 18px system-ui, -apple-system, sans-serif";
    ctx.fillText("● LIVE", px + 31, py + 42);

    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillRect(px + 18, py + ph - 36, pw - 36, 7);
    const progW = (pw - 36) * (0.45 + ((state.appProgress * 0.08) % 0.5));
    ctx.fillStyle = "#ff0033";
    ctx.fillRect(px + 18, py + ph - 36, progW, 7);
    ctx.beginPath();
    ctx.arc(px + 18 + progW, py + ph - 32.5, 9, 0, Math.PI * 2);
    ctx.fill();

    // Video title below player
    ctx.fillStyle = "#f8fafc";
    ctx.font = "700 25px system-ui, -apple-system, sans-serif";
    ctx.fillText("lofi hip hop radio 📚 beats to code / build to", 32, 522);
    ctx.fillStyle = "#94a3b8";
    ctx.font = "500 19px system-ui, -apple-system, sans-serif";
    ctx.fillText("Dev Beats Radio · 24.8K watching now", 32, 558);

    // Up Next sidebar thumbnails (right column)
    const upNext = ["TypeScript Tips", "Three.js Shaders", "Clean React UI", "System Design"];
    upNext.forEach((title, idx) => {
      const sy = 86 + idx * 124;
      ctx.fillStyle = "#1f2433";
      ctx.beginPath();
      ctx.roundRect(718, sy, 144, 96, 10);
      ctx.fill();
      ctx.fillStyle = [accent.cssBright, "#a78bfa", "#34d399", "#fbbf24"][idx];
      ctx.fillRect(732, sy + 68, 64, 10);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 17px system-ui, -apple-system, sans-serif";
      ctx.fillText(title, 874, sy + 38);
      ctx.fillStyle = "#64748b";
      ctx.font = "500 15px system-ui, -apple-system, sans-serif";
      ctx.fillText("12:40 · Dev", 874, sy + 66);
    });
  } else {
    // ── APP 3: Terminal (zsh) ────────────────────────────────────────────────
    ctx.fillStyle = "#060c18";
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "#0f1829";
    ctx.fillRect(0, 0, w, 54);
    ["#ff5f57", "#febc2e", "#28c840"].forEach((color, idx) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(32 + idx * 28, 27, 8.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 21px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("zsh — portfolio — 104×32", 340, 35);

    const lines = getMonitorTabLines(3, shortName, role, accent);
    ctx.font = "600 26px ui-monospace, SFMono-Regular, Menlo, monospace";
    let remaining = Math.max(0, Math.floor(state.typedChars));
    let caretLine = 0;
    let caretX = 44;

    lines.forEach((line, i) => {
      const y = 136 + i * 62;
      let cx = 44;
      for (const [text, color] of line.segs) {
        if (remaining <= 0) break;
        const slice = remaining >= text.length ? text : text.slice(0, remaining);
        ctx.fillStyle = color;
        ctx.fillText(slice, cx, y);
        cx += ctx.measureText(slice).width;
        remaining -= slice.length;
        caretLine = i;
        caretX = cx;
      }
    });

    if (state.caretOn) {
      const cy = 136 + caretLine * 62;
      ctx.fillStyle = accent.cssBright;
      ctx.fillRect(caretX + 8, cy - 23, 13, 29);
    }

    ctx.fillStyle = "#0b1322";
    ctx.fillRect(0, h - 52, w, 52);
    ctx.fillStyle = "#4ade80";
    ctx.font = "600 20px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("● zsh   ✓ production build passing · click to switch app", 28, h - 19);
  }

  // ── Authentic 4-App OS ALT+TAB Switcher HUD Overlay ────────────────────────
  if (state.altTabActive) {
    ctx.fillStyle = "rgba(3, 8, 19, 0.58)";
    ctx.fillRect(0, 0, w, h);

    const hudW = 880;
    const hudH = 248;
    const hudX = (w - hudW) / 2;
    const hudY = (h - hudH) / 2;

    ctx.save();
    ctx.fillStyle = "rgba(15, 23, 42, 0.96)";
    ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(hudX, hudY, hudW, hudH, 24);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("ALT + TAB  —  SWITCH APPLICATION", hudX + 30, hudY + 36);

    const cardW = 192;
    const cardH = 152;
    const gap = 18;
    const startCardX = hudX + (hudW - (cardW * 4 + gap * 3)) / 2;
    const cardY = hudY + 62;
    const apps = [
      { label: "VS Code", badge: "</>", color: "#38bdf8" },
      { label: "Browser", badge: "WWW", color: "#60a5fa" },
      { label: "YouTube", badge: "▶", color: "#ff0033" },
      { label: "Terminal", badge: ">_", color: "#4ade80" },
    ];

    apps.forEach((app, idx) => {
      const cx = startCardX + idx * (cardW + gap);
      const selected = idx === state.altTabTarget;

      ctx.fillStyle = selected ? "rgba(15, 36, 68, 0.98)" : "rgba(9, 16, 30, 0.92)";
      ctx.strokeStyle = selected ? accent.cssBright : "rgba(148, 163, 184, 0.22)";
      ctx.lineWidth = selected ? 5 : 2;
      ctx.beginPath();
      ctx.roundRect(cx, cardY, cardW, cardH, 16);
      ctx.fill();
      ctx.stroke();

      // App icon pill
      ctx.fillStyle = idx === 2 ? "#ff0033" : `${app.color}26`;
      ctx.beginPath();
      ctx.roundRect(cx + cardW / 2 - 42, cardY + 26, 84, 58, 14);
      ctx.fill();

      ctx.fillStyle = idx === 2 ? "#ffffff" : app.color;
      ctx.font = `700 ${idx === 1 ? 24 : 32}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = "center";
      ctx.fillText(app.badge, cx + cardW / 2, cardY + 66);

      ctx.fillStyle = selected ? "#f8fafc" : "#94a3b8";
      ctx.font = "600 20px system-ui, -apple-system, sans-serif";
      ctx.fillText(app.label, cx + cardW / 2, cardY + 124);
      ctx.textAlign = "left";
    });

    ctx.restore();
  }
}

/** Interactive 2-mode vertical portrait monitor canvas */
function drawPortraitCanvas(
  canvas: HTMLCanvasElement,
  mode: number,
  shortName: string,
  role: string,
  image: HTMLImageElement | null,
  accent: AccentTheme,
) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#101e36");
  grad.addColorStop(1, "#070e1c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (mode === 1) {
    // Mode 1: Availability & quick status card
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(0, 0, w, 74);
    ctx.fillStyle = "#4ade80";
    ctx.beginPath();
    ctx.arc(46, 37, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "700 26px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("ONLINE · READY", 72, 46);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "700 44px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText(shortName, 36, 168);

    const safeRole = role.length > 22 ? `${role.slice(0, 21)}…` : role;
    ctx.fillStyle = accent.cssBright;
    ctx.font = "600 28px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText(safeRole, 36, 218);

    const cards: [string, string][] = [
      ["FOCUS", "Full Stack Web & Mobile"],
      ["STACK", "React · TS · Laravel · Kotlin"],
      ["RIG MODE", `${accent.name} Edition`],
      ["STATUS", "Open to opportunities"],
    ];
    cards.forEach(([label, val], idx) => {
      const y = 276 + idx * 102;
      ctx.fillStyle = "rgba(255,255,255,0.05)";
      ctx.beginPath();
      ctx.roundRect(34, y, w - 68, 82, 16);
      ctx.fill();
      ctx.fillStyle = "#64748b";
      ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(label, 54, y + 32);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 24px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText(val, 54, y + 64);
    });

    ctx.fillStyle = "#64748b";
    ctx.font = "500 20px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText("Click to view photo", 36, h - 34);
    return;
  }

  // Mode 0: Real profile portrait
  const footerH = Math.round(h * 0.25);
  const photoAreaH = h - footerH;

  if (image && image.naturalWidth > 0 && image.naturalHeight > 0) {
    const imgRatio = image.naturalWidth / image.naturalHeight;
    const boxRatio = w / photoAreaH;
    let sx = 0;
    let sy = 0;
    let sw = image.naturalWidth;
    let sh = image.naturalHeight;
    if (imgRatio > boxRatio) {
      sw = image.naturalHeight * boxRatio;
      sx = (image.naturalWidth - sw) * 0.5;
    } else {
      sh = image.naturalWidth / boxRatio;
      sy = (image.naturalHeight - sh) * 0.14;
    }
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, w, photoAreaH);
  } else {
    ctx.fillStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.arc(w / 2, photoAreaH * 0.42, w * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.arc(w / 2, photoAreaH * 0.96, w * 0.34, Math.PI, 0);
    ctx.fill();
    ctx.strokeStyle = "#f97316";
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(w * 0.37, photoAreaH * 0.69);
    ctx.lineTo(w * 0.5, photoAreaH * 0.84);
    ctx.lineTo(w * 0.63, photoAreaH * 0.69);
    ctx.stroke();
  }

  const fade = ctx.createLinearGradient(0, photoAreaH - 64, 0, photoAreaH);
  fade.addColorStop(0, "rgba(7, 14, 28, 0)");
  fade.addColorStop(1, "rgba(7, 14, 28, 0.96)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, photoAreaH - 64, w, 64);

  ctx.fillStyle = "#070e1c";
  ctx.fillRect(0, photoAreaH, w, footerH);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "700 42px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText(shortName, 36, photoAreaH + 68);

  const safeRole = role.length > 22 ? `${role.slice(0, 21)}…` : role;
  ctx.fillStyle = accent.cssBright;
  ctx.font = "600 28px system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText(safeRole, 36, photoAreaH + 114);
}

// ─── Scene Builder ──────────────────────────────────────────────────────────

type CharState = "typing" | "sipping" | "standing_up" | "walking" | "idle_stand" | "waving" | "returning" | "sitting_down";

const CHAIR_HOME_X = -0.1;
const CHAIR_HOME_Z = 0.44;

/** Keep any walk destination cleanly inside the circular platform and clear of the desk & chair */
function clampWalkTarget(x: number, z: number): THREE.Vector2 {
  const v = new THREE.Vector2(x, z);
  const maxR = 1.46;
  if (v.length() > maxR) v.setLength(maxR);

  // Stay clear of desk + PC tower footprint (back half: z < 0.42, |x| < 1.38)
  if (v.y < 0.42 && Math.abs(v.x) < 1.38) {
    v.y = 0.44;
  }

  // Stay clear of chair footprint centered near (-0.10, 0.46)
  const dx = v.x - CHAIR_HOME_X;
  const dz = v.y - (CHAIR_HOME_Z + 0.04);
  const distChair = Math.hypot(dx, dz);
  const minChairDist = 0.66;
  if (distChair < minChairDist) {
    const angle = distChair > 0.01 ? Math.atan2(dz, dx) : 0.7;
    v.x = CHAIR_HOME_X + Math.cos(angle) * minChairDist;
    v.y = CHAIR_HOME_Z + 0.04 + Math.sin(angle) * minChairDist;
    if (v.y < 0.44) v.y = 0.48;
  }

  if (v.length() > maxR) v.setLength(maxR);
  return v;
}

const AUTONOMOUS_WAYPOINTS: [number, number][] = [
  [0.86, 0.88],
  [-1.02, 0.72],
  [0.14, 1.32],
  [1.18, 0.56],
];

const TWO_PI = Math.PI * 2;

function normalizeAngle(a: number) {
  return (((a + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI - Math.PI;
}

function lerpAngle(current: number, target: number, alpha: number) {
  const diff = normalizeAngle(target - current);
  return normalizeAngle(current + diff * alpha);
}

export function createWorkstationScene(options: WorkstationOptions): WorkstationController {
  const { container } = options;
  let dark = options.dark;
  let animated = options.animated;
  let interactive = options.interactive;
  let active = true;
  let disposed = false;

  let accentIdx = 0;
  let mainMonitorTab = 0;
  let sideMonitorMode = 0;
  let caretOn = true;
  let lastCaretBucket = -1;
  let fanBoost = 0;
  let screenPulse = 0;

  // Live typing & dev Alt+Tab app state synced to the developer's hands
  let typedChars = 32;
  let lastDrawnChars = -1;
  let appProgress = 0;
  let lastAppFrame = -1;
  let tabDonePause = 0;
  let altTabActive = false;
  let altTabTarget = 1;
  let altTabTimer = 0;
  let keystrokeSide: -1 | 1 = 1;
  let keystrokePulse = 0;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  // 1.5× is sharp enough for a 300-480px scene; phones at 3× would otherwise draw 4× the pixels
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // The shadow pass re-draws every caster; the loop refreshes it every few frames instead of every frame
  renderer.shadowMap.autoUpdate = false;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
  camera.position.set(0, BASE_CAM_Y, BASE_CAM_Z);
  camera.lookAt(0, CAM_TARGET_Y, 0);

  // Studio lights
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x334155, dark ? 0.85 : 1.25);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffffff, dark ? 1.3 : 1.6);
  keyLight.position.set(4, 6.5, 4.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0004;
  scene.add(keyLight);

  const screenGlow = new THREE.PointLight(ACCENT_THEMES[0].brightHex, dark ? 2.2 : 1.3, 5);
  screenGlow.position.set(0, 1.55, 0.1);
  scene.add(screenGlow);

  // Resource tracking for clean disposal
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Shared materials
  const matDarkMetal = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.55 }));
  const matDeskTop = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e2636, roughness: 0.45, metalness: 0.2 }));
  const matAccent = trackMat(
    new THREE.MeshStandardMaterial({
      color: ACCENT_THEMES[0].brightHex,
      emissive: ACCENT_THEMES[0].lightModeHex,
      emissiveIntensity: 1.15,
      roughness: 0.25,
    }),
  );
  const matPlatform = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.15 }));
  const matChairBlack = trackMat(new THREE.MeshStandardMaterial({ color: 0x171d29, roughness: 0.55 }));
  const matChairAccent = trackMat(new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.4 }));
  const matHoodie = trackMat(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.65 }));
  const matPants = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 }));
  const matSkin = trackMat(new THREE.MeshStandardMaterial({ color: 0xf1c29b, roughness: 0.55 }));
  const matHair = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 }));
  const matShoe = trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 }));
  const matMonitorShell = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.4 }));
  const matDeskMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 }));
  const matKeyboard = trackMat(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.4 }));
  const matWhiteCeramic = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.38 }));
  const matCoffee = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b1f0e, roughness: 0.25 }));
  const matPot = trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 }));
  const matLeaf = trackMat(new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.6 }));
  const matCase = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.5 }));
  const matSteam = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.38, depthWrite: false }),
  );

  // Dynamic screen canvases
  const shortNameOf = (full: string) => full.trim().split(/\s+/).slice(0, 2).join(" ") || "Cristan Jade";
  let currentName = shortNameOf(options.name);
  let currentRole = options.role;
  let currentPhotoUrl = "";
  let loadedPhoto: HTMLImageElement | null = null;

  const codeCanvas = document.createElement("canvas");
  codeCanvas.width = 1024;
  codeCanvas.height = 640;
  const currentMonitorState = (): MonitorVisualState => ({
    tab: mainMonitorTab,
    typedChars: animated ? typedChars : 9999,
    appProgress,
    altTabActive,
    altTabTarget,
    caretOn,
  });
  drawMainMonitorCanvas(codeCanvas, currentMonitorState(), currentName, currentRole, ACCENT_THEMES[accentIdx]);
  const codeTex = new THREE.CanvasTexture(codeCanvas);
  codeTex.colorSpace = THREE.SRGBColorSpace;
  codeTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  textures.push(codeTex);

  const portraitCanvas = document.createElement("canvas");
  portraitCanvas.width = 512;
  portraitCanvas.height = 768;
  drawPortraitCanvas(portraitCanvas, sideMonitorMode, currentName, currentRole, null, ACCENT_THEMES[accentIdx]);
  const portraitTex = new THREE.CanvasTexture(portraitCanvas);
  portraitTex.colorSpace = THREE.SRGBColorSpace;
  portraitTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  textures.push(portraitTex);

  const matCodeScreen = trackMat(new THREE.MeshBasicMaterial({ map: codeTex }));
  const matPortraitScreen = trackMat(new THREE.MeshBasicMaterial({ map: portraitTex }));

  const redrawMainMonitor = () => {
    drawMainMonitorCanvas(codeCanvas, currentMonitorState(), currentName, currentRole, ACCENT_THEMES[accentIdx]);
    codeTex.needsUpdate = true;
  };

  const redrawMonitors = () => {
    redrawMainMonitor();
    drawPortraitCanvas(portraitCanvas, sideMonitorMode, currentName, currentRole, loadedPhoto, ACCENT_THEMES[accentIdx]);
    portraitTex.needsUpdate = true;
  };

  const loadPhoto = (url: string) => {
    if (!url || url === currentPhotoUrl) return;
    currentPhotoUrl = url;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (disposed || url !== currentPhotoUrl) return;
      loadedPhoto = img;
      drawPortraitCanvas(portraitCanvas, sideMonitorMode, currentName, currentRole, loadedPhoto, ACCENT_THEMES[accentIdx]);
      portraitTex.needsUpdate = true;
      renderOnce();
    };
    img.src = url;
  };
  loadPhoto(options.photoUrl);

  // Root assembly
  const root = new THREE.Group();
  root.rotation.y = BASE_YAW;
  scene.add(root);

  // ─── 1. Circular Studio Platform + Rotating Rings + Sculpted 3D Hover Waves ──
  const baseCanvas = document.createElement("canvas");
  baseCanvas.width = 1024;
  baseCanvas.height = 1024;
  drawPlatformBaseCanvas(baseCanvas);
  const baseTex = new THREE.CanvasTexture(baseCanvas);
  baseTex.colorSpace = THREE.SRGBColorSpace;
  baseTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  textures.push(baseTex);

  const platform = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.86, 1.91, 0.1, 64)), matPlatform);
  platform.position.y = -0.05;
  platform.receiveShadow = true;
  root.add(platform);

  const platformBaseMesh = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(1.855, 64)),
    trackMat(new THREE.MeshStandardMaterial({ map: baseTex, roughness: 0.5, metalness: 0.24 })),
  );
  platformBaseMesh.rotation.x = -Math.PI / 2;
  platformBaseMesh.position.y = 0.0012;
  platformBaseMesh.receiveShadow = true;
  platformBaseMesh.userData.interact = "floor";
  root.add(platformBaseMesh);

  const platformRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.88, 0.018, 14, 72)), matAccent);
  platformRim.rotation.x = Math.PI / 2;
  platformRim.position.y = -0.04;
  root.add(platformRim);

  const makeFloorRing = (size: number, radius: number, y: number, draw: (c: HTMLCanvasElement) => void, opacity: number) => {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    draw(c);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    textures.push(tex);
    const mesh = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(radius, 64)),
      trackMat(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false })),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    root.add(mesh);
    return mesh;
  };

  const outerDialRing = makeFloorRing(1024, 1.84, 0.0028, drawOuterDialRingCanvas, 0.92);
  const midDialRing = makeFloorRing(512, 1.5, 0.0038, drawMidDialRingCanvas, 0.82);
  const innerDialRing = makeFloorRing(512, 1.12, 0.0048, drawInnerDialRingCanvas, 0.76);

  // Subtle floor ripple indicator when clicking a walk destination
  const walkMarkerMat = trackMat(
    new THREE.MeshBasicMaterial({ color: ACCENT_THEMES[0].brightHex, transparent: true, opacity: 0, depthWrite: false }),
  );
  const walkMarker = new THREE.Mesh(trackGeo(new THREE.RingGeometry(0.11, 0.16, 32)), walkMarkerMat);
  walkMarker.rotation.x = -Math.PI / 2;
  walkMarker.position.y = 0.009;
  root.add(walkMarker);

  // Sculpted 3D saucer under-hull with 8 radial metallic fins & glowing thruster vents
  const underHull = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.86, 1.5, 0.14, 64)), matDarkMetal);
  underHull.position.y = -0.17;
  root.add(underHull);

  const coreRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.5, 0.02, 12, 64)), matAccent);
  coreRim.rotation.x = Math.PI / 2;
  coreRim.position.y = -0.24;
  root.add(coreRim);

  const finGeo = trackGeo(new THREE.BoxGeometry(0.065, 0.11, 0.24));
  const thrusterGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.024, 0.045));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const fin = new THREE.Mesh(finGeo, matPlatform);
    fin.position.set(Math.sin(a) * 1.66, -0.175, Math.cos(a) * 1.66);
    fin.rotation.y = a;
    root.add(fin);

    const aMid = a + Math.PI / 8;
    const port = new THREE.Mesh(thrusterGeo, matAccent);
    port.position.set(Math.sin(aMid) * 1.67, -0.185, Math.cos(aMid) * 1.67);
    port.rotation.y = aMid;
    root.add(port);
  }

  // Real 3D vertex-displaced outward-flaring UFO energy wave cone
  const initialAccent = ACCENT_THEMES[0];
  const outerBeamMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: HOVER_BEAM_VERT,
      fragmentShader: HOVER_BEAM_FRAG,
      uniforms: {
        uTime: { value: 0.6 },
        uDark: { value: dark ? 1.0 : 0.0 },
        uDeepCol: { value: new THREE.Vector3(...(dark ? initialAccent.deepRgbDark : initialAccent.deepRgbLight)) },
        uCrestCol: { value: new THREE.Vector3(...(dark ? initialAccent.brightRgbDark : initialAccent.brightRgbLight)) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      blending: dark ? THREE.AdditiveBlending : THREE.NormalBlending,
    }),
  );
  const outerBeam = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.9, 2.24, 0.84, 96, 48, true)), outerBeamMat);
  outerBeam.position.y = -0.52;
  root.add(outerBeam);

  // 48 spiraling 3D anti-gravity energy particles inside the cone volume
  const PARTICLE_COUNT = 48;
  const particleCanvas = document.createElement("canvas");
  particleCanvas.width = 64;
  particleCanvas.height = 64;
  drawParticleCanvas(particleCanvas, dark, initialAccent);
  const particleTex = new THREE.CanvasTexture(particleCanvas);
  particleTex.colorSpace = THREE.SRGBColorSpace;
  textures.push(particleTex);

  const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
  const particleSeeds = Array.from({ length: PARTICLE_COUNT }, (_, i) => ({
    angle: (i / PARTICLE_COUNT) * Math.PI * 2 + (i % 5) * 0.27,
    phase: (i * 0.37) % 1,
    radialJitter: ((i * 7) % 11) / 11 - 0.5,
    speed: 0.34 + ((i * 13) % 7) * 0.03,
  }));

  const particleGeo = trackGeo(new THREE.BufferGeometry());
  particleGeo.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
  const particleMat = trackMat(
    new THREE.PointsMaterial({
      map: particleTex,
      size: 0.095,
      sizeAttenuation: true,
      transparent: true,
      opacity: dark ? 0.92 : 0.85,
      depthWrite: false,
      blending: dark ? THREE.AdditiveBlending : THREE.NormalBlending,
    }),
  );
  root.add(new THREE.Points(particleGeo, particleMat));

  const applyWaves = (t: number) => {
    outerBeamMat.uniforms.uTime.value = t;
    const posAttr = particleGeo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const s = particleSeeds[i];
      const p = (t * s.speed + s.phase) % 1;
      const y = -0.14 - p * 0.76;
      const r = 1.86 + p * 0.36 + s.radialJitter * 0.24;
      const a = s.angle + t * 0.35;
      posAttr.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
    }
    posAttr.needsUpdate = true;
  };
  applyWaves(0.6);

  // ─── 2. Studio Desk ────────────────────────────────────────────────────────
  const desk = new THREE.Group();
  desk.position.set(0, 0, -0.32);

  const deskW = 2.55;
  const deskD = 1.1;
  const deskTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(deskW, 0.08, deskD)), matDeskTop);
  deskTop.position.y = 0.92;
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  desk.add(deskTop);

  const deskLed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(deskW - 0.14, 0.025, 0.025)), matAccent);
  deskLed.position.set(0, 0.9, -deskD / 2 + 0.01);
  desk.add(deskLed);

  const legGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.9, 0.07));
  const barGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.05, deskD - 0.2));
  [-deskW / 2 + 0.12, deskW / 2 - 0.12].forEach((x) => {
    const l1 = new THREE.Mesh(legGeo, matDarkMetal);
    l1.position.set(x, 0.45, -deskD / 2 + 0.12);
    desk.add(l1);
    const l2 = new THREE.Mesh(legGeo, matDarkMetal);
    l2.position.set(x, 0.45, deskD / 2 - 0.12);
    desk.add(l2);
    const bar = new THREE.Mesh(barGeo, matDarkMetal);
    bar.position.set(x, 0.1, 0);
    desk.add(bar);
  });

  const deskMat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 0.012, 0.44)), matDeskMat);
  deskMat.position.set(-0.06, 0.966, 0.26);
  desk.add(deskMat);

  const kb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.028, 0.22)), matKeyboard);
  kb.position.set(-0.12, 0.985, 0.26);
  kb.castShadow = true;
  desk.add(kb);
  const kbUnder = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.635, 0.008, 0.235)), matAccent);
  kbUnder.position.set(-0.12, 0.974, 0.26);
  desk.add(kbUnder);
  const keyRowGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.012, 0.032));
  [-0.068, -0.022, 0.024, 0.07].forEach((kz) => {
    const row = new THREE.Mesh(keyRowGeo, matDarkMetal);
    row.position.set(-0.12, 1.003, 0.26 + kz);
    desk.add(row);
  });

  const mouse = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.036, 0.045, 6, 10)), matDarkMetal);
  mouse.rotation.x = Math.PI / 2;
  mouse.position.set(0.32, 0.985, 0.26);
  desk.add(mouse);
  root.add(desk);

  // ─── 3. Interactive Dual Monitors ──────────────────────────────────────────
  const tagInteractive = (obj: THREE.Object3D, tag: string) => {
    obj.traverse((child) => {
      child.userData.interact = tag;
    });
  };

  const makeMonitor = (w: number, h: number, screenMat: THREE.Material, tag: string) => {
    const m = new THREE.Group();
    const shell = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, 0.055)), matMonitorShell);
    shell.castShadow = true;
    m.add(shell);
    const screen = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w - 0.06, h - 0.06)), screenMat);
    screen.position.z = 0.03;
    m.add(screen);
    tagInteractive(m, tag);
    return m;
  };

  const mainMonitor = makeMonitor(1.22, 0.72, matCodeScreen, "main_monitor");
  mainMonitor.position.set(-0.22, 1.48, -0.62);
  root.add(mainMonitor);
  const stand1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.035, 0.04, 0.42, 12)), matDarkMetal);
  stand1.position.set(-0.22, 1.14, -0.68);
  root.add(stand1);

  const sideMonitor = makeMonitor(0.46, 0.72, matPortraitScreen, "side_monitor");
  sideMonitor.position.set(0.68, 1.48, -0.52);
  sideMonitor.rotation.y = -0.32;
  root.add(sideMonitor);
  const stand2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.03, 0.035, 0.42, 12)), matDarkMetal);
  stand2.position.set(0.68, 1.14, -0.58);
  root.add(stand2);

  // ─── 4. Interactive Desktop PC Showcase (Formally Mounted on Right Desk) ───
  const pc = new THREE.Group();
  const caseW = 0.24;
  const caseH = 0.48;
  const caseD = 0.44;

  // Matte dark aluminum chassis
  const caseBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(caseW, caseH, caseD)), matCase);
  caseBody.castShadow = true;
  caseBody.receiveShadow = true;
  pc.add(caseBody);

  // Subtle top bevel & minimalist front-top power LED
  const topTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(caseW + 0.006, 0.014, caseD + 0.006)), matDarkMetal);
  topTrim.position.y = caseH / 2 + 0.003;
  pc.add(topTrim);
  const powerLed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.006, 0.01)), matAccent);
  powerLed.position.set(0.045, caseH / 2 + 0.012, caseD / 2 - 0.04);
  pc.add(powerLed);

  // Four low-profile studio rubber feet resting flush on the desk surface
  const footGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.02, 0.02, 10));
  [
    [-caseW / 2 + 0.035, -caseD / 2 + 0.045],
    [caseW / 2 - 0.035, -caseD / 2 + 0.045],
    [-caseW / 2 + 0.035, caseD / 2 - 0.045],
    [caseW / 2 - 0.035, caseD / 2 - 0.045],
  ].forEach(([fx, fz]) => {
    const foot = new THREE.Mesh(footGeo, matDarkMetal);
    foot.position.set(fx, -caseH / 2 - 0.01, fz);
    pc.add(foot);
  });

  // Recessed front airflow frame + 3 spinning illuminated intake fans
  const frontBezel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(caseW - 0.028, caseH - 0.045, 0.012)), matDeskMat);
  frontBezel.position.set(0, 0, caseD / 2 + 0.002);
  pc.add(frontBezel);

  const fanGeo = trackGeo(new THREE.TorusGeometry(0.048, 0.0095, 8, 20));
  const bladeGeo = trackGeo(new THREE.BoxGeometry(0.078, 0.011, 0.006));
  const fanRotors: THREE.Group[] = [];
  [0.125, 0, -0.125].forEach((y) => {
    const ring = new THREE.Mesh(fanGeo, matAccent);
    ring.position.set(0, y, caseD / 2 + 0.011);
    pc.add(ring);

    const rotor = new THREE.Group();
    rotor.position.set(0, y, caseD / 2 + 0.009);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(bladeGeo, matDarkMetal);
      blade.rotation.z = (b * Math.PI) / 3;
      rotor.add(blade);
    }
    pc.add(rotor);
    fanRotors.push(rotor);
  });

  // Sleek tempered-glass side showcase window (facing inward toward the developer & camera)
  const glassRecess = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, caseH - 0.07, caseD - 0.075)), matDeskMat);
  glassRecess.position.set(-caseW / 2 - 0.001, 0.005, -0.005);
  pc.add(glassRecess);

  // Subtle internal AIO CPU cooler ring & horizontal GPU accent bar visible through the side glass
  const aioRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.032, 0.0055, 8, 18)), matAccent);
  aioRing.rotation.y = Math.PI / 2;
  aioRing.position.set(-caseW / 2 - 0.006, 0.075, -0.04);
  pc.add(aioRing);

  const gpuBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.007, 0.014, 0.21)), matAccent);
  gpuBar.position.set(-caseW / 2 - 0.006, -0.045, -0.01);
  pc.add(gpuBar);

  const glassPane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(caseD - 0.068, caseH - 0.064)),
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0f172a,
        roughness: 0.1,
        metalness: 0.2,
        transparent: true,
        opacity: 0.34,
      }),
    ),
  );
  glassPane.rotation.y = -Math.PI / 2;
  glassPane.position.set(-caseW / 2 - 0.01, 0.005, -0.005);
  pc.add(glassPane);

  // Placed formally on the right side of the studio desk (desk top surface = y 0.96, feet = 0.02)
  pc.position.set(1.09, 0.96 + 0.02 + caseH / 2, -0.34);
  pc.rotation.y = -0.14;
  tagInteractive(pc, "pc_tower");
  root.add(pc);

  // ─── 5. Potted Plant + Interactive Steaming Coffee Mug ─────────────────────
  const plant = new THREE.Group();
  const pot = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.09, 0.065, 0.14, 14)), matPot);
  pot.position.y = 0.07;
  plant.add(pot);
  const leafGeo = trackGeo(new THREE.ConeGeometry(0.045, 0.16, 8));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const leaf = new THREE.Mesh(leafGeo, matLeaf);
    leaf.position.set(Math.cos(a) * 0.04, 0.18, Math.sin(a) * 0.04);
    leaf.rotation.z = Math.cos(a) * -0.35;
    leaf.rotation.x = Math.sin(a) * 0.35;
    plant.add(leaf);
  }
  plant.position.set(-1.05, 0.96, -0.45);
  root.add(plant);

  const buildMugMesh = () => {
    const g = new THREE.Group();
    const cup = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.055, 0.048, 0.11, 16)), matWhiteCeramic);
    cup.castShadow = true;
    g.add(cup);
    const liquid = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.047, 14)), matCoffee);
    liquid.rotation.x = -Math.PI / 2;
    liquid.position.y = 0.052;
    g.add(liquid);
    const handle = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.028, 0.008, 8, 14, Math.PI)), matWhiteCeramic);
    handle.position.set(0.052, 0, 0);
    handle.rotation.z = -Math.PI / 2;
    g.add(handle);
    return g;
  };

  const deskMug = buildMugMesh();
  const MUG_HOME_X = 0.44;
  const MUG_HOME_Y = 1.015;
  const MUG_HOME_Z = 0.02;
  deskMug.position.set(MUG_HOME_X, MUG_HOME_Y, MUG_HOME_Z);
  // Invisible slightly wider hit volume so clicking the small mug feels effortless
  const mugHitbox = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.18, 12)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false })),
  );
  deskMug.add(mugHitbox);
  tagInteractive(deskMug, "mug");
  root.add(deskMug);

  // Rising warm coffee steam wisps above the desk mug
  const steamGeo = trackGeo(new THREE.SphereGeometry(0.02, 8, 8));
  const steamWisps = Array.from({ length: 3 }, (_, i) => {
    const wisp = new THREE.Mesh(steamGeo, matSteam);
    wisp.position.set(MUG_HOME_X, MUG_HOME_Y + 0.08, MUG_HOME_Z);
    root.add(wisp);
    return { mesh: wisp, offset: i / 3 };
  });

  // ─── 6. Swiveling Gaming Chair + Realistic Articulated 3D Developer ────────
  const chairGroup = new THREE.Group();
  chairGroup.position.set(CHAIR_HOME_X, 0, CHAIR_HOME_Z);

  const stem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 0.46, 14)), matDarkMetal);
  stem.position.y = 0.25;
  chairGroup.add(stem);

  const baseLegGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.048, 0.065));
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.04, 12));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const leg = new THREE.Mesh(baseLegGeo, matDarkMetal);
    leg.position.set(Math.cos(a) * 0.2, 0.078, Math.sin(a) * 0.2);
    leg.rotation.y = -a;
    chairGroup.add(leg);
    const wheel = new THREE.Mesh(wheelGeo, matChairBlack);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(Math.cos(a) * 0.38, 0.044, Math.sin(a) * 0.38);
    chairGroup.add(wheel);
  }

  // Swiveling upper chair shell (swivels & rolls smoothly WITH the seated developer before stand-up!)
  const chairSwivel = new THREE.Group();
  const seat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.74, 0.095, 0.64)), matChairBlack);
  seat.position.set(0, 0.52, 0.04);
  seat.castShadow = true;
  chairSwivel.add(seat);

  const bolsterGeo = trackGeo(new THREE.BoxGeometry(0.075, 0.12, 0.6));
  const postGeo = trackGeo(new THREE.BoxGeometry(0.046, 0.22, 0.055));
  const padGeo = trackGeo(new THREE.BoxGeometry(0.085, 0.042, 0.32));
  [-0.35, 0.35].forEach((x) => {
    const bolster = new THREE.Mesh(bolsterGeo, matChairAccent);
    bolster.position.set(x, 0.55, 0.04);
    chairSwivel.add(bolster);
    const post = new THREE.Mesh(postGeo, matDarkMetal);
    post.position.set(x * 1.05, 0.66, 0.06);
    chairSwivel.add(post);
    const pad = new THREE.Mesh(padGeo, matChairBlack);
    pad.position.set(x * 1.05, 0.78, 0.02);
    chairSwivel.add(pad);
  });

  const back = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.66, 1.0, 0.11)), matChairBlack);
  back.position.set(0, 1.04, 0.32);
  back.rotation.x = 0.08;
  back.castShadow = true;
  chairSwivel.add(back);

  const trimGeo = trackGeo(new THREE.BoxGeometry(0.068, 0.92, 0.13));
  [-0.33, 0.33].forEach((x) => {
    const trim = new THREE.Mesh(trimGeo, matChairAccent);
    trim.position.set(x, 1.04, 0.3);
    trim.rotation.x = 0.08;
    chairSwivel.add(trim);
  });

  const pillow = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.065, 0.21, 6, 12)), matChairAccent);
  pillow.rotation.z = Math.PI / 2;
  pillow.position.set(0, 1.4, 0.26);
  chairSwivel.add(pillow);
  chairGroup.add(chairSwivel);
  root.add(chairGroup);

  // Additional realistic character materials
  const matHoodieShade = trackMat(new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.72 }));
  const matEyeWhite = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  const matEyeDark = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2 }));
  const matSmile = trackMat(new THREE.MeshStandardMaterial({ color: 0xb46953, roughness: 0.6 }));
  const matSneakerUpper = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55 }));

  // Articulated Sculpted Human Developer Rig
  const devGroup = new THREE.Group();
  devGroup.position.set(CHAIR_HOME_X, 0, CHAIR_HOME_Z);

  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.y = 0.63; // Seated = 0.63, Standing = 0.89
  devGroup.add(pelvisGroup);

  // Sculpted hips/waist base connecting legs to torso cleanly
  const hipsMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.155, 0.165, 0.13, 18)), matPants);
  hipsMesh.scale.set(1.12, 1, 0.82);
  hipsMesh.position.y = 0.02;
  hipsMesh.castShadow = true;
  pelvisGroup.add(hipsMesh);

  // Torso (anatomically tapered chest + broad shoulders + hoodie pocket/hood fold + neck)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 0.06;
  torsoGroup.rotation.x = -0.14;
  pelvisGroup.add(torsoGroup);

  // Tapered hoodie torso (wider chest tapering smoothly to waist)
  const chestMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.195, 0.158, 0.44, 20)), matHoodie);
  chestMesh.scale.set(1.16, 1, 0.74);
  chestMesh.position.y = 0.25;
  chestMesh.castShadow = true;
  torsoGroup.add(chestMesh);

  // Rounded shoulder yoke for natural human shoulder slope
  const shoulderYoke = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.105, 0.27, 8, 16)), matHoodie);
  shoulderYoke.rotation.z = Math.PI / 2;
  shoulderYoke.scale.set(1, 1, 0.88);
  shoulderYoke.position.set(0, 0.44, 0);
  shoulderYoke.castShadow = true;
  torsoGroup.add(shoulderYoke);

  // Subtle hoodie hem + kangaroo pocket + folded hood behind collar
  const hemMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.156, 0.055, 18)), matHoodieShade);
  hemMesh.scale.set(1.15, 1, 0.76);
  hemMesh.position.y = 0.04;
  torsoGroup.add(hemMesh);

  const pocketMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.11, 0.04)), matHoodieShade);
  pocketMesh.position.set(0, 0.14, -0.135);
  torsoGroup.add(pocketMesh);

  const hoodFold = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.115, 0.045, 10, 20)), matHoodieShade);
  hoodFold.rotation.x = Math.PI / 2 + 0.18;
  hoodFold.position.set(0, 0.5, 0.02);
  torsoGroup.add(hoodFold);

  // Cylindrical anatomical neck
  const neckMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.056, 0.064, 0.11, 14)), matSkin);
  neckMesh.position.set(0, 0.55, 0);
  neckMesh.castShadow = true;
  torsoGroup.add(neckMesh);

  // Sculpted expressive head (oval human proportion, eyes, brows, nose, subtle smile, ears, layered hair & headphones)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.72, -0.01);

  const cranium = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.165, 24, 20)), matSkin);
  cranium.scale.set(0.92, 1.07, 0.96);
  cranium.castShadow = true;
  headGroup.add(cranium);

  // Ears
  const earGeo = trackGeo(new THREE.SphereGeometry(0.032, 10, 10));
  [-0.148, 0.148].forEach((ex) => {
    const ear = new THREE.Mesh(earGeo, matSkin);
    ear.scale.set(0.55, 1.05, 0.8);
    ear.position.set(ex, -0.01, 0.0);
    headGroup.add(ear);
  });

  // Clean expressive face (on -Z front of head)
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.021, 12, 10));
  const glintGeo = trackGeo(new THREE.SphereGeometry(0.007, 8, 8));
  const browGeo = trackGeo(new THREE.BoxGeometry(0.046, 0.01, 0.01));
  [-0.052, 0.052].forEach((ex) => {
    const eye = new THREE.Mesh(eyeGeo, matEyeDark);
    eye.position.set(ex, 0.015, -0.148);
    headGroup.add(eye);
    const glint = new THREE.Mesh(glintGeo, matEyeWhite);
    glint.position.set(ex - 0.006, 0.022, -0.166);
    headGroup.add(glint);
    const brow = new THREE.Mesh(browGeo, matHair);
    brow.position.set(ex, 0.052, -0.15);
    brow.rotation.z = ex < 0 ? 0.08 : -0.08;
    headGroup.add(brow);
  });

  // Subtle sculpted nose & warm smile
  const nose = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.018, 0.042, 8)), matSkin);
  nose.rotation.x = -Math.PI / 2.2;
  nose.position.set(0, -0.012, -0.162);
  headGroup.add(nose);

  const smile = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.032, 0.0065, 8, 16, Math.PI * 0.72)), matSmile);
  smile.position.set(0, -0.048, -0.145);
  smile.rotation.z = Math.PI * 1.14;
  headGroup.add(smile);

  // Layered sculpted hair cap + forehead bangs
  const hairCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.174, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.57)),
    matHair,
  );
  hairCap.scale.set(0.94, 1.06, 0.99);
  hairCap.position.set(0, 0.018, 0.015);
  hairCap.rotation.x = 0.22;
  headGroup.add(hairCap);

  const bangs = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.038, 0.14, 6, 12)), matHair);
  bangs.rotation.z = Math.PI / 2 + 0.12;
  bangs.scale.set(1, 1, 0.65);
  bangs.position.set(-0.01, 0.115, -0.115);
  headGroup.add(bangs);

  // Over-ear studio headphones
  const band = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.184, 0.019, 10, 24, Math.PI)), matDarkMetal);
  band.position.y = 0.028;
  headGroup.add(band);
  const cupGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.04, 16));
  const cupRingGeo = trackGeo(new THREE.TorusGeometry(0.038, 0.008, 8, 16));
  [-0.175, 0.175].forEach((x) => {
    const cup = new THREE.Mesh(cupGeo, matDarkMetal);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(x, -0.005, 0);
    headGroup.add(cup);
    const ring = new THREE.Mesh(cupRingGeo, matAccent);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(x + (x > 0 ? 0.022 : -0.022), -0.005, 0);
    headGroup.add(ring);
  });
  torsoGroup.add(headGroup);

  // Two-Bone IK Driven Arms (Shoulder -> Upper Arm -> Elbow -> Forearm -> Cuff -> Hand with Thumb)
  const UPPER_ARM_LEN = 0.27;
  const FOREARM_LEN = 0.28;
  const upperArmGeo = trackGeo(new THREE.CapsuleGeometry(0.05, UPPER_ARM_LEN - 0.08, 8, 14));
  const forearmGeo = trackGeo(new THREE.CapsuleGeometry(0.042, FOREARM_LEN - 0.07, 8, 14));
  const cuffGeo = trackGeo(new THREE.CylinderGeometry(0.044, 0.042, 0.038, 14));
  const palmGeo = trackGeo(new THREE.SphereGeometry(0.04, 12, 10));
  const thumbGeo = trackGeo(new THREE.CapsuleGeometry(0.012, 0.026, 4, 8));

  const buildIKArm = (side: -1 | 1) => {
    const shoulderPos = new THREE.Vector3(side * 0.225, 0.43, 0.0);

    const upperPivot = new THREE.Group();
    upperPivot.position.copy(shoulderPos);
    const upperMesh = new THREE.Mesh(upperArmGeo, matHoodie);
    upperMesh.position.y = -UPPER_ARM_LEN / 2;
    upperMesh.castShadow = true;
    upperPivot.add(upperMesh);
    torsoGroup.add(upperPivot);

    const forePivot = new THREE.Group();
    const foreMesh = new THREE.Mesh(forearmGeo, matHoodie);
    foreMesh.position.y = -FOREARM_LEN / 2;
    foreMesh.castShadow = true;
    forePivot.add(foreMesh);

    const cuff = new THREE.Mesh(cuffGeo, matHoodieShade);
    cuff.position.y = -FOREARM_LEN + 0.035;
    forePivot.add(cuff);

    const handGroup = new THREE.Group();
    handGroup.position.y = -FOREARM_LEN - 0.01;
    const palm = new THREE.Mesh(palmGeo, matSkin);
    palm.scale.set(0.85, 1.15, 0.65);
    palm.castShadow = true;
    handGroup.add(palm);

    const thumb = new THREE.Mesh(thumbGeo, matSkin);
    thumb.position.set(-side * 0.028, 0.005, -0.015);
    thumb.rotation.z = side * 0.5;
    handGroup.add(thumb);

    forePivot.add(handGroup);
    torsoGroup.add(forePivot);

    return { shoulderPos, upperPivot, forePivot, handGroup };
  };

  const leftIKArm = buildIKArm(-1);
  const rightIKArm = buildIKArm(1);

  // Analytical 2-bone IK solver: places hand at exact `targetLocal` in torsoGroup space with natural elbow bend
  const downAxis = new THREE.Vector3(0, -1, 0);
  const tmpDir = new THREE.Vector3();
  const tmpBend = new THREE.Vector3();
  const tmpElbow = new THREE.Vector3();
  const tmpHandPos = new THREE.Vector3();
  const tmpSegDir = new THREE.Vector3();

  const solveArmIK = (
    arm: ReturnType<typeof buildIKArm>,
    targetLocal: THREE.Vector3,
    poleDir: THREE.Vector3,
    outHandLocal?: THREE.Vector3,
  ) => {
    tmpDir.subVectors(targetLocal, arm.shoulderPos);
    const rawDist = tmpDir.length();
    const minD = Math.abs(UPPER_ARM_LEN - FOREARM_LEN) + 0.02;
    const maxD = UPPER_ARM_LEN + FOREARM_LEN - 0.004;
    const d = Math.max(minD, Math.min(maxD, rawDist));
    if (rawDist < 1e-5) {
      tmpDir.set(0, -1, 0);
    } else {
      tmpDir.divideScalar(rawDist);
    }

    const cosA = Math.max(
      -1,
      Math.min(1, (UPPER_ARM_LEN * UPPER_ARM_LEN + d * d - FOREARM_LEN * FOREARM_LEN) / (2 * UPPER_ARM_LEN * d)),
    );
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

    // Project pole hint orthogonal to shoulder->target direction
    tmpBend.copy(poleDir).addScaledVector(tmpDir, -poleDir.dot(tmpDir));
    if (tmpBend.lengthSq() < 1e-5) tmpBend.set(0, -1, 0.5);
    tmpBend.normalize();

    tmpElbow
      .copy(arm.shoulderPos)
      .addScaledVector(tmpDir, UPPER_ARM_LEN * cosA)
      .addScaledVector(tmpBend, UPPER_ARM_LEN * sinA);
    tmpHandPos.copy(arm.shoulderPos).addScaledVector(tmpDir, d);

    tmpSegDir.subVectors(tmpElbow, arm.shoulderPos).normalize();
    arm.upperPivot.quaternion.setFromUnitVectors(downAxis, tmpSegDir);

    arm.forePivot.position.copy(tmpElbow);
    tmpSegDir.subVectors(tmpHandPos, tmpElbow).normalize();
    arm.forePivot.quaternion.setFromUnitVectors(downAxis, tmpSegDir);

    if (outHandLocal) outHandLocal.copy(tmpHandPos);
  };

  // Articulated Sculpted Legs (Hip -> Thigh -> Knee -> Calf -> Tailored Sneaker with Sole)
  const THIGH_LEN = 0.31;
  const CALF_LEN = 0.5;
  const thighGeo = trackGeo(new THREE.CapsuleGeometry(0.072, THIGH_LEN - 0.1, 8, 14));
  const calfGeo = trackGeo(new THREE.CapsuleGeometry(0.056, CALF_LEN - 0.1, 8, 14));
  const sneakerSoleGeo = trackGeo(new THREE.BoxGeometry(0.115, 0.032, 0.23));
  const sneakerUpperGeo = trackGeo(new THREE.CapsuleGeometry(0.05, 0.11, 6, 12));

  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.125, 0.0, 0.01);
    const thigh = new THREE.Mesh(thighGeo, matPants);
    thigh.position.y = -THIGH_LEN / 2;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -THIGH_LEN;
    const calf = new THREE.Mesh(calfGeo, matPants);
    calf.position.y = -CALF_LEN / 2;
    calf.castShadow = true;
    knee.add(calf);

    // Sculpted sneaker (white sole + rounded dark upper)
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -CALF_LEN - 0.052, -0.045);
    const sole = new THREE.Mesh(sneakerSoleGeo, matShoe);
    sole.position.y = -0.012;
    sole.castShadow = true;
    shoeGroup.add(sole);
    const upper = new THREE.Mesh(sneakerUpperGeo, matSneakerUpper);
    upper.rotation.x = Math.PI / 2;
    upper.scale.set(1.05, 1.0, 0.82);
    upper.position.set(0, 0.022, 0.005);
    upper.castShadow = true;
    shoeGroup.add(upper);

    knee.add(shoeGroup);
    hip.add(knee);
    pelvisGroup.add(hip);
    return { hip, knee };
  };

  const leftLegRig = buildLeg(-1);
  const rightLegRig = buildLeg(1);

  tagInteractive(devGroup, "developer");
  root.add(devGroup);

  // ─── 7. Floating 3D Cloud Pills & Geometric Accents ────────────────────────
  const matGlassAccent = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: ACCENT_THEMES[0].brightHex,
      emissive: ACCENT_THEMES[0].lightModeHex,
      emissiveIntensity: dark ? 0.45 : 0.22,
      roughness: 0.16,
      metalness: 0.1,
      transparent: true,
      opacity: dark ? 0.48 : 0.42,
    }),
  );
  const matWireCyan = trackMat(
    new THREE.LineBasicMaterial({
      color: dark ? 0x7dd3fc : 0x0284c7,
      transparent: true,
      opacity: dark ? 0.85 : 0.72,
    }),
  );

  interface FloatItem {
    obj: THREE.Object3D;
    mat?: THREE.MeshBasicMaterial;
    baseY: number;
    amp: number;
    speed: number;
    phase: number;
    spinX: number;
    spinY: number;
    wobbleZ: number;
    /** 360° orbital motion around the 3D workstation */
    orbitRadius: number;
    orbitAngle: number;
    orbitDir: 1 | -1;
    orbitSpeedMul: number;
    tiltAmp: number;
    tiltPhase: number;
    billboard: boolean;
    /** Interactive hover/click spring state */
    scaleCur: number;
    popImpulse: number;
    spinImpulse: number;
  }
  const floaters: FloatItem[] = [];
  const orbitPillObjects: THREE.Object3D[] = [];
  const orbitPillById = new Map<number, FloatItem>();
  const tileEntries: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; label: string; aiIcon?: PillIcon }[] = [];

  const addOrbitPill = (
    label: string,
    w: number,
    h: number,
    orbitAngle: number,
    orbitRadius: number,
    baseY: number,
    tiltAmp: number,
    tiltPhase: number,
    phase: number,
    aiIcon?: PillIcon,
  ) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * 640);
    canvas.height = Math.round(h * 640);
    drawCodeTileCanvas(canvas, label, dark, aiIcon);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    textures.push(tex);
    tileEntries.push({ canvas, tex, label, aiIcon });

    const faceMat = trackMat(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    const group = new THREE.Group();
    const initX = Math.cos(orbitAngle) * orbitRadius;
    const initZ = Math.sin(orbitAngle) * orbitRadius;
    const initY = baseY + Math.sin(orbitAngle + tiltPhase) * tiltAmp;
    group.position.set(initX, initY, initZ);

    const planeGeo = trackGeo(new THREE.PlaneGeometry(w, h));
    const front = new THREE.Mesh(planeGeo, faceMat);
    front.position.z = 0.004;
    group.add(front);
    const back = new THREE.Mesh(planeGeo, faceMat);
    back.position.z = -0.004;
    back.rotation.y = Math.PI;
    group.add(back);

    const pillId = floaters.length;
    group.traverse((child) => {
      child.userData.interact = "orbit_icon";
      child.userData.orbitPillId = pillId;
    });

    root.add(group);
    orbitPillObjects.push(group);
    const item: FloatItem = {
      obj: group,
      mat: faceMat,
      baseY,
      amp: 0.055,
      speed: 1.35,
      phase,
      spinX: 0,
      spinY: 0,
      wobbleZ: 0.04,
      orbitRadius,
      orbitAngle,
      orbitDir: 1,
      orbitSpeedMul: 1,
      tiltAmp,
      tiltPhase,
      billboard: true,
      scaleCur: 1,
      popImpulse: 0,
      spinImpulse: 0,
    };
    floaters.push(item);
    orbitPillById.set(pillId, item);
  };

  // Evenly distributed 360° 3D orbital halo of pure floating AI icons (every 90°)
  const STEP_90 = Math.PI / 2;
  addOrbitPill("", 0.4, 0.4, STEP_90 * 0 + 0.45, 1.82, 1.88, 0.28, 0.8, 0.6, "claude");
  addOrbitPill("", 0.4, 0.4, STEP_90 * 1 + 0.45, 1.84, 1.94, 0.26, 2.3, 1.9, "codex");
  addOrbitPill("", 0.4, 0.4, STEP_90 * 2 + 0.45, 1.82, 1.78, 0.28, 3.9, 2.9, "gemini");
  addOrbitPill("", 0.4, 0.4, STEP_90 * 3 + 0.45, 1.84, 1.84, 0.26, 5.4, 4.3, "cursor");

  // Counter-orbiting 3D geometric accents on a gentle outer halo
  const floatCube = new THREE.Group();
  const cubeGeo = trackGeo(new THREE.BoxGeometry(0.15, 0.15, 0.15));
  floatCube.add(new THREE.Mesh(cubeGeo, matGlassAccent));
  floatCube.add(new THREE.LineSegments(trackGeo(new THREE.EdgesGeometry(cubeGeo)), matWireCyan));
  floatCube.position.set(Math.cos(0.7) * 1.98, 2.24, Math.sin(0.7) * 1.98);
  root.add(floatCube);
  floaters.push({
    obj: floatCube,
    baseY: 2.24,
    amp: 0.065,
    speed: 1.2,
    phase: 0.9,
    spinX: 0.55,
    spinY: 0.75,
    wobbleZ: 0,
    orbitRadius: 1.98,
    orbitAngle: 0.7,
    orbitDir: -1,
    orbitSpeedMul: 0.52,
    tiltAmp: 0.2,
    tiltPhase: 0.4,
    billboard: false,
    scaleCur: 1,
    popImpulse: 0,
    spinImpulse: 0,
  });

  const floatCrystal = new THREE.Group();
  const octGeo = trackGeo(new THREE.OctahedronGeometry(0.125));
  floatCrystal.add(new THREE.Mesh(octGeo, matGlassAccent));
  floatCrystal.add(new THREE.LineSegments(trackGeo(new THREE.EdgesGeometry(octGeo)), matWireCyan));
  floatCrystal.position.set(Math.cos(2.8) * 1.94, 2.18, Math.sin(2.8) * 1.94);
  root.add(floatCrystal);
  floaters.push({
    obj: floatCrystal,
    baseY: 2.18,
    amp: 0.06,
    speed: 1.45,
    phase: 2.4,
    spinX: 0.45,
    spinY: -0.85,
    wobbleZ: 0,
    orbitRadius: 1.94,
    orbitAngle: 2.8,
    orbitDir: -1,
    orbitSpeedMul: 0.52,
    tiltAmp: 0.22,
    tiltPhase: 2.1,
    billboard: false,
    scaleCur: 1,
    popImpulse: 0,
    spinImpulse: 0,
  });

  const floatRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.105, 0.016, 12, 30)), matAccent);
  floatRing.position.set(Math.cos(4.9) * 1.96, 1.12, Math.sin(4.9) * 1.96);
  root.add(floatRing);
  floaters.push({
    obj: floatRing,
    baseY: 1.12,
    amp: 0.055,
    speed: 1.5,
    phase: 4.1,
    spinX: 0.7,
    spinY: 0.5,
    wobbleZ: 0,
    orbitRadius: 1.96,
    orbitAngle: 4.9,
    orbitDir: -1,
    orbitSpeedMul: 0.52,
    tiltAmp: 0.18,
    tiltPhase: 3.9,
    billboard: false,
    scaleCur: 1,
    popImpulse: 0,
    spinImpulse: 0,
  });

  const orbGeo = trackGeo(new THREE.SphereGeometry(0.038, 14, 12));
  const orb1 = new THREE.Mesh(orbGeo, matAccent);
  orb1.position.set(Math.cos(1.75) * 2.02, 1.68, Math.sin(1.75) * 2.02);
  root.add(orb1);
  floaters.push({
    obj: orb1,
    baseY: 1.68,
    amp: 0.055,
    speed: 1.8,
    phase: 1.3,
    spinX: 0,
    spinY: 0,
    wobbleZ: 0,
    orbitRadius: 2.02,
    orbitAngle: 1.75,
    orbitDir: -1,
    orbitSpeedMul: 0.65,
    tiltAmp: 0.24,
    tiltPhase: 1.2,
    billboard: false,
    scaleCur: 1,
    popImpulse: 0,
    spinImpulse: 0,
  });

  const orb2 = new THREE.Mesh(orbGeo, matAccent);
  orb2.position.set(Math.cos(3.85) * 2.0, 1.54, Math.sin(3.85) * 2.0);
  root.add(orb2);
  floaters.push({
    obj: orb2,
    baseY: 1.54,
    amp: 0.055,
    speed: 1.65,
    phase: 3.7,
    spinX: 0,
    spinY: 0,
    wobbleZ: 0,
    orbitRadius: 2.0,
    orbitAngle: 3.85,
    orbitDir: -1,
    orbitSpeedMul: 0.65,
    tiltAmp: 0.24,
    tiltPhase: 4.5,
    billboard: false,
    scaleCur: 1,
    popImpulse: 0,
    spinImpulse: 0,
  });

  // ─── 8. Realistic Character State Machine (2-Bone IK Hands + Chair Swivel Stand/Sit) ─
  let charState: CharState = "typing";
  let stateElapsed = 0;
  let nextAutoTime = 9;
  let autoCycle = 0;
  let walkWaypoints: THREE.Vector2[] = [];
  let walkPhase = 0;
  let pendingSipAfterSeat = false;
  let standSide: -1 | 1 = 1;
  let markerAlpha = 0;
  let chairTargetRot = 0;
  let chairTargetZ = CHAIR_HOME_Z;
  let mugCarried = false;
  let mugTilt = 0;

  // Helpers for smooth easing
  const smoothstep01 = (x: number) => {
    const c = Math.max(0, Math.min(1, x));
    return c * c * (3 - 2 * c);
  };

  // Smoothly interpolated body + IK hand targets (in torsoGroup local space!)
  const pose = {
    pelvisY: 0.63,
    torsoX: -0.14,
    torsoY: 0,
    headX: 0,
    headY: 0,
    lHipX: 1.48,
    lKneeX: -1.48,
    rHipX: 1.48,
    rKneeX: -1.48,
  };

  const curLHand = new THREE.Vector3(-0.15, 0.39, -0.45);
  const curRHand = new THREE.Vector3(0.11, 0.39, -0.45);
  const tgtLHand = new THREE.Vector3(-0.15, 0.39, -0.45);
  const tgtRHand = new THREE.Vector3(0.11, 0.39, -0.45);
  const poleL = new THREE.Vector3(-0.42, -0.78, 0.45);
  const poleR = new THREE.Vector3(0.42, -0.78, 0.45);
  const solvedRHandLocal = new THREE.Vector3();
  const mugHomeVec = new THREE.Vector3(MUG_HOME_X, MUG_HOME_Y, MUG_HOME_Z);
  const mugRootPos = new THREE.Vector3(MUG_HOME_X, MUG_HOME_Y, MUG_HOME_Z);
  const tmpLocalTarget = new THREE.Vector3();

  /** Convert a point in `root` coordinates into `torsoGroup` local coordinates for exact millimeter IK */
  const rootPointToTorsoLocal = (rx: number, ry: number, rz: number, out: THREE.Vector3) => {
    devGroup.updateMatrixWorld(true);
    torsoGroup.updateMatrixWorld(true);
    out.set(rx, ry, rz);
    root.localToWorld(out);
    torsoGroup.worldToLocal(out);
    return out;
  };

  const applyPose = (dt: number) => {
    const k = Math.min(1, dt * 11);
    pelvisGroup.position.y += (pose.pelvisY - pelvisGroup.position.y) * k;
    torsoGroup.rotation.x += (pose.torsoX - torsoGroup.rotation.x) * k;
    torsoGroup.rotation.y += (pose.torsoY - torsoGroup.rotation.y) * k;
    headGroup.rotation.x += (pose.headX - headGroup.rotation.x) * k;
    headGroup.rotation.y += (pose.headY - headGroup.rotation.y) * k;

    leftLegRig.hip.rotation.x += (pose.lHipX - leftLegRig.hip.rotation.x) * k;
    leftLegRig.knee.rotation.x += (pose.lKneeX - leftLegRig.knee.rotation.x) * k;
    rightLegRig.hip.rotation.x += (pose.rHipX - rightLegRig.hip.rotation.x) * k;
    rightLegRig.knee.rotation.x += (pose.rKneeX - rightLegRig.knee.rotation.x) * k;

    curLHand.lerp(tgtLHand, Math.min(1, dt * 14));
    curRHand.lerp(tgtRHand, Math.min(1, dt * 14));

    solveArmIK(leftIKArm, curLHand, poleL);
    solveArmIK(rightIKArm, curRHand, poleR, solvedRHandLocal);

    chairSwivel.rotation.y += (chairTargetRot - chairSwivel.rotation.y) * Math.min(1, dt * 6.5);
    chairGroup.position.z += (chairTargetZ - chairGroup.position.z) * Math.min(1, dt * 6.5);

    // Sync the real mug smoothly onto the solved right hand when carried (zero teleport!)
    if (mugCarried) {
      torsoGroup.updateMatrixWorld(true);
      mugRootPos.copy(solvedRHandLocal);
      torsoGroup.localToWorld(mugRootPos);
      root.worldToLocal(mugRootPos);
      // Offset mug center slightly inward from handle grasp so fingers wrap the handle naturally
      deskMug.position.set(mugRootPos.x - 0.045, mugRootPos.y - 0.005, mugRootPos.z - 0.025);
      deskMug.rotation.set(mugTilt, 0, -mugTilt * 0.45);
    } else {
      deskMug.position.lerp(mugHomeVec, Math.min(1, dt * 16));
      deskMug.rotation.x *= 0.8;
      deskMug.rotation.y *= 0.8;
      deskMug.rotation.z *= 0.8;
    }
  };
  // Snap immediately into the exact seated typing pose on frame 0
  root.updateMatrixWorld(true);
  rootPointToTorsoLocal(-0.26, 1.042, -0.05, tgtLHand);
  rootPointToTorsoLocal(0.02, 1.042, -0.05, tgtRHand);
  curLHand.copy(tgtLHand);
  curRHand.copy(tgtRHand);
  applyPose(1);

  const setState = (next: CharState) => {
    charState = next;
    stateElapsed = 0;
  };

  const triggerCoffeeSip = () => {
    if (charState === "sipping") return;
    if (charState === "typing") {
      setState("sipping");
      return;
    }
    pendingSipAfterSeat = true;
    if (charState === "walking" || charState === "idle_stand" || charState === "waving") {
      startReturnToSeat();
    }
  };

  /** Exact clear spot right in front of the swiveled chair seat so stand-up/sit-down NEVER clips armrests */
  const SWIVEL_MAG = 1.35; // ~77 deg swivel cleanly clear of desk & armrests
  const CHAIR_PULL_Z = CHAIR_HOME_Z + 0.2;
  const chairStandPoint = (side: -1 | 1) => {
    const swivelAngle = side * SWIVEL_MAG;
    // Local -Z (forward from seat) rotated by swivelAngle: (-sin(a), -cos(a))
    return new THREE.Vector2(
      CHAIR_HOME_X - Math.sin(swivelAngle) * 0.56,
      CHAIR_PULL_Z - Math.cos(swivelAngle) * 0.56,
    );
  };

  const tmpCamLocal = new THREE.Vector3();
  const getFaceCameraYaw = () => {
    root.updateMatrixWorld(false);
    tmpCamLocal.copy(camera.position);
    root.worldToLocal(tmpCamLocal);
    const dx = tmpCamLocal.x - devGroup.position.x;
    const dz = tmpCamLocal.z - devGroup.position.z;
    if (dx * dx + dz * dz < 1e-4) return Math.PI;
    return Math.atan2(-dx, -dz);
  };

  /** Only add a clean front detour when the direct segment genuinely intersects the chair footprint */
  const buildDetourPath = (fromX: number, fromZ: number, dest: THREE.Vector2): THREE.Vector2[] => {
    const cx = CHAIR_HOME_X;
    const cz = CHAIR_HOME_Z + 0.04;
    const segX = dest.x - fromX;
    const segZ = dest.y - fromZ;
    const segLenSq = segX * segX + segZ * segZ;
    if (segLenSq > 0.02) {
      const proj = ((cx - fromX) * segX + (cz - fromZ) * segZ) / segLenSq;
      if (proj > 0.08 && proj < 0.92) {
        const closestX = fromX + segX * proj;
        const closestZ = fromZ + segZ * proj;
        if (Math.hypot(closestX - cx, closestZ - cz) < 0.62) {
          return [new THREE.Vector2(CHAIR_HOME_X + 0.08, CHAIR_HOME_Z + 0.84), dest];
        }
      }
    }
    return [dest];
  };

  const triggerWalkTo = (rawX: number, rawZ: number, showMarker = false) => {
    const dest = clampWalkTarget(rawX, rawZ);
    pendingSipAfterSeat = false;
    mugCarried = false;
    mugTilt = 0;

    if (showMarker) {
      walkMarker.position.set(dest.x, 0.009, dest.y);
      markerAlpha = 0.95;
    }

    if (charState === "typing" || charState === "sipping") {
      // Swivel away from the side with the destination (negative swivel faces right +X, positive faces left -X!)
      standSide = dest.x >= CHAIR_HOME_X ? -1 : 1;
      const exitPt = chairStandPoint(standSide);
      walkWaypoints = [...buildDetourPath(exitPt.x, exitPt.y, dest)];
      setState("standing_up");
    } else if (charState === "standing_up") {
      const exitPt = chairStandPoint(standSide);
      walkWaypoints = [...buildDetourPath(exitPt.x, exitPt.y, dest)];
    } else {
      walkWaypoints = buildDetourPath(devGroup.position.x, devGroup.position.z, dest);
      setState("walking");
    }
  };

  const startReturnToSeat = () => {
    standSide = devGroup.position.x >= CHAIR_HOME_X ? -1 : 1;
    const approachPt = chairStandPoint(standSide);
    walkWaypoints = [...buildDetourPath(devGroup.position.x, devGroup.position.z, approachPt)];
    setState("returning");
  };

  const updateCharacter = (t: number, dt: number) => {
    stateElapsed += dt;

    if (charState === "typing") {
      mugCarried = false;
      mugTilt = 0;
      chairTargetRot = 0;
      chairTargetZ = CHAIR_HOME_Z;
      devGroup.position.set(CHAIR_HOME_X, 0, CHAIR_HOME_Z);
      devGroup.rotation.y = 0;

      pose.pelvisY = 0.63;
      pose.torsoX = -0.14;
      pose.torsoY = 0;
      // Head subtly scans across code, watches Browser, or bobs lightly to YouTube Lo-Fi beats!
      const isMouseApp = mainMonitorTab === 1 || mainMonitorTab === 2;
      pose.headX = mainMonitorTab === 2 ? Math.sin(t * 4.4) * 0.055 : Math.sin(t * 1.6) * 0.03;
      pose.headY = altTabActive ? 0.02 : Math.sin(t * 0.85) * 0.075;
      pose.lHipX = 1.48;
      pose.lKneeX = -1.48;
      pose.rHipX = 1.48;
      pose.rKneeX = -1.48;

      // Exact IK synced to the active app:
      // - Alt+Tab: left hand presses left-side Alt+Tab keys
      // - Browser / YouTube: right hand uses the mouse to scroll/click while left hand rests on keys
      // - VS Code / Terminal: both hands type actively across the keyboard
      poleL.set(-0.55, -0.75, 0.45);
      poleR.set(0.55, -0.75, 0.45);

      if (altTabActive) {
        const altPress = Math.sin(altTabTimer * 10) > 0 ? 0.012 : 0;
        rootPointToTorsoLocal(-0.34, 1.036 + altPress, -0.02, tgtLHand);
        rootPointToTorsoLocal(0.06, 1.042, -0.05, tgtRHand);
      } else if (isMouseApp) {
        // Right hand on the mouse (world x = 0.32, z = -0.06), gently moving/scrolling!
        const mouseShiftX = Math.sin(t * 1.7) * 0.024;
        const mouseShiftZ = Math.cos(t * 1.3) * 0.022;
        rootPointToTorsoLocal(-0.27, 1.04, -0.04, tgtLHand);
        rootPointToTorsoLocal(0.31 + mouseShiftX, 1.036, -0.055 + mouseShiftZ, tgtRHand);
      } else if (tabDonePause > 0) {
        // Brief natural thinking pause while reviewing code before Alt+Tabbing
        rootPointToTorsoLocal(-0.26, 1.04, -0.05, tgtLHand);
        rootPointToTorsoLocal(0.02, 1.04, -0.05, tgtRHand);
      } else {
        const lActive = keystrokeSide === -1 ? keystrokePulse : 0;
        const rActive = keystrokeSide === 1 ? keystrokePulse : 0;
        const lShiftX = Math.sin(t * 3.1) * 0.045;
        const rShiftX = Math.cos(t * 2.7 + 1.2) * 0.05;
        const lShiftZ = Math.cos(t * 2.3) * 0.025;
        const rShiftZ = Math.sin(t * 2.9) * 0.025;
        rootPointToTorsoLocal(-0.25 + lShiftX, 1.036 + lActive * 0.026, -0.05 + lShiftZ, tgtLHand);
        rootPointToTorsoLocal(0.02 + rShiftX, 1.036 + rActive * 0.026, -0.05 + rShiftZ, tgtRHand);
      }

      if (t >= nextAutoTime) {
        autoCycle++;
        if (autoCycle % 3 === 0) {
          const wp = AUTONOMOUS_WAYPOINTS[Math.floor(autoCycle / 3) % AUTONOMOUS_WAYPOINTS.length];
          triggerWalkTo(wp[0], wp[1], false);
        } else {
          setState("sipping");
        }
        nextAutoTime = t + 14 + (autoCycle % 3) * 4;
      }
    } else if (charState === "sipping") {
      // Millimeter-accurate 2-bone IK coffee sip: reach exact mug handle -> lift smoothly -> sip -> place back -> keyboard
      chairTargetRot = 0;
      chairTargetZ = CHAIR_HOME_Z;
      pose.pelvisY = 0.63;
      pose.lHipX = 1.48;
      pose.lKneeX = -1.48;
      pose.rHipX = 1.48;
      pose.rKneeX = -1.48;
      poleL.set(-0.55, -0.75, 0.45);
      poleR.set(0.65, -0.65, 0.42);
      // Left hand rests steadily on keyboard
      rootPointToTorsoLocal(-0.26, 1.042, -0.05, tgtLHand);

      const handleX = MUG_HOME_X + 0.045;
      const handleY = MUG_HOME_Y + 0.005;
      const handleZ = MUG_HOME_Z + 0.025;
      // Mouth position in root coordinates (slightly in front of face)
      const mouthX = CHAIR_HOME_X + 0.055;
      const mouthY = 1.32;
      const mouthZ = CHAIR_HOME_Z - 0.19;

      if (stateElapsed < 0.65) {
        // Phase 1: Reach cleanly to the exact mug handle
        const p = smoothstep01(stateElapsed / 0.65);
        mugCarried = false;
        mugTilt = 0;
        pose.torsoX = -0.14 - p * 0.07;
        pose.torsoY = -p * 0.16;
        pose.headX = -p * 0.06;
        pose.headY = -p * 0.24;
        const rx = THREE.MathUtils.lerp(0.02, handleX, p);
        const ry = THREE.MathUtils.lerp(1.042, handleY, p) + Math.sin(p * Math.PI) * 0.05;
        const rz = THREE.MathUtils.lerp(-0.05, handleZ, p);
        rootPointToTorsoLocal(rx, ry, rz, tgtRHand);
      } else if (stateElapsed < 1.45) {
        // Phase 2: Grasp mug & lift smoothly along a natural arc up to the mouth
        const p = smoothstep01((stateElapsed - 0.65) / 0.8);
        mugCarried = true;
        mugTilt = p * 0.12;
        pose.torsoX = -0.21 + p * 0.15;
        pose.torsoY = -0.16 * (1 - p);
        pose.headX = -0.06 + p * 0.16;
        pose.headY = -0.24 * (1 - p);
        const rx = THREE.MathUtils.lerp(handleX, mouthX, p) + Math.sin(p * Math.PI) * 0.06;
        const ry = THREE.MathUtils.lerp(handleY, mouthY, p);
        const rz = THREE.MathUtils.lerp(handleZ, mouthZ, p);
        rootPointToTorsoLocal(rx, ry, rz, tgtRHand);
      } else if (stateElapsed < 2.55) {
        // Phase 3: Gentle tilt & sip
        const s = (stateElapsed - 1.45) / 1.1;
        const sipCurve = Math.sin(s * Math.PI);
        mugCarried = true;
        mugTilt = 0.12 + sipCurve * 0.42;
        pose.torsoX = -0.06 + sipCurve * 0.04;
        pose.torsoY = 0;
        pose.headX = 0.1 + sipCurve * 0.16;
        pose.headY = 0;
        rootPointToTorsoLocal(mouthX, mouthY + sipCurve * 0.025, mouthZ + sipCurve * 0.02, tgtRHand);
      } else if (stateElapsed < 3.35) {
        // Phase 4: Lower mug smoothly back onto its exact desk spot
        const p = smoothstep01((stateElapsed - 2.55) / 0.8);
        mugCarried = true;
        mugTilt = 0.12 * (1 - p);
        pose.torsoX = -0.06 - p * 0.15;
        pose.torsoY = -p * 0.16;
        pose.headX = 0.1 - p * 0.16;
        pose.headY = -p * 0.24;
        const rx = THREE.MathUtils.lerp(mouthX, handleX, p) + Math.sin(p * Math.PI) * 0.05;
        const ry = THREE.MathUtils.lerp(mouthY, handleY, p);
        const rz = THREE.MathUtils.lerp(mouthZ, handleZ, p);
        rootPointToTorsoLocal(rx, ry, rz, tgtRHand);
      } else if (stateElapsed < 3.85) {
        // Phase 5: Release mug on desk & return right hand smoothly to keyboard
        const p = smoothstep01((stateElapsed - 3.35) / 0.5);
        mugCarried = false;
        mugTilt = 0;
        pose.torsoX = -0.21 + p * 0.07;
        pose.torsoY = -0.16 * (1 - p);
        pose.headX = -0.06 * (1 - p);
        pose.headY = -0.24 * (1 - p);
        const rx = THREE.MathUtils.lerp(handleX, 0.02, p);
        const ry = THREE.MathUtils.lerp(handleY, 1.042, p) + Math.sin(p * Math.PI) * 0.04;
        const rz = THREE.MathUtils.lerp(handleZ, -0.05, p);
        rootPointToTorsoLocal(rx, ry, rz, tgtRHand);
      } else {
        mugCarried = false;
        mugTilt = 0;
        setState("typing");
      }
    } else if (charState === "standing_up") {
      // Realistic 2-stage stand-up:
      // Stage A (0..0.65s): Push chair back & swivel BOTH chair and seated developer locked together clear of the desk!
      // Stage B (0.65..1.30s): Lean slightly forward, extend legs & step cleanly forward off the swiveled seat!
      const swivelAngle = standSide * SWIVEL_MAG;
      const exitPt = chairStandPoint(standSide);

      pose.torsoY = 0;
      pose.headY = 0;
      poleL.set(-0.5, -0.8, 0.3);
      poleR.set(0.5, -0.8, 0.3);

      if (stateElapsed < 0.65) {
        const p = smoothstep01(stateElapsed / 0.65);
        const curZ = THREE.MathUtils.lerp(CHAIR_HOME_Z, CHAIR_PULL_Z, p);
        const curRot = swivelAngle * p;
        // Lock chair and seated developer 1:1 while rolling back and swiveling out
        chairTargetZ = curZ;
        chairTargetRot = curRot;
        chairGroup.position.z = curZ;
        chairSwivel.rotation.y = curRot;
        devGroup.position.set(CHAIR_HOME_X, 0, curZ);
        devGroup.rotation.y = curRot;
        pose.pelvisY = 0.63;
        pose.torsoX = -0.08;
        pose.headX = 0;
        pose.lHipX = 1.48;
        pose.lKneeX = -1.48;
        pose.rHipX = 1.48;
        pose.rKneeX = -1.48;
        tgtLHand.set(-0.29, 0.14, -0.18);
        tgtRHand.set(0.29, 0.14, -0.18);
      } else if (stateElapsed < 1.3) {
        const p = smoothstep01((stateElapsed - 0.65) / 0.65);
        chairTargetRot = swivelAngle;
        chairTargetZ = CHAIR_PULL_Z;
        devGroup.position.set(
          THREE.MathUtils.lerp(CHAIR_HOME_X, exitPt.x, p),
          0,
          THREE.MathUtils.lerp(CHAIR_PULL_Z, exitPt.y, p),
        );
        devGroup.rotation.y = swivelAngle;
        pose.pelvisY = THREE.MathUtils.lerp(0.63, 0.89, p);
        pose.torsoX = -0.08 - Math.sin(p * Math.PI) * 0.26 + p * 0.08;
        pose.headX = Math.sin(p * Math.PI) * 0.15;
        pose.lHipX = 1.48 * (1 - p);
        pose.lKneeX = -1.48 * (1 - p);
        pose.rHipX = 1.48 * (1 - p);
        pose.rKneeX = -1.48 * (1 - p);
        tgtLHand.set(-0.28, THREE.MathUtils.lerp(0.14, -0.06, p), THREE.MathUtils.lerp(-0.18, -0.04, p));
        tgtRHand.set(0.28, THREE.MathUtils.lerp(0.14, -0.06, p), THREE.MathUtils.lerp(-0.18, -0.04, p));
      } else {
        devGroup.position.set(exitPt.x, 0, exitPt.y);
        setState("walking");
      }
    } else if (charState === "walking" || charState === "returning") {
      chairTargetRot = standSide * SWIVEL_MAG;
      chairTargetZ = CHAIR_PULL_Z;
      pose.torsoY = 0;

      const target = walkWaypoints[0];
      if (!target) {
        setState(charState === "returning" ? "sitting_down" : "waving");
      } else {
        const dx = target.x - devGroup.position.x;
        const dz = target.y - devGroup.position.z;
        const dist = Math.hypot(dx, dz);
        const speed = 0.88;

        if (dist < 0.045) {
          devGroup.position.x = target.x;
          devGroup.position.z = target.y;
          walkWaypoints.shift();
          if (walkWaypoints.length === 0) {
            setState(charState === "returning" ? "sitting_down" : "waving");
          }
        } else {
          const isFinalLeg = walkWaypoints.length === 1;
          const decel = isFinalLeg ? Math.min(1, 0.38 + dist / 0.34) : 1;
          const step = Math.min(dist, speed * decel * dt);
          devGroup.position.x += (dx / dist) * step;
          devGroup.position.z += (dz / dist) * step;
          const desiredYaw = Math.atan2(-dx, -dz);
          devGroup.rotation.y = lerpAngle(devGroup.rotation.y, desiredYaw, Math.min(1, dt * 10));

          walkPhase += dt * 8.8 * decel;
          const strideAmp = isFinalLeg ? Math.min(1, dist / 0.24) : 1;
          const stride = Math.sin(walkPhase) * strideAmp;
          const lift = Math.abs(Math.cos(walkPhase)) * strideAmp;
          pose.pelvisY = 0.89 + lift * 0.022;
          pose.torsoX = -0.04 * strideAmp;
          pose.headX = 0.02;
          pose.headY = 0;

          pose.lHipX = stride * 0.48;
          pose.lKneeX = -Math.max(0, -stride) * 0.56;
          pose.rHipX = -stride * 0.48;
          pose.rKneeX = -Math.max(0, stride) * 0.56;

          poleL.set(-0.35, -0.6, 0.65);
          poleR.set(0.35, -0.6, 0.65);
          tgtLHand.set(-0.27, -0.06 + Math.abs(stride) * 0.03, stride * 0.2);
          tgtRHand.set(0.27, -0.06 + Math.abs(stride) * 0.03, -stride * 0.2);
        }
      }
    } else if (charState === "waving") {
      // Smooth, formal 3-phase greeting always facing the live camera (works at any 360° orbit angle!):
      // Phase 1 (0..0.44s): Turn cleanly toward viewer & smoothly raise right arm
      // Phase 2 (0.44..1.85s): Natural friendly wave while facing camera
      // Phase 3 (1.85..2.32s): Smoothly lower right arm back to side before idle_stand
      const camYaw = getFaceCameraYaw();
      devGroup.rotation.y = lerpAngle(devGroup.rotation.y, camYaw, Math.min(1, dt * 8.5));
      pose.pelvisY = 0.89 + Math.sin(t * 2) * 0.005;
      pose.torsoX = 0;
      pose.lHipX = 0;
      pose.lKneeX = 0;
      pose.rHipX = 0;
      pose.rKneeX = 0;

      poleL.set(-0.35, -0.7, 0.5);
      tgtLHand.set(-0.27, -0.06, -0.02);

      if (stateElapsed < 0.44) {
        const p = smoothstep01(stateElapsed / 0.44);
        pose.torsoY = -0.04 * p;
        pose.headX = 0.04 * p;
        pose.headY = 0;
        poleR.set(THREE.MathUtils.lerp(0.35, 0.82, p), THREE.MathUtils.lerp(-0.7, -0.35, p), THREE.MathUtils.lerp(0.5, 0.25, p));
        tgtRHand.set(
          THREE.MathUtils.lerp(0.27, 0.36, p),
          THREE.MathUtils.lerp(-0.06, 0.78, p),
          THREE.MathUtils.lerp(-0.02, -0.14, p),
        );
      } else if (stateElapsed < 1.85) {
        const waveT = stateElapsed - 0.44;
        const env = smoothstep01(Math.min(waveT / 0.22, (1.85 - stateElapsed) / 0.22));
        const sway = Math.sin(waveT * 9.5) * env;
        pose.torsoY = -0.04 + sway * 0.025;
        pose.headX = 0.04;
        pose.headY = Math.sin(waveT * 3.0) * 0.06;
        poleR.set(0.82, -0.35, 0.25);
        tgtRHand.set(0.36 + sway * 0.095, 0.78 + Math.abs(sway) * 0.02, -0.14);
      } else if (stateElapsed < 2.32) {
        const p = smoothstep01((stateElapsed - 1.85) / 0.47);
        pose.torsoY = -0.04 * (1 - p);
        pose.headX = 0.04 * (1 - p);
        pose.headY = 0;
        poleR.set(THREE.MathUtils.lerp(0.82, 0.35, p), THREE.MathUtils.lerp(-0.35, -0.7, p), THREE.MathUtils.lerp(0.25, 0.5, p));
        tgtRHand.set(
          THREE.MathUtils.lerp(0.36, 0.27, p),
          THREE.MathUtils.lerp(0.78, -0.06, p),
          THREE.MathUtils.lerp(-0.14, -0.02, p),
        );
      } else {
        setState("idle_stand");
      }
    } else if (charState === "idle_stand") {
      // Gently stay oriented toward the live camera while standing relaxed
      const camYaw = getFaceCameraYaw();
      devGroup.rotation.y = lerpAngle(devGroup.rotation.y, camYaw, Math.min(1, dt * 4.5));
      pose.pelvisY = 0.89 + Math.sin(t * 2) * 0.006;
      pose.torsoX = 0;
      pose.torsoY = 0;
      pose.headX = 0.02;
      pose.headY = Math.sin(stateElapsed * 1.35) * 0.16;
      pose.lHipX = 0;
      pose.lKneeX = 0;
      pose.rHipX = 0;
      pose.rKneeX = 0;
      poleL.set(-0.35, -0.7, 0.5);
      poleR.set(0.35, -0.7, 0.5);
      tgtLHand.set(-0.27, -0.06, -0.02);
      tgtRHand.set(0.27, -0.06, -0.02);

      if (stateElapsed > 1.7) {
        startReturnToSeat();
      }
    } else if (charState === "sitting_down") {
      // Exact realistic reverse of standing up:
      // Stage A (0..0.38s): Turn back cleanly toward the swiveled chair backrest
      // Stage B (0.38..1.05s): Lean slightly forward & lower cleanly onto the swiveled seat cushion
      // Stage C (1.05..1.65s): Lock chair & seated developer 1:1 as they swivel to 0° and roll into the desk!
      const swivelAngle = standSide * SWIVEL_MAG;
      const exitPt = chairStandPoint(standSide);
      pose.torsoY = 0;
      pose.headY = 0;
      poleL.set(-0.5, -0.8, 0.3);
      poleR.set(0.5, -0.8, 0.3);

      if (stateElapsed < 0.38) {
        chairTargetRot = swivelAngle;
        chairTargetZ = CHAIR_PULL_Z;
        devGroup.position.x += (exitPt.x - devGroup.position.x) * Math.min(1, dt * 10);
        devGroup.position.z += (exitPt.y - devGroup.position.z) * Math.min(1, dt * 10);
        devGroup.rotation.y = lerpAngle(devGroup.rotation.y, swivelAngle, Math.min(1, dt * 12));
        pose.pelvisY = 0.89;
        pose.torsoX = 0;
        pose.headX = 0;
        pose.lHipX = 0;
        pose.lKneeX = 0;
        pose.rHipX = 0;
        pose.rKneeX = 0;
        tgtLHand.set(-0.27, -0.06, -0.02);
        tgtRHand.set(0.27, -0.06, -0.02);
      } else if (stateElapsed < 1.05) {
        const p = smoothstep01((stateElapsed - 0.38) / 0.67);
        chairTargetRot = swivelAngle;
        chairTargetZ = CHAIR_PULL_Z;
        devGroup.position.set(
          THREE.MathUtils.lerp(exitPt.x, CHAIR_HOME_X, p),
          0,
          THREE.MathUtils.lerp(exitPt.y, CHAIR_PULL_Z, p),
        );
        devGroup.rotation.y = swivelAngle;
        pose.pelvisY = THREE.MathUtils.lerp(0.89, 0.63, p);
        pose.torsoX = -Math.sin(p * Math.PI) * 0.26 - p * 0.08;
        pose.headX = Math.sin(p * Math.PI) * 0.12;
        pose.lHipX = 1.48 * p;
        pose.lKneeX = -1.48 * p;
        pose.rHipX = 1.48 * p;
        pose.rKneeX = -1.48 * p;
        tgtLHand.set(-0.29, THREE.MathUtils.lerp(-0.06, 0.14, p), THREE.MathUtils.lerp(-0.02, -0.18, p));
        tgtRHand.set(0.29, THREE.MathUtils.lerp(-0.06, 0.14, p), THREE.MathUtils.lerp(-0.02, -0.18, p));
      } else if (stateElapsed < 1.65) {
        const p = smoothstep01((stateElapsed - 1.05) / 0.6);
        const curZ = THREE.MathUtils.lerp(CHAIR_PULL_Z, CHAIR_HOME_Z, p);
        const curRot = swivelAngle * (1 - p);
        chairTargetRot = curRot;
        chairTargetZ = curZ;
        chairGroup.position.z = curZ;
        chairSwivel.rotation.y = curRot;
        devGroup.position.set(CHAIR_HOME_X, 0, curZ);
        devGroup.rotation.y = curRot;
        pose.pelvisY = 0.63;
        pose.torsoX = THREE.MathUtils.lerp(-0.08, -0.14, p);
        pose.headX = 0;
        pose.lHipX = 1.48;
        pose.lKneeX = -1.48;
        pose.rHipX = 1.48;
        pose.rKneeX = -1.48;
        rootPointToTorsoLocal(-0.26, 1.042, -0.05, tmpLocalTarget);
        tgtLHand.set(
          THREE.MathUtils.lerp(-0.29, tmpLocalTarget.x, p),
          THREE.MathUtils.lerp(0.14, tmpLocalTarget.y, p),
          THREE.MathUtils.lerp(-0.18, tmpLocalTarget.z, p),
        );
        rootPointToTorsoLocal(0.02, 1.042, -0.05, tmpLocalTarget);
        tgtRHand.set(
          THREE.MathUtils.lerp(0.29, tmpLocalTarget.x, p),
          THREE.MathUtils.lerp(0.14, tmpLocalTarget.y, p),
          THREE.MathUtils.lerp(-0.18, tmpLocalTarget.z, p),
        );
      } else {
        chairGroup.position.z = CHAIR_HOME_Z;
        chairSwivel.rotation.y = 0;
        devGroup.position.set(CHAIR_HOME_X, 0, CHAIR_HOME_Z);
        devGroup.rotation.y = 0;
        if (pendingSipAfterSeat) {
          pendingSipAfterSeat = false;
          setState("sipping");
        } else {
          setState("typing");
        }
      }
    }

    applyPose(dt);
  };

  // Apply accent color palette across the whole rig
  const applyAccentTheme = () => {
    const theme = ACCENT_THEMES[accentIdx];
    matAccent.color.setHex(theme.brightHex);
    matAccent.emissive.setHex(theme.lightModeHex);
    screenGlow.color.setHex(theme.brightHex);
    matGlassAccent.color.setHex(theme.brightHex);
    matGlassAccent.emissive.setHex(theme.lightModeHex);
    matWireCyan.color.setHex(dark ? theme.brightHex : theme.lightModeHex);
    walkMarkerMat.color.setHex(theme.brightHex);
    outerBeamMat.uniforms.uDeepCol.value.set(...(dark ? theme.deepRgbDark : theme.deepRgbLight));
    outerBeamMat.uniforms.uCrestCol.value.set(...(dark ? theme.brightRgbDark : theme.brightRgbLight));
    drawParticleCanvas(particleCanvas, dark, theme);
    particleTex.needsUpdate = true;
    redrawMonitors();
  };

  // ─── 9. Raycaster Click & Hover + Window-Wide Orbit Tilt ───────────────────
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const clickableTargets: THREE.Object3D[] = [
    mainMonitor,
    sideMonitor,
    pc,
    deskMug,
    devGroup,
    platformBaseMesh,
    ...orbitPillObjects,
  ];
  let hoveredOrbitPillId: number | null = null;
  let orbitAngleOffset = 0;
  let orbitVelBoost = 0;
  let orbitSpeedCur = 0.28;
  const rootInvQuat = new THREE.Quaternion();
  const zSpinQuat = new THREE.Quaternion();
  const yFlipQuat = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const tmpWorldPos = new THREE.Vector3();

  const raycastAt = (clientX: number, clientY: number) => {
    const r = container.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    pointerNdc.x = ((clientX - r.left) / r.width) * 2 - 1;
    pointerNdc.y = -((clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(clickableTargets, true);
    return hits.length > 0 ? hits[0] : null;
  };

  const handleSceneClick = (clientX: number, clientY: number) => {
    const hit = raycastAt(clientX, clientY);
    if (!hit) return;
    const tag = hit.object.userData.interact as string | undefined;

    if (tag === "orbit_icon") {
      const id = hit.object.userData.orbitPillId as number | undefined;
      const item = id !== undefined ? orbitPillById.get(id) : undefined;
      if (item) {
        item.popImpulse = 1.0;
        item.spinImpulse = Math.PI * 2;
        orbitVelBoost = Math.max(-2.2, Math.min(2.2, orbitVelBoost + 0.85));
        screenPulse = Math.max(screenPulse, 0.7);
      }
      return;
    }

    if (tag === "main_monitor") {
      altTabActive = false;
      altTabTimer = 0;
      tabDonePause = 0;
      mainMonitorTab = (mainMonitorTab + 1) % MONITOR_APP_COUNT;
      typedChars = 18;
      appProgress = 0;
      lastDrawnChars = -1;
      lastAppFrame = -1;
      screenPulse = 1.0;
      orbitVelBoost = Math.max(-2.2, Math.min(2.2, orbitVelBoost + 0.4));
      redrawMainMonitor();
      renderOnce();
    } else if (tag === "side_monitor") {
      sideMonitorMode = (sideMonitorMode + 1) % 2;
      redrawMonitors();
      renderOnce();
    } else if (tag === "pc_tower") {
      accentIdx = (accentIdx + 1) % ACCENT_THEMES.length;
      fanBoost = 1.0;
      orbitVelBoost = Math.max(-2.2, Math.min(2.2, orbitVelBoost + 0.6));
      applyAccentTheme();
      renderOnce();
    } else if (tag === "mug") {
      triggerCoffeeSip();
    } else if (tag === "developer") {
      if (charState === "typing") {
        // Alternate between coffee sip and standing up for a stroll
        autoCycle++;
        if (autoCycle % 2 === 1) {
          triggerCoffeeSip();
        } else {
          const wp = AUTONOMOUS_WAYPOINTS[autoCycle % AUTONOMOUS_WAYPOINTS.length];
          triggerWalkTo(wp[0], wp[1], true);
        }
      } else if (charState === "idle_stand" || charState === "walking") {
        setState("waving");
      }
    } else if (tag === "floor") {
      const localPt = root.worldToLocal(hit.point.clone());
      triggerWalkTo(localPt.x, localPt.z, true);
    }
  };

  const isFinePointer =
    typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  let hoverYaw = 0;
  let hoverPitch = 0;
  let dragYaw = 0;
  let currentYaw = BASE_YAW;
  let currentPitch = BASE_PITCH;
  let dragging = false;
  let dragPointerId: number | null = null;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let movedPx = 0;
  let lastHoverCheck = 0;

  const clamp = (v: number) => Math.max(-1, Math.min(1, v));

  const onPointerDown = (e: PointerEvent) => {
    if (!interactive) return;
    dragging = true;
    dragPointerId = e.pointerId;
    downX = e.clientX;
    downY = e.clientY;
    lastX = e.clientX;
    movedPx = 0;
    try {
      container.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unsupported
    }
  };

  const onContainerPointerMove = (e: PointerEvent) => {
    if (!interactive) return;
    if (dragging && e.pointerId === dragPointerId) {
      const dx = e.clientX - lastX;
      movedPx += Math.hypot(e.clientX - downX, e.clientY - downY) > 6 ? 10 : Math.abs(dx);
      if (movedPx >= 6) {
        dragYaw += dx * 0.012;
        orbitVelBoost = Math.max(-2.4, Math.min(2.4, orbitVelBoost + dx * 0.022));
      }
      lastX = e.clientX;
      return;
    }

    // Throttled hover cursor feedback over clickable 3D objects
    if (isFinePointer && e.pointerType === "mouse") {
      const now = performance.now();
      if (now - lastHoverCheck > 65) {
        lastHoverCheck = now;
        const hit = raycastAt(e.clientX, e.clientY);
        const tag = hit?.object.userData.interact as string | undefined;
        hoveredOrbitPillId =
          tag === "orbit_icon" && typeof hit?.object.userData.orbitPillId === "number"
            ? (hit.object.userData.orbitPillId as number)
            : null;
        container.style.cursor = tag && tag !== "floor" ? "pointer" : "grab";
      }
    }
  };

  const onWindowPointerMove = (e: PointerEvent) => {
    if (!interactive || !isFinePointer || dragging) return;
    const r = container.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    if (r.bottom < 0 || r.top > window.innerHeight) return;
    const reach = Math.max(r.width, 320) * 1.6;
    const nx = clamp((e.clientX - (r.left + r.width / 2)) / reach);
    const ny = clamp((e.clientY - (r.top + r.height / 2)) / reach);
    hoverYaw = nx * 0.42;
    hoverPitch = ny * 0.14;
  };

  const onDocumentLeave = () => {
    hoverYaw = 0;
    hoverPitch = 0;
    hoveredOrbitPillId = null;
    if (!dragging) dragYaw = 0;
  };

  const endDrag = (e: PointerEvent) => {
    if (dragPointerId !== e.pointerId) return;
    const wasClick = Math.hypot(e.clientX - downX, e.clientY - downY) < 6;
    dragging = false;
    dragPointerId = null;
    try {
      if (container.hasPointerCapture(e.pointerId)) container.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (wasClick && interactive) {
      handleSceneClick(e.clientX, e.clientY);
    }
  };

  container.addEventListener("pointerdown", onPointerDown);
  container.addEventListener("pointermove", onContainerPointerMove);
  container.addEventListener("pointerup", endDrag);
  container.addEventListener("pointercancel", endDrag);
  window.addEventListener("pointermove", onWindowPointerMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", onDocumentLeave);

  let haloCenterX = 0;
  let haloCenterZ = 0;
  let haloRadiusMul = 1;
  let haloLift = 0;

  const updateOrbitFloaters = (t: number, dt: number, advanceOrbit: boolean) => {
    const isMoving = charState === "walking" || charState === "returning";
    const isStanding = isMoving || charState === "waving" || charState === "idle_stand" || charState === "standing_up" || charState === "sitting_down";

    if (advanceOrbit) {
      // Smoothly adapt orbital speed, radius, center, and height to the developer's live activity
      let stateCruise = 0.26;
      let targetRadiusMul = 1.0;
      let targetLift = 0.0;
      let targetCenterX = 0;
      let targetCenterZ = 0;

      if (isMoving) {
        stateCruise = 0.4;
        targetRadiusMul = 1.1;
        targetLift = 0.08;
        targetCenterX = devGroup.position.x * 0.22;
        targetCenterZ = devGroup.position.z * 0.22;
      } else if (charState === "waving") {
        stateCruise = 0.16;
        targetRadiusMul = 1.08;
        targetLift = 0.14;
        targetCenterX = devGroup.position.x * 0.24;
        targetCenterZ = devGroup.position.z * 0.24;
      } else if (charState === "idle_stand") {
        stateCruise = 0.2;
        targetRadiusMul = 1.06;
        targetLift = 0.09;
        targetCenterX = devGroup.position.x * 0.2;
        targetCenterZ = devGroup.position.z * 0.2;
      } else if (charState === "standing_up" || charState === "sitting_down") {
        stateCruise = 0.32;
        targetRadiusMul = 1.06;
        targetLift = 0.06;
        targetCenterX = devGroup.position.x * 0.14;
        targetCenterZ = devGroup.position.z * 0.14;
      } else if (charState === "sipping") {
        stateCruise = 0.19;
        targetRadiusMul = 1.02;
        targetLift = 0.05;
      } else if (altTabActive) {
        stateCruise = 0.5;
        targetRadiusMul = 1.04;
      }

      const haloLerp = Math.min(1, dt * 3.2);
      haloCenterX += (targetCenterX - haloCenterX) * haloLerp;
      haloCenterZ += (targetCenterZ - haloCenterZ) * haloLerp;
      haloRadiusMul += (targetRadiusMul - haloRadiusMul) * haloLerp;
      haloLift += (targetLift - haloLift) * haloLerp;

      const targetCruise = hoveredOrbitPillId !== null ? 0.065 : stateCruise + hoverYaw * 0.34;
      orbitSpeedCur += (targetCruise - orbitSpeedCur) * Math.min(1, dt * 4.5);
      orbitVelBoost *= Math.exp(-dt * 2.6);
      orbitAngleOffset += (orbitSpeedCur + orbitVelBoost) * dt;
    }

    // Billboard basis: orient flat orbiting icons seamlessly toward the camera across all 360° & drags
    root.updateMatrixWorld(false);
    rootInvQuat.copy(root.quaternion).invert();

    const devX = devGroup.position.x;
    const devZ = devGroup.position.z;

    for (let i = 0; i < floaters.length; i++) {
      const f = floaters[i];
      const theta = f.orbitAngle + orbitAngleOffset * f.orbitDir * f.orbitSpeedMul;
      const effRadius = f.orbitRadius * haloRadiusMul;
      let ox = haloCenterX + Math.cos(theta) * effRadius;
      let oz = haloCenterZ + Math.sin(theta) * effRadius;
      const bob = advanceOrbit ? Math.sin(t * f.speed + f.phase) * f.amp : 0;
      let oy = f.baseY + haloLift + Math.sin(theta + f.tiltPhase) * f.tiltAmp + bob;

      // Smooth magnetic avoidance field: orbiting icons gracefully part & lift around the walking/waving developer
      if (isStanding) {
        const dx = ox - devX;
        const dz = oz - devZ;
        const horizDist = Math.hypot(dx, dz);
        const clearRadius = 0.92;
        if (horizDist < clearRadius) {
          const proximity = smoothstep01(1 - horizDist / clearRadius);
          const inv = horizDist > 0.001 ? 1 / horizDist : 1;
          ox += dx * inv * proximity * 0.36;
          oz += dz * inv * proximity * 0.36;
          oy += proximity * 0.24;
        }
      }

      f.obj.position.set(ox, oy, oz);

      if (f.billboard) {
        f.obj.quaternion.copy(rootInvQuat).multiply(camera.quaternion);
        if (f.wobbleZ && advanceOrbit) {
          zSpinQuat.setFromAxisAngle(zAxis, Math.sin(t * 0.9 + f.phase) * f.wobbleZ);
          f.obj.quaternion.multiply(zSpinQuat);
        }
        if (f.spinImpulse > 0.002) {
          f.spinImpulse *= Math.exp(-dt * 5.2);
          yFlipQuat.setFromAxisAngle(yAxis, f.spinImpulse);
          f.obj.quaternion.multiply(yFlipQuat);
        } else {
          f.spinImpulse = 0;
        }

        // Smooth interactive hover highlight + click elastic pop
        const isHovered = hoveredOrbitPillId === i;
        if (f.popImpulse > 0.002) {
          f.popImpulse *= Math.exp(-dt * 6.5);
        } else {
          f.popImpulse = 0;
        }
        const waveGlowScale = charState === "waving" ? 1.05 + Math.sin(t * 3.5 + f.phase) * 0.03 : 1.0;
        const targetScale = (isHovered ? 1.24 : waveGlowScale) + f.popImpulse * 0.34;
        f.scaleCur += (targetScale - f.scaleCur) * Math.min(1, dt > 0 ? dt * 12 : 1);
        f.obj.scale.setScalar(f.scaleCur);

        // Soft 3D depth fade as icons glide behind the monitors, full brightness in front/sides
        if (f.mat) {
          tmpWorldPos.copy(f.obj.position);
          root.localToWorld(tmpWorldPos);
          const depthT = Math.max(0, Math.min(1, (tmpWorldPos.z + effRadius) / (effRadius * 2)));
          const baseAlpha = isHovered ? 1.0 : 0.68 + depthT * 0.32;
          f.mat.opacity = Math.min(1, baseAlpha + f.popImpulse * 0.3);
        }
      } else {
        if (f.spinX) f.obj.rotation.x = t * f.spinX;
        if (f.spinY) f.obj.rotation.y = t * f.spinY;
        if (f.wobbleZ) f.obj.rotation.z = Math.sin(t * 0.9 + f.phase) * f.wobbleZ;
      }
    }
  };

  // Resize handling
  const renderOnce = () => {
    if (disposed) return;
    updateOrbitFloaters(0, 0, false);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  };

  const resize = () => {
    if (disposed) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w <= 0 || h <= 0) return;
    const aspect = w / h;
    const zoomOut = aspect < 1.05 ? 1.05 / aspect : 1;
    renderer.setSize(w, h, false);
    camera.aspect = aspect;
    camera.position.set(0, BASE_CAM_Y * zoomOut, BASE_CAM_Z * zoomOut);
    camera.lookAt(0, CAM_TARGET_Y, 0);
    camera.updateProjectionMatrix();
    renderOnce();
  };

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  // ─── 10. Animation Loop ────────────────────────────────────────────────────
  let rafId = 0;
  let lastNow = performance.now();
  let elapsed = 0;
  let frameNo = 0;

  // An ambient scene doesn't need 120-144 fps: cap it (lower on phones) so it leaves the GPU to the page
  const minFrameMs = isFinePointer ? 1000 / 60 - 1 : 1000 / 30 - 1;
  // While the page scrolls it keeps moving, but at a lower rate, so the scroll gets most of each frame
  const scrollFrameMs = isFinePointer ? 1000 / 30 - 1 : 1000 / 20 - 1;

  let scrollIdleAt = 0;
  const onScroll = () => {
    scrollIdleAt = performance.now() + 160;
  };
  window.addEventListener("scroll", onScroll, { passive: true });

  const tick = (now: number) => {
    rafId = 0;
    if (disposed || !active) return;
    rafId = requestAnimationFrame(tick);

    const scrolling = now < scrollIdleAt && !dragging;
    if (now - lastNow < (scrolling ? scrollFrameMs : minFrameMs)) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    elapsed += dt;
    const t = elapsed;

    const swayYaw = !isFinePointer && interactive && !dragging ? Math.sin(t * 0.42) * 0.2 : 0;
    const swayPitch = !isFinePointer && interactive && !dragging ? Math.sin(t * 0.32 + 1) * 0.05 : 0;
    if (!isFinePointer && !dragging && Math.abs(dragYaw) > 0.001) {
      dragYaw *= 0.96;
    }

    const desiredYaw = BASE_YAW + dragYaw + (interactive ? hoverYaw + swayYaw : 0);
    const desiredPitch = BASE_PITCH + (interactive ? hoverPitch + swayPitch : 0);

    currentYaw += (desiredYaw - currentYaw) * 0.085;
    currentPitch += (desiredPitch - currentPitch) * 0.085;
    root.rotation.y = currentYaw;
    root.rotation.x = currentPitch;

    if (animated) {
      root.position.y = Math.sin(t * 1.35) * 0.032;

      // Rotating circular bezel rings + 3D vertex-displaced UFO waves
      outerDialRing.rotation.z = -t * 0.22;
      midDialRing.rotation.z = t * 0.34;
      innerDialRing.rotation.z = -t * 0.48;
      applyWaves(t);

      // Spinning PC intake fans (boosts smoothly when PC tower is clicked)
      fanBoost = Math.max(0, fanBoost - dt * 0.55);
      const fanSpeed = 5.5 + fanBoost * 18;
      for (const rotor of fanRotors) {
        rotor.rotation.z -= dt * fanSpeed;
      }

      // Warm steam rising gently from the mug (tracks mug even while carried!)
      for (const s of steamWisps) {
        const p = (t * 0.55 + s.offset) % 1;
        s.mesh.position.set(
          deskMug.position.x + Math.sin(t * 2.2 + s.offset * 6) * 0.016,
          deskMug.position.y + 0.075 + p * 0.18,
          deskMug.position.z,
        );
        const sc = 0.65 + p * 0.85;
        s.mesh.scale.set(sc, sc, sc);
      }

      // Live 4-app monitor (VS Code, Browser, YouTube, Terminal) + authentic dev Alt+Tab switcher!
      const isTypingApp = mainMonitorTab === 0 || mainMonitorTab === 3;
      const totalChars = isTypingApp
        ? countTabChars(getMonitorTabLines(mainMonitorTab, currentName, currentRole, ACCENT_THEMES[accentIdx]))
        : 0;
      let monitorDirty = false;

      if (charState === "typing") {
        if (altTabActive) {
          altTabTimer += dt;
          if (altTabTimer >= 0.78) {
            altTabActive = false;
            altTabTimer = 0;
            mainMonitorTab = altTabTarget;
            typedChars = 8;
            appProgress = 0;
            lastDrawnChars = -1;
            lastAppFrame = -1;
            tabDonePause = 0;
            screenPulse = 1.0;
            monitorDirty = true;
          }
        } else if (isTypingApp) {
          if (typedChars < totalChars) {
            const burst = 0.75 + 0.45 * Math.sin(t * 2.9);
            const rate = mainMonitorTab === 3 ? 28 : 19 * burst;
            const prevWhole = Math.floor(typedChars);
            typedChars = Math.min(totalChars, typedChars + dt * rate);
            const nextWhole = Math.floor(typedChars);
            if (nextWhole !== prevWhole) {
              keystrokeSide = nextWhole % 2 === 0 ? -1 : 1;
              keystrokePulse = 1.0;
              lastDrawnChars = nextWhole;
              caretOn = true;
              monitorDirty = true;
            }
          } else {
            tabDonePause += dt;
            if (tabDonePause >= 1.5) {
              tabDonePause = 0;
              altTabActive = true;
              altTabTarget = (mainMonitorTab + 1) % MONITOR_APP_COUNT;
              altTabTimer = 0;
              screenPulse = 0.65;
              monitorDirty = true;
            }
          }
        } else {
          // Browser (1) or YouTube (2): smooth ~12fps canvas update for scrolling / Lo-Fi equalizer bars
          appProgress += dt;
          const appFrame = Math.floor(appProgress * 12);
          if (appFrame !== lastAppFrame) {
            lastAppFrame = appFrame;
            monitorDirty = true;
          }
          // After ~4.6s browsing or vibing on YouTube, Alt+Tab back into the next app!
          if (appProgress >= 4.6) {
            appProgress = 0;
            altTabActive = true;
            altTabTarget = (mainMonitorTab + 1) % MONITOR_APP_COUNT;
            altTabTimer = 0;
            screenPulse = 0.65;
            monitorDirty = true;
          }
        }
      } else {
        if (altTabActive) {
          altTabActive = false;
          altTabTimer = 0;
          monitorDirty = true;
        }
        // Keep YouTube live equalizer subtly playing even while sipping coffee or walking around!
        if (mainMonitorTab === 2) {
          appProgress += dt;
          const appFrame = Math.floor(appProgress * 10);
          if (appFrame !== lastAppFrame) {
            lastAppFrame = appFrame;
            monitorDirty = true;
          }
        }
      }

      keystrokePulse = Math.max(0, keystrokePulse - dt * 11);

      screenPulse = Math.max(0, screenPulse - dt * 2.8);
      screenGlow.intensity = (dark ? 2.2 : 1.3) + screenPulse * 0.55;

      // Idle cursor blink on VS Code & Terminal
      if (isTypingApp) {
        const bucket = Math.floor(t * 1.8);
        if (bucket !== lastCaretBucket) {
          lastCaretBucket = bucket;
          if (charState !== "typing" || typedChars >= totalChars || altTabActive) {
            caretOn = bucket % 2 === 0;
            monitorDirty = true;
          }
        }
      }

      if (monitorDirty) {
        redrawMainMonitor();
      }

      // Click-to-walk floor marker pulse fade
      if (markerAlpha > 0.01) {
        markerAlpha = Math.max(0, markerAlpha - dt * 1.25);
        walkMarkerMat.opacity = markerAlpha;
        const ms = 0.8 + (1 - markerAlpha) * 0.9;
        walkMarker.scale.set(ms, ms, 1);
      } else {
        walkMarkerMat.opacity = 0;
      }

      // Update living 3D developer state machine
      updateCharacter(t, dt);
    } else {
      root.position.y = 0;
    }

    // Seamless 360° interactive orbiting icons & geometric halo
    updateOrbitFloaters(t, dt, animated);

    // Shadows refresh every 3rd frame, and hold still while scrolling (the shadow pass re-draws every caster)
    frameNo++;
    if (!scrolling && frameNo % 3 === 0) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  };

  const syncLoop = () => {
    if (disposed) return;
    if (active && (animated || interactive)) {
      if (!rafId) {
        lastNow = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    } else {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      renderOnce();
    }
  };
  syncLoop();

  return {
    setTheme(nextDark: boolean) {
      dark = nextDark;
      hemi.intensity = dark ? 0.85 : 1.25;
      keyLight.intensity = dark ? 1.3 : 1.6;
      screenGlow.intensity = dark ? 2.2 : 1.3;
      matGlassAccent.emissiveIntensity = dark ? 0.45 : 0.22;
      matGlassAccent.opacity = dark ? 0.48 : 0.42;
      matWireCyan.opacity = dark ? 0.85 : 0.72;
      const blendMode = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
      outerBeamMat.uniforms.uDark.value = dark ? 1.0 : 0.0;
      outerBeamMat.blending = blendMode;
      outerBeamMat.needsUpdate = true;
      particleMat.blending = blendMode;
      particleMat.opacity = dark ? 0.92 : 0.85;
      particleMat.needsUpdate = true;
      applyAccentTheme();
      for (const entry of tileEntries) {
        drawCodeTileCanvas(entry.canvas, entry.label, dark, entry.aiIcon);
        entry.tex.needsUpdate = true;
      }
      renderOnce();
    },
    setIdentity(nextName: string, nextRole: string, nextPhotoUrl: string) {
      const short = shortNameOf(nextName);
      if (short !== currentName || nextRole !== currentRole) {
        currentName = short;
        currentRole = nextRole;
        redrawMonitors();
        renderOnce();
      }
      loadPhoto(nextPhotoUrl);
    },
    setFlags(nextAnimated: boolean, nextInteractive: boolean) {
      animated = nextAnimated;
      interactive = nextInteractive;
      if (!interactive) {
        hoverYaw = 0;
        hoverPitch = 0;
        dragYaw = 0;
      }
      syncLoop();
    },
    setActive(nextActive: boolean) {
      active = nextActive;
      syncLoop();
    },
    dispose() {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      resizeObserver.disconnect();
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onContainerPointerMove);
      container.removeEventListener("pointerup", endDrag);
      container.removeEventListener("pointercancel", endDrag);
      window.removeEventListener("pointermove", onWindowPointerMove);
      document.documentElement.removeEventListener("pointerleave", onDocumentLeave);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
