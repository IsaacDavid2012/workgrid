import { NotesWorkspace } from "@/components/notes/NotesWorkspace";

export default async function NotesPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const sp = await searchParams;
  return <NotesWorkspace initialNoteId={sp.id} />;
}
