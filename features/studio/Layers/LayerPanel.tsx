"use client";

import type { Project } from "@/domain/types";
import type { PrimaryAnalysisLayer } from "@/repositories";
import { useLocale } from "@/components/layout/LocaleProvider";
import { isEvaluationLayerAvailable } from "./layer-availability";
import { useStudioStore } from "../studio-store";
import { getAnalysisColorScale } from "../analysis-color-scale";

const primaryLayers: PrimaryAnalysisLayer[] = ["green-ratio", "sunlight", "wind", "visibility"];
const zh = {
  primary: "\u4e3b\u56fe\u5c42", off: "\u5173\u95ed", green: "\u7eff\u5316\u7387", sunlight: "\u65e5\u7167", wind: "\u98ce\u73af\u5883", visibility: "\u89c6\u7ebf\u5206\u6790",
  opacity: "\u8986\u76d6\u5c42\u900f\u660e\u5ea6", details: "\u56fe\u5c42\u8be6\u60c5", updating: "\u6b63\u5728\u66f4\u65b0\u7a7a\u95f4\u5206\u6790\u2026", empty: "\u5f53\u524d\u5e03\u5c40\u6ca1\u6709\u53ef\u663e\u793a\u7684\u7a7a\u95f4\u7ed3\u679c\u3002",
  parameters: "\u89c6\u70b9\u53c2\u6570", current: "\u5f53\u524d\u89c6\u70b9", viewpoint: "\u89c6\u70b9", create: "\u65b0\u5efa", select: "\u8bf7\u5728\u753b\u5e03\u4e2d\u70b9\u51fb\u5408\u6cd5\u7a7a\u767d\u7f51\u683c\u9009\u62e9\u89c2\u5bdf\u4f4d\u7f6e\u3002",
  eye: "\u89c6\u70b9\u9ad8\u5ea6 (m)", heading: "\u671d\u5411 (\u00b0)", fov: "\u6c34\u5e73\u89c6\u573a\u89d2 (\u00b0)", distance: "\u6700\u5927\u8ddd\u79bb (m)", save: "\u4fdd\u5b58\u4fee\u6539", cancel: "\u53d6\u6d88", edit: "\u4fee\u6539\u89c6\u70b9", remove: "\u5220\u9664\u89c6\u70b9", status: "\u72b6\u6001",
  valid: "\u53ef\u7528", occupied: "\u89c6\u70b9\u88ab\u5355\u5143\u5360\u7528", restricted: "\u89c6\u70b9\u4f4d\u4e8e\u9650\u5236\u533a\u57df", outside: "\u89c6\u70b9\u4f4d\u4e8e\u573a\u5730\u5916", greenHelp: "\u57fa\u4e8e\u5355\u5143\u7eff\u5316\u5c5e\u6027\u7684\u7a7a\u95f4\u7f51\u683c\u3002", sunHelp: "\u5c55\u793a\u5f53\u524d\u5e03\u5c40\u4e0b\u7684\u65e5\u7167\u5206\u5e03\u3002", windHelp: "\u5c55\u793a\u4e3b\u5bfc\u98ce\u5411\u548c\u76f8\u5bf9\u5f3a\u5ea6\u3002", visibilityHelp: "\u89c6\u7ebf\u5206\u6790\u57fa\u4e8e\u5f53\u524d\u5e03\u5c40\u5305\u7edc\u4e0e\u9009\u5b9a\u89c6\u70b9\u53c2\u6570\u3002"
} as const;

const names: Record<PrimaryAnalysisLayer, { zh: string; en: string }> = {
  "green-ratio": { zh: zh.green, en: "Green ratio" }, sunlight: { zh: zh.sunlight, en: "Sunlight" }, wind: { zh: zh.wind, en: "Wind" }, visibility: { zh: zh.visibility, en: "Visibility analysis" }
};
const help: Record<PrimaryAnalysisLayer, { zh: string; en: string }> = {
  "green-ratio": { zh: zh.greenHelp, en: "Spatial grid derived from greenery attributes." }, sunlight: { zh: zh.sunHelp, en: "Sunlight distribution for the current layout." }, wind: { zh: zh.windHelp, en: "Prevailing direction and relative intensity." }, visibility: { zh: "\u521b\u5efa\u6216\u9009\u62e9 2D \u89c6\u70b9\u3002", en: "Create or select a 2D viewpoint." }
};

function formatValue(value: number | null, unit: string) { return value === null ? "\u2014" : `${Number(value.toFixed(2))} ${unit === "ratio" ? "" : unit}`.trim(); }
function statusLabel(status: string | undefined, chinese: boolean) {
  if (!status || status === "valid") return chinese ? zh.valid : "Valid";
  if (status === "invalid_occupied") return chinese ? zh.occupied : "Occupied";
  if (status === "invalid_restricted") return chinese ? zh.restricted : "Restricted";
  return chinese ? zh.outside : "Outside the site";
}

