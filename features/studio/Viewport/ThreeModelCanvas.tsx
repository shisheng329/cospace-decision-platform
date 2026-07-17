"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type ThreeModelInstance = {
  id: string;
  url: string;
  x: number;
  z: number;
  y?: number;
  footprint: { w: number; h: number };
  rotationDeg: number;
  scale?: number;
  cellSizeM?: number;
  heightM?: number;
  fallbackColor: string;
};

type LoadedModelAsset = {
  scene: THREE.Object3D;
  box: THREE.Box3;
  center: THREE.Vector3;
  size: THREE.Vector3;
  meshCount: number;
  materialCount: number;
  textureCount: number;
  hasMissingMaterial: boolean;
};

type ModelRecord = {
  id: string;
  instance: ThreeModelInstance;
  group: THREE.Group;
  realObject: THREE.Object3D;
  proxy: THREE.Mesh;
  isFallback: boolean;
};

type PerformanceSnapshot = {
  fps: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  meshCount: number;
  rendererCreateCount: number;
  uniqueModelUrls: number;
  cachedModelUrls: number;
  renderTicks: number;
  isRendering: boolean;
  lastReason: string;
};

type ThreeRuntime = {
  host: HTMLDivElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  resizeObserver: ResizeObserver;
  ground: THREE.Mesh;
  gridHelper: THREE.GridHelper;
  modelRecords: Map<string, ModelRecord>;
  loadedUrls: Set<string>;
  frameTimes: number[];
  renderTicks: number;
  renderFrameId?: number;
  dampingFrameId?: number;
  idleTimerId?: number;
  syncToken: number;
  disposed: boolean;
  updatePerformance: (snapshot: PerformanceSnapshot) => void;
};

const quality = {
  shadows: false
};

const modelCache = new Map<string, Promise<LoadedModelAsset>>();
const fallbackMaterialCache = new Map<string, THREE.MeshStandardMaterial>();
let rendererCreateCount = 0;

const emptyPerformance: PerformanceSnapshot = {
  fps: 0,
  calls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
  meshCount: 0,
  rendererCreateCount,
  uniqueModelUrls: 0,
  cachedModelUrls: 0,
  renderTicks: 0,
  isRendering: false,
  lastReason: "idle"
};

function getMaterialList(material: THREE.Material | THREE.Material[] | undefined): THREE.Material[] {
  if (!material) return [];
  return Array.isArray(material) ? material : [material];
}

function collectTextures(material: THREE.Material, textures: Set<THREE.Texture>) {
  Object.values(material).forEach((value) => {
    if (value instanceof THREE.Texture) {
      textures.add(value);
    }
  });
}

function prepareMaterial(material: THREE.Material) {
  const record = material as THREE.Material & { map?: THREE.Texture; emissiveMap?: THREE.Texture; color?: THREE.Color };
  if (record.map) record.map.colorSpace = THREE.SRGBColorSpace;
  if (record.emissiveMap) record.emissiveMap.colorSpace = THREE.SRGBColorSpace;
  material.side = THREE.DoubleSide;
  material.needsUpdate = true;
}

function collectAssetStats(scene: THREE.Object3D): Omit<LoadedModelAsset, "scene" | "box" | "center" | "size"> {
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  let meshCount = 0;
  let hasMissingMaterial = false;

  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    meshCount += 1;
    const materialList = getMaterialList(child.material);
    if (materialList.length === 0) {
      hasMissingMaterial = true;
    }
    materialList.forEach((material) => {
      prepareMaterial(material);
      materials.add(material);
      collectTextures(material, textures);
    });
  });

  return {
    meshCount,
    materialCount: materials.size,
    textureCount: textures.size,
    hasMissingMaterial
  };
}

function loadModel(url: string): Promise<LoadedModelAsset> {
  const cached = modelCache.get(url);
  if (cached) return cached;

  const promise = new GLTFLoader()
    .loadAsync(url)
    .then((gltf) => {
      gltf.scene.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = quality.shadows;
        child.receiveShadow = quality.shadows;
      });

      const box = new THREE.Box3().setFromObject(gltf.scene);
      return {
        scene: gltf.scene,
        box,
        center: box.getCenter(new THREE.Vector3()),
        size: box.getSize(new THREE.Vector3()),
        ...collectAssetStats(gltf.scene)
      };
    })
    .catch((error) => {
      modelCache.delete(url);
      throw error;
    });

  modelCache.set(url, promise);
  return promise;
}

