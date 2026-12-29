import { NextResponse, type NextRequest } from "next/server";
import { isForeignRequest } from "@/lib/request-origin";

/** Runs before every page and API route. No matcher, so no route can be missed. */
export function proxy(request: NextRequest): NextResponse {
  if (isForeignRequest(request.method, request.headers)) {
    return NextResponse.json({ error: "Doem only takes requests from its own window." }, { status: 403 });
  }
  return NextResponse.next();
}
