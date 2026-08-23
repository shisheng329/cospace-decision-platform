"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { getRectangularGridLineSegments } from "@/engines/grid-coordinate-engine";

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

export type CaptureAxonometricPreview = () => Promise<string>;
export type ThreeCameraProjection = "perspective" | "orthographic";

export type ThreeModelCanvasProps = {
  models: ThreeModelInstance[];
  grid: { rows: number; cols: number; cellSizeM?: number };
  className?: string;
  showPerformancePanel?: boolean;
  cameraAzimuthDeg?: number;
  cameraProjection?: ThreeCameraProjection;
  resetViewKey?: number;
  onCaptureReady?: (capture: CaptureAxonometricPreview | undefined) => void;
  onWebglUnavailable?: () => void;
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
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  perspectiveCamera: THREE.PerspectiveCamera;
  orthographicCamera: THREE.OrthographicCamera;
  cameraProjection: ThreeCameraProjection;
  grid: { rows: number; cols: number; cellSizeM?: number };
  cameraAzimuthDeg: number;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  resizeObserver: ResizeObserver;
  ground: THREE.Mesh;
  gridHelper: THREE.LineSegments;
  keyLight: THREE.DirectionalLight;
  modelRecords: Map<string, ModelRecord>;
  loadedUrls: Set<string>;
  frameTimes: number[];
  renderTicks: number;
  renderFrameId?: number;
  dampingFrameId?: number;
  idleTimerId?: number;
  resizeFrameId?: number;
  syncToken: number;
  disposed: boolean;
  updatePerformance?: (snapshot: PerformanceSnapshot) => void;
};

export const studioThreeConfig = {
  shadows: true,
  toneMappingExposure: 1.02,
  background: 0xf1f5f9,
  ground: 0xcbd5e1,
  road: 0x94a3b8,
  hemisphereIntensity: 1.35,
  keyIntensity: 2.45,
  fillIntensity: 0.42
} as const;
const quality = { shadows: studioThreeConfig.shadows };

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

export function prepareThreeMaterial(material: THREE.Material) {
  const record = material as THREE.Material & { map?: THREE.Texture; emissiveMap?: THREE.Texture; color?: THREE.Color };
  if (record.map) record.map.colorSpace = THREE.SRGBColorSpace;
  if (record.emissiveMap) record.emissiveMap.colorSpace = THREE.SRGBColorSpace;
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
      prepareThreeMaterial(material);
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
    getMaterialList(child.material).forEach(prepareThreeMaterial);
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
  if (runtime.updatePerformance) runtime.updatePerformance(makePerformanceSnapshot(runtime, reason, isRendering));
}

