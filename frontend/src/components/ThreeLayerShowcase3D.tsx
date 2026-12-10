import { useEffect, useRef, useState } from 'react';
import {
  AdditiveBlending,
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  ExtrudeGeometry,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  RingGeometry,
  Scene,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { Layers, Pause, Play, Sparkles } from 'lucide-react';

type LayerMode = 'auto' | 'stacked' | 'exploded' | 'satellite' | 'zoning' | 'price';

/**
 * Interactive 3D Three.js Architectural Motion Graphic (3Dviz Pro Max)
 * 3 lớp dữ liệu chồng khớp trực quan:
 *  - Nền địa hình obsidian nổi khối
 *  - Lớp 1: Vệ tinh & lưới giao thông vàng champagne + dòng dữ liệu chuyển động
 *  - Lớp 2: 16 lô đất quy hoạch 3D phát sáng (ODT / ONT / CLN / TMD) kèm tia quét địa chính
 *  - Lớp 3: Biểu đồ 3 đường (P90 / Trung vị / P10) nổi 3D + vòng radar định giá xoay liên tục
 */
export default function ThreeLayerShowcase3D() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<LayerMode>('auto');
  const playingRef = useRef(true);

  const [mode, setMode] = useState<LayerMode>('auto');
  const [playing, setPlaying] = useState(true);
  const [activePhase, setActivePhase] = useState<string>('Vệ tinh · Quy hoạch · Lịch sử giá');
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 560, container.clientHeight || 420);
    renderer.setClearColor(0x000000, 0);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const scene = new Scene();
    const camera = new PerspectiveCamera(35, (container.clientWidth || 560) / (container.clientHeight || 420), 0.1, 100);
    camera.position.set(6.5, 4.9, 6.6);
    camera.lookAt(0, 0.92, 0);

    // Hệ thống chiếu sáng studio Obsidian-Emerald + Champagne Gold
    const ambient = new AmbientLight(0x88b8a4, 0.9);
    scene.add(ambient);

    const keyLight = new DirectionalLight(0xfff1d6, 2.2);
    keyLight.position.set(6, 10, 5);
    scene.add(keyLight);

    const rimEmerald = new DirectionalLight(0x3ddc97, 1.5);
    rimEmerald.position.set(-7, 4, -5);
    scene.add(rimEmerald);

    const goldGlow = new PointLight(0xe8b44a, 2.4, 14);
    goldGlow.position.set(1.2, 2.4, 1.8);
    scene.add(goldGlow);

    const jadeGlow = new PointLight(0x3ddc97, 1.8, 12);
    jadeGlow.position.set(-1.6, 1.6, -1.2);
    scene.add(jadeGlow);

    const root = new Group();
    scene.add(root);

    const S = 3.2; // kích thước bản đồ vuông 3.2 x 3.2
    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    // =========================================================================
    // LAYER 0: Đế địa hình Obsidian 3D nổi khối
    // =========================================================================
    const baseGroup = new Group();
    root.add(baseGroup);

    const plinthGeo = track(new BoxGeometry(S, 0.34, S));
    const plinthMat = track(
      new MeshStandardMaterial({
        color: 0x0c1612,
        roughness: 0.72,
        metalness: 0.25,
      }),
    );
    const plinth = new Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.17;
    baseGroup.add(plinth);

    // Mặt địa hình nhấp nhô (núi + thung lũng sông)
    const terrainGeo = track(new PlaneGeometry(S * 0.98, S * 0.98, 36, 36));
    terrainGeo.rotateX(-Math.PI / 2);
    const tPos = terrainGeo.attributes.position as BufferAttribute;
    for (let i = 0; i < tPos.count; i += 1) {
      const x = tPos.getX(i);
      const z = tPos.getZ(i);
      const ridge = Math.sin(x * 1.9 + 0.5) * Math.cos(z * 1.6 - 0.3) * 0.14;
      const river = Math.exp(-Math.pow((x - Math.sin(z * 1.4) * 0.45) * 2.4, 2)) * -0.11;
      const corner = Math.max(0, (Math.hypot(x, z) - 0.9) * 0.1);
      tPos.setY(i, 0.06 + ridge + river + corner);
    }
    terrainGeo.computeVertexNormals();
    const terrainMat = track(
      new MeshStandardMaterial({
        color: 0x13261e,
        roughness: 0.62,
        metalness: 0.35,
        flatShading: true,
      }),
    );
    const terrainMesh = new Mesh(terrainGeo, terrainMat);
    baseGroup.add(terrainMesh);

    const plinthEdge = track(new EdgesGeometry(plinthGeo));
    const plinthLines = new LineSegments(
      plinthEdge,
      track(new LineBasicMaterial({ color: 0x3ddc97, transparent: true, opacity: 0.28 })),
    );
    plinthLines.position.y = -0.17;
    baseGroup.add(plinthLines);

    // Helper dựng tấm kính viền phát sáng
    const makeGlassPlate = (accentHex: number, opacity = 0.2) => {
      const g = new Group();
      const plateGeo = track(new BoxGeometry(S, 0.045, S));
      const plateMat = track(
        new MeshPhysicalMaterial({
          color: 0x10251c,
          emissive: accentHex,
          emissiveIntensity: 0.08,
          transparent: true,
          opacity,
          roughness: 0.18,
          metalness: 0.15,
        }),
      );
      const mesh = new Mesh(plateGeo, plateMat);
      g.add(mesh);

      const edges = new LineSegments(
        track(new EdgesGeometry(plateGeo)),
        track(new LineBasicMaterial({ color: accentHex, transparent: true, opacity: 0.55 })),
      );
      g.add(edges);
      return { group: g, plateMat };
    };

    // =========================================================================
    // LAYER 1: Vệ tinh & Mạng lưới giao thông vàng Champagne + Hạt sáng chuyển động
    // =========================================================================
    const satPlate = makeGlassPlate(0xe8b44a, 0.22);
    const satGroup = satPlate.group;
    root.add(satGroup);

    const roadMat = track(new LineBasicMaterial({ color: 0xe8b44a, transparent: true, opacity: 0.72 }));
    const subRoadMat = track(new LineBasicMaterial({ color: 0x3ddc97, transparent: true, opacity: 0.32 }));

    const roadCurves: CatmullRomCurve3[] = [];
    // Các trục đường chính cong mượt
    const mainRoads: [number, number][][] = [
      [[-1.4, -1.2], [-0.4, -0.5], [0.5, 0.2], [1.4, 1.15]],
      [[-1.4, 0.7], [-0.3, 0.35], [0.6, -0.3], [1.4, -1.1]],
      [[-0.85, -1.45], [-0.45, -0.2], [-0.15, 0.7], [0.15, 1.45]],
      [[0.75, -1.45], [0.55, -0.35], [0.95, 0.5], [1.25, 1.45]],
    ];
    for (const pts of mainRoads) {
      const curve = new CatmullRomCurve3(pts.map(([x, z]) => new Vector3(x, 0.04, z)));
      roadCurves.push(curve);
      const lGeo = track(new BufferGeometry().setFromPoints(curve.getPoints(32)));
      satGroup.add(new Line(lGeo, roadMat));
    }
    // Lưới địa chính phụ
    for (let k = -1.2; k <= 1.21; k += 0.4) {
      const g1 = track(new BufferGeometry().setFromPoints([new Vector3(-1.45, 0.032, k), new Vector3(1.45, 0.032, k)]));
      const g2 = track(new BufferGeometry().setFromPoints([new Vector3(k, 0.032, -1.45), new Vector3(k, 0.032, 1.45)]));
      satGroup.add(new Line(g1, subRoadMat));
      satGroup.add(new Line(g2, subRoadMat));
    }

    // Các hạt dữ liệu di chuyển dọc theo trục đường
    const movers: { mesh: Mesh; curveIdx: number; offset: number; speed: number }[] = [];
    const moverGeo = track(new SphereGeometry(0.036, 10, 10));
    const moverMat = track(new MeshBasicMaterial({ color: 0xffe49e }));
    for (let i = 0; i < 12; i += 1) {
      const m = new Mesh(moverGeo, moverMat);
      satGroup.add(m);
      movers.push({ mesh: m, curveIdx: i % roadCurves.length, offset: (i * 0.27) % 1, speed: 0.14 + (i % 3) * 0.04 });
    }

    // =========================================================================
    // LAYER 2: 16 Lô đất Quy hoạch 3D phát sáng (ODT · ONT · CLN · TMD) + Tia quét
    // =========================================================================
    const zonePlate = makeGlassPlate(0x3ddc97, 0.17);
    const zoneGroup = zonePlate.group;
    root.add(zoneGroup);

    type ParcelObj = { mesh: Mesh; mat: MeshPhysicalMaterial; baseY: number; cx: number; cz: number; baseEmissive: number };
    const parcels: ParcelObj[] = [];
    const parcelDefs: { x: number; z: number; w: number; d: number; h: number; color: number }[] = [
      // ODT — Vàng Champagne (đất ở đô thị)
      { x: -0.95, z: -0.85, w: 0.52, d: 0.44, h: 0.22, color: 0xe8b44a },
      { x: -0.25, z: -0.85, w: 0.56, d: 0.42, h: 0.28, color: 0xf2c86e },
      { x: -0.9, z: -0.18, w: 0.58, d: 0.52, h: 0.24, color: 0xe8b44a },
      { x: -0.15, z: -0.15, w: 0.54, d: 0.54, h: 0.34, color: 0xf2c86e },
      // ONT — Ngọc bích (đất ở nông thôn)
      { x: 0.58, z: -0.82, w: 0.58, d: 0.48, h: 0.19, color: 0x3ddc97 },
      { x: 0.56, z: -0.12, w: 0.56, d: 0.54, h: 0.26, color: 0x5ce8ae },
      { x: -0.2, z: 0.58, w: 0.56, d: 0.5, h: 0.22, color: 0x3ddc97 },
      { x: 0.55, z: 0.58, w: 0.52, d: 0.5, h: 0.2, color: 0x22b87a },
      // CLN / NN — Xanh ngọc sâu
      { x: -0.95, z: 0.58, w: 0.55, d: 0.52, h: 0.14, color: 0x1e8f60 },
      { x: -0.95, z: 1.15, w: 0.58, d: 0.34, h: 0.12, color: 0x22b87a },
      { x: -0.18, z: 1.15, w: 0.62, d: 0.34, h: 0.15, color: 0x2ea877 },
      // TMD / SKC — Tím thạch anh
      { x: 1.15, z: -0.82, w: 0.34, d: 0.5, h: 0.26, color: 0xb8a3d1 },
      { x: 1.15, z: -0.12, w: 0.34, d: 0.56, h: 0.32, color: 0xc9b3e3 },
      { x: 1.12, z: 0.6, w: 0.38, d: 0.48, h: 0.24, color: 0xa188c2 },
      { x: 0.62, z: 1.14, w: 0.72, d: 0.34, h: 0.18, color: 0xb8a3d1 },
    ];

    for (const pd of parcelDefs) {
      const sh = new Shape();
      const hw = pd.w / 2;
      const hd = pd.d / 2;
      const r = 0.045;
      sh.moveTo(-hw + r, -hd);
      sh.lineTo(hw - r, -hd);
      sh.quadraticCurveTo(hw, -hd, hw, -hd + r);
      sh.lineTo(hw, hd - r);
      sh.quadraticCurveTo(hw, hd, hw - r, hd);
      sh.lineTo(-hw + r, hd);
      sh.quadraticCurveTo(-hw, hd, -hw, hd - r);
      sh.lineTo(-hw, -hd + r);
      sh.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

      const exGeo = track(
        new ExtrudeGeometry(sh, { depth: pd.h, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.015, bevelSegments: 2 }),
      );
      exGeo.rotateX(-Math.PI / 2);

      const mat = track(
        new MeshPhysicalMaterial({
          color: pd.color,
          emissive: pd.color,
          emissiveIntensity: 0.24,
          transparent: true,
          opacity: 0.78,
          roughness: 0.22,
          metalness: 0.1,
        }),
      );
      const m = new Mesh(exGeo, mat);
      m.position.set(pd.x, 0.04, pd.z);
      zoneGroup.add(m);

      const edge = new LineSegments(
        track(new EdgesGeometry(exGeo, 28)),
        track(new LineBasicMaterial({ color: pd.color, transparent: true, opacity: 0.85 })),
      );
      m.add(edge);

      parcels.push({ mesh: m, mat, baseY: 0.04, cx: pd.x, cz: pd.z, baseEmissive: 0.24 });
    }

    // Thanh tia quét địa chính chạy ngang qua lớp quy hoạch
    const scanBarGeo = track(new BoxGeometry(0.035, 0.38, S * 0.94));
    const scanBarMat = track(
      new MeshBasicMaterial({
        color: 0x6be8b2,
        transparent: true,
        opacity: 0.42,
        blending: AdditiveBlending,
      }),
    );
    const scanBar = new Mesh(scanBarGeo, scanBarMat);
    scanBar.position.set(0, 0.2, 0);
    zoneGroup.add(scanBar);

    // =========================================================================
    // LAYER 3: Biểu đồ 3 đường biên độ giá 3D + Vòng Radar định giá xoay
    // =========================================================================
    const pricePlate = makeGlassPlate(0xe8b44a, 0.15);
    const priceGroup = pricePlate.group;
    root.add(priceGroup);

    // Vòng radar đồng tâm trên mặt kính trên cùng
    const radarGroup = new Group();
    radarGroup.position.y = 0.04;
    priceGroup.add(radarGroup);

    for (const [rad, op] of [
      [0.42, 0.55],
      [0.82, 0.38],
      [1.22, 0.24],
    ] as [number, number][]) {
      const rGeo = track(new RingGeometry(rad - 0.012, rad, 64));
      rGeo.rotateX(-Math.PI / 2);
      const rMesh = new Mesh(
        rGeo,
        track(new MeshBasicMaterial({ color: 0xe8b44a, transparent: true, opacity: op, side: DoubleSide })),
      );
      radarGroup.add(rMesh);
    }

    // Kim quét radar xoay liên tục
    const sweepGeo = track(new PlaneGeometry(1.22, 0.03));
    sweepGeo.rotateX(-Math.PI / 2);
    sweepGeo.translate(0.61, 0.008, 0);
    const sweepBeam = new Mesh(
      sweepGeo,
      track(new MeshBasicMaterial({ color: 0x3ddc97, transparent: true, opacity: 0.78, side: DoubleSide })),
    );
    radarGroup.add(sweepBeam);

    // 3 Đường biểu đồ 3D (P90 Tím · Trung vị Ngọc bích · P10 Vàng)
    const makeTrendTube = (pts: [number, number, number][], color: number, radius: number) => {
      const curve = new CatmullRomCurve3(pts.map(([x, y, z]) => new Vector3(x, y, z)));
      const tubeGeo = track(new TubeGeometry(curve, 44, radius, 8, false));
      const tubeMat = track(
        new MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.65,
          roughness: 0.25,
          metalness: 0.2,
        }),
      );
      return new Mesh(tubeGeo, tubeMat);
    };

    const p90Tube = makeTrendTube(
      [
        [-1.25, 0.42, -0.55],
        [-0.7, 0.58, -0.35],
        [-0.15, 0.48, -0.15],
        [0.45, 0.76, 0.05],
        [0.95, 0.68, 0.22],
        [1.28, 0.94, 0.36],
      ],
      0xb8a3d1,
      0.022,
    );
    const medTube = makeTrendTube(
      [
        [-1.25, 0.26, -0.32],
        [-0.7, 0.34, -0.12],
        [-0.15, 0.31, 0.05],
        [0.45, 0.46, 0.22],
        [0.95, 0.52, 0.38],
        [1.28, 0.64, 0.52],
      ],
      0x3ddc97,
      0.032,
    );
    const p10Tube = makeTrendTube(
      [
        [-1.25, 0.14, -0.05],
        [-0.7, 0.17, 0.12],
        [-0.15, 0.16, 0.28],
        [0.45, 0.21, 0.44],
        [0.95, 0.24, 0.58],
        [1.28, 0.29, 0.72],
      ],
      0xe8b44a,
      0.02,
    );
    priceGroup.add(p90Tube, medTube, p10Tube);

    // 4 thanh trụ góc bằng vàng champagne nối xuyên 3 lớp kính
    const rodGroup = new Group();
    root.add(rodGroup);
    const rodGeo = track(new CylinderGeometry(0.02, 0.02, 1, 12));
    const rodMat = track(
      new MeshStandardMaterial({ color: 0xe8b44a, metalness: 0.85, roughness: 0.22, emissive: 0x6b4c10, emissiveIntensity: 0.2 }),
    );
    const rods: Mesh[] = [];
    const offsetCorner = S / 2 - 0.14;
    for (const [cx, cz] of [
      [-offsetCorner, -offsetCorner],
      [offsetCorner, -offsetCorner],
      [offsetCorner, offsetCorner],
      [-offsetCorner, offsetCorner],
    ]) {
      const rod = new Mesh(rodGeo, rodMat);
      rod.position.set(cx, 1.0, cz);
      rodGroup.add(rod);
      rods.push(rod);
    }

    // Hạt bụi sao vàng/ngọc bích siêu nhẹ xung quanh mô hình
    const starCount = 70;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      starPos[i * 3] = (Math.random() - 0.5) * 6.5;
      starPos[i * 3 + 1] = Math.random() * 3.8 - 0.2;
      starPos[i * 3 + 2] = (Math.random() - 0.5) * 6.5;
    }
    const starGeo = track(new BufferGeometry());
    starGeo.setAttribute('position', new BufferAttribute(starPos, 3));
    const stars = new Points(
      starGeo,
      track(
        new PointsMaterial({
          color: new Color(0x9be7c7),
          size: 0.045,
          transparent: true,
          opacity: 0.5,
          blending: AdditiveBlending,
        }),
      ),
    );
    root.add(stars);

    // Tương tác rê chuột & kéo xoay mượt
    let targetRotY = 0;
    let targetTiltX = 0;
    let pointerActive = false;
    let dragStartX = 0;
    let dragRotOffset = 0;

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
      targetTiltX = ny * 0.22;
      if (pointerActive) {
        dragRotOffset += (e.clientX - dragStartX) * 0.008;
        dragStartX = e.clientX;
      } else {
        targetRotY = nx * 0.35;
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      pointerActive = true;
      dragStartX = e.clientX;
    };
    const onPointerUp = () => {
      pointerActive = false;
    };

    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);

    // ResizeObserver & IntersectionObserver (tự dừng render khi cuộn khỏi khung nhìn)
    let visible = true;
    const io = new IntersectionObserver(
      (entries) => {
        visible = Boolean(entries[0]?.isIntersecting);
      },
      { threshold: 0.05 },
    );
    io.observe(container);

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    ro.observe(container);

    // Trạng thái nội suy mượt
    let satY = 0.52;
    let zoneY = 1.18;
    let priceY = 1.92;
    let curRotY = 0.25;
    let curTiltX = 0;
    let elapsed = 0;
    let lastTime = performance.now();
    let lastPhaseLabel = '';
    let rafId = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!visible) return;
      if (playingRef.current && !reducedMotion) elapsed += dt;

      // Xác định chiều cao mục tiêu cho 3 tầng kính theo chế độ (auto loop 12s hoặc người dùng chọn)
      const m = modeRef.current;
      let tSat = 0.54;
      let tZone = 1.24;
      let tPrice = 2.02;
      let phaseLabel = 'Vệ tinh · Quy hoạch · Lịch sử giá';

      if (m === 'stacked') {
        tSat = 0.34;
        tZone = 0.68;
        tPrice = 1.14;
        phaseLabel = 'Chồng khớp 3 lớp tại đúng 1 toạ độ';
      } else if (m === 'exploded') {
        tSat = 0.62;
        tZone = 1.48;
        tPrice = 2.38;
        phaseLabel = 'Tách lớp 3D · Quan sát từng tầng dữ liệu';
      } else if (m === 'satellite') {
        tSat = 0.72;
        tZone = 1.72;
        tPrice = 2.52;
        phaseLabel = 'Lớp 1 · Nền Google Vệ tinh & Lưới đường phố';
      } else if (m === 'zoning') {
        tSat = 0.42;
        tZone = 1.32;
        tPrice = 2.42;
        phaseLabel = 'Lớp 2 · 3.675 lớp Quy hoạch & Thửa ODT/ONT/CLN';
      } else if (m === 'price') {
        tSat = 0.38;
        tZone = 0.96;
        tPrice = 1.96;
        phaseLabel = 'Lớp 3 · Biểu đồ biên độ 3 đường & Radar định giá';
      } else {
        // Auto loop 12 giây: hít thở mượt giữa Chồng khớp -> Tách lớp -> Quét quy hoạch -> Radar giá
        const cycle = (elapsed % 12) / 12;
        const spread = 0.5 - 0.5 * Math.cos(cycle * Math.PI * 2); // 0 -> 1 -> 0
        tSat = 0.36 + spread * 0.24;
        tZone = 0.78 + spread * 0.66;
        tPrice = 1.34 + spread * 0.96;
        if (cycle < 0.28) phaseLabel = 'Lớp 1 · Nền Google Vệ tinh & Toạ độ VN-2000';
        else if (cycle < 0.62) phaseLabel = 'Lớp 2 · Quét 3.675 lớp Quy hoạch sử dụng đất';
        else phaseLabel = 'Lớp 3 · Biểu đồ biên độ P10–Trung vị–P90';
      }

      if (phaseLabel !== lastPhaseLabel) {
        lastPhaseLabel = phaseLabel;
        setActivePhase(phaseLabel);
      }

      const lerp = 1 - Math.exp(-5.5 * dt);
      satY += (tSat - satY) * lerp;
      zoneY += (tZone - zoneY) * lerp;
      priceY += (tPrice - priceY) * lerp;

      satGroup.position.y = satY;
      zoneGroup.position.y = zoneY;
      priceGroup.position.y = priceY;

      // Co giãn 4 trụ vàng theo đúng chiều cao tầng kính trên cùng
      const rodH = priceY + 0.14;
      for (const r of rods) {
        r.scale.y = rodH;
        r.position.y = rodH / 2 - 0.04;
      }

      // Chuyển động hạt dữ liệu dọc trục đường (Layer 1)
      for (const mv of movers) {
        const u = (mv.offset + elapsed * mv.speed) % 1;
        roadCurves[mv.curveIdx].getPointAt(u, mv.mesh.position);
        mv.mesh.position.y = 0.055;
      }

      // Tia quét địa chính + hiệu ứng sáng từng thửa đất khi tia đi qua (Layer 2)
      const scanX = Math.sin(elapsed * 0.85) * (S * 0.44);
      scanBar.position.x = scanX;
      for (const p of parcels) {
        const dist = Math.abs(p.cx - scanX);
        const boost = Math.max(0, 1 - dist / 0.55);
        p.mat.emissiveIntensity = p.baseEmissive + boost * 0.65;
        p.mesh.position.y = p.baseY + boost * 0.055;
      }

      // Xoay kim radar định giá & ánh sáng nhịp thở (Layer 3)
      sweepBeam.rotation.y = -elapsed * 1.15;
      p90Tube.position.y = Math.sin(elapsed * 1.4) * 0.018;
      medTube.position.y = Math.sin(elapsed * 1.4 + 0.8) * 0.022;
      p10Tube.position.y = Math.sin(elapsed * 1.4 + 1.6) * 0.015;
      stars.rotation.y = elapsed * 0.06;

      // Xoay nhẹ toàn bộ mô hình theo quỹ đạo + tương tác chuột
      const autoYaw = Math.sin(elapsed * 0.34) * 0.32 + elapsed * 0.1;
      const desiredY = autoYaw + targetRotY + dragRotOffset;
      curRotY += (desiredY - curRotY) * (1 - Math.exp(-4 * dt));
      curTiltX += (targetTiltX - curTiltX) * (1 - Math.exp(-4 * dt));
      root.rotation.y = curRotY;
      root.rotation.x = curTiltX;

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, []);

  if (webglFailed) {
    return (
      <div className="relative flex-1 min-h-[340px] bg-black/40">
        <img src="/assets/landing-zoning-layers.jpg" alt="Kiến trúc dữ liệu địa chính 3 lớp" className="w-full h-full object-cover" />
      </div>
    );
  }

  return (
    <div className="relative flex-1 min-h-[320px] sm:min-h-[420px] overflow-hidden bg-[radial-gradient(circle_at_50%_38%,rgba(22,60,44,0.48),rgba(6,12,9,0.96)_76%)]">
      {/* Canvas Three.js 3D */}
      <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" aria-label="Mô hình 3D Three.js 3 lớp dữ liệu địa chính" />

      {/* Header nổi góc trên */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 flex flex-wrap items-center justify-between gap-2 z-10">
        <span className="chip chip-gold backdrop-blur-md">
          <Sparkles className="w-3 h-3" aria-hidden /> 3D Three.js · Kéo xoay để xem
        </span>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className="pointer-events-auto chip backdrop-blur-md hover:border-gold-400/40"
          title={playing ? 'Tạm dừng chuyển động' : 'Tiếp tục chuyển động'}
        >
          {playing ? <Pause className="w-3 h-3 text-gold-400" /> : <Play className="w-3 h-3 text-jade-400" />}
          {playing ? 'Đang chạy 3D' : 'Tạm dừng'}
        </button>
      </div>

      {/* Thanh điều khiển tách lớp / chọn tầng ở chân khung */}
      <div
        className="absolute inset-x-0 bottom-0 p-3.5 pt-10 z-10 flex flex-col gap-2"
        style={{ background: 'linear-gradient(180deg, transparent, rgba(7,13,10,0.94) 55%)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-gold-300 font-medium" style={{ fontSize: '12px' }}>
            <Layers className="w-3.5 h-3.5 text-jade-400 shrink-0" />
            {activePhase}
          </span>
        </div>

        <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 pb-0.5 sm:pb-0">
          {(
            [
              ['auto', 'Tự động'],
              ['exploded', 'Tách 3 lớp'],
              ['stacked', 'Chồng khớp'],
              ['satellite', 'Vệ tinh'],
              ['zoning', 'Quy hoạch'],
              ['price', 'Lịch sử giá'],
            ] as [LayerMode, string][]
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setMode(k)}
              className={`chip shrink-0 !py-1 !px-2.5 text-[11px] ${mode === k ? 'chip-gold' : 'bg-black/40 hover:bg-white/10'}`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
