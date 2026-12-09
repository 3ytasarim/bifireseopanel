// PM2 süreçleri — Bifire sitesi ve CRM'den ayrı isimler ve port (3740).
//   pm2 start deploy/ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: "bifire-seo-geo",
      cwd: "/var/www/bifire-seo-geo",
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3740 -H 127.0.0.1",
      env: { NODE_ENV: "production" },
      max_memory_restart: "600M",
      kill_timeout: 10000,
    },
    {
      // Zamanlayıcılar + iş kuyruğu (tarama, Google senkronları, kontroller, haftalık rapor).
      // Haftalık raporun PDF'i ayrı kısa ömürlü bir Node sürecinde üretilir (~1 sn, ~150 MB).
      name: "bifire-seo-geo-worker",
      cwd: "/var/www/bifire-seo-geo",
      script: "node_modules/tsx/dist/cli.mjs",
      args: "--conditions=react-server scripts/worker.ts",
      env: { NODE_ENV: "production" },
      max_memory_restart: "400M",
      // Uzun iş (tam tarama ~13 dk) sırasında durdurulursa iş yarım kalır ve bir sonraki turda yeniden kuyruğa alınır.
      kill_timeout: 20000,
    },
  ],
};
