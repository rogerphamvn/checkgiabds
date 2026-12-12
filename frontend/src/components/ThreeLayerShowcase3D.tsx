import { useEffect, useRef, useState } from 'react';
import {
  ACESFilmicToneMapping,
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  ExtrudeGeometry,
  Group,
  LineSegments,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  RingGeometry,
  SRGBColorSpace,
  Scene,
  ShadowMaterial,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Layers, Pause, Play, Sparkles } from 'lucide-react';
import { useTheme } from '../lib/theme';

type LayerMode = 'auto' | 'stacked' | 'exploded' | 'satellite' | 'zoning' | 'price';

function roundedRectShape(w: number, h: number, r: number): Shape {
  const s = new Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Procedural Brushed Anodized Aluminum PBR map (bump + roughness) — zero external textures, crisp at 2x DPR */
function createBrushedMetalTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let y = 0; y < 512; y++) {
    const base = 112 + Math.floor(rand() * 32);
    ctx.fillStyle = `rgb(${base},${base},${base})`;
    ctx.fillRect(0, y, 512, 1);
    for (let k = 0; k < 6; k++) {
      const sx = Math.floor(rand() * 512);
      const sw = 40 + Math.floor(rand() * 180);
      const shade = 96 + Math.floor(rand() * 64);
      ctx.fillStyle = `rgba(${shade},${shade},${shade},0.45)`;
      ctx.fillRect(sx, y, sw, 1);
    }
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

/** Procedural Knurled Metal Grip bump map for precision side rotary wheel */
function createKnurledTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#404040';
  ctx.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += 6) {
    const g = ctx.createLinearGradient(x, 0, x + 6, 0);
    g.addColorStop(0, '#222222');
    g.addColorStop(0.5, '#f2f2f2');
    g.addColorStop(1, '#222222');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 6, 64);
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

