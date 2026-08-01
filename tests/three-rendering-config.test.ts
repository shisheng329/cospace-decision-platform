import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { getStudioCameraFit, prepareThreeMaterial, studioThreeConfig } from "@/features/studio/Viewport/ThreeModelCanvas";
import { getUnitDisplayColor } from "@/features/studio/unit-presentation";

describe("P1.1 Three.js camera and rendering configuration", () => {
  const grid = { rows: 18, cols: 24, cellSizeM: 2 };

  it("uses distinct perspective and true orthographic fit configurations with a stable site target", () => {
    const perspective = getStudioCameraFit(grid, "perspective", 16 / 9);
    const orthographic = getStudioCameraFit(grid, "orthographic", 16 / 9);
    expect(perspective).toMatchObject({ projection: "perspective", target: { x: 24, y: 0, z: 18 }, perspectiveFovDeg: 42 });
    expect(orthographic).toMatchObject({ projection: "orthographic", target: perspective.target });
    expect(orthographic.orthographicHalfHeight).toBeGreaterThan(0);
    expect(Number.isFinite(orthographic.position.x)).toBe(true);
    expect(Number.isFinite(orthographic.position.y)).toBe(true);
  });

  it("keeps source material color while configuring texture color space", () => {
    const texture = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ color: "#7c9f6e", map: texture });
    prepareThreeMaterial(material);
    expect(material.color.getHexString()).toBe("7c9f6e");
    expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it("uses a restrained differentiated fallback palette and a bounded light/shadow configuration", () => {
    expect(getUnitDisplayColor({ category: "building" })).toBe("#cbd5e1");
    expect(getUnitDisplayColor({ category: "landscape" })).toBe("#78966e");
    expect(getUnitDisplayColor({ category: "custom" })).toBe("#8b9aae");
    expect(studioThreeConfig).toMatchObject({ shadows: true, hemisphereIntensity: 1.35, keyIntensity: 2.45, fillIntensity: 0.42 });
  });
});