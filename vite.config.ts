import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/qingfeng-prompt-gallery/",
  plugins: [react()],
});
