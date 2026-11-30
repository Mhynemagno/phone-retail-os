import { Suspense } from "react";
import { RoleEditor } from "../role-editor";

async function Editor({ params }: { params: Promise<{ roleId: string }> }) {
  const { roleId } = await params;
  return <RoleEditor roleId={roleId} />;
}

export default function EditRolePage({ params }: PageProps<"/settings/roles/[roleId]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <Editor params={params} />
    </Suspense>
  );
}
