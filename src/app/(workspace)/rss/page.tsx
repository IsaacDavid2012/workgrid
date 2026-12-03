import { RssWorkspace } from "@/components/rss/RssWorkspace";

export default async function RssPage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string }>;
}) {
  const sp = await searchParams;
  return <RssWorkspace initialItemId={sp.item} />;
}