export function LayerPanel({ project }: { project: Project }) {
  const { locale, t } = useLocale();
  const chinese = locale === "zh";
  const activeLayer = useStudioStore((state) => state.activeAnalysisLayer);
  const opacity = useStudioStore((state) => state.analysisOpacity);
  const layers = useStudioStore((state) => state.environmentLayers);
  const evaluationStatus = useStudioStore((state) => state.evaluationStatus);
  const evaluationError = useStudioStore((state) => state.evaluationError);
  const probes = useStudioStore((state) => state.visibilityProbes);
  const activeProbe = useStudioStore((state) => state.visibilityProbe);
  const activeProbeId = useStudioStore((state) => state.activeProbeId);
  const draft = useStudioStore((state) => state.visibilityProbeDraft);
  const probeMode = useStudioStore((state) => state.visibilityProbeMode);
  const probeError = useStudioStore((state) => state.probeError);
  const probeDraftValid = useStudioStore((state) => state.probeDraftValid);
  const setLayer = useStudioStore((state) => state.setActiveAnalysisLayer);
  const setOpacity = useStudioStore((state) => state.setAnalysisOpacity);
  const updateDraft = useStudioStore((state) => state.updateVisibilityProbeDraft);
  const confirmDraft = useStudioStore((state) => state.confirmVisibilityProbe);
  const editProbe = useStudioStore((state) => state.editVisibilityProbe);
  const createProbe = useStudioStore((state) => state.createVisibilityProbe);
  const activateProbe = useStudioStore((state) => state.activateVisibilityProbe);
  const cancelDraft = useStudioStore((state) => state.cancelVisibilityProbeEdit);
  const deleteProbe = useStudioStore((state) => state.deleteVisibilityProbe);
  const result = layers.find((layer) => layer.layerId === activeLayer);
  const available = isEvaluationLayerAvailable(result);
  const colorScale = activeLayer ? getAnalysisColorScale(project, activeLayer) : undefined;
  const scaleUnit = activeLayer === "green-ratio" ? "%" : activeLayer === "sunlight" ? "h" : activeLayer === "wind" ? (chinese ? "\u76f8\u5bf9\u98ce\u5f3a" : "relative wind strength") : "";

  return <div className="flex h-full min-h-0 flex-col bg-white" data-testid="analysis-layer-panel"><div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
    <fieldset className="space-y-1.5"><legend className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{chinese ? zh.primary : "Primary layer"}</legend>
      <label className="flex cursor-pointer items-center gap-2 rounded-md bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-700"><input type="radio" name="primary-analysis-layer" checked={!activeLayer} onChange={() => setLayer(project, undefined)} />{chinese ? zh.off : "Off"}</label>
      {primaryLayers.map((layerId) => { const layer = layers.find((item) => item.layerId === layerId); const enabled = layerId === "visibility" || evaluationStatus === "calculating" || isEvaluationLayerAvailable(layer); return <label key={layerId} className={`flex items-start gap-2 rounded-md px-2 py-1.5 text-xs ${enabled ? "cursor-pointer bg-slate-50 hover:bg-blue-50" : "cursor-not-allowed bg-slate-50/60 opacity-60"}`}><input type="radio" name="primary-analysis-layer" disabled={!enabled} checked={activeLayer === layerId} onChange={() => setLayer(project, layerId)} /><span className="min-w-0 flex-1"><span className="block font-bold text-slate-700">{t(names[layerId])}</span><span className="block text-[10px] leading-4 text-slate-500">{t(help[layerId])}</span></span></label>; })}
    </fieldset>
    {activeLayer ? <section className="space-y-2 border-t border-slate-200 pt-3" aria-label={chinese ? zh.details : "Layer details"}><label className="block text-[10px] font-bold text-slate-600"><span className="flex justify-between"><span>{chinese ? zh.opacity : "Overlay opacity"}</span><span>{Math.round(opacity * 100)}%</span></span><input aria-label={chinese ? zh.opacity : "Overlay opacity"} className="mt-1 w-full" type="range" min="0.1" max="0.9" step="0.05" value={opacity} onChange={(event) => setOpacity(project, Number(event.target.value))} /></label>{evaluationStatus === "calculating" ? <div role="status" className="rounded-md bg-blue-50 px-2 py-2 text-[10px] text-blue-700">{chinese ? zh.updating : "Updating spatial analysis..."}</div> : null}{evaluationStatus === "failed" ? <div role="alert" className="rounded-md bg-rose-50 px-2 py-2 text-[10px] text-rose-700">{chinese ? "\u5206\u6790\u5931\u8d25\uff1a" : "Analysis failed: "}{evaluationError}</div> : null}{evaluationStatus !== "calculating" && evaluationStatus !== "failed" && !available && activeLayer !== "visibility" ? <div className="rounded-md bg-slate-50 px-2 py-2 text-[10px] text-slate-500">{chinese ? zh.empty : "No spatial result is available for this layout."}</div> : null}{result && available ? <div className="rounded-lg border border-slate-200 bg-slate-50 p-2" data-testid="analysis-layer-legend"><div className="h-2 rounded-full" style={{ background: colorScale ? `linear-gradient(to right, ${colorScale.stops.map((stop) => stop.color).join(", ")})` : "#e2e8f0" }} /><div className="mt-1 flex justify-between text-[9px] text-slate-500"><span>{formatValue(colorScale?.domain[0] ?? result.min, scaleUnit || result.unit)}</span><span>{formatValue(colorScale?.domain[1] ?? result.max, scaleUnit || result.unit)}</span></div><p className="mt-1 text-[10px] font-semibold text-slate-700">{t(result.legend)}</p></div> : null}</section> : null}
    {activeLayer === "visibility" ? <section className="space-y-2 rounded-lg border border-violet-200 bg-violet-50/60 p-2.5" aria-label={chinese ? zh.parameters : "Probe parameters"}>{probes.length > 0 ? <div className="flex items-center gap-1"><select aria-label={chinese ? zh.current : "Active viewpoint"} value={activeProbeId} onChange={(event) => activateProbe(project, event.target.value)} className="min-w-0 flex-1 rounded border border-violet-200 bg-white px-2 py-1 text-xs">{probes.map((item, index) => <option key={item.id} value={item.id}>{item.name ?? `${chinese ? zh.viewpoint : "Viewpoint"} ${index + 1}`}</option>)}</select><button type="button" className="rounded border border-violet-300 bg-white px-2 py-1 text-xs font-bold text-violet-700" onClick={createProbe}>{chinese ? zh.create : "New"}</button></div> : null}{probeMode === "selecting" ? <p className="text-[11px] font-semibold text-violet-800">{chinese ? zh.select : "Click a legal empty grid cell to place the viewpoint."}</p> : null}{draft ? <><p className="text-[10px] text-violet-700">{chinese ? `\u4f4d\u7f6e\uff1a${draft.row + 1} \u884c\uff0c${draft.col + 1} \u5217\u3002` : `Position: row ${draft.row + 1}, column ${draft.col + 1}.`}</p>{([["eyeHeightM", chinese ? zh.eye : "Eye height (m)", 0.5, 3, 0.1], ["headingDeg", chinese ? zh.heading : "Heading (degrees)", 0, 359, 1], ["horizontalFovDeg", chinese ? zh.fov : "Horizontal FOV (degrees)", 20, 180, 5], ["maxDistanceM", chinese ? zh.distance : "Maximum distance (m)", 1, Math.min(80, Math.hypot(project.site.widthM, project.site.heightM)), 1]] as const).map(([key, label, min, max, step]) => <label key={key} className="block text-[10px] font-semibold text-slate-600">{label}<input aria-label={label} className="mt-0.5 w-full rounded border border-violet-200 bg-white px-2 py-1 text-xs" type="number" min={min} max={max} step={step} value={Number(draft[key].toFixed(2))} onChange={(event) => updateDraft(project, { [key]: Number(event.target.value) })} /></label>)}<div className="flex gap-2"><button type="button" className="flex-1 rounded-md bg-violet-600 px-2 py-1.5 text-xs font-bold text-white" disabled={probeDraftValid === false} onKeyDown={(event) => { if (event.key === "Enter" && probeDraftValid === false) event.preventDefault(); }} onClick={() => confirmDraft(project)}>{chinese ? zh.save : "Save changes"}</button><button type="button" className="rounded-md border border-violet-300 bg-white px-2 py-1.5 text-xs font-bold text-violet-700" onClick={cancelDraft}>{chinese ? zh.cancel : "Cancel"}</button></div></> : null}{activeProbe && probeMode === "idle" ? <div className="space-y-2 text-[10px] text-slate-600"><p>{chinese ? `${zh.status}\uff1a${statusLabel(activeProbe.status, true)}` : `Status: ${statusLabel(activeProbe.status, false)}`}</p><p>{`${chinese ? "\u89c6\u70b9" : "Eye"} ${activeProbe.eyeHeightM.toFixed(2)}m \u00b7 ${chinese ? zh.heading : "Heading"} ${activeProbe.headingDeg.toFixed(0)}\u00b0 \u00b7 FOV ${activeProbe.horizontalFovDeg.toFixed(0)}\u00b0 \u00b7 ${activeProbe.maxDistanceM.toFixed(0)}m`}</p><div className="flex gap-2"><button type="button" className="flex-1 rounded border border-violet-300 bg-white px-2 py-1 font-bold text-violet-700" onClick={editProbe}>{chinese ? zh.edit : "Edit probe"}</button><button type="button" className="flex-1 rounded border border-rose-200 bg-white px-2 py-1 font-bold text-rose-600" onClick={() => deleteProbe(project)}>{chinese ? zh.remove : "Delete probe"}</button></div></div> : null}{probeError ? <p role="alert" className="rounded bg-rose-100 px-2 py-1 text-[10px] text-rose-700">{probeError}</p> : null}<p className="text-[9px] leading-4 text-violet-700">{chinese ? zh.visibilityHelp : "Visibility analysis uses the current layout envelope and viewpoint parameters."}</p></section> : null}
  </div></div>;
}