/** Procedural High-DPI OLED Cadastral Display Texture (1024x640) */
function createOledDisplayTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 640;
  const ctx = c.getContext('2d')!;

  // Deep obsidian OLED background
  const bg = ctx.createLinearGradient(0, 0, 1024, 640);
  bg.addColorStop(0, '#07110E');
  bg.addColorStop(0.55, '#0B1A15');
  bg.addColorStop(1, '#081310');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 640);

  // Subtle architectural grid
  ctx.strokeStyle = 'rgba(61, 220, 151, 0.10)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x <= 1024; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 640);
    ctx.stroke();
  }
  for (let y = 0; y <= 640; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }

  // Stylized glowing river & arterial roads
  ctx.strokeStyle = 'rgba(72, 168, 255, 0.24)';
  ctx.lineWidth = 34;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-40, 490);
  ctx.bezierCurveTo(260, 410, 520, 520, 1060, 290);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 200, 94, 0.48)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(60, 140);
  ctx.lineTo(940, 540);
  ctx.moveTo(190, 580);
  ctx.lineTo(740, 110);
  ctx.stroke();

  // Glowing zoning parcels on screen
  const parcels: [number, number, number, number, string, string][] = [
    [130, 210, 165, 115, 'rgba(240, 106, 92, 0.28)', '#F06A5C'],
    [320, 195, 185, 130, 'rgba(245, 200, 94, 0.34)', '#F5C85E'],
    [530, 185, 175, 120, 'rgba(61, 220, 151, 0.28)', '#3DDC97'],
    [730, 210, 165, 105, 'rgba(154, 114, 242, 0.28)', '#A882FA'],
    [160, 355, 155, 110, 'rgba(61, 220, 151, 0.24)', '#3DDC97'],
    [345, 350, 210, 125, 'rgba(245, 200, 94, 0.26)', '#F5C85E'],
  ];
  for (const [x, y, w, h, fill, stroke] of parcels) {
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.stroke();
  }

  // Crisp OLED HUD header bar
  ctx.fillStyle = 'rgba(4, 11, 8, 0.86)';
  ctx.fillRect(0, 0, 1024, 86);
  ctx.fillStyle = '#3DDC97';
  ctx.beginPath();
  ctx.arc(46, 43, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '700 26px "Be Vietnam Pro", system-ui, sans-serif';
  ctx.fillStyle = '#F5FBF8';
  ctx.fillText('ĐỊNH GIÁ ĐẤT · 34 TỈNH/THÀNH', 72, 52);

  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillStyle = '#F5C85E';
  ctx.textAlign = 'right';
  ctx.fillText('110.765+ TIN · 573.821 ĐƯỜNG', 984, 52);
  ctx.textAlign = 'left';

  // Bottom live telemetry ribbon
  ctx.fillStyle = 'rgba(4, 11, 8, 0.84)';
  ctx.fillRect(0, 560, 1024, 80);
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillStyle = '#6BE8B2';
  ctx.fillText('ODT · ONT · CLN · TMD', 38, 608);
  ctx.fillStyle = '#FFE492';
  ctx.textAlign = 'right';
  ctx.fillText('CHECKGIABDS.ONLINE', 984, 608);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Procedural Top Segmented LED Power/Signal Bar */
function createLedBarTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#121619';
  ctx.fillRect(0, 0, 256, 32);
  const colors = ['#EF5350', '#F2744B', '#F59E0B', '#F5C85E', '#D4E157', '#66BB6A', '#3DDC97', '#3DDC97'];
  const segW = 24;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = colors[i];
    ctx.beginPath();
    ctx.roundRect(12 + i * 29, 5, segW, 22, 4);
    ctx.fill();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Procedural Precision Compass Dial Face */
function createDialFaceTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 126);
  grad.addColorStop(0, '#F5F4F0');
  grad.addColorStop(0.76, '#E4E2DC');
  grad.addColorStop(1, '#B8B7B2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Precision concentric machined rings
  ctx.strokeStyle = 'rgba(20, 28, 24, 0.14)';
  ctx.lineWidth = 2;
  for (const r of [56, 86, 110]) {
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 4-point tactile compass star in coral-gold
  ctx.fillStyle = '#E66A4A';
  ctx.beginPath();
  ctx.moveTo(128, 66);
  ctx.quadraticCurveTo(136, 118, 190, 128);
  ctx.quadraticCurveTo(136, 138, 128, 190);
  ctx.quadraticCurveTo(120, 138, 66, 128);
  ctx.quadraticCurveTo(120, 118, 128, 66);
  ctx.closePath();
  ctx.fill();

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/**
 * Tactile PBR Studio 3D Showcase — Industrial Craft Standard (RoomEnvironment IBL + ACESFilmic + PCFSoftShadow)
 * Tự động đồng bộ giữa Light Studio Cyclorama (nhôm bạc phay xước) & Dark Obsidian Studio (titan gunmetal).
 */
export default function ThreeLayerShowcase3D() {
  const { isLight } = useTheme();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<LayerMode>('auto');
  const playingRef = useRef(true);
  const lightRef = useRef(isLight);

  const [mode, setMode] = useState<LayerMode>('auto');
  const [playing, setPlaying] = useState(true);
  const [activePhase, setActivePhase] = useState<string>('Thiết bị 3D PBR · Vệ tinh · Quy hoạch · Lịch sử giá');
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  useEffect(() => {
    lightRef.current = isLight;
  }, [isLight]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const getSize = () => ({
      w: Math.max(300, el.clientWidth || 640),
      h: Math.max(260, el.clientHeight || 400),
    });

    const { w, h } = getSize();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    const scene = new Scene();
    const pmrem = new PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;

    const camera = new PerspectiveCamera(35, w / h, 0.1, 100);
    camera.position.set(5.4, 4.9, 6.9);
    camera.lookAt(0, 0.35, 0);

    // 3-point Studio Softbox Lighting Rig
    const ambient = new AmbientLight(0xffffff, 0.45);
    scene.add(ambient);

    const keyLight = new DirectionalLight(0xfff6e8, 2.35);
    keyLight.position.set(6.5, 9.5, 6.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.radius = 3.5;
    scene.add(keyLight);

    const rimLight = new DirectionalLight(0x9be7ff, 1.15);
    rimLight.position.set(-7.0, 5.2, -5.0);
    scene.add(rimLight);

    const fillLight = new PointLight(0xf5c85e, 1.4, 18);
    fillLight.position.set(-4.5, 2.8, 5.5);
    scene.add(fillLight);

    // Procedural PBR Textures
    const brushedTex = createBrushedMetalTexture();
    const knurlTex = createKnurledTexture();
    const oledTex = createOledDisplayTexture();
    const ledTex = createLedBarTexture();
    const dialTex = createDialFaceTexture();

    // Ground Contact Shadow Receiver
    const shadowPlane = new Mesh(
      new PlaneGeometry(18, 18),
      new ShadowMaterial({ opacity: isLight ? 0.18 : 0.38 }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.82;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    const root = new Group();
    scene.add(root);

    // =========================================================================
    // LAYER 0: TACTILE BRUSHED-ALUMINUM INDUSTRIAL CADASTRAL DECK
    // =========================================================================
    const deckGroup = new Group();
    root.add(deckGroup);

    const chassisMat = new MeshPhysicalMaterial({
      color: isLight ? 0xd2d4da : 0x26312d,
      metalness: 0.78,
      roughness: 0.30,
      roughnessMap: brushedTex,
      bumpMap: brushedTex,
      bumpScale: 0.012,
      clearcoat: 0.35,
      clearcoatRoughness: 0.24,
    });

    const accentTrimMat = new MeshPhysicalMaterial({
      color: isLight ? 0x2e4a62 : 0xcfa042,
      metalness: 0.72,
      roughness: 0.28,
      clearcoat: 0.4,
    });

    // Main chamfered aluminum body
    const bodyShape = roundedRectShape(5.2, 3.6, 0.34);
    const bodyGeo = new ExtrudeGeometry(bodyShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelSegments: 5,
      steps: 1,
      bevelSize: 0.07,
      bevelThickness: 0.07,
    });
    bodyGeo.rotateX(Math.PI / 2);
    const bodyMesh = new Mesh(bodyGeo, chassisMat);
    bodyMesh.position.y = 0.05;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    deckGroup.add(bodyMesh);

    // Recessed anodized mid-seam gasket around chassis perimeter
    const seamShape = roundedRectShape(5.26, 3.66, 0.35);
    const seamGeo = new ExtrudeGeometry(seamShape, { depth: 0.08, bevelEnabled: false });
    seamGeo.rotateX(Math.PI / 2);
    const seamMesh = new Mesh(seamGeo, accentTrimMat);
    seamMesh.position.y = -0.09;
    deckGroup.add(seamMesh);

    // Top recessed OLED screen frame + live glossy display
    const bezelGeo = new ExtrudeGeometry(roundedRectShape(3.55, 2.22, 0.16), {
      depth: 0.04,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.025,
      bevelThickness: 0.025,
    });
    bezelGeo.rotateX(Math.PI / 2);
    const bezelMesh = new Mesh(
      bezelGeo,
      new MeshStandardMaterial({ color: 0x111716, metalness: 0.4, roughness: 0.45 }),
    );
    bezelMesh.position.set(-0.56, 0.14, -0.30);
    deckGroup.add(bezelMesh);

    const screenMesh = new Mesh(
      new PlaneGeometry(3.38, 2.04),
      new MeshPhysicalMaterial({
        map: oledTex,
        emissiveMap: oledTex,
        emissive: new Color(0xffffff),
        emissiveIntensity: 0.52,
        roughness: 0.06,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
      }),
    );
    screenMesh.rotation.x = -Math.PI / 2;
    screenMesh.position.set(-0.56, 0.172, -0.30);
    deckGroup.add(screenMesh);

    // Top segmented glowing LED spectrum bar (echoing Pocket Arcade signature detail)
    const ledMesh = new Mesh(
      new BoxGeometry(1.12, 0.045, 0.13),
      new MeshStandardMaterial({
        map: ledTex,
        emissiveMap: ledTex,
        emissive: new Color(0xffffff),
        emissiveIntensity: 0.9,
        roughness: 0.2,
      }),
    );
    ledMesh.position.set(1.62, 0.135, -1.42);
    deckGroup.add(ledMesh);

    // 3 Tactile Beveled Pill Keys (ODT Coral · CLN Sage · TMD Violet)
    const keyDefs: { x: number; color: number }[] = [
      { x: -1.55, color: 0xf06a5c },
      { x: -0.70, color: 0x9b72f2 },
      { x: 0.15, color: 0x99de4c },
    ];
    const pillKeys: Mesh[] = [];
    const pillGeo = new ExtrudeGeometry(roundedRectShape(0.62, 0.28, 0.12), {
      depth: 0.09,
      bevelEnabled: true,
      bevelSegments: 4,
      bevelSize: 0.028,
      bevelThickness: 0.028,
    });
    pillGeo.rotateX(Math.PI / 2);
    for (const kd of keyDefs) {
      const km = new Mesh(
        pillGeo,
        new MeshPhysicalMaterial({
          color: kd.color,
          roughness: 0.44,
          metalness: 0.05,
          clearcoat: 0.28,
          clearcoatRoughness: 0.3,
        }),
      );
      km.position.set(kd.x, 0.21, 1.24);
      km.castShadow = true;
      km.receiveShadow = true;
      deckGroup.add(km);
      pillKeys.push(km);
    }

    // Large Precision Rotary Jog Dial (lower-right, machined metal collar + compass star face)
    const dialGroup = new Group();
    dialGroup.position.set(1.72, 0.15, 0.96);
    deckGroup.add(dialGroup);

    const dialOuter = new Mesh(
      new CylinderGeometry(0.56, 0.60, 0.20, 48),
      new MeshPhysicalMaterial({
        color: 0x1a1e22,
        metalness: 0.55,
        roughness: 0.35,
        bumpMap: knurlTex,
        bumpScale: 0.022,
        clearcoat: 0.25,
      }),
    );
    dialOuter.castShadow = true;
    dialOuter.receiveShadow = true;
    dialGroup.add(dialOuter);

    const dialRim = new Mesh(
      new CylinderGeometry(0.50, 0.52, 0.22, 48),
      new MeshPhysicalMaterial({
        color: 0xe6e7ec,
        metalness: 0.92,
        roughness: 0.18,
        clearcoat: 0.6,
      }),
    );
    dialGroup.add(dialRim);

    const dialFace = new Mesh(
      new CylinderGeometry(0.45, 0.45, 0.232, 48),
      new MeshPhysicalMaterial({
        map: dialTex,
        roughness: 0.22,
        metalness: 0.12,
        clearcoat: 0.7,
      }),
    );
    dialGroup.add(dialFace);

    // Side Knurled Metallic Thumbwheel (left edge — signature hardware silhouette)
    const sideWheel = new Mesh(
      new CylinderGeometry(0.24, 0.24, 0.22, 36),
      new MeshPhysicalMaterial({
        color: 0x3b4046,
        metalness: 0.88,
        roughness: 0.24,
        bumpMap: knurlTex,
        bumpScale: 0.03,
      }),
    );
    sideWheel.rotation.z = Math.PI / 2;
    sideWheel.position.set(-2.72, -0.08, -0.35);
    sideWheel.castShadow = true;
    deckGroup.add(sideWheel);

    // Side Machined Vent Slots + Coral Accent Rocker Switch (left edge)
    const ventMat = new MeshStandardMaterial({ color: 0x101417, roughness: 0.85, metalness: 0.2 });
    for (let i = 0; i < 7; i++) {
      const vent = new Mesh(new BoxGeometry(0.05, 0.14, 0.055), ventMat);
      vent.position.set(-2.66, -0.06, -1.25 + i * 0.105);
      deckGroup.add(vent);
    }
    const sideSwitch = new Mesh(
      new BoxGeometry(0.09, 0.12, 0.52),
      new MeshPhysicalMaterial({ color: 0xec5a45, roughness: 0.42, clearcoat: 0.25 }),
    );
    sideSwitch.position.set(-2.68, -0.07, 0.58);
    deckGroup.add(sideSwitch);

    // Bottom Anodized Cartridge Module ("34 TỈNH · 2026")
    const cartGeo = new ExtrudeGeometry(roundedRectShape(1.18, 0.36, 0.10), {
      depth: 0.16,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.02,
      bevelThickness: 0.02,
    });
    cartGeo.rotateX(Math.PI / 2);
    const cartMesh = new Mesh(
      cartGeo,
      new MeshPhysicalMaterial({ color: 0xd14358, roughness: 0.38, metalness: 0.18, clearcoat: 0.35 }),
    );
    cartMesh.position.set(0.32, -0.02, 1.94);
    cartMesh.castShadow = true;
    deckGroup.add(cartMesh);

    // 4 Corner Machined Rivets
    const rivetGeo = new CylinderGeometry(0.055, 0.055, 0.03, 18);
    const rivetMat = new MeshStandardMaterial({ color: 0x9aa2a9, metalness: 0.92, roughness: 0.2 });
    for (const [rx, rz] of [
      [-2.34, -1.54],
      [2.34, -1.54],
      [-2.34, 1.54],
      [2.34, 1.54],
    ]) {
      const rv = new Mesh(rivetGeo, rivetMat);
      rv.position.set(rx, 0.125, rz);
      deckGroup.add(rv);
    }

    // =========================================================================
    // LAYER 1: FLOATING CLEARCOAT GLASS SATELLITE / CADASTRAL PLATE
    // =========================================================================
    const layer1 = new Group();
    layer1.position.set(-0.56, 0.42, -0.30);
    root.add(layer1);

    const glassPlate = new Mesh(
      new BoxGeometry(3.42, 0.035, 2.08),
      new MeshPhysicalMaterial({
        color: 0x1a5e44,
        transparent: true,
        opacity: 0.24,
        roughness: 0.06,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
      }),
    );
    layer1.add(glassPlate);

    const plateEdge = new LineSegments(
      new EdgesGeometry(new BoxGeometry(3.42, 0.036, 2.08)),
      new LineBasicMaterial({ color: 0xf5c85e, transparent: true, opacity: 0.65 }),
    );
    layer1.add(plateEdge);

    // =========================================================================
    // LAYER 2: 12 CHAMFERED TACTILE 3D ZONING PARCEL BLOCKS + LASER SCANNER
    // =========================================================================
    const layer2 = new Group();
    layer2.position.set(-0.56, 0.85, -0.30);
    root.add(layer2);

    const parcelSpecs: { x: number; z: number; w: number; d: number; h: number; color: number }[] = [
      { x: -1.16, z: -0.52, w: 0.64, d: 0.54, h: 0.28, color: 0xf06a5c }, // ODT
      { x: -0.38, z: -0.52, w: 0.72, d: 0.56, h: 0.42, color: 0xf5c85e }, // ODT Prime
      { x: 0.44, z: -0.54, w: 0.68, d: 0.52, h: 0.32, color: 0x3ddc97 },  // CLN
      { x: 1.18, z: -0.52, w: 0.58, d: 0.54, h: 0.36, color: 0x9b72f2 },  // TMD
      { x: -1.12, z: 0.12, w: 0.68, d: 0.48, h: 0.24, color: 0x3ddc97 },
      { x: -0.34, z: 0.14, w: 0.76, d: 0.52, h: 0.48, color: 0xf2a74b },  // Center Hero Parcel
      { x: 0.48, z: 0.12, w: 0.66, d: 0.48, h: 0.26, color: 0xf06a5c },
      { x: 1.16, z: 0.14, w: 0.56, d: 0.50, h: 0.22, color: 0x99de4c },
      { x: -0.76, z: 0.68, w: 0.84, d: 0.38, h: 0.20, color: 0x9b72f2 },
      { x: 0.20, z: 0.68, w: 0.88, d: 0.38, h: 0.30, color: 0xf5c85e },
      { x: 1.06, z: 0.68, w: 0.62, d: 0.38, h: 0.22, color: 0x3ddc97 },
    ];

    const parcelMeshes: Mesh[] = [];
    for (const ps of parcelSpecs) {
      const pGeo = new ExtrudeGeometry(roundedRectShape(ps.w, ps.d, 0.08), {
        depth: ps.h,
        bevelEnabled: true,
        bevelSegments: 4,
        bevelSize: 0.025,
        bevelThickness: 0.025,
      });
      pGeo.rotateX(-Math.PI / 2);
      const pm = new Mesh(
        pGeo,
        new MeshPhysicalMaterial({
          color: ps.color,
          roughness: 0.34,
          metalness: 0.10,
          clearcoat: 0.48,
          clearcoatRoughness: 0.16,
        }),
      );
      pm.position.set(ps.x, 0, ps.z);
      pm.castShadow = true;
      pm.receiveShadow = true;
      layer2.add(pm);
      parcelMeshes.push(pm);
    }

    // Precision Laser Survey Scan Bar
    const scanBar = new Mesh(
      new BoxGeometry(3.38, 0.024, 0.045),
      new MeshBasicMaterial({ color: 0x5cf5b2, transparent: true, opacity: 0.88 }),
    );
    scanBar.position.set(0, 0.35, 0);
    layer2.add(scanBar);

    // =========================================================================
    // LAYER 3: 3D SCULPTED PRICE RIBBONS (P90 / TRUNG VỊ / P10) + TARGET PIN
    // =========================================================================
    const layer3 = new Group();
    layer3.position.set(-0.56, 1.55, -0.30);
    root.add(layer3);

    const makeRibbon = (pts: [number, number, number][], color: number, radius: number) => {
      const curve = new CatmullRomCurve3(pts.map(([x, y, z]) => new Vector3(x, y, z)));
      const tube = new Mesh(
        new TubeGeometry(curve, 64, radius, 14, false),
        new MeshPhysicalMaterial({
          color,
          roughness: 0.18,
          metalness: 0.22,
          clearcoat: 0.9,
          emissive: new Color(color),
          emissiveIntensity: 0.25,
        }),
      );
      tube.castShadow = true;
      return tube;
    };

    layer3.add(
      makeRibbon(
        [
          [-1.45, 0.28, -0.45],
          [-0.75, 0.42, -0.32],
          [-0.05, 0.56, -0.25],
          [0.68, 0.64, -0.35],
          [1.42, 0.78, -0.42],
        ],
        0xa882fa,
        0.042,
      ),
    );
    layer3.add(
      makeRibbon(
        [
          [-1.45, 0.12, 0.02],
          [-0.75, 0.24, 0.08],
          [-0.05, 0.34, 0.04],
          [0.68, 0.44, 0.06],
          [1.42, 0.56, 0.0],
        ],
        0x3ddc97,
        0.052,
      ),
    );
    layer3.add(
      makeRibbon(
        [
          [-1.45, -0.04, 0.48],
          [-0.75, 0.04, 0.44],
          [-0.05, 0.12, 0.48],
          [0.68, 0.18, 0.42],
          [1.42, 0.26, 0.46],
        ],
        0xf5c85e,
        0.038,
      ),
    );

    // Floating Precision 3D Survey Pin + Radar Ring
    const pinGroup = new Group();
    pinGroup.position.set(-0.34, 0.34, 0.14);
    layer3.add(pinGroup);

    const pinHead = new Mesh(
      new SphereGeometry(0.16, 28, 28),
      new MeshPhysicalMaterial({
        color: 0xf5c85e,
        metalness: 0.85,
        roughness: 0.16,
        clearcoat: 1.0,
      }),
    );
    pinHead.position.y = 0.22;
    pinHead.castShadow = true;
    pinGroup.add(pinHead);

    const pinStem = new Mesh(
      new CylinderGeometry(0.025, 0.008, 0.28, 16),
      new MeshStandardMaterial({ color: 0xe8b44a, metalness: 0.9, roughness: 0.2 }),
    );
    pinStem.position.y = 0.04;
    pinGroup.add(pinStem);

    const radarRing = new Mesh(
      new RingGeometry(0.24, 0.30, 48),
      new MeshBasicMaterial({ color: 0x3ddc97, side: DoubleSide, transparent: true, opacity: 0.8 }),
    );
    radarRing.rotation.x = -Math.PI / 2;
    radarRing.position.y = -0.10;
    pinGroup.add(radarRing);

    // =========================================================================
    // INTERACTIVE DRAG-TO-ORBIT WITH SPRING DAMPING
    // =========================================================================
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let targetRotY = -0.22;
    let targetRotX = 0.06;
    let curRotY = targetRotY;
    let curRotX = targetRotX;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      targetRotY = Math.max(-1.1, Math.min(1.1, targetRotY + dx * 0.0075));
      targetRotX = Math.max(-0.42, Math.min(0.45, targetRotX + dy * 0.0055));
    };
    const onUp = () => {
      dragging = false;
    };

    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointercancel', onUp);

    const onResize = () => {
      const s = getSize();
      camera.aspect = s.w / s.h;
      camera.updateProjectionMatrix();
      renderer.setSize(s.w, s.h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(el);

    // Animation loop
    let raf = 0;
    let t = 0;
    let lastTs = performance.now();
    let lastLabel = '';

    const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (playingRef.current) t += dt;

      // Sync theme PBR chassis & shadow seamlessly without remounting WebGL
      const lightNow = lightRef.current;
      const targetBodyColor = lightNow ? 0xd5d7dd : 0x26312d;
      const targetTrimColor = lightNow ? 0x2e4a62 : 0xd4a442;
      chassisMat.color.lerp(new Color(targetBodyColor), 0.08);
      accentTrimMat.color.lerp(new Color(targetTrimColor), 0.08);
      (shadowPlane.material as ShadowMaterial).opacity = lerp(
        (shadowPlane.material as ShadowMaterial).opacity,
        lightNow ? 0.19 : 0.38,
        0.08,
      );

      // Compute layer spacing by active mode
      let y1 = 0.42;
      let y2 = 0.85;
      let y3 = 1.62;
      let label = 'Thiết bị PBR 3D · Vệ tinh · Quy hoạch · Giá';

      const m = modeRef.current;
      if (m === 'auto') {
        const cycle = t % 12;
        if (cycle < 3.5) {
          y1 = 0.24;
          y2 = 0.36;
          y3 = 1.05;
          label = 'Chồng khớp · Dữ liệu địa chính 34 tỉnh';
        } else if (cycle < 7.5) {
          y1 = 0.56;
          y2 = 1.12;
          y3 = 1.98;
          label = 'Tách 3 lớp · Vệ tinh → Quy hoạch → Sóng giá';
        } else {
          y1 = 0.36;
          y2 = 0.82;
          y3 = 1.72;
          label = 'Biên độ 3 đường · P90 / Trung vị / P10';
        }
      } else if (m === 'stacked') {
        y1 = 0.22;
        y2 = 0.34;
        y3 = 0.98;
        label = 'Chồng khớp trực tiếp trên thiết bị địa chính';
      } else if (m === 'exploded') {
        y1 = 0.62;
        y2 = 1.24;
        y3 = 2.12;
        label = 'Tách 3 lớp kiến trúc dữ liệu 3D PBR';
      } else if (m === 'satellite') {
        y1 = 0.48;
        y2 = 1.55;
        y3 = 2.35;
        label = 'Lớp 1 · Nền vệ tinh & lưới giao thông';
      } else if (m === 'zoning') {
        y1 = 0.34;
        y2 = 0.82;
        y3 = 2.25;
        label = 'Lớp 2 · 5.070 lớp quy hoạch & 32,8M thửa đất';
      } else if (m === 'price') {
        y1 = 0.26;
        y2 = 0.56;
        y3 = 1.38;
        label = 'Lớp 3 · Biểu đồ 3 đường (P90 · Trung vị · P10)';
      }

      if (label !== lastLabel) {
        lastLabel = label;
        setActivePhase(label);
      }

      layer1.position.y = lerp(layer1.position.y, y1, 0.09);
      layer2.position.y = lerp(layer2.position.y, y2, 0.09);
      layer3.position.y = lerp(layer3.position.y, y3, 0.09);

      // Gentle idle showcase rotation + spring damping
      const autoSpin = !dragging && playingRef.current ? Math.sin(t * 0.48) * 0.24 : 0;
      curRotY = lerp(curRotY, targetRotY + autoSpin, 0.08);
      curRotX = lerp(curRotX, targetRotX + Math.sin(t * 0.65) * 0.03, 0.08);
      root.rotation.y = curRotY;
      root.rotation.x = curRotX;
      root.position.y = Math.sin(t * 1.1) * 0.06;

      // Tactile micro-animations: rotary dial spin, pill key press pulse, laser sweep, pin bob
      dialGroup.rotation.y = Math.sin(t * 0.9) * 0.45;
      sideWheel.rotation.x = t * 0.7;
      pillKeys.forEach((pk, idx) => {
        const pulse = Math.max(0, Math.sin(t * 2.2 - idx * 1.4));
        pk.position.y = 0.21 - pulse * 0.035;
      });
      scanBar.position.z = Math.sin(t * 1.35) * 0.92;
      pinGroup.position.y = 0.34 + Math.sin(t * 2.4) * 0.07;
      const ringScale = 0.85 + ((t * 0.9) % 1) * 0.65;
      radarRing.scale.set(ringScale, ringScale, 1);
      (radarRing.material as MeshBasicMaterial).opacity = Math.max(0.05, 0.85 - ((t * 0.9) % 1) * 0.8);

      parcelMeshes.forEach((pm, idx) => {
        pm.scale.y = 0.92 + Math.sin(t * 1.8 + idx * 0.5) * 0.08;
      });

      renderer.render(scene, camera);
    };

    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointercancel', onUp);
      brushedTex.dispose();
      knurlTex.dispose();
      oledTex.dispose();
      ledTex.dispose();
      dialTex.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  const MODES: { key: LayerMode; label: string }[] = [
    { key: 'auto', label: 'Tự động' },
    { key: 'exploded', label: 'Tách 3 lớp' },
    { key: 'stacked', label: 'Chồng khớp' },
    { key: 'satellite', label: 'Vệ tinh' },
    { key: 'zoning', label: 'Quy hoạch' },
    { key: 'price', label: 'Lịch sử giá' },
  ];

  return (
    <div
      className="relative rounded-2xl overflow-hidden border transition-colors duration-300"
      style={{
        borderColor: isLight ? 'rgba(15, 28, 22, 0.12)' : 'rgba(232, 180, 74, 0.25)',
        background: isLight
          ? 'radial-gradient(circle at 50% 32%, #F5F4F8 0%, #DFDFE6 68%, #CFD0D8 100%)'
          : 'radial-gradient(circle at 50% 30%, #132720 0%, #09130F 65%, #050A08 100%)',
        boxShadow: isLight
          ? '0 22px 48px -28px rgba(15, 28, 22, 0.24), inset 0 1px 0 rgba(255,255,255,0.85)'
          : '0 26px 64px -32px rgba(0, 0, 0, 0.96), inset 0 1px 0 rgba(255,255,255,0.06)',
      }}
    >
      {/* Header badge overlay */}
      <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md border"
          style={{
            background: isLight ? 'rgba(255,255,255,0.78)' : 'rgba(7,15,12,0.72)',
            borderColor: isLight ? 'rgba(15,28,22,0.12)' : 'rgba(232,180,74,0.34)',
            color: isLight ? '#182A22' : '#F5CE7A',
          }}
        >
          <Sparkles className="w-3 h-3" /> 3D PBR Studio · Kéo xoay để xem
        </span>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className="pointer-events-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md border transition-transform active:scale-95"
          style={{
            background: isLight ? 'rgba(255,255,255,0.82)' : 'rgba(7,15,12,0.75)',
            borderColor: isLight ? 'rgba(15,28,22,0.14)' : 'rgba(255,255,255,0.14)',
            color: isLight ? '#16251E' : '#DCE7E1',
          }}
        >
          {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          {playing ? 'Đang chạy 3D' : 'Tạm dừng'}
        </button>
      </div>

      {/* 3D WebGL Canvas Stage */}
      {webglFailed ? (
        <div className="h-[310px] sm:h-[360px] flex items-center justify-center p-6 text-center text-sm text-mist-400">
          Trình duyệt chưa hỗ trợ WebGL 3D. Vui lòng bật tăng tốc phần cứng để xem mô hình tương tác.
        </div>
      ) : (
        <div
          ref={mountRef}
          className="w-full h-[310px] sm:h-[370px] cursor-grab active:cursor-grabbing select-none touch-none"
          aria-label="Mô hình thiết bị định giá địa chính 3D PBR tương tác"
        />
      )}

      {/* Footer status & mode switcher */}
      <div
        className="px-3.5 py-2.5 border-t backdrop-blur-md space-y-2"
        style={{
          background: isLight ? 'rgba(255, 255, 255, 0.78)' : 'rgba(6, 12, 9, 0.82)',
          borderColor: isLight ? 'rgba(15, 28, 22, 0.09)' : 'rgba(255, 255, 255, 0.08)',
        }}
      >
        <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: isLight ? '#0B7A4B' : '#6BE8B2' }}>
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{activePhase}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {MODES.map((it) => {
            const active = mode === it.key;
            return (
              <button
                key={it.key}
                type="button"
                onClick={() => setMode(it.key)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all border"
                style={{
                  background: active
                    ? isLight
                      ? '#10221A'
                      : 'rgba(232, 180, 74, 0.2)'
                    : isLight
                      ? 'rgba(15, 28, 22, 0.05)'
                      : 'rgba(255, 255, 255, 0.05)',
                  borderColor: active
                    ? isLight
                      ? '#10221A'
                      : 'rgba(232, 180, 74, 0.5)'
                    : isLight
                      ? 'rgba(15, 28, 22, 0.10)'
                      : 'rgba(255, 255, 255, 0.09)',
                  color: active ? (isLight ? '#FFFFFF' : '#F5CE7A') : isLight ? '#384D42' : '#98AFA4',
                }}
              >
                {it.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
