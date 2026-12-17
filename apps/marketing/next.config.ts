import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  // Plain files: the site can be hosted anywhere, with no server to run or pay for.
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  // The root layout lives in [locale], so the 404 page has to bring its own document.
  experimental: { globalNotFound: true },
  turbopack: { root: path.join(import.meta.dirname, "../..") },
};

export default config;
