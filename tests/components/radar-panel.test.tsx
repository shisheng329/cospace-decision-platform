// @vitest-environment jsdom

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "@/components/layout/LocaleProvider";
import { JsonProjectRepository } from "@/repositories";
import { RadarPanel } from "@/features/studio/ScoreDashboard/RadarPanel";

describe("Radar dimension navigation", () => {
  const originalRect = HTMLElement.prototype.getBoundingClientRect;
  afterEach(() => {
    cleanup();
    Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", { configurable: true, value: originalRect });
  });

  it("opens with keyboard and pointer and closes with Escape or a second activation", async () => {
    const project = await new JsonProjectRepository().getProjectOrThrow("dtwin-student-community");
    Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, value: class { observe() {} unobserve() {} disconnect() {} } });
    Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ width: 400, height: 224, top: 0, left: 0, right: 400, bottom: 224, x: 0, y: 0, toJSON: () => ({}) }) });
    render(<LocaleProvider><RadarPanel project={project} /></LocaleProvider>);
    const first = screen.getByTestId(`radar-dimension-${project.scoringRuleSet.dimensions[0].id}`);
    first.focus();
    fireEvent.keyDown(first, { key: "Enter" });
    fireEvent.click(first);
    expect(screen.getByTestId("radar-dimension-details")).toBeVisible();
    fireEvent.keyDown(first, { key: "Escape" });
    expect(screen.queryByTestId("radar-dimension-details")).toBeNull();
    fireEvent.click(first);
    expect(screen.getByTestId("radar-dimension-details")).toBeVisible();
    fireEvent.click(first);
    expect(screen.queryByTestId("radar-dimension-details")).toBeNull();
  });
});