function requestRender(runtime: ThreeRuntime, reason: string) {
  if (runtime.disposed || runtime.renderFrameId) return;
  runtime.renderFrameId = window.requestAnimationFrame(() => {
    runtime.renderFrameId = undefined;
    renderNow(runtime, reason, true);
    if (runtime.idleTimerId) {
      window.clearTimeout(runtime.idleTimerId);
    }
    if (runtime.updatePerformance) {
      runtime.idleTimerId = window.setTimeout(() => {
        runtime.updatePerformance?.(makePerformanceSnapshot(runtime, "idle", false));
      }, 180);
    }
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
    if (runtime.updatePerformance) runtime.updatePerformance(makePerformanceSnapshot(runtime, reason, true));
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

function createRectangularGrid(grid: { rows: number; cols: number; cellSizeM?: number }) {
  const positions = getRectangularGridLineSegments(grid).flatMap((segment) => [
    segment.start.x, 0, segment.start.z,
    segment.end.x, 0, segment.end.z
  ]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: studioThreeConfig.road }));
}

export type StudioCameraFit = {
  projection: ThreeCameraProjection;
  target: { x: number; y: number; z: number };
  position: { x: number; y: number; z: number };
  near: number;
  far: number;
  perspectiveFovDeg?: number;
  orthographicHalfHeight?: number;
};

export function getStudioCameraFit(
  grid: { rows: number; cols: number; cellSizeM?: number },
  projection: ThreeCameraProjection,
  aspect: number,
  cameraAzimuthDeg = 45
): StudioCameraFit {
  const { width, depth } = getGridWorldSize(grid);
  const maxDimension = Math.max(width, depth);
  const target = { x: width / 2, y: 0, z: depth / 2 };
  const azimuthRad = THREE.MathUtils.degToRad(cameraAzimuthDeg);
  const elevationRad = THREE.MathUtils.degToRad(35.264);
  const horizontalDistance = projection === "orthographic" ? maxDimension * 1.45 : maxDimension * 0.84;
  const verticalDistance = projection === "orthographic" ? maxDimension * 1.04 : maxDimension * 1.08;
  const position = {
    x: target.x + Math.cos(azimuthRad) * horizontalDistance,
    y: verticalDistance,
    z: target.z + Math.sin(azimuthRad) * horizontalDistance
  };
  const halfHeight = Math.max(2, maxDimension * (aspect >= 1 ? 0.78 : 1.05));
  return {
    projection,
    target,
    position,
    near: 0.1,
    far: Math.max(1000, maxDimension * 10),
    perspectiveFovDeg: projection === "perspective" ? 42 : undefined,
    orthographicHalfHeight: projection === "orthographic" ? halfHeight : undefined
  };
}

function updateCameraForGrid(runtime: ThreeRuntime, grid: { rows: number; cols: number; cellSizeM?: number }, cameraAzimuthDeg = 45, projection = runtime.cameraProjection) {
  const aspect = Math.max(0.25, runtime.host.clientWidth / Math.max(1, runtime.host.clientHeight));
  const fit = getStudioCameraFit(grid, projection, aspect, cameraAzimuthDeg);
  const camera = projection === "orthographic" ? runtime.orthographicCamera : runtime.perspectiveCamera;
  runtime.camera = camera;
  runtime.cameraProjection = projection;
  runtime.grid = grid;
  runtime.cameraAzimuthDeg = cameraAzimuthDeg;
  camera.near = fit.near;
  camera.far = fit.far;
  if (camera instanceof THREE.PerspectiveCamera) {
    camera.fov = fit.perspectiveFovDeg ?? 42;
    camera.aspect = aspect;
  } else {
    const halfHeight = fit.orthographicHalfHeight ?? 2;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.right = halfHeight * aspect;
    camera.left = -halfHeight * aspect;
    camera.zoom = 1;
    runtime.controls.minZoom = 0.55;
    runtime.controls.maxZoom = 3;
  }
  camera.position.set(fit.position.x, fit.position.y, fit.position.z);
  camera.updateProjectionMatrix();
  runtime.controls.object = camera;
  runtime.controls.target.set(fit.target.x, fit.target.y, fit.target.z);
  runtime.controls.minDistance = Math.max(2, Math.max(grid.rows, grid.cols) * (grid.cellSizeM ?? 1) * 0.08);
  runtime.controls.maxDistance = Math.max(80, Math.max(grid.rows, grid.cols) * (grid.cellSizeM ?? 1) * 4);
  runtime.controls.update();
}

function updateGridObjects(runtime: ThreeRuntime, grid: { rows: number; cols: number; cellSizeM?: number }) {
  const { width, depth } = getGridWorldSize(grid);
  runtime.ground.geometry.dispose();
  runtime.ground.geometry = new THREE.PlaneGeometry(width, depth);
  runtime.ground.position.set(width / 2, -0.02, depth / 2);

  runtime.scene.remove(runtime.gridHelper);
  runtime.gridHelper.geometry.dispose();
  getMaterialList(runtime.gridHelper.material).forEach((material) => material.dispose());
  runtime.gridHelper = createRectangularGrid(grid);
  runtime.gridHelper.position.set(0, -0.01, 0);
  runtime.scene.add(runtime.gridHelper);
}

function updateLightingForGrid(runtime: ThreeRuntime, grid: { rows: number; cols: number; cellSizeM?: number }) {
  const { width, depth } = getGridWorldSize(grid);
  const maxDimension = Math.max(width, depth);
  runtime.keyLight.position.set(width * 0.82, Math.max(28, maxDimension * 1.35), depth * 0.32);
  runtime.keyLight.target.position.set(width / 2, 0, depth / 2);
  runtime.keyLight.shadow.camera.left = -maxDimension;
  runtime.keyLight.shadow.camera.right = maxDimension;
  runtime.keyLight.shadow.camera.top = maxDimension;
  runtime.keyLight.shadow.camera.bottom = -maxDimension;
  runtime.keyLight.shadow.camera.near = 0.1;
  runtime.keyLight.shadow.camera.far = Math.max(120, maxDimension * 4);
  runtime.keyLight.shadow.camera.updateProjectionMatrix();
}

function createRuntime(
  host: HTMLDivElement,
  grid: { rows: number; cols: number; cellSizeM?: number },
  updatePerformance: ((snapshot: PerformanceSnapshot) => void) | undefined,
  cameraAzimuthDeg = 45,
  cameraProjection: ThreeCameraProjection = "perspective"
): ThreeRuntime {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(studioThreeConfig.background);

  const perspectiveCamera = new THREE.PerspectiveCamera(42, 1, 0.1, 1000);
  const orthographicCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  rendererCreateCount += 1;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = studioThreeConfig.toneMappingExposure;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  host.appendChild(renderer.domElement);

  const controls = new OrbitControls(perspectiveCamera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x94a3b8, studioThreeConfig.hemisphereIntensity);
  hemiLight.name = "studio-hemisphere";
  scene.add(hemiLight);
  const keyLight = new THREE.DirectionalLight(0xfff7e6, studioThreeConfig.keyIntensity);
  keyLight.name = "studio-key";
  keyLight.castShadow = quality.shadows;
  keyLight.shadow.mapSize.set(1024, 1024);
  scene.add(keyLight);
  scene.add(keyLight.target);
  const fillLight = new THREE.DirectionalLight(0xdbeafe, studioThreeConfig.fillIntensity);
  fillLight.name = "studio-fill";
  fillLight.position.set(-18, 16, -12);
  scene.add(fillLight);

  const { width: initialWidth, depth: initialDepth } = getGridWorldSize(grid);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(initialWidth, initialDepth),
    new THREE.MeshStandardMaterial({ color: studioThreeConfig.ground, roughness: 0.94, metalness: 0 })
  );
  ground.name = "studio-ground";
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = quality.shadows;
  scene.add(ground);

  const gridHelper = createRectangularGrid(grid);
  gridHelper.name = "studio-grid";
  scene.add(gridHelper);

  const runtime: ThreeRuntime = {
    host,
    scene,
    camera: cameraProjection === "orthographic" ? orthographicCamera : perspectiveCamera,
    perspectiveCamera,
    orthographicCamera,
    cameraProjection,
    grid,
    cameraAzimuthDeg,
    renderer,
    controls,
    resizeObserver: new ResizeObserver(() => undefined),
    ground,
    gridHelper,
    keyLight,
    modelRecords: new Map(),
    loadedUrls: new Set(),
    frameTimes: [],
    renderTicks: 0,
    syncToken: 0,
    disposed: false,
    updatePerformance
  };

  updateGridObjects(runtime, grid);
  updateLightingForGrid(runtime, grid);
  updateCameraForGrid(runtime, grid, cameraAzimuthDeg, cameraProjection);

  function resize() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (width < 2 || height < 2) {
      if (!runtime.resizeFrameId) {
        runtime.resizeFrameId = window.requestAnimationFrame(() => {
          runtime.resizeFrameId = undefined;
          resize();
        });
      }
      return;
    }
    renderer.setSize(width, height, false);
    updateCameraForGrid(runtime, runtime.grid, runtime.cameraAzimuthDeg, runtime.cameraProjection);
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
  if (runtime.resizeFrameId) window.cancelAnimationFrame(runtime.resizeFrameId);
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

async function captureAxonometricPreview(runtime: ThreeRuntime): Promise<string> {
  const records = Array.from(runtime.modelRecords.values());
  if (records.length === 0) throw new Error("preview_models_not_ready");
  if (records.some((record) => record.isFallback)) throw new Error("preview_model_fallback");

  const bounds = new THREE.Box3();
  records.forEach((record) => bounds.expandByObject(record.group));
  if (bounds.isEmpty()) throw new Error("preview_bounds_empty");

  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  const halfSize = Math.max(1, sphere.radius * 1.22);
  const distance = Math.max(4, sphere.radius * 4);
  const azimuth = THREE.MathUtils.degToRad(45);
  const elevation = THREE.MathUtils.degToRad(35.264);
  const horizontal = Math.cos(elevation);

  const camera = new THREE.OrthographicCamera(-halfSize, halfSize, halfSize, -halfSize, 0.1, distance * 4 + halfSize);
  camera.position.set(
    sphere.center.x + Math.cos(azimuth) * horizontal * distance,
    sphere.center.y + Math.sin(elevation) * distance,
    sphere.center.z + Math.sin(azimuth) * horizontal * distance
  );
  camera.lookAt(sphere.center);
  camera.updateProjectionMatrix();

  const size = 384;
  const target = new THREE.WebGLRenderTarget(size, size, {
    depthBuffer: true,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearFilter
  });
  target.texture.colorSpace = THREE.SRGBColorSpace;

  const previousTarget = runtime.renderer.getRenderTarget();
  const previousBackground = runtime.scene.background;
  const previousGroundVisibility = runtime.ground.visible;
  const previousGridVisibility = runtime.gridHelper.visible;
  const previousViewport = runtime.renderer.getViewport(new THREE.Vector4());
  const visibility = records.map((record) => ({
    record,
    real: record.realObject.visible,
    proxy: record.proxy.visible
  }));

  try {
    runtime.ground.visible = false;
    runtime.gridHelper.visible = false;
    visibility.forEach(({ record }) => {
      record.realObject.visible = true;
      record.proxy.visible = false;
    });
    runtime.scene.background = new THREE.Color(0xe2e8f0);
    runtime.renderer.setRenderTarget(target);
    runtime.renderer.setViewport(0, 0, size, size);
    runtime.renderer.clear();
    runtime.renderer.render(runtime.scene, camera);

    const pixels = new Uint8Array(size * size * 4);
    runtime.renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("preview_canvas_unavailable");
    const image = context.createImageData(size, size);
    for (let row = 0; row < size; row += 1) {
      const sourceOffset = (size - row - 1) * size * 4;
      const targetOffset = row * size * 4;
      image.data.set(pixels.subarray(sourceOffset, sourceOffset + size * 4), targetOffset);
    }
    context.putImageData(image, 0, 0);
    const dataUrl = canvas.toDataURL("image/webp", 0.82);
    if (!dataUrl.startsWith("data:image/webp")) throw new Error("preview_webp_unavailable");
    return dataUrl;
  } finally {
    runtime.renderer.setRenderTarget(previousTarget);
    runtime.renderer.setViewport(previousViewport);
    runtime.scene.background = previousBackground;
    runtime.ground.visible = previousGroundVisibility;
    runtime.gridHelper.visible = previousGridVisibility;
    visibility.forEach(({ record, real, proxy }) => {
      record.realObject.visible = real;
      record.proxy.visible = proxy;
    });
    target.dispose();
    requestRender(runtime, "preview-captured");
  }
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
  showPerformancePanel = false,
  cameraAzimuthDeg = 45,
  cameraProjection = "perspective",
  resetViewKey = 0,
  onCaptureReady,
  onWebglUnavailable
}: ThreeModelCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<ThreeRuntime | undefined>(undefined);
  const initialGridRef = useRef(grid);
  const initialCameraAzimuthRef = useRef(cameraAzimuthDeg);
  const initialCameraProjectionRef = useRef(cameraProjection);
  const [loading, setLoading] = useState(models.length > 0);
  const [failed, setFailed] = useState(0);
  const [performance, setPerformance] = useState<PerformanceSnapshot>(emptyPerformance);
  const debugAvailable = showPerformancePanel;
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let runtime: ThreeRuntime;
    try {
      runtime = createRuntime(host, initialGridRef.current, debugAvailable ? setPerformance : undefined, initialCameraAzimuthRef.current, initialCameraProjectionRef.current);
    } catch {
      onWebglUnavailable?.();
      return;
    }
    runtimeRef.current = runtime;
    return () => {
      disposeRuntime(runtime);
      runtimeRef.current = undefined;
    };
  }, [debugAvailable, onWebglUnavailable]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || runtime.disposed) return;
    const currentGrid = { rows: grid.rows, cols: grid.cols, cellSizeM: grid.cellSizeM };
    updateGridObjects(runtime, currentGrid);
    updateLightingForGrid(runtime, currentGrid);
    requestRender(runtime, "grid-update");
  }, [grid.cellSizeM, grid.cols, grid.rows]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || runtime.disposed) return;
    updateCameraForGrid(runtime, { rows: grid.rows, cols: grid.cols, cellSizeM: grid.cellSizeM }, cameraAzimuthDeg, cameraProjection);
    requestRender(runtime, "camera-fit");
  }, [cameraAzimuthDeg, cameraProjection, grid.cellSizeM, grid.cols, grid.rows, resetViewKey]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || runtime.disposed) return;
    onCaptureReady?.(undefined);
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
      if (models.length > 0) {
        onCaptureReady?.(() => captureAxonometricPreview(runtime));
      }
    });

    return () => {
      onCaptureReady?.(undefined);
    };
  }, [models, onCaptureReady]);

  return (
    <div ref={hostRef} data-three-projection={cameraProjection} className={`relative overflow-hidden ${className}`}>
      {loading ? <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/75 text-xs font-semibold text-slate-500">{"正在加载三维场景…"}</div> : null}
      {failed > 0 ? <div className="pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700">{`${failed} 个场景对象暂无法显示`}</div> : null}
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
