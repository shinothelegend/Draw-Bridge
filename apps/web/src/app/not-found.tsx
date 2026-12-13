import Link from "next/link";

export default function NotFound() {
  return (
    <div>
      <h1 className="text-3xl">No such page</h1>
      <p className="mt-3">
        <Link className="link" href="/depth">
          Watched tokens
        </Link>
      </p>
    </div>
  );
}