function getFallbackMaterial(color: string) {
  const cached = fallbackMaterialCache.get(color);
  if (cached) return cached;
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.02 });
  fallbackMaterialCache.set(color, material);
  return material;
}

function createFallback(instance: ThreeModelInstance) {
  const cellSizeM = instance.cellSizeM ?? 1;
  const height = Math.max(0.15, instance.heightM ?? 3);
  const geometry = new THREE.BoxGeometry(Math.max(0.4, instance.footprint.w * cellSizeM * 0.8), height, Math.max(0.4, instance.footprint.h * cellSizeM * 0.8));
  const mesh = new THREE.Mesh(geometry, getFallbackMaterial(instance.fallbackColor));
  mesh.castShadow = quality.shadows;
  mesh.receiveShadow = quality.shadows;
  mesh.position.set(0, height / 2, 0);
  mesh.userData.disposableFallback = true;
  return mesh;
}

function createProxy(instance: ThreeModelInstance) {
  const cellSizeM = instance.cellSizeM ?? 1;
  const height = Math.max(0.15, Math.min(4, instance.heightM ?? 3));
  const geometry = new THREE.BoxGeometry(Math.max(0.35, instance.footprint.w * cellSizeM * 0.86), height, Math.max(0.35, instance.footprint.h * cellSizeM * 0.86));
  const material = new THREE.MeshBasicMaterial({ color: instance.fallbackColor, opacity: 0.26, transparent: true, depthWrite: false });
  const proxy = new THREE.Mesh(geometry, material);
  proxy.position.set(0, height / 2, 0);
  proxy.visible = false;
  return proxy;
}

function createRealObject(asset: LoadedModelAsset, instance: ThreeModelInstance) {
  const object = asset.scene.clone(true);
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = quality.shadows;
    child.receiveShadow = quality.shadows;
    if (!child.material) {
      child.material = getFallbackMaterial(instance.fallbackColor);
    }
    getMaterialList(child.material).forEach(prepareMaterial);
  });

  object.scale.setScalar(1);
  object.position.set(0, 0, 0);
  return object;
}

function applyInstanceTransform(record: ModelRecord, instance: ThreeModelInstance) {
  record.instance = instance;
  record.group.position.set(instance.x, instance.y ?? 0, instance.z);
  record.group.rotation.y = THREE.MathUtils.degToRad(-instance.rotationDeg);
  record.group.scale.setScalar(instance.scale ?? 1);
}

function createModelRecord(instance: ThreeModelInstance, realObject: THREE.Object3D, isFallback: boolean): ModelRecord {
  const group = new THREE.Group();
  const proxy = createProxy(instance);
  group.add(realObject);
  group.add(proxy);
  const record = {
    id: instance.id,
    instance,
    group,
    realObject,
    proxy,
    isFallback
  };
  applyInstanceTransform(record, instance);
  return record;
}

function disposeModelRecord(record: ModelRecord) {
  record.group.removeFromParent();
  if (record.isFallback) {
    record.realObject.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.userData.disposableFallback) return;
      child.geometry.dispose();
    });
  }
  record.proxy.geometry.dispose();
  getMaterialList(record.proxy.material).forEach((material) => material.dispose());
}

function setProxyMode(runtime: ThreeRuntime, enabled: boolean) {
  runtime.modelRecords.forEach((record) => {
    record.realObject.visible = !enabled;
    record.proxy.visible = enabled;
  });
}

function countSceneMeshes(scene: THREE.Scene) {
  let meshCount = 0;
  scene.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      meshCount += 1;
    }
  });
  return meshCount;
}

function makePerformanceSnapshot(runtime: ThreeRuntime, reason: string, isRendering: boolean): PerformanceSnapshot {
  const now = performance.now();
  runtime.frameTimes = runtime.frameTimes.filter((time) => now - time <= 1000);
  return {
    fps: runtime.frameTimes.length,
    calls: runtime.renderer.info.render.calls,
    triangles: runtime.renderer.info.render.triangles,
    geometries: runtime.renderer.info.memory.geometries,
    textures: runtime.renderer.info.memory.textures,
    meshCount: countSceneMeshes(runtime.scene),
    rendererCreateCount,
    uniqueModelUrls: new Set(Array.from(runtime.modelRecords.values()).map((record) => record.instance.url)).size,
    cachedModelUrls: modelCache.size,
    renderTicks: runtime.renderTicks,
    isRendering,
    lastReason: reason
  };
}

