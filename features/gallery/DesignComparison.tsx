"use client";

import { useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import type { DesignVersion } from "@/domain/design";
import type { Project } from "@/domain/types";
import { LayoutPreview } from "./LayoutPreview";

type Option = { title: string; version: DesignVersion };

function format(value?: number | null) {
  return value == null ? "—" : value.toFixed(1);
}

export function DesignComparison({ options, project }: { options: Option[]; project: Project }) {
  const { locale, t } = useLocale();
  const zh = locale === "zh";
  const [first, setFirst] = useState(options[1].version.id);
  const [second, setSecond] = useState(options[0].version.id);
  const left = options.find((item) => item.version.id === first) ?? options[1];
  const right = options.find((item) => item.version.id === second && item !== left) ?? options.find((item) => item !== left);
  if (!right) return null;
  const a = left.version;
  const b = right.version;
  const comparable = a.projectVersion === b.projectVersion && a.projectVersion === project.projectVersion &&
    a.ruleSetVersion === b.ruleSetVersion && a.simulationVersion === b.simulationVersion &&
    a.evaluationResult && b.evaluationResult && a.evaluationResult.formulaVersion === b.evaluationResult.formulaVersion &&
    a.evaluationResult.calculationRevision === b.evaluationResult.calculationRevision;
  const metrics = [
    { name: zh ? "综合评分" : "Overall", before: a.evaluationResult?.overallScore, after: b.evaluationResult?.overallScore },
    ...project.scoringRuleSet.dimensions.map((dimension) => ({
      name: t(dimension.name),
      before: a.evaluationResult?.dimensions.find((result) => result.dimensionId === dimension.id)?.score,
      after: b.evaluationResult?.dimensions.find((result) => result.dimensionId === dimension.id)?.score
    }))
  ];
  const changes = metrics.map(({ before, after, name }) => ({
    name, before, after,
    change: before == null || after == null ? null : Number((Number(format(after)) - Number(format(before))).toFixed(1))
  }));
  const units = b.placedUnits.length - a.placedUnits.length;
  const difference = changes[0].change;
  const quantity = units === 0 ? (zh ? "单元数量相同" : "Same unit count")
    : zh ? `单元${units > 0 ? "增加" : "减少"} ${Math.abs(units)} 个` : `${units > 0 ? "+" : ""}${units} units`;
  return (
    <section aria-label={zh ? "方案对比" : "Compare designs"} className="mb-6 rounded-lg border border-slate-200 bg-white p-4 sm:p-6">
      <p role="status" className="mx-auto mb-4 max-w-4xl text-sm font-medium leading-6">
        {zh ? "相较于对照方案，" : "Compared with the baseline · "}{quantity}
        {comparable && difference != null && (
          <span className="text-blue-800"> · {zh ? "综合评分" : "Overall score "}
            {difference === 0 ? (zh ? "不变" : "unchanged") : zh ? `${difference > 0 ? "提高" : "降低"} ${Math.abs(difference).toFixed(1)} 分` : `${difference > 0 ? "+" : ""}${difference.toFixed(1)}`}
          </span>
        )}
      </p>
      <div className="mx-auto grid max-w-4xl grid-cols-2 gap-3 sm:gap-8">
        {[left, right].map(({ version }, i) => (
          <div key={i} className="min-w-0">
            <label className="mb-3 block text-sm font-semibold">
              {i === 0 ? (zh ? "对照方案" : "Baseline") : (zh ? "比较方案" : "Alternative")}
              <select aria-label={i === 0 ? (zh ? "对照方案" : "Baseline") : (zh ? "比较方案" : "Alternative")} className="mt-2 block w-full truncate rounded-md border border-slate-300 bg-white p-2 text-sm font-normal" value={version.id} onChange={(event) => {
                if (i === 0) {
                  if (event.target.value === b.id) setSecond(a.id);
                  setFirst(event.target.value);
                } else {
                  if (event.target.value === a.id) setFirst(b.id);
                  setSecond(event.target.value);
                }
              }}>
                {options.map((item) => <option key={item.version.id} value={item.version.id}>{item.title} · v{item.version.versionNumber}</option>)}
              </select>
            </label>
            <LayoutPreview project={project} layout={version} />
            <p className="mt-2 text-xs text-slate-600">{version.placedUnits.length} {zh ? "个单元" : "units"} · {new Date(version.createdAt).toLocaleString()}</p>
          </div>
        ))}
      </div>
      {comparable ? (
        <table className="mx-auto mt-6 w-full max-w-4xl table-fixed text-right text-xs sm:text-sm">
          <thead className="text-slate-500">
            <tr><th className="w-2/5 pb-3 text-left">{zh ? "评价维度" : "Dimension"}</th><th>{zh ? "对照" : "Baseline"}</th><th>{zh ? "比较" : "Alternative"}</th><th>{zh ? "变化" : "Change"}</th></tr>
          </thead>
          <tbody>
            {changes.map(({ name, before, after, change }) => {
              return (
                <tr key={name} className="border-t border-slate-200 first:font-semibold">
                  <th scope="row" className="py-2 text-left font-medium">{name}</th>
                  <td>{format(before)}</td><td>{format(after)}</td>
                  <td className={change && change > 0 ? "text-emerald-700" : change && change < 0 ? "text-amber-800" : "text-slate-500"}>
                    {change && change > 0 ? "+" : ""}{format(change)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <caption className="caption-bottom pt-3 text-left text-xs leading-5 text-slate-500">{zh ? "变化按表中的比较分数减去对照分数计算。横线表示缺少结果。日照与风环境为估算。" : "Change uses the displayed scores, alternative minus baseline. A dash means no result. Sunlight and wind are estimates."}</caption>
        </table>
      ) : <p role="status" className="mt-4 text-sm text-amber-800">{a.evaluationResult && b.evaluationResult && a.evaluationResult.calculationRevision !== b.evaluationResult.calculationRevision
        ? (zh ? "两个版本采用不同的日照计时方式，仅展示布局。分别在工作台另存新版本后可比较评分。" : "Sunlight calculation methods differ. Save a new version of each layout in Studio to compare scores.")
        : (zh ? "项目或分析规则版本不同，或缺少评价结果，仅展示布局。" : "Project or analysis versions differ, or a result is missing. Only layouts are shown.")}</p>}
    </section>
  );
}
