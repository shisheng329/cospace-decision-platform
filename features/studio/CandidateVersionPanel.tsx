"use client";

import { Check, History, Sparkles, X } from "lucide-react";
import type { Project } from "@/domain/types";
import { candidateOperationLabel } from "@/engines/candidate-layout-engine";
import { LocalStorageDesignRepository } from "@/repositories";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useStudioStore } from "./studio-store";

export function CandidateVersionPanel({ project }: { project: Project }) {
  const { locale } = useLocale();
  const activeLayoutId = useStudioStore((state) => state.activeLayoutId);
  const workingRevisionId = useStudioStore((state) => state.workingRevisionId);
  const candidate = useStudioStore((state) => state.candidate);
  const candidatePreviewOpen = useStudioStore((state) => state.candidatePreviewOpen);
  const createDemoCandidate = useStudioStore((state) => state.createDemoCandidate);
  const acceptCandidateOperation = useStudioStore((state) => state.acceptCandidateOperation);
  const acceptAllCandidateOperations = useStudioStore((state) => state.acceptAllCandidateOperations);
  const rejectCandidate = useStudioStore((state) => state.rejectCandidate);
  const exitCandidatePreview = useStudioStore((state) => state.exitCandidatePreview);
  const restoreDesignVersion = useStudioStore((state) => state.restoreDesignVersion);
  const repository = new LocalStorageDesignRepository();
  const versions = activeLayoutId ? repository.listVersions(activeLayoutId) : [];
  const design = activeLayoutId ? repository.getDesignRecord(activeLayoutId) : undefined;
  const pending = candidate?.operations.filter((item) => item.state === "pending" || item.state === "invalid") ?? [];
  const stale = candidate?.status === "stale" || Boolean(candidate && workingRevisionId && candidate.baseRevisionId !== workingRevisionId);

  return (
    <section className="border-b border-slate-200 bg-slate-50/70 p-3" aria-label={locale === "zh" ? "候选方案与版本" : "Candidates and versions"}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-slate-700">{locale === "zh" ? "候选方案与版本" : "Candidates & versions"}</div>
          <div className="mt-0.5 text-[10px] text-slate-400">{locale === "zh" ? "本地演示，不是 AI 结果" : "Local demo, not an AI result"}</div>
        </div>
        <button
          type="button"
          onClick={() => createDemoCandidate(project)}
          className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-cyan-700"
        >
          <Sparkles size={12} /> {locale === "zh" ? "生成本地候选" : "Demo candidate"}
        </button>
      </div>

      {candidate && candidatePreviewOpen ? (
        <div className="mt-3 rounded-lg border border-cyan-200 bg-white p-2.5" data-candidate-status={candidate.status}>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-cyan-800">{locale === "zh" ? "候选预览" : "Candidate preview"}</div>
            <button type="button" onClick={exitCandidatePreview} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label={locale === "zh" ? "退出候选预览" : "Exit candidate preview"}><X size={13} /></button>
          </div>
          {stale ? (
            <p className="mt-2 rounded bg-amber-50 p-2 text-[11px] font-semibold text-amber-700">
              {locale === "zh" ? "候选已过期：工作版本已变化，请重新生成。" : "Candidate is stale because the working revision changed."}
            </p>
          ) : null}
          <div className="mt-2 space-y-1.5">
            {pending.map((item, index) => (
              <div key={item.operation.id} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1.5 text-[11px]">
                <span className={item.state === "invalid" ? "text-amber-700" : "text-slate-600"}>
                  {index + 1}. {candidateOperationLabel(item.operation.kind)} · {item.validationStatus ?? item.state}
                </span>
                <button
                  type="button"
                  disabled={stale || item.state === "invalid"}
                  onClick={() => acceptCandidateOperation(project, item.operation.id)}
                  className="rounded bg-white px-2 py-1 font-bold text-cyan-700 ring-1 ring-cyan-200 disabled:cursor-not-allowed disabled:text-slate-300 disabled:ring-slate-200"
                >
                  {locale === "zh" ? "接受此项" : "Accept"}
                </button>
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-1.5">
            <button type="button" disabled={stale || pending.length === 0 || pending.some((item) => item.state === "invalid")} onClick={() => acceptAllCandidateOperations(project)} className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-cyan-600 px-2 py-1.5 text-[11px] font-bold text-white disabled:bg-slate-300">
              <Check size={12} /> {locale === "zh" ? "全部接受" : "Accept all"}
            </button>
            <button type="button" onClick={rejectCandidate} className="flex-1 rounded bg-white px-2 py-1.5 text-[11px] font-bold text-rose-600 ring-1 ring-rose-200">
              {locale === "zh" ? "拒绝候选" : "Reject"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-3">
        <div className="flex items-center gap-1 text-[11px] font-bold text-slate-500"><History size={12} /> {locale === "zh" ? "历史版本" : "Version history"}</div>
        {versions.length === 0 ? (
          <p className="mt-1 text-[11px] text-slate-400">{locale === "zh" ? "保存方案后显示不可变版本。" : "Save the design to create immutable versions."}</p>
        ) : (
          <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto">
            {versions.map((version) => (
              <div key={version.id} className="flex items-center justify-between gap-2 rounded bg-white px-2 py-1.5 text-[11px] ring-1 ring-slate-200">
                <span>v{version.versionNumber} · {version.source}{version.restoredFromVersionId ? " ↩" : ""}</span>
                <button
                  type="button"
                  disabled={design?.currentVersionId === version.id}
                  onClick={() => {
                    const confirmed = window.confirm(locale === "zh" ? "恢复该版本将创建一个新的 restore 版本，是否继续？" : "Restoring creates a new restore version. Continue?");
                    if (confirmed) restoreDesignVersion(project, version);
                  }}
                  className="font-bold text-blue-600 disabled:text-slate-300"
                >
                  {design?.currentVersionId === version.id ? (locale === "zh" ? "当前" : "Current") : (locale === "zh" ? "恢复" : "Restore")}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
