/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  async redirects() {
    return [
      {
        source: '/p/:slug',
        destination: '/producto/:slug',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
