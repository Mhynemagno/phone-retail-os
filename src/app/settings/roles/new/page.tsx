import { Suspense } from "react";
import { RoleEditor } from "../role-editor";

export default function NewRolePage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <RoleEditor roleId={null} />
    </Suspense>
  );
}
