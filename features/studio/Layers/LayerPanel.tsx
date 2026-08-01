"use client";

import type { Project } from "@/domain/types";
import type { PrimaryAnalysisLayer } from "@/repositories";
import { useLocale } from "@/components/layout/LocaleProvider";
import { isEvaluationLayerAvailable } from "./layer-availability";
import { useStudioStore } from "../studio-store";

const primaryLayers: PrimaryAnalysisLayer[] = ["green-ratio", "sunlight", "wind", "visibility"];
const fallbackNames: Record<PrimaryAnalysisLayer, { zh: string; en: string }> = {
  "green-ratio": { zh: "绿化率", en: "Green ratio" },
  sunlight: { zh: "日照", en: "Sunlight" },
  wind: { zh: "风环境", en: "Wind" },
  visibility: { zh: "视线分析", en: "Visibility probe" }
};
const primaryDescriptions: Record<PrimaryAnalysisLayer, { zh: string; en: string }> = {
  "green-ratio": { zh: "基于 BaseUnit 绿化属性生成的空间网格。", en: "Spatial grid derived from BaseUnit greenery attributes." },
  sunlight: { zh: "代表日简化包络日照时数。", en: "Envelope-level sunlight hours for the configured representative day." },
  wind: { zh: "主导风向、相对强度与简化遮挡向量。", en: "Prevailing direction, relative magnitude, and simplified blockage vectors." },
  visibility: { zh: "仅分析用户主动设置的 2D 视点；不同于场地级 S44 评分。", en: "Analyzes only a user-defined 2D probe; distinct from the site-level S44 score." }
};

function formatValue(value: number | null, unit: string) {
  if (value === null) return "—";
  return `${Number(value.toFixed(2))} ${unit === "ratio" ? "" : unit}`.trim();
}