function renderNow(runtime: ThreeRuntime, reason: string, isRendering = false) {
  if (runtime.disposed) return;
  runtime.controls.update();
  runtime.renderer.render(runtime.scene, runtime.camera);
  runtime.renderTicks += 1;
  runtime.frameTimes.push(performance.now());
  runtime.updatePerformance(makePerformanceSnapshot(runtime, reason, isRendering));
}

function requestRender(runtime: ThreeRuntime, reason: string) {
  if (runtime.disposed || runtime.renderFrameId) return;
  runtime.renderFrameId = window.requestAnimationFrame(() => {
    runtime.renderFrameId = undefined;
    renderNow(runtime, reason, true);
    if (runtime.idleTimerId) {
      window.clearTimeout(runtime.idleTimerId);
    }
    runtime.idleTimerId = window.setTimeout(() => {
      runtime.updatePerformance(makePerformanceSnapshot(runtime, "idle", false));
    }, 180);
  });
}

function runDampingFrames(runtime: ThreeRuntime, reason: string) {
  if (runtime.disposed || runtime.dampingFrameId) return;
  let framesLeft = 10;
  const step = () => {
    if (runtime.disposed) return;
    const changed = runtime.controls.update();
    runtime.renderer.render(runtime.scene, runtime.camera);
    runtime.renderTicks += 1;
    runtime.frameTimes.push(performance.now());
    runtime.updatePerformance(makePerformanceSnapshot(runtime, reason, true));
    framesLeft -= 1;
    if (changed && framesLeft > 0) {
      runtime.dampingFrameId = window.requestAnimationFrame(step);
      return;
    }
    runtime.dampingFrameId = undefined;
    setProxyMode(runtime, false);
    requestRender(runtime, "controls-idle");
  };
  runtime.dampingFrameId = window.requestAnimationFrame(step);
}

function getGridWorldSize(grid: { rows: number; cols: number; cellSizeM?: number }) {
  const cellSizeM = grid.cellSizeM ?? 1;
  return { width: grid.cols * cellSizeM, depth: grid.rows * cellSizeM, cellSizeM };
}

function updateCameraForGrid(runtime: ThreeRuntime, grid: { rows: number; cols: number; cellSizeM?: number }) {
  const { width, depth } = getGridWorldSize(grid);
  const centerX = width / 2;
  const centerZ = depth / 2;
  const distance = Math.max(width, depth) * 1.15;
  runtime.camera.position.set(centerX + distance * 0.65, distance * 0.7, centerZ + distance * 0.8);
  runtime.controls.target.set(centerX, 0, centerZ);
  runtime.controls.minDistance = 2;
  runtime.controls.maxDistance = Math.max(12, distance * 4);
}

function updateGridObjects(runtime: ThreeRuntime, grid: { rows: number; cols: number; cellSizeM?: number }) {
  const { width, depth } = getGridWorldSize(grid);
  runtime.ground.geometry.dispose();
  runtime.ground.geometry = new THREE.PlaneGeometry(width, depth);
  runtime.ground.position.set(width / 2, -0.02, depth / 2);

  runtime.scene.remove(runtime.gridHelper);
  runtime.gridHelper.geometry.dispose();
  getMaterialList(runtime.gridHelper.material).forEach((material) => material.dispose());
  runtime.gridHelper = new THREE.GridHelper(Math.max(width, depth), Math.max(grid.cols, grid.rows), 0x94a3b8, 0xcbd5e1);
  runtime.gridHelper.position.set(width / 2, -0.01, depth / 2);
  runtime.scene.add(runtime.gridHelper);
}

