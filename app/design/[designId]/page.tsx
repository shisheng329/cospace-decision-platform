import { DesignDetailPage } from "@/features/gallery/DesignDetailPage";

export default async function Page({ params }: { params: Promise<{ designId: string }> }) {
  const { designId } = await params;
  return <DesignDetailPage designId={designId} />;
}
