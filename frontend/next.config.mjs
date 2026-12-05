/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Seluruh UI berjalan di klien (satu halaman, data dari API eksternal),
  // jadi hasil build diekspor sebagai HTML statis: satu artefak yang sama
  // bisa dipasang di Vercel maupun Cloudflare Pages, tanpa server Node.
  output: "export",
  images: { unoptimized: true },
};

export default nextConfig;
