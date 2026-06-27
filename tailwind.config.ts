import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}"
  ],
  theme: {
    extend: {
      colors: {
        ink: "#e8e8f0",
        mist: "#14141e",
        spruce: "#d4a943",
        ember: "#e06060"
      },
      boxShadow: {
        soft: "0 16px 48px rgba(0, 0, 0, 0.5)"
      }
    }
  },
  plugins: []
};

export default config;
