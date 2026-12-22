import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from "path";
import { providerProxyPlugin } from "./server/provider-proxy.mjs";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    providerProxyPlugin(),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json']
  },
  preview: {
    host: "127.0.0.1",
    cors: false,
    proxy: {"/api": {target:"http://127.0.0.1:11434",changeOrigin:true}}
  },
  server: {
    host: "127.0.0.1",
    cors: false,
    port: 8080,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:11434',
        changeOrigin: true
      }
    },

  },
})