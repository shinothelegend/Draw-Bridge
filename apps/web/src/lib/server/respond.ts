import "server-only";

/** JSON with a short shared cache; failures report a single line and no internals. */
export async function respond(load: () => Promise<unknown>, maxAge = 5): Promise<Response> {
  try {
    const body = await load();
    if (body === null) return Response.json({ error: "Not found" }, { status: 404 });
    return Response.json(body, {
      headers: { "cache-control": `public, max-age=0, s-maxage=${maxAge}` },
    });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Source unavailable" }, { status: 503 });
  }
}

export const isAddress = (s: string): boolean => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