function createRuntime(host: HTMLDivElement, grid: { rows: number; cols: number; cellSizeM?: number }, updatePerformance: (snapshot: PerformanceSnapshot) => void): ThreeRuntime {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#f8fafc");

  const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 300);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  rendererCreateCount += 1;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = quality.shadows;
  host.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0xb6c2d1, 2.35);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
  keyLight.castShadow = quality.shadows;
  scene.add(keyLight);

  const { width: initialWidth, depth: initialDepth } = getGridWorldSize(grid);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(initialWidth, initialDepth),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = quality.shadows;
  scene.add(ground);

  const gridHelper = new THREE.GridHelper(Math.max(initialWidth, initialDepth), Math.max(grid.cols, grid.rows), 0x94a3b8, 0xcbd5e1);
  scene.add(gridHelper);

  const runtime: ThreeRuntime = {
    host,
    scene,
    camera,
    renderer,
    controls,
    resizeObserver: new ResizeObserver(() => undefined),
    ground,
    gridHelper,
    modelRecords: new Map(),
    loadedUrls: new Set(),
    frameTimes: [],
    renderTicks: 0,
    syncToken: 0,
    disposed: false,
    updatePerformance
  };

  updateCameraForGrid(runtime, grid);
  updateGridObjects(runtime, grid);
  keyLight.position.set(initialWidth / 2 + 8, 36, initialDepth / 2 + 5);

  function resize() {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestRender(runtime, "resize");
  }

  runtime.resizeObserver.disconnect();
  runtime.resizeObserver = new ResizeObserver(resize);
  runtime.resizeObserver.observe(host);
  resize();

  controls.addEventListener("start", () => {
    setProxyMode(runtime, true);
    requestRender(runtime, "controls-start");
  });
  controls.addEventListener("change", () => {
    runDampingFrames(runtime, "controls-change");
  });
  controls.addEventListener("end", () => {
    runDampingFrames(runtime, "controls-end");
  });

  requestRender(runtime, "init");
  return runtime;
}

function disposeRuntime(runtime: ThreeRuntime) {
  runtime.disposed = true;
  if (runtime.renderFrameId) window.cancelAnimationFrame(runtime.renderFrameId);
  if (runtime.dampingFrameId) window.cancelAnimationFrame(runtime.dampingFrameId);
  if (runtime.idleTimerId) window.clearTimeout(runtime.idleTimerId);
  runtime.resizeObserver.disconnect();
  runtime.controls.dispose();
  runtime.modelRecords.forEach(disposeModelRecord);
  runtime.modelRecords.clear();
  runtime.ground.geometry.dispose();
  getMaterialList(runtime.ground.material).forEach((material) => material.dispose());
  runtime.gridHelper.geometry.dispose();
  getMaterialList(runtime.gridHelper.material).forEach((material) => material.dispose());
  runtime.renderer.dispose();
  runtime.renderer.domElement.remove();
}

function sameRenderableModel(a: ThreeModelInstance, b: ThreeModelInstance) {
  return (
    a.url === b.url &&
    a.footprint.w === b.footprint.w &&
    a.footprint.h === b.footprint.h &&
    a.heightM === b.heightM &&
    a.cellSizeM === b.cellSizeM &&
    a.fallbackColor === b.fallbackColor
  );
}

function sameTransform(a: ThreeModelInstance, b: ThreeModelInstance) {
  return a.x === b.x && a.z === b.z && a.y === b.y && a.scale === b.scale && a.rotationDeg === b.rotationDeg;
}

