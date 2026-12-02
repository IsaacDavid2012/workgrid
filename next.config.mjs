/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: [
    "better-sqlite3",
    "argon2",
    "sharp",
    "ws",
    "smtp-server",
    "nodemailer",
    "mailauth",
    "sanitize-html",
    "web-push",
  ],
};

export default nextConfig;
