import Link from "next/link";
import { Box, FolderOpen, Gauge, Home, Layers, Settings, SlidersHorizontal, Users, Wrench } from "lucide-react";

const items = [
  { suffix: "", label: "项目首页", icon: Home },
  { suffix: "/studio", label: "共创工作台", icon: Layers },
  { suffix: "/units", label: "空间单元", icon: Box },
  { suffix: "/builder", label: "Unit Builder", icon: Wrench },
  { suffix: "/rules", label: "评分规则", icon: Gauge },
  { suffix: "/sim", label: "模拟规则", icon: SlidersHorizontal },
  { suffix: "/gallery", label: "方案库", icon: FolderOpen },
  { suffix: "/members", label: "成员与邀请", icon: Users },
  { suffix: "/settings", label: "项目设置", icon: Settings }
];

export function ProjectNav({ projectId }: { projectId: string }) {
  return (
    <div className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="shrink-0 text-xs text-slate-400">CoSpace / Projects / {projectId}</div>
        <div className="flex gap-1 overflow-x-auto">
          {items.map((item) => (
            <Link key={item.suffix} href={`/projects/${projectId}${item.suffix}`} className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100">
              <item.icon size={14} />
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