export function ThreeModelCanvas({
  models,
  grid,
  className = "",
  showPerformancePanel = false
}: {
  models: ThreeModelInstance[];
  grid: { rows: number; cols: number; cellSizeM?: number };
  className?: string;
  showPerformancePanel?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<ThreeRuntime | undefined>(undefined);
  const initialGridRef = useRef(grid);
  const [loading, setLoading] = useState(models.length > 0);
  const [failed, setFailed] = useState(0);
  const [performance, setPerformance] = useState<PerformanceSnapshot>(emptyPerformance);
  const debugAvailable = showPerformancePanel || process.env.NODE_ENV === "development";
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const runtime = createRuntime(host, initialGridRef.current, setPerformance);
    runtimeRef.current = runtime;
    return () => {
      disposeRuntime(runtime);
      runtimeRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || runtime.disposed) return;
    const currentGrid = { rows: grid.rows, cols: grid.cols, cellSizeM: grid.cellSizeM };
    updateCameraForGrid(runtime, currentGrid);
    updateGridObjects(runtime, currentGrid);
    requestRender(runtime, "grid-update");
  }, [grid.cellSizeM, grid.cols, grid.rows]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || runtime.disposed) return;
    const token = runtime.syncToken + 1;
    runtime.syncToken = token;

    const nextById = new Map(models.map((model) => [model.id, model]));
    runtime.modelRecords.forEach((record, id) => {
      const next = nextById.get(id);
      if (!next || !sameRenderableModel(record.instance, next)) {
        disposeModelRecord(record);
        runtime.modelRecords.delete(id);
      }
    });

    let changed = false;
    runtime.modelRecords.forEach((record, id) => {
      const next = nextById.get(id);
      if (!next) return;
      if (!sameTransform(record.instance, next)) {
        applyInstanceTransform(record, next);
        changed = true;
      }
    });

    const missingModels = models.filter((model) => !runtime.modelRecords.has(model.id));
    setLoading(missingModels.length > 0);

    if (changed || missingModels.length === 0) {
      setFailed(Array.from(runtime.modelRecords.values()).filter((record) => record.isFallback).length);
      requestRender(runtime, changed ? "model-transform" : "model-sync");
      if (missingModels.length === 0) setLoading(false);
    }

    Promise.all(
      missingModels.map(async (instance) => {
        try {
          const asset = await loadModel(instance.url);
          if (runtime.disposed || runtime.syncToken !== token || runtime.modelRecords.has(instance.id)) return;
          const latest = nextById.get(instance.id);
          if (!latest) return;
          const realObject = createRealObject(asset, latest);
          const record = createModelRecord(latest, realObject, false);
          runtime.modelRecords.set(latest.id, record);
          runtime.loadedUrls.add(latest.url);
          runtime.scene.add(record.group);
          requestRender(runtime, "model-loaded");
        } catch {
          if (runtime.disposed || runtime.syncToken !== token || runtime.modelRecords.has(instance.id)) return;
          const latest = nextById.get(instance.id);
          if (!latest) return;
          const record = createModelRecord(latest, createFallback(latest), true);
          runtime.modelRecords.set(latest.id, record);
          runtime.scene.add(record.group);
          requestRender(runtime, "model-fallback");
        }
      })
    ).then(() => {
      if (runtime.disposed || runtime.syncToken !== token) return;
      setFailed(Array.from(runtime.modelRecords.values()).filter((record) => record.isFallback).length);
      setLoading(false);
      requestRender(runtime, "models-ready");
    });
  }, [models]);

  return (
    <div ref={hostRef} className={`relative overflow-hidden ${className}`}>
      {loading ? <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/75 text-xs font-semibold text-slate-500">Loading GLB...</div> : null}
      {failed > 0 ? <div className="pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700">{failed} model fallback</div> : null}
      {debugAvailable && !panelOpen ? (
        <button type="button" title="3D performance" onClick={() => setPanelOpen(true)} className="absolute right-2 top-2 z-20 rounded-md border border-slate-200 bg-white/90 px-2 py-1 text-[10px] font-bold text-slate-500 shadow-sm hover:bg-blue-50 hover:text-blue-700">3D stats</button>
      ) : null}
      {debugAvailable && panelOpen ? (
        <div className="absolute right-2 top-2 z-20 w-52 rounded-md border border-slate-200 bg-white/90 p-2 text-[10px] text-slate-600 shadow-sm backdrop-blur">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="font-bold text-slate-900">3D Perf</span>
            <button type="button" className="rounded px-1 font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => setPanelOpen(false)}>x</button>
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
            <span>FPS</span><span className="text-right font-semibold">{performance.fps}</span>
            <span>Calls</span><span className="text-right font-semibold">{performance.calls}</span>
            <span>Triangles</span><span className="text-right font-semibold">{performance.triangles}</span>
            <span>Geometries</span><span className="text-right font-semibold">{performance.geometries}</span>
            <span>Textures</span><span className="text-right font-semibold">{performance.textures}</span>
            <span>Meshes</span><span className="text-right font-semibold">{performance.meshCount}</span>
            <span>Renderers</span><span className="text-right font-semibold">{performance.rendererCreateCount}</span>
            <span>GLB URLs</span><span className="text-right font-semibold">{performance.uniqueModelUrls}/{performance.cachedModelUrls}</span>
            <span>Ticks</span><span className="text-right font-semibold">{performance.renderTicks}</span>
            <span>Status</span><span className="truncate text-right font-semibold">{performance.isRendering ? "rendering" : "idle"}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
