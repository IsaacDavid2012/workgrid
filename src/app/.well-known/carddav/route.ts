import { NextResponse } from "next/server";

export function GET(req: Request) {
  return NextResponse.redirect(new URL("/api/dav/carddav/", req.url), 301);
}
