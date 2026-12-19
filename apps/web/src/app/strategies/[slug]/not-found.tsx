import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <h1 className="text-xl font-semibold">Strategy not found</h1>
      <p className="mt-2 text-sm text-muted">It may have been archived, or the creator hasn&apos;t proven wallet ownership.</p>
      <Link href="/strategies" className="mt-6 inline-block text-sm underline underline-offset-4">Browse strategies</Link>
    </div>
  );
}
