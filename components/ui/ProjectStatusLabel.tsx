import { useLocale } from "@/components/layout/LocaleProvider";
import type { ProjectStatus } from "@/domain/types";

const labels: Record<ProjectStatus, { zh: string; en: string }> = {
  draft: { zh: "草稿", en: "Draft" },
  active: { zh: "进行中", en: "Active" },
  archived: { zh: "已归档", en: "Archived" }
};

export function ProjectStatusLabel({ status }: { status: ProjectStatus }) {
  const { t } = useLocale();
  return (
    <span className="flex items-center gap-2 font-medium text-slate-700">
      <span className={`h-2 w-2 rounded-full ${status === "active" ? "bg-emerald-600" : "bg-slate-400"}`} />
      {t(labels[status])}
    </span>
  );
}
