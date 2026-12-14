import Image from "next/image";
import { useLocale } from "@/components/layout/LocaleProvider";

export function ProjectCover({ src, sizes, priority = false }: { src: string; sizes: string; priority?: boolean }) {
  const { locale } = useLocale();
  const community = src === "/placeholders/dtwin-cover.svg";

  return (
    <figure className="relative">
      <Image
        src={community ? "/assets/community-study.webp" : src}
        width={1672}
        height={941}
        alt=""
        priority={priority}
        sizes={sizes}
        className="h-auto w-full mix-blend-multiply"
      />
      {community ? (
        <figcaption className="mt-2 text-right text-[11px] tracking-wide text-slate-500">
          {locale === "zh" ? "学生社区 · 空间组合示意" : "Student community · Concept illustration"}
        </figcaption>
      ) : null}
    </figure>
  );
}
