import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // Server action imzası (önceki durum, formData) kullanılmayan parametre içerir; "_" ile başlayanlar kasıtlıdır.
  { rules: { "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }] } },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