export function LayerPanel({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const activeLayer = useStudioStore((state) => state.activeAnalysisLayer);
  const opacity = useStudioStore((state) => state.analysisOpacity);
  const auxiliary = useStudioStore((state) => state.analysisAuxiliary);
  const environmentLayers = useStudioStore((state) => state.environmentLayers);
  const evaluationStatus = useStudioStore((state) => state.evaluationStatus);
  const evaluationError = useStudioStore((state) => state.evaluationError);
  const probe = useStudioStore((state) => state.visibilityProbe);
  const probes = useStudioStore((state) => state.visibilityProbes);
  const activeProbeId = useStudioStore((state) => state.activeProbeId);
  const probeDraft = useStudioStore((state) => state.visibilityProbeDraft);
  const probeMode = useStudioStore((state) => state.visibilityProbeMode);
  const probeError = useStudioStore((state) => state.probeError);
  const setActiveLayer = useStudioStore((state) => state.setActiveAnalysisLayer);
  const setOpacity = useStudioStore((state) => state.setAnalysisOpacity);
  const toggleAuxiliary = useStudioStore((state) => state.toggleAnalysisAuxiliary);
  const updateProbe = useStudioStore((state) => state.updateVisibilityProbeDraft);
  const confirmProbe = useStudioStore((state) => state.confirmVisibilityProbe);
  const editProbe = useStudioStore((state) => state.editVisibilityProbe);
  const createProbe = useStudioStore((state) => state.createVisibilityProbe);
  const activateProbe = useStudioStore((state) => state.activateVisibilityProbe);
  const cancelProbe = useStudioStore((state) => state.cancelVisibilityProbeEdit);
  const deleteProbe = useStudioStore((state) => state.deleteVisibilityProbe);
  const result = environmentLayers.find((item) => item.layerId === activeLayer);
  const available = isEvaluationLayerAvailable(result);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white" data-testid="analysis-layer-panel">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <fieldset className="space-y-1.5">
          <legend className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{locale === "zh" ? "主图层" : "Primary layer"}</legend>
          <label className="flex cursor-pointer items-center gap-2 rounded-md bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-700">
            <input type="radio" name="primary-analysis-layer" checked={!activeLayer} onChange={() => setActiveLayer(project, undefined)} />
            {locale === "zh" ? "关闭" : "Off"}
          </label>
          {primaryLayers.map((layerId) => {
            const layerResult = environmentLayers.find((item) => item.layerId === layerId);
            const layerAvailable = layerId === "visibility" || evaluationStatus === "calculating" || isEvaluationLayerAvailable(layerResult);
            return (
              <label key={layerId} className={`flex items-start gap-2 rounded-md px-2 py-1.5 text-xs ${layerAvailable ? "cursor-pointer bg-slate-50 hover:bg-blue-50" : "cursor-not-allowed bg-slate-50/60 opacity-60"}`}>
                <input type="radio" name="primary-analysis-layer" value={layerId} disabled={!layerAvailable} checked={activeLayer === layerId} onChange={() => setActiveLayer(project, layerId)} />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold text-slate-700">{t(fallbackNames[layerId])}</span>
                  <span className="block text-[10px] leading-4 text-slate-500">{t(primaryDescriptions[layerId])}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
{activeLayer ? (
          <section className="space-y-2 border-t border-slate-200 pt-3" aria-label={locale === "zh" ? "图层详情" : "Layer details"}>
            <label className="block text-[10px] font-bold text-slate-600">
              <span className="flex justify-between"><span>{locale === "zh" ? "覆盖层透明度" : "Overlay opacity"}</span><span>{Math.round(opacity * 100)}%</span></span>
              <input aria-label={locale === "zh" ? "覆盖层透明度" : "Overlay opacity"} className="mt-1 w-full" type="range" min="0.1" max="0.9" step="0.05" value={opacity} onChange={(event) => setOpacity(project, Number(event.target.value))} />
            </label>

            {evaluationStatus === "calculating" ? <div role="status" className="rounded-md bg-blue-50 px-2 py-2 text-[10px] text-blue-700">{locale === "zh" ? "正在更新空间分析…" : "Updating spatial analysis…"}</div> : null}
            {evaluationStatus === "failed" ? <div role="alert" className="rounded-md bg-rose-50 px-2 py-2 text-[10px] text-rose-700">{locale === "zh" ? "分析失败：" : "Analysis failed: "}{evaluationError}</div> : null}
            {evaluationStatus !== "calculating" && evaluationStatus !== "failed" && !available && activeLayer !== "visibility" ? <div className="rounded-md bg-slate-50 px-2 py-2 text-[10px] text-slate-500">{locale === "zh" ? "当前布局没有可显示的空间结果。" : "No spatial result is available for this layout."}</div> : null}

            {result && available ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2" data-testid="analysis-legend">
                <div className="h-2 rounded-full bg-gradient-to-r from-sky-100 via-amber-300 to-rose-500" />
                <div className="mt-1 flex justify-between text-[9px] text-slate-500"><span>{formatValue(result.min, result.unit)}</span><span>{formatValue(result.max, result.unit)}</span></div>
                <p className="mt-1 text-[10px] font-semibold text-slate-700">{t(result.legend)}</p>
              </div>
            ) : null}
          </section>
        ) : null}

        {activeLayer === "visibility" ? (
          <section className="space-y-2 rounded-lg border border-violet-200 bg-violet-50/60 p-2.5" aria-label={locale === "zh" ? "视点参数" : "Probe parameters"}>
            {probes.length > 0 ? <div className="flex items-center gap-1"><select aria-label={locale === "zh" ? "\u5f53\u524d\u89c6\u70b9" : "Active viewpoint"} value={activeProbeId} onChange={(event) => activateProbe(project, event.target.value)} className="min-w-0 flex-1 rounded border border-violet-200 bg-white px-2 py-1 text-xs">{probes.map((item, index) => <option key={item.id} value={item.id}>{item.name ?? (locale === "zh" ? `\u89c6\u70b9${index + 1}` : `Viewpoint ${index + 1}`)}</option>)}</select><button type="button" className="rounded border border-violet-300 bg-white px-2 py-1 text-xs font-bold text-violet-700" onClick={createProbe}>{locale === "zh" ? "\u65b0\u5efa" : "New"}</button></div> : null}
            {probeMode === "selecting" ? <p className="text-[11px] font-semibold text-violet-800">{locale === "zh" ? "请在画布中点击合法空白网格选择观察位置。" : "Click a legal empty grid cell to place the viewpoint."}</p> : null}
            {probeDraft ? (
              <>
                <p className="text-[10px] text-violet-700">{locale === "zh" ? `位置：第 ${probeDraft.row + 1} 行，第 ${probeDraft.col + 1} 列。拖动画布方向箭头可设置朝向。` : `Position: row ${probeDraft.row + 1}, column ${probeDraft.col + 1}. Drag the canvas arrow to set heading.`}</p>
                {([
                  ["eyeHeightM", locale === "zh" ? "视点高度 (m)" : "Eye height (m)", 0.5, 3, 0.1],
                  ["headingDeg", locale === "zh" ? "朝向 (°)" : "Heading (°)", 0, 359, 1],
                  ["horizontalFovDeg", locale === "zh" ? "水平视场角 (°)" : "Horizontal FOV (°)", 20, 180, 5],
                  ["maxDistanceM", locale === "zh" ? "最大距离 (m)" : "Maximum distance (m)", 1, Math.min(80, Math.hypot(project.site.widthM, project.site.heightM)), 1]
                ] as const).map(([key, label, min, max, step]) => (
                  <label key={key} className="block text-[10px] font-semibold text-slate-600">{label}
                    <input aria-label={label} className="mt-0.5 w-full rounded border border-violet-200 bg-white px-2 py-1 text-xs" type="number" min={min} max={max} step={step} value={Number(probeDraft[key].toFixed(2))} onChange={(event) => updateProbe({ [key]: Number(event.target.value) })} />
                  </label>
                ))}
                <div className="flex gap-2"><button type="button" className="flex-1 rounded-md bg-violet-600 px-2 py-1.5 text-xs font-bold text-white" onClick={() => confirmProbe(project)}>{locale === "zh" ? "保存修改" : "Save changes"}</button><button type="button" className="rounded-md border border-violet-300 bg-white px-2 py-1.5 text-xs font-bold text-violet-700" onClick={cancelProbe}>{locale === "zh" ? "取消" : "Cancel"}</button></div>
              </>
            ) : null}
            {probe && probeMode === "idle" ? (
              <div className="space-y-2 text-[10px] text-slate-600">
                <p>{locale === "zh" ? `视点 ${probe.eyeHeightM.toFixed(2)}m · 朝向 ${probe.headingDeg.toFixed(0)}° · FOV ${probe.horizontalFovDeg.toFixed(0)}° · ${probe.maxDistanceM.toFixed(0)}m` : `Eye ${probe.eyeHeightM.toFixed(2)}m · heading ${probe.headingDeg.toFixed(0)}° · FOV ${probe.horizontalFovDeg.toFixed(0)}° · ${probe.maxDistanceM.toFixed(0)}m`}</p>
                <div className="flex gap-2"><button type="button" className="flex-1 rounded border border-violet-300 bg-white px-2 py-1 font-bold text-violet-700" onClick={editProbe}>{locale === "zh" ? "修改视点" : "Edit probe"}</button><button type="button" className="flex-1 rounded border border-rose-200 bg-white px-2 py-1 font-bold text-rose-600" onClick={() => deleteProbe(project)}>{locale === "zh" ? "删除视点" : "Delete probe"}</button></div>
              </div>
            ) : null}
            {probeError ? <p role="alert" className="rounded bg-rose-100 px-2 py-1 text-[10px] text-rose-700">{probeError}</p> : null}
            <p className="text-[9px] leading-4 text-violet-700">{locale === "zh" ? "视线分析基于当前布局包络与选定视点参数。" : "Visibility analysis uses the current layout envelope and the selected viewpoint parameters."}</p>
          </section>
        ) : null}
      </div>
    </div>
  );
}