import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  // GitHub Pages serves plain files; the deploy workflow sets STATIC_EXPORT
  ...(process.env.STATIC_EXPORT ? { output: 'export', trailingSlash: true } : {}),
};

export default withMDX(config);
