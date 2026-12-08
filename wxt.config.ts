import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from "wxt"

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: "Bloop: pop-up comments for YouTube",
    short_name: "Bloop",
    description:
      "Shows YouTube comments as pop-up bubbles at the moment in the video they talk about.",
    permissions: ["storage"],
    action: {
      default_title: "Bloop",
    },
  },
})
