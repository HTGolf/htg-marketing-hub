import { notFound } from "next/navigation";
import { guides } from "@/lib/email/guides";
import { FieldGuide } from "./guide";
import "@fontsource-variable/oswald/wght.css";

export const metadata = {
  title: { absolute: "Harry Taylor Golf · Field guide" },
  description: "Short game practice and gear guides from Harry Taylor Golf.",
};
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ pick?: string }>;
}) {
  const { slug } = await params;
  const g = guides.find((g) => g.slug === slug);
  if (!g) notFound();
  const { pick } = await searchParams;
  return <FieldGuide guide={g} start={pick === "1" ? 1 : pick === "2" ? 2 : 0} />;
}
