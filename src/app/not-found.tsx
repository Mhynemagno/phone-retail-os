import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">We couldn&apos;t find that page</h1>
      <p className="text-sm text-muted-foreground">It doesn&apos;t exist, or you don&apos;t have access to it.</p>
      <Link href="/select-branch" className="text-sm underline underline-offset-4">
        Go to my branches
      </Link>
    </main>
  );
}
