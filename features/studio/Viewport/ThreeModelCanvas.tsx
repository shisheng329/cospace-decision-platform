"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type ThreeModelInstance = {
  id: string;
  url: string;
  x: number;
  z: number;
  footprint: { w: number; h: number };
  rotationDeg: number;
  heightM?: number;
  fallbackColor: string;
};

const modelCache = new Map<string, Promise<THREE.Object3D>>();

function loadModel(url: string): Promise<THREE.Object3D> {
  const cached = modelCache.get(url);
  if (cached) return cached;

  const promise = new GLTFLoader().loadAsync(url).then((gltf) => gltf.scene);
  modelCache.set(url, promise);
  return promise;
}

function createFallback(instance: ThreeModelInstance) {
  const height = Math.max(0.15, Math.min(4, (instance.heightM ?? 0.6) / 12));
  const geometry = new THREE.BoxGeometry(Math.max(0.4, instance.footprint.w * 0.8), height, Math.max(0.4, instance.footprint.h * 0.8));
  const material = new THREE.MeshStandardMaterial({ color: instance.fallbackColor, roughness: 0.75 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(instance.x, height / 2, instance.z);
  mesh.rotation.y = THREE.MathUtils.degToRad(-instance.rotationDeg);
  mesh.userData.disposableFallback = true;
  return mesh;
}

function prepareModel(source: THREE.Object3D, instance: ThreeModelInstance) {
  const object = source.clone(true);
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = true;
    child.receiveShadow = true;
    const material = child.material as THREE.Material | THREE.Material[] | undefined;
    if (!material) {
      child.material = new THREE.MeshStandardMaterial({ color: instance.fallbackColor, roughness: 0.75 });
    }
  });

  const sourceBox = new THREE.Box3().setFromObject(object);
  const size = sourceBox.getSize(new THREE.Vector3());
  const targetWidth = Math.max(0.5, instance.footprint.w * 0.86);
  const targetDepth = Math.max(0.5, instance.footprint.h * 0.86);
  const scaleX = size.x > 0 ? targetWidth / size.x : 1;
  const scaleZ = size.z > 0 ? targetDepth / size.z : 1;
  const scale = Math.min(scaleX, scaleZ);
  object.scale.setScalar(Number.isFinite(scale) && scale > 0 ? scale : 1);

  const fittedBox = new THREE.Box3().setFromObject(object);
  const center = fittedBox.getCenter(new THREE.Vector3());
  object.position.set(-center.x, -fittedBox.min.y, -center.z);

  const group = new THREE.Group();
  group.add(object);
  group.position.set(instance.x, 0, instance.z);
  group.rotation.y = THREE.MathUtils.degToRad(-instance.rotationDeg);
  return group;
}

export function ThreeModelCanvas({ models, grid, className = "" }: { models: ThreeModelInstance[]; grid: { rows: number; cols: number }; className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(models.length > 0);
  const [failed, setFailed] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const container = host;

    let disposed = false;
    setLoading(models.length > 0);
    setFailed(0);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f8fafc");

    const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 300);
    const centerX = grid.cols / 2;
    const centerZ = grid.rows / 2;
    const distance = Math.max(grid.cols, grid.rows) * 1.15;
    camera.position.set(centerX + distance * 0.65, distance * 0.7, centerZ + distance * 0.8);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(centerX, 0, centerZ);
    controls.minDistance = 2;
    controls.maxDistance = 100;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x94a3b8, 1.9));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(centerX + 8, 18, centerZ + 5);
    keyLight.castShadow = true;
    scene.add(keyLight);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(grid.cols, grid.rows),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(centerX, -0.02, centerZ);
    ground.receiveShadow = true;
    scene.add(ground);

    const gridHelper = new THREE.GridHelper(Math.max(grid.cols, grid.rows), Math.max(grid.cols, grid.rows), 0x94a3b8, 0xcbd5e1);
    gridHelper.position.set(centerX, 0, centerZ);
    scene.add(gridHelper);

    const addedObjects: THREE.Object3D[] = [];
    Promise.all(
      models.map(async (instance) => {
        try {
          const source = await loadModel(instance.url);
          return prepareModel(source, instance);
        } catch {
          setFailed((count) => count + 1);
          return createFallback(instance);
        }
      })
    ).then((objects) => {
      if (disposed) return;
      objects.forEach((object) => {
        addedObjects.push(object);
        scene.add(object);
      });
      setLoading(false);
    });

    function resize() {
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }

    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    renderer.setAnimationLoop(() => {
      controls.update();
      renderer.render(scene, camera);
    });

    return () => {
      disposed = true;
      observer.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      addedObjects.forEach((object) => {
        object.traverse((child) => {
          if (!child.userData.disposableFallback || !(child instanceof THREE.Mesh)) return;
          child.geometry.dispose();
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          materials.forEach((material) => material.dispose());
        });
      });
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [grid.cols, grid.rows, models]);

  return (
    <div ref={hostRef} className={`relative overflow-hidden ${className}`}>
      {loading ? <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/75 text-xs font-semibold text-slate-500">Loading GLB...</div> : null}
      {failed > 0 ? <div className="pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700">{failed} model fallback</div> : null}
    </div>
  );
}