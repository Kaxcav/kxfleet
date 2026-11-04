import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";

// Parte 8.1: React Compiler via @rolldown/plugin-babel — babel() ANTES de react()
export default defineConfig({
  plugins: [
    babel({ presets: [], plugins: ["babel-plugin-react-compiler"] }),
    react(),
  ],
  optimizeDeps: {
    include: ["react/compiler-runtime"],
  },
  server: {
    host: true,
    port: 5173,
  },
});